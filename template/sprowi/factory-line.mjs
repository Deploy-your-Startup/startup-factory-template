// The stations between an approved brief and a handed-off patch. Each one works
// on the candidate recorded in the run, so a stopped line can continue at the
// station that stopped it. Candidates and their digests live in the run folder,
// outside everything a sandbox can write.

import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readActivity } from "./factory-activity.mjs";
import { feedbackDocument, problemSignature, problemSummary } from "./feedback.mjs";
import { openBrief } from "./factory-feature.mjs";
import { publish, publishJson, visitName } from "./factory-handoffs.mjs";
import { proveScenarios } from "./factory-scenarios.mjs";
import { tuneStation } from "./factory-settings.mjs";
import { openSkills } from "./factory-skills.mjs";
import { workflowKind } from "./factory-definition.mjs";
import { validatePatch } from "./lib.mjs";
import { openSession } from "./run-session.mjs";

const sha256 = (content) => createHash("sha256").update(content).digest("hex");
const file = (label, path) => ({ label, path });
const seconds = (milliseconds) => (milliseconds / 1000).toFixed(1) + " s";

function openLine(context) {
  if (context.line) return context.line;
  const { run, directory } = context;
  run.work ??= { round: 0, maxRounds: run.definition.maxRounds, budgetFrom: 0 };
  const { project, config, taskDirectory } = openBrief(run.feature, directory, run.definition.budget);
  const session = openSession({
    projectName: project.name, config, taskDirectory, expectedRevision: project.revision,
    outputDirectory: join(directory, "implementation"),
    usages: run.visits.slice(run.work.budgetFrom).flatMap((visit) => (visit.usage ? [visit.usage] : [])),
  });
  context.line = { session, config };
  return context.line;
}

export function closeLine(context) {
  context.line?.session.close();
  context.line = null;
}

function readCandidate({ run, directory }) {
  const { candidate } = run.work;
  if (!candidate) return "";
  const path = join(directory, candidate.path);
  const patch = existsSync(path) && lstatSync(path).isFile() ? readFileSync(path, "utf8") : "";
  if (sha256(patch) !== candidate.sha256) throw new Error("The saved candidate " + candidate.path + " changed after it was recorded.");
  return patch;
}

function saveCandidate(context, visit, patch, changes) {
  const { run } = context;
  const name = "candidates/" + String(visit.id).padStart(2, "0") + "-round-" + visit.round;
  const { path, sha256: digest, bytes } = publish(context, visit, {
    kind: "candidate", label: "Candidate patch", path: name + ".patch", content: patch,
  });
  if (changes) publish(context, visit, { kind: "changes", label: "Changes since the previous patch", path: name + ".changes.patch", content: changes });
  run.work.candidate = { path, sha256: digest, bytes, round: visit.round };
  run.work.evidence = null;
  run.work.reviews = [];
  visit.candidate = run.work.candidate;
}

// Keeps what happened inside a station, outside everything a sandbox can write.
function keepLog({ directory }, visit, name, text) {
  if (!text?.trim()) return {};
  mkdirSync(join(directory, "logs"), { recursive: true, mode: 0o700 });
  const path = "logs/" + visitName(visit) + "-" + name + ".log";
  writeFileSync(join(directory, path), text, { mode: 0o600 });
  return { log: path };
}

// A station that needs a fresh sandbox shows what preparing it took.
function prepareSandbox(context, visit, label, prepare) {
  const step = { label, status: "running" };
  const started = performance.now();
  visit.setup = [step];
  context.checkpoint();
  const finish = (status, log) => Object.assign(step, { status, duration: seconds(performance.now() - started) }, keepLog(context, visit, "setup", log));
  try {
    const log = prepare();
    if (log === null) delete visit.setup;
    else finish("passed", log);
  } catch (error) {
    finish("failed", error.log);
    throw error;
  }
}

