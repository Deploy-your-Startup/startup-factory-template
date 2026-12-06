// The stations between an approved brief and a handed-off patch. Each one works
// on the candidate recorded in the run, so a stopped line can continue at the
// station that stopped it. Candidates and their digests live in the run folder,
// outside everything a sandbox can write.

import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { feedbackDocument, problemSignature, problemSummary } from "./feedback.mjs";
import { openBrief } from "./factory-feature.mjs";
import { proveScenarios } from "./factory-scenarios.mjs";
import { resolveEngine, validatePatch } from "./lib.mjs";
import { openSession } from "./run-session.mjs";

const sha256 = (content) => createHash("sha256").update(content).digest("hex");
const file = (label, path) => ({ label, path });
const seconds = (milliseconds) => (milliseconds / 1000).toFixed(1) + " s";

// --engine and --model override the playbook for one run. A station's model
// belongs to the station's engine, so it does not follow a run to another one.
export function chooseModel(options = {}, station = {}) {
  const engine = options.engine ?? station.engine;
  const ownModel = options.engine && options.engine !== station.engine ? undefined : station.model;
  return {
    engine, model: options.model ?? ownModel,
    source: options.engine || options.model ? "run option" : station.engine || station.model ? "factory.yaml" : "Sprowi config",
  };
}

function stationEngine(context, station) {
  const { engine: name, model, source } = chooseModel(context.run.overrides, station);
  const engine = resolveEngine(context.line.config, name);
  return { engine: { ...engine, ...(model ? { model } : {}) }, machine: { engine: engine.name, model: model ?? engine.model, source } };
}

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

function saveCandidate({ run, directory }, visit, patch) {
  const path = "candidates/" + String(visit.id).padStart(2, "0") + "-round-" + visit.round + ".patch";
  mkdirSync(join(directory, "candidates"), { recursive: true, mode: 0o700 });
  writeFileSync(join(directory, path), patch, { mode: 0o600, flag: "wx" });
  run.work.candidate = { path, sha256: sha256(patch), bytes: Buffer.byteLength(patch), round: visit.round };
  run.work.evidence = null;
  run.work.reviews = [];
  visit.candidate = run.work.candidate;
}

// The call's own folder keeps its prompt, the engine's events and its usage.
const callName = (visit) => String(visit.id).padStart(2, "0") + "-" + visit.station;

function recordCall({ directory }, visit, result) {
  if (result.usage) visit.usage = result.usage;
  const folder = "implementation/" + callName(visit);
  visit.artifacts = [["Verdict", "review.json"], ["Prompt", "prompt.md"], ["Engine events", "events.ndjson"], ["Usage", "usage.json"]]
    .flatMap(([label, name]) => {
      const local = join(directory, folder, name);
      return existsSync(local) && lstatSync(local).isFile() ? [file(label, folder + "/" + name)] : [];
    });
}

function startModel(context, visit) {
  const station = context.run.definition.stations[visit.station];
  const { session } = openLine(context);
  const { engine, machine } = stationEngine(context, station);
  visit.machine = machine;
  context.checkpoint();
  session.prepareAgent(engine);
  return { session, engine };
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

export const lineActions = {
  "sprowi.plan-review"(context, visit) {
    const { session, engine } = startModel(context, visit);
    const result = session.reviewPlan(engine, callName(visit));
    recordCall(context, visit, result);
    if (!result.verdict) return unusable(result);
    visit.findings = result.verdict.findings;
    return result.verdict.pass
      ? { outcome: "passed", detail: "The brief is clear enough to build and test." }
      : { outcome: "findings", detail: "Read the open points. Approve the brief as it is, or edit the task and start a new run." };
  },

  "sprowi.implement"(context, visit) {
    visit.round = (context.run.work?.round ?? 0) + 1;
    const { session, engine } = startModel(context, visit);
    const before = readCandidate(context);
    session.placeCandidate(before);
    const result = session.implement(engine, callName(visit), {
      feedback: context.run.work.feedback, context: { scenarios: context.run.feature.scenarios },
    });
    recordCall(context, visit, result);
    const patch = session.capturePatch();
    // An engine that ran out of budget leaves unfinished work worth keeping.
    if (result.ok || (patch.trim() && patch !== before)) saveCandidate(context, visit, patch);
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
    const policyErrors = validatePatch(config, patch).errors;
    if (policyErrors.length) return fail(context, { patchErrors: policyErrors });
    visit.checks = [{ label: "Prepare verification sandbox", status: "running" }];
    context.checkpoint();
    session.prepareVerifier();
    visit.checks = [];
    const checks = run.definition.stations[visit.station].checks;
    const { failure, tests } = session.verify(patch, {
      checks,
      onCheck({ check, phase, outcome, durationMs }) {
        if (phase === "started") visit.checks.push({ label: check, status: "running", detail: config.acceptanceCommands[check].join(" ") });
        else Object.assign(visit.checks.at(-1), { status: outcome, duration: seconds(durationMs) });
        context.checkpoint();
      },
    });
    if (failure) {
      visit.log = failure.output;
      return fail(context, { checkFailure: failure });
    }
    const earlier = work.evidence?.sha256 === work.candidate.sha256 ? work.evidence : { tests: [], checks: [] };
    // Only tests that carry a scenario tag matter later; the rest of a suite can be large.
    work.evidence = {
      sha256: work.candidate.sha256,
      tests: [...earlier.tests, ...tests.filter(({ name }) => name.includes("[scenario:"))],
      checks: [...earlier.checks, ...visit.checks.map(({ label }) => label)],
      complete: false,
    };
    if (verifiesLater(run.definition, visit)) return { outcome: "passed", detail: "The checks of this station passed." };
    visit.scenarios = proveScenarios(run.feature.scenarios, work.evidence.tests);
    const missing = visit.scenarios.filter((scenario) => !scenario.tests.length);
    if (missing.length) return fail(context, { missingScenarios: missing.map(({ id, title }) => ({ id, title })) });
    work.evidence.complete = true;
    work.evidence.scenarios = visit.scenarios;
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
    const result = session.review(engine, callName(visit), readCandidate(context), { evidence: work.evidence.scenarios });
    recordCall(context, visit, result);
    if (!result.verdict) return unusable(result);
    visit.findings = result.verdict.findings;
    if (!result.verdict.pass) {
      return visit.findings.length ? fail(context, { findings: visit.findings })
        : { outcome: "failed", detail: "The reviewer rejected the change without naming a finding." };
    }
    work.reviews = [...work.reviews, { station: visit.station, sha256: work.candidate.sha256 }];
    return { outcome: "passed", detail: "The reviewer found nothing to change." };
  },

  "factory.rework"({ run }, visit) {
    const { work } = run;
    visit.round = work.round;
    work.feedback = feedbackDocument(work.round, work.maxRounds, work.problem);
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
export function handOffCandidate(context) {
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
  return [file("Verified patch", "result.patch"), file("Result", "result.json")];
}

// Where a stopped run continues, or why it cannot.
export function resumePoint(run) {
  if (run.workflow !== "feature" || !["failed", "interrupted"].includes(run.status)) return null;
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