// The call's folder is writable for the sandbox, so its events count only as a
// plain file that really lies in this run.
function recordActivity(context, visit, folder) {
  const { directory, run, line } = context;
  const path = join(directory, folder, "events.ndjson");
  if (!existsSync(path) || !lstatSync(path).isFile() || realpathSync(path) !== join(realpathSync(directory), folder, "events.ndjson")) return;
  const activity = readActivity(visit.machine.engine, readFileSync(path, "utf8"), {
    folders: line.session.sandboxFolders, skills: run.definition.stations[visit.station].skills,
  });
  if (activity) visit.activity = { ...activity, ...keepLog(context, visit, "activity", activity.log) };
}

// The call's own folder keeps its prompt, the engine's events and its usage.
function recordCall(context, visit, result) {
  const { directory } = context;
  if (result.usage) visit.usage = result.usage;
  // Without a usage field there was no budget left and no call.
  else if (result.usage === undefined) delete visit.call;
  const folder = "implementation/" + visitName(visit);
  recordActivity(context, visit, folder);
  visit.artifacts = [["Verdict", "review.json"], ["Prompt", "prompt.md"], ["Engine events", "events.ndjson"], ["Usage", "usage.json"]]
    .flatMap(([label, name]) => {
      const local = join(directory, folder, name);
      return existsSync(local) && lstatSync(local).isFile() ? [file(label, folder + "/" + name)] : [];
    });
}

function startModel(context, visit) {
  const station = context.run.definition.stations[visit.station];
  const { session, config } = openLine(context);
  const { engine, machine } = tuneStation(config, context.run.overrides, station, openSkills(context.run, context.directory, station));
  visit.machine = machine;
  visit.maxRounds = context.run.work.maxRounds;
  context.checkpoint();
  prepareSandbox(context, visit, "Prepare agent sandbox", () => session.prepareAgent(engine));
  return { session, engine };
}

// Recorded before the call, so a call that never reports still counts as one.
function beginCall(context, visit) {
  visit.call = visitName(visit);
  context.checkpoint();
  return visit.call;
}

function unusable(result) {
  return { outcome: "failed", detail: result.ok ? "The review produced no usable verdict." : result.reason };
}

function fail(context, problem) {
  context.run.work.problem = problem;
  return { outcome: problem.findings ? "findings" : "failed", detail: problemDetail(problem) };
}

function problemDetail(problem) {
  if (problem.patchErrors) return problem.patchErrors.join(" ");
  if (problem.checkFailure) return problem.checkFailure.check + " failed: " + problem.checkFailure.command;
  if (problem.missingScenarios) return "No passing test for " + problem.missingScenarios.map(({ id }) => "[scenario:" + id + "]").join(", ") + ".";
  return problemSummary(problem) + ".";
}

// Whether the line still has a verify station before the review.
function verifiesLater(definition, visit) {
  return definition.stations[definition.stations[visit.station].on.passed.to].uses === "sprowi.verify";
}

// The build stations that share a round with this one. The earlier ones have
// left their work in the candidate, the later ones follow in the playbook.
function buildsAround({ definition: { stations }, visits }, visit) {
  const builds = (id) => stations[id].uses === "sprowi.implement";
  const earlier = [];
  for (const { station, status } of visits.slice(0, visit.id - 1).reverse()) {
    if (builds(station) ? status !== "passed" : stations[station].uses === "factory.stop") continue;
    if (!builds(station)) break;
    earlier.unshift(stations[station].label);
  }
  const later = [];
  for (let next = stations[visit.station].on.patched.to; builds(next); next = stations[next].on.patched.to) later.push(stations[next].label);
  return { earlier, later };
}

export const lineActions = {
  "sprowi.plan-review"(context, visit) {
    const { session, engine } = startModel(context, visit);
    const result = session.reviewPlan(engine, beginCall(context, visit));
    recordCall(context, visit, result);
    if (!result.verdict) return unusable(result);
    visit.findings = result.verdict.findings;
    publishJson(context, visit, { kind: "plan-review", label: "Plan review", value: result.verdict });
    return result.verdict.pass
      ? { outcome: "passed", detail: "The brief is clear enough to build and test." }
      : { outcome: "findings", detail: "Read the open points. Approve the brief as it is, or edit the task and start a new run." };
  },

  "sprowi.implement"(context, visit) {
    const builds = buildsAround(context.run, visit);
    visit.round = (context.run.work?.round ?? 0) + (builds.earlier.length ? 0 : 1);
    const { session, engine } = startModel(context, visit);
    const before = readCandidate(context);
    session.placeCandidate(before);
    const start = session.snapshot();
    const result = session.implement(engine, beginCall(context, visit), {
      feedback: context.run.work.feedback, context: { scenarios: context.run.feature.scenarios, builds: { station: context.run.definition.stations[visit.station].label, ...builds } },
    });
    recordCall(context, visit, result);
    const end = session.snapshot();
    const { patch } = end;
    // An engine that ran out of budget leaves unfinished work worth keeping.
    if (result.ok || (patch.trim() && patch !== before)) {
      saveCandidate(context, visit, patch, before.trim() && session.changesBetween(start, end));
    }
    if (!result.ok) return { outcome: "failed", detail: result.reason };
    context.run.work.round = visit.round;
    return { outcome: "patched" };
  },

  "sprowi.verify"(context, visit) {
    const { run } = context;
    const { session, config } = openLine(context);
    const patch = readCandidate(context);
    const { work } = run;
    visit.round = work.round;
    visit.candidate = work.candidate;
    // What this station found out about exactly this candidate.
    const prove = (passed, problem) => publishJson(context, visit, {
      kind: "evidence", label: passed ? "Check evidence" : "Failed check evidence", passed, candidate: work.candidate.sha256,
      value: { candidate: work.candidate.sha256, passed, checks: visit.checks ?? [], scenarios: visit.scenarios ?? [], ...(problem ? { problem } : {}) },
    });
    const reject = (problem) => {
      prove(false, problem);
      return fail(context, problem);
    };
    const policyErrors = validatePatch(config, patch).errors;
    if (policyErrors.length) return reject({ patchErrors: policyErrors });
    prepareSandbox(context, visit, "Prepare verification sandbox", () => session.prepareVerifier());
    visit.checks = [];
    const checks = run.definition.stations[visit.station].checks;
    const { failure, tests } = session.verify(patch, {
      checks,
      onCheck({ check, phase, outcome, durationMs, log }) {
        if (phase === "started") visit.checks.push({ label: check, status: "running", detail: config.acceptanceCommands[check].join(" ") });
        else Object.assign(visit.checks.at(-1), { status: outcome, duration: seconds(durationMs) }, keepLog(context, visit, check, log));
        context.checkpoint();
      },
    });
    if (failure) {
      visit.log = failure.output;
      return reject({ checkFailure: failure });
    }
    const earlier = work.evidence?.sha256 === work.candidate.sha256 ? work.evidence : { tests: [], checks: [] };
    // Only tests that carry a scenario tag matter later; the rest of a suite can be large.
    work.evidence = {
      sha256: work.candidate.sha256,
      tests: [...earlier.tests, ...tests.filter(({ name }) => name.includes("[scenario:"))],
      checks: [...earlier.checks, ...visit.checks.map(({ label }) => label)],
      complete: false,
    };
    if (verifiesLater(run.definition, visit)) {
      prove(true);
      return { outcome: "passed", detail: "The checks of this station passed." };
    }
    visit.scenarios = proveScenarios(run.feature.scenarios, work.evidence.tests);
    const missing = visit.scenarios.filter((scenario) => !scenario.tests.length);
    if (missing.length) return reject({ missingScenarios: missing.map(({ id, title }) => ({ id, title })) });
    work.evidence.complete = true;
    work.evidence.scenarios = visit.scenarios;
    prove(true);
    return {
      outcome: "passed",
      detail: visit.scenarios.length
        ? "All checks passed and every scenario has a passing test."
        : "All checks passed. The brief has no scenarios to prove.",
    };
  },

  "sprowi.review"(context, visit) {
    const { run } = context;
    const { work } = run;
    if (!work.evidence?.complete || work.evidence.sha256 !== work.candidate?.sha256) throw new Error("This candidate has not passed every check.");
    visit.round = work.round;
    visit.candidate = work.candidate;
    const { session, engine } = startModel(context, visit);
    const patch = readCandidate(context);
    const result = session.review(engine, beginCall(context, visit), patch, { evidence: work.evidence.scenarios });
    recordCall(context, visit, result);
    if (!result.verdict) return unusable(result);
    visit.findings = result.verdict.findings;
    publishJson(context, visit, {
      kind: "review", label: "Review verdict", passed: result.verdict.pass, candidate: work.candidate.sha256, value: result.verdict,
    });
    if (!result.verdict.pass) {
      return visit.findings.length ? fail(context, { findings: visit.findings })
        : { outcome: "failed", detail: "The reviewer rejected the change without naming a finding." };
    }
    work.reviews = [...work.reviews, { station: visit.station, sha256: work.candidate.sha256 }];
    return { outcome: "passed", detail: "The reviewer found nothing to change." };
  },

  "factory.rework"(context, visit) {
    const { work } = context.run;
    visit.round = work.round;
    visit.maxRounds = work.maxRounds;
    work.feedback = feedbackDocument(work.round, work.maxRounds, work.problem);
    publish(context, visit, { kind: "feedback", label: "Feedback for the builder", path: "handoffs/" + visitName(visit) + ".md", content: work.feedback });
    const summary = problemSummary(work.problem);
    const signature = problemSignature(work.problem);
    const repeated = signature === work.signature;
    work.signature = signature;
    if (repeated) return { outcome: "exhausted", detail: "No progress: " + summary + " came back the same way twice." };
    if (work.round >= work.maxRounds) return { outcome: "exhausted", detail: "Still open after round " + work.round + ": " + summary + "." };
    return { outcome: "retry", detail: "Back to the builder with " + summary + "." };
  },
};

// The patch for the owner, written only when the recorded checks and reviews
// belong to exactly this candidate.
export function handOffCandidate(context, visit) {
  const { run, directory } = context;
  const { work, feature } = run;
  const patch = readCandidate(context);
  const digest = work.candidate?.sha256;
  if (!patch.trim() || !work.evidence?.complete || work.evidence.sha256 !== digest || !work.reviews.some((review) => review.sha256 === digest)) {
    throw new Error("The handoff needs a candidate that passed every check and a review.");
  }
  const builder = run.visits.find((visit) => visit.candidate?.sha256 === digest && visit.machine);
  const result = {
    project: feature.project, task: feature.task, revision: feature.revision, status: "verified",
    engine: builder.machine.engine, rounds: work.round, patchSha256: digest,
    checks: work.evidence.checks, scenarios: work.evidence.scenarios, review: { pass: true, findings: [] },
  };
  writeFileSync(join(directory, "result.patch"), patch, { mode: 0o600 });
  writeFileSync(join(directory, "result.json"), JSON.stringify(result, null, 2) + "\n", { mode: 0o600 });
  publish(context, visit, { kind: "result", label: "Verified patch", path: "result.patch" });
  publish(context, visit, { kind: "result", label: "Result", path: "result.json" });
}

// Where a stopped run continues, or why it cannot.
export function resumePoint(run) {
  if (workflowKind(run.definition) !== "feature" || !["failed", "interrupted"].includes(run.status)) return null;
  const stations = run.definition.stations;
  const last = run.visits.findLast((visit) => stations[visit.station]?.uses !== "factory.stop");
  const station = stations[last?.station];
  if (station?.uses === "factory.rework") return { station: station.on.retry.to, input: station.on.retry.artifact };
  if (!["sprowi.plan-review", "sprowi.implement", "sprowi.verify", "sprowi.review"].includes(station?.uses)) return null;
  return { station: last.station, input: last.input };
}

export function grantResume(run, rounds) {
  // Continuing is the owner's decision to spend another round of the budget.
  run.work ??= { round: 0, budgetFrom: 0 };
  run.work.maxRounds = run.work.round + (rounds ?? run.definition.maxRounds);
  run.work.budgetFrom = run.visits.length;
  run.work.signature = null;
}
