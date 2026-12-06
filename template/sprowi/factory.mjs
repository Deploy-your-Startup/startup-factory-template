import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { hubRoot, loadConfig, readJson, registryProjects } from "./lib.mjs";
import { compareRuns } from "./factory-comparison.mjs";
import { configWithBudget, loadFactory, workflowKind } from "./factory-definition.mjs";
import { renderFactoryIndex, renderFactoryReport } from "./factory-report.mjs";
import { generateDiscoveryPreview, prepareDiscovery } from "./discovery.mjs";
import { buildFeature, nextFeatureSettings, offeredInterface, openBrief, prepareFeature, readStartupPlaybook } from "./factory-feature.mjs";
import { publish, receivedBy } from "./factory-handoffs.mjs";
import { interfaceText } from "./factory-interface.mjs";
import { closeLine, grantResume, handOffCandidate, lineActions, resumePoint } from "./factory-line.mjs";
import { changedSettings, changeText, chooseModel, describeSettings, fingerprint, stationTuning, tuneStation, withCurrentPrompts } from "./factory-settings.mjs";
import { openSkills, pinSkills, resolveSkills } from "./factory-skills.mjs";
import { selectIdea } from "./experiment.mjs";

const playbook = join(hubRoot, "factory.yaml");
const runs = join(hubRoot, "sprowi/runs/_factory");
const runId = /^\d{4}-\d{2}-\d{2}T[\d-]+Z-[a-f0-9-]{36}$/;
const stationLabels = {
  "verifier-setup": "Prepare verification sandbox", "agent-setup": "Prepare agent sandbox",
  "project-setup": "Run project setup", implement: "Build", verify: "Verify",
  review: "Review", rework: "Rework", archive: "Archive ideas",
};
const now = () => new Date().toISOString();
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const index = join(runs, "index.html");
const workshopRoot = join(runs, "workshops");
const projectId = /^[a-z0-9][a-z0-9-]{0,80}$/;
const shownRuns = 20;
const preparedWorkshops = new Map();
let startupRegistry;
const report = (directory) => join(directory, "report.html");

const help = `The Startup Factory

  scripts/sprowi.sh factory open [--print]       see the hall, current work and previous runs
  scripts/sprowi.sh factory check [--for <startup>]   validate a playbook and show what changed since the last run
  scripts/sprowi.sh factory run discovery [--for <startup>] [--engine <name>] [--research-file <json>]
  scripts/sprowi.sh factory run feature --for <startup> --task <task>   or any workflow of the startup's playbook
  scripts/sprowi.sh factory approve <run-id>    start a feature from its approved brief
  scripts/sprowi.sh factory resume <run-id> [--rounds <n>]   continue a stopped feature with a fresh budget
  scripts/sprowi.sh factory deliver <run-id>    push a verified patch and open a draft pull request
  scripts/sprowi.sh factory select <run-id> <idea-file> <experiment-slug>
  scripts/sprowi.sh factory report <run-id> [--open]

The hall refreshes during a run. Discovery saves a private batch. Feature hands off a local patch.
`;

function atomicWrite(path, content) {
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, content, { mode: 0o600, flag: "wx" });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

function ensureRunRoot() {
  const parent = join(hubRoot, "sprowi/runs");
  for (const dir of [parent, runs, workshopRoot]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!lstatSync(dir).isDirectory()) throw new Error("Factory run storage must be a local directory: " + dir);
  }
}

function runDirectory(id) {
  if (typeof id !== "string" || !runId.test(id)) throw new Error("Invalid Factory run ID.");
  return join(runs, id);
}

function loadRun(id) {
  const directory = runDirectory(id);
  if (!existsSync(directory) || !lstatSync(directory).isDirectory()) throw new Error("No Factory run " + id + ".");
  const manifest = join(directory, "run.json");
  if (!existsSync(manifest) || !lstatSync(manifest).isFile()) throw new Error("No run journal for " + id + ".");
  const run = readJson(manifest);
  if (run.version !== 1 || run.id !== id) throw new Error("Invalid run journal for " + id + ".");
  return { run, directory };
}

function hasExited(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return error.code === "ESRCH";
  }
}

function recoverInterrupted(run) {
  if (run.status !== "running" || !hasExited(run.pid)) return false;
  markInterrupted(run, "The runner stopped before it recorded an outcome.");
  return true;
}

// A runner that was killed leaves no end time. Its last sign of life is all we know.
function markInterrupted(run, detail, finishedAt) {
  run.status = "interrupted";
  run.finishedAt = finishedAt ?? run.updatedAt ?? now();
  const visit = run.visits.at(-1);
  if (visit?.status !== "running") return;
  visit.status = "interrupted";
  if (finishedAt) visit.finishedAt = finishedAt;
  visit.detail = detail;
  for (const check of visit.checks ?? []) if (check.status === "running") check.status = "interrupted";
}

function patchReader(directory) {
  return ({ path }) => {
    const local = join(directory, path);
    return existsSync(local) && lstatSync(local).isFile() ? readFileSync(local, "utf8") : undefined;
  };
}

function writeReport(run, directory) {
  atomicWrite(report(directory), renderFactoryReport(run, { readPatch: patchReader(directory) }));
}

// What the owner can do with the run as it stands now.
function nextCommand(run) {
  const uses = run.definition.stations[run.visits.at(-1)?.station]?.uses;
  const command = (...parts) => ["./scripts/sprowi.sh factory", ...parts].join(" ");
  if (run.status === "waiting" && uses === "factory.approval") return { label: "Approve the brief", command: command("approve", run.id) };
  if (run.status === "waiting" && uses === "factory.await-selection") return { label: "Choose an idea", command: command("select", run.id, "<idea-file> <experiment-slug>") };
  if (run.status === "passed" && uses === "factory.handoff" && !run.delivery) return { label: "Open a draft pull request", command: command("deliver", run.id) };
  const point = resumePoint(run);
  if (point) {
    const station = run.definition.stations[point.station];
    return { label: "Continue at " + station.label, command: command("resume", run.id) };
  }
  return undefined;
}

function saveRun(run, directory) {
  if (run.status === "running") run.updatedAt = now();
  run.next = nextCommand(run);
  if (!run.next) delete run.next;
  atomicWrite(join(directory, "run.json"), JSON.stringify(run, null, 2) + "\n");
  writeReport(run, directory);
}

// Every recorded run, newest first. A comparison needs all of them, and the hall
// is drawn at each checkpoint, so a journal is only read again when it changed.
const journals = new Map();

function loadHistory() {
  return readdirSync(runs, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && runId.test(entry.name))
    .map((entry) => entry.name).sort().reverse().flatMap((id) => {
      const stat = lstatSync(join(runs, id, "run.json"), { throwIfNoEntry: false });
      if (!stat) return [];
      const state = stat.mtimeMs + ":" + stat.size + ":" + stat.ino;
      if (journals.get(id)?.state !== state) {
        try {
          journals.set(id, { state, ...loadRun(id) });
        } catch {
          // A broken historical journal must not stop another run's checkpoints.
          journals.set(id, { state });
        }
      }
      const { run, directory } = journals.get(id);
      if (!run) return [];
      if (recoverInterrupted(run)) saveRun(run, directory);
      return [run];
    });
}

const startupOf = (run) => (workflowKind(run.definition) === "discovery" ? undefined : run.target ?? run.feature?.project);

// The runs of one line: the same workflow for the same startup. Discovery has
// one line, whichever startup it looks at.
function runsOf(history, workflow, startup) {
  return history.filter((run) => run.workflow === workflow && startupOf(run) === startup);
}

const lastSettings = (history) => history.find(({ settings }) => settings);

// Pins what a run works with and what differs from the line's previous run.
function recordSettings(run, values) {
  const earlier = runsOf(loadHistory(), run.workflow, startupOf(run)).filter(({ id }) => id < run.id);
  const previous = lastSettings(earlier);
  run.settings = {
    fingerprint: fingerprint(values), values,
    ...(previous ? { previous: previous.id, changes: changedSettings(previous.settings.values, values) } : {}),
  };
}

function refreshSettings(run) {
  if (run.settings) recordSettings(run, withCurrentPrompts(run.settings.values));
}

function writeIndex(factory) {
  const history = loadHistory();
  const workshops = renderWorkshops(factory, history);
  atomicWrite(index, renderFactoryIndex(factory, history.slice(0, shownRuns), { workshops, playbook: hubPlaybook() }));
}

// The YAML text a hall renders, so every report can show its own playbook.
function hubPlaybook() {
  return { path: "factory.yaml", source: readFileSync(playbook, "utf8") };
}

function startupPlaybook(target, startup) {
  return startup?.factory
    ? { path: target + "/factory.yaml", revision: startup.revision, source: startup.source }
    : hubPlaybook();
}

const workflowsOf = (factory, kind) => Object.entries(factory?.workflows ?? {}).filter(([, definition]) => workflowKind(definition) === kind);

// A startup's playbook, read once per process, and how ready the startup is.
function prepareWorkshop(target) {
  if (!preparedWorkshops.has(target)) {
    let workshop = { configured: false, description: "Clone this startup to start a run." };
    if (existsSync(join(hubRoot, "projects/startups", target))) {
      try {
        const startup = readStartupPlaybook(target);
        workshop = {
          configured: startup.configured, factory: startup.factory, playbook: startupPlaybook(target, startup),
          description: !startup.configured ? "Add startup-interface.yaml to connect project checks."
            : startup.factory ? "Uses this startup's own factory.yaml." : "Uses the Factory's default line.",
        };
      } catch {
        workshop.description = "Check this startup's factory.yaml before starting a run.";
      }
    }
    preparedWorkshops.set(target, workshop);
  }
  return preparedWorkshops.get(target);
}

// What a hall shows before its first run. A broken interface stops the run itself.
function offersOf(name, workflow, definition) {
  const workshop = prepareWorkshop(name);
  workshop.offers ??= new Map();
  if (workshop.configured && !workshop.offers.has(workflow)) {
    let offers;
    try { offers = offeredInterface(name, definition); } catch { /* Reported when a run is prepared. */ }
    workshop.offers.set(workflow, offers);
  }
  return workshop.offers.get(workflow);
}

// One hall per line: every Discovery workflow of the hub, and every other
// workflow of each startup's playbook. A workflow with recorded runs keeps its
// hall after it left the playbook.
function listRooms(factory, history) {
  startupRegistry ??= registryProjects().filter(({ name }) => projectId.test(name));
  const withRecorded = (workflows, startup, kind) => {
    const lines = new Map(workflows);
    for (const run of history) {
      if (workflowKind(run.definition) === kind && startupOf(run) === startup && !lines.has(run.workflow)) lines.set(run.workflow, run.definition);
    }
    return [...lines];
  };
  const discovery = withRecorded(workflowsOf(factory, "discovery"), undefined, "discovery").map(([workflow, definition]) => ({
    label: workflow === "discovery" ? "Discovery" : workflow, slug: workflow === "discovery" ? workflow : "discovery-" + workflow,
    workflow, definition, status: "ready", playbook: hubPlaybook(), description: "Research and test new ideas.",
  }));
  const startups = startupRegistry.flatMap(({ name }) => {
    const { configured, description, factory: own, playbook = hubPlaybook() } = prepareWorkshop(name);
    return withRecorded(workflowsOf(own ?? factory, "feature"), name, "feature").map(([workflow, definition]) => ({
      label: workflow === "feature" ? name : name + " · " + workflow,
      // Two underscores: a startup's name may itself end in a workflow's name.
      slug: "startup-" + name + (workflow === "feature" ? "" : "__" + workflow),
      workflow, target: name, definition, offers: offersOf(name, workflow, definition), status: configured ? "ready" : "setup", playbook, description,
    }));
  });
  return [...discovery, ...startups];
}

function renderWorkshops(factory, history) {
  return listRooms(factory, history).map(({ label, target, slug, workflow, status, description, ...prepared }) => {
    const scoped = runsOf(history, workflow, target);
    const latest = scoped.find((run) => run.status === "running") ?? scoped[0];
    const definition = latest?.definition ?? prepared.definition;
    // A run records the playbook it ran; older runs show the current file, marked as such.
    const playbook = latest ? latest.playbook ?? { ...prepared.playbook, current: true } : prepared.playbook;
    const workshop = { name: label, workflow, target, definition, status, visits: [], ...latest, playbook, offers: prepared.offers };
    workshop.name = label;
    const href = "workshops/" + slug + ".html";
    atomicWrite(join(runs, href), renderFactoryReport(workshop, {
      artifactPrefix: latest ? "../" + latest.id + "/" : "",
      indexPath: "../index.html",
      reportPath: latest ? "../" + latest.id + "/report.html" : undefined,
      history: scoped.slice(0, shownRuns),
      comparison: target ? compareRuns(scoped) : undefined,
      monitor: true,
      readPatch: latest ? patchReader(runDirectory(latest.id)) : undefined,
    }));
    return { label, href, workflow, status, run: latest, definition, playbook, description };
  });
}

function checkpoint(context) {
  saveRun(context.run, context.directory);
  writeIndex(context.factory);
}

function openBrowser(path) {
  const command = process.platform === "darwin" ? "open" : "xdg-open";
  execFile(command, [path], (error) => {
    if (error) console.error("Open the local Factory report at " + path);
  }).unref();
}

function file(label, path) {
  return { label, path };
}

function measuredProgress(context, visit) {
  const checks = visit.checks ??= [];
  return ({ station, phase, round, at, outcome, details }) => {
    const item = checks.findLast((check) => check.station === station && check.round === round && check.status === "running");
    if (phase === "started") {
      const activity = stationLabels[station] ?? station;
      const label = round ? activity + " · round " + round : activity;
      checks.push({ station, round, label, status: "running", startedAt: at });
    } else if (item) {
      item.status = outcome;
      item.finishedAt = at;
      const note = details?.reason ?? details?.summary ?? details?.checkFailure?.check ?? details?.check ?? details?.patchErrors?.[0] ??
        details?.checks?.join(", ") ?? (details?.findings?.length ? details.findings.length + " review findings" : undefined);
      if (typeof note === "string") item.detail = note.slice(0, 1000);
    }
    checkpoint(context);
  };
}

function modelStation(definition, uses) {
  return Object.values(definition.stations).find((station) => station.uses === uses) ?? {};
}

const briefLabels = {
  "task.md": "Brief", "acceptance-tests.md": "Scenarios", "loop.md": "Guidance and product context",
  "review.md": "Review instructions", "plan-review.md": "Plan review instructions",
};

// Stations that loop on their own leave one sum over all their model calls.
function recordUsage({ directory }, visit, path) {
  const local = join(directory, path);
  if (existsSync(local) && lstatSync(local).isFile()) visit.usage = readJson(local);
}

// Discovery has its own engine default beside Sprowi's configuration of the hub.
function discoveryConfig({ research, run }) {
  return { ...configWithBudget(loadConfig("startup-factory"), run.definition.budget), engine: research.engine.name };
}

function discoverySettings(context, skills) {
  const { run, options } = context;
  const path = "sprowi/discovery/";
  const profile = "sprowi/projects/startup-factory.json";
  return describeSettings({
    workflow: run.workflow, definition: run.definition, config: discoveryConfig(context), overrides: options, skills,
    profile: { path: profile, values: readJson(join(hubRoot, profile)) }, enginePath: path + "config.json", commandsPath: profile,
    documents: [["task", "Task", "task.md"], ["review", "Review instructions", "review.md"], ["discovery", "Discovery configuration", "config.json"]]
      .map(([name, label, file]) => ({ name, label, path: path + file, content: readFileSync(join(hubRoot, path, file)) })),
  });
}

function publishSkills({ run, directory }, visit, skills) {
  run.skills = skills;
  for (const { name } of skills) publish({ directory }, visit, { kind: "skill", name, label: "Skill " + name, path: "skills/" + name + "/SKILL.md" });
}

const stationActions = {
  ...lineActions,

  async "discovery.research"(context, visit) {
    const skills = resolveSkills(context.run.definition);
    const { engine } = chooseModel(context.options, modelStation(context.run.definition, "sprowi.discovery"));
    context.research = await prepareDiscovery({ ...context.options, engine });
    atomicWrite(join(context.directory, "research.json"), JSON.stringify(context.research.report, null, 2) + "\n");
    publish(context, visit, { kind: "research", label: "Research sources", path: "research.json" });
    publishSkills(context, visit, pinSkills(skills, context.directory));
    recordSettings(context.run, discoverySettings(context, skills));
    return { outcome: "ready" };
  },

  async "sprowi.discovery"(context, visit) {
    const station = context.run.definition.stations[visit.station];
    const skills = openSkills(context.run, context.directory, station);
    const { engine, machine } = tuneStation(discoveryConfig(context), context.options, station, skills);
    visit.machine = machine;
    visit.call = visit.station;
    checkpoint(context);
    const result = await generateDiscoveryPreview({
      options: { ...context.options, model: engine.model, tuning: stationTuning(station, skills), budget: context.run.definition.budget, rounds: context.run.definition.maxRounds },
      prepared: context.research,
      directory: context.directory,
      onProgress: measuredProgress(context, visit),
    });
    context.run.ideas = result.ideas.map((idea) => ({
      ...idea, digest: sha256(readFileSync(join(context.directory, idea.path))),
    }));
    recordUsage(context, visit, result.artifacts.usage);
    publish(context, visit, { kind: "ideas", label: "Shortlist and review", path: result.artifacts.summary });
    for (const idea of result.ideas) publish(context, visit, { kind: "ideas", label: idea.title, path: idea.path });
    if (!result.review) visit.detail = "The checks passed. The review provided no verdict.";
    else if (result.findings?.length) visit.detail = result.findings.length + " review findings. See the shortlist.";
    return { outcome: "ready" };
  },

  "factory.await-selection"() {
    return { state: "waiting", detail: "Read the proposed experiments and choose an idea when you are ready." };
  },

  "feature.prepare"(context, visit) {
    const overrides = { engine: context.options.engine, model: context.options.model };
    const { settings, skills, ...feature } = prepareFeature({
      ...context.options, workflow: context.run.workflow, overrides, budget: context.run.definition.budget, definition: context.run.definition,
    }, context.directory);
    context.run.feature = feature;
    context.run.overrides = overrides;
    recordSettings(context.run, settings);
    context.run.title = context.run.feature.title;
    visit.detail = context.run.feature.provenance;
    for (const name of context.run.feature.inputNames) {
      publish(context, visit, { kind: "brief", label: briefLabels[name] ?? name, path: "brief/" + name });
    }
    if (feature.interface) publish(context, visit, { kind: "interface", label: "Startup interface", path: "startup-interface.yaml" });
    publishSkills(context, visit, skills);
    visit.scenarios = context.run.feature.scenarios;
    return { outcome: "ready" };
  },

  "factory.approval"({ run }, visit) {
    const open = run.visits.at(-2)?.findings ?? [];
    visit.findings = open;
    return {
      state: "waiting",
      detail: open.length
        ? "The plan review left " + open.length + " open point(s). Approve the brief as it is, or edit the task and start a new run."
        : "Review the pinned brief and approve this run to let Sprowi build it.",
    };
  },

  async "sprowi.feature"(context, visit) {
    const { feature, overrides, definition } = context.run;
    const station = definition.stations[visit.station];
    const result = await buildFeature(feature, context.directory, {
      station, skills: openSkills(context.run, context.directory, station), overrides,
      onStart(machine) {
        visit.machine = machine;
        visit.call = visit.station;
        checkpoint(context);
      },
      rounds: context.run.definition.maxRounds,
      budget: context.run.definition.budget,
      onProgress: measuredProgress(context, visit),
    });
    visit.detail = result.detail;
    visit.artifacts = result.artifacts;
    recordUsage(context, visit, "implementation/usage.json");
    if (result.passed) publish(context, visit, { kind: "patch", label: "Verified patch", path: "implementation/result.patch" });
    return { outcome: result.passed ? "passed" : "failed" };
  },

  "factory.handoff"(context, visit) {
    if (context.run.work?.candidate) handOffCandidate(context, visit);
    else {
      publish(context, visit, { kind: "result", label: "Verified patch", path: "implementation/result.patch" });
      publish(context, visit, { kind: "result", label: "Result", path: "implementation/result.json" });
    }
    return { state: "passed", detail: "The checked change is ready as a local patch." };
  },

  "factory.stop"({ run }, visit) {
    const kept = resumePoint({ ...run, status: "failed" }) ? " The work so far is kept, so you can continue this run." : "";
    return { state: "failed", detail: "The line stopped. Check " + visit.input.toLowerCase() + " at the preceding station." + kept };
  },
};

const settled = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
const visitStatus = { findings: "findings", retry: "retry", exhausted: "failed", failed: "failed" };

// Stopping a line by hand keeps its candidate: the station that was working is
// marked as interrupted and its sandboxes are removed before the process ends.
async function operate(context, stationId, incoming) {
  const line = Object.values(context.run.definition.stations).some(({ uses }) => uses === "sprowi.implement");
  const interrupt = () => { context.interrupted = true; };
  const signals = line ? ["SIGINT", "SIGTERM"] : [];
  for (const signal of signals) process.on(signal, interrupt);
  try {
    await execute(context, stationId, incoming);
  } finally {
    closeLine(context);
    for (const signal of signals) process.off(signal, interrupt);
  }
}

function stopStation(definition) {
  return Object.entries(definition.stations).find(([, station]) => station.uses === "factory.stop")?.[0];
}

async function execute(context, stationId, incoming) {
  const { run } = context;
  context.checkpoint = () => checkpoint(context);
  while (stationId) {
    const station = run.definition.stations[stationId];
    const visit = { id: run.visits.length + 1, station: stationId, startedAt: now(), status: "running", input: incoming };
    visit.inputs = receivedBy(station, run.visits);
    run.visits.push(visit);
    checkpoint(context);
    let result;
    try {
      result = await stationActions[station.uses](context, visit);
    } catch (error) {
      const evidence = station.uses === "sprowi.feature" ? "implementation" :
        station.uses === "sprowi.discovery" ? "discovery-work/runner" : null;
      if (evidence) {
        visit.artifacts = ["result.json", "usage.json"].flatMap((name) => {
          const path = evidence + "/" + name;
          const local = join(context.directory, path);
          return existsSync(local) && lstatSync(local).isFile() ? [file("Sprowi " + name, path)] : [];
        });
        recordUsage(context, visit, evidence + "/usage.json");
      }
      result = { outcome: "failed", state: "failed", detail: error.message, broken: true };
    }
    await settled();
    if (context.interrupted && station.on) {
      markInterrupted(run, "You stopped the line here.", now());
      checkpoint(context);
      throw new Error("Stopped at " + station.label + "." + (run.next ? " Continue with: " + run.next.command : ""));
    }
    // A station that broke says nothing about the candidate, so it never goes to rework.
    const edge = result.broken && station.uses === "sprowi.verify"
      ? { to: stopStation(run.definition), artifact: "Station error" } : station.on?.[result.outcome];
    visit.detail = result.detail ?? visit.detail;
    visit.status = result.state === "waiting" || result.state === "failed" ? result.state : visitStatus[result.outcome] ?? "passed";
    if (visit.status !== "waiting") visit.finishedAt = now();
    if (edge) visit.output = edge.artifact;

    if (!edge) {
      run.status = result.state ?? "passed";
      if (run.status !== "waiting") run.finishedAt = now();
      checkpoint(context);
      if (run.status === "failed") {
        const reason = run.visits.at(-2)?.detail ?? visit.detail ?? "Factory run failed.";
        throw new Error(reason + (run.next ? "\nContinue with: " + run.next.command : ""));
      }
      if (run.next) console.log(run.next.label + ": " + run.next.command);
      return;
    }
    stationId = edge.to;
    incoming = edge.artifact;
    checkpoint(context);
  }
}

async function start(factory, workflow, options) {
  // The startup's own playbook decides which workflows it has. Discovery belongs to the hub.
  const own = Object.hasOwn(factory.workflows, workflow) ? factory.workflows[workflow] : undefined;
  const startup = options.for && workflowKind(own) === "feature" ? readStartupPlaybook(options.for) : null;
  const chosen = startup?.factory ?? factory;
  if (!Object.hasOwn(chosen.workflows, workflow)) {
    throw new Error((startup ? options.for + " has no workflow " : "Unknown workflow ") + workflow + ". Available: " + Object.keys(chosen.workflows).join(", ") + ".");
  }
  const kind = workflowKind(chosen.workflows[workflow]);
  if (startup?.factory && kind === "discovery") throw new Error("Discovery workflows run from the hub's factory.yaml.");
  const definition = chosen.workflows[workflow];
  options.startupRevision = startup?.revision;
  const startedAt = now();
  const id = startedAt.replaceAll(":", "-").replace(".", "-") + "-" + randomUUID();
  const directory = runDirectory(id);
  mkdirSync(directory, { mode: 0o700 });
  const title = kind === "discovery" ? (options.for ? "Ideas for " + options.for : "Discover startup ideas") : options.task;
  const playbookSource = startup ? startupPlaybook(options.for, startup) : hubPlaybook();
  const run = { version: 1, id, name: chosen.name, title, target: options.for, workflow, definition, playbook: playbookSource, startedAt, status: "running", pid: process.pid, visits: [] };
  const context = { factory, run, directory, options };
  checkpoint(context);
  console.log("FACTORY_HALL " + index);
  console.log("FACTORY_REPORT " + report(directory));
  if (options.open || process.stdout.isTTY) openBrowser(index);
  await operate(context, definition.entry, "Run requested");
}

function actionLock(directory) {
  const lock = join(directory, "decision.lock");
  const holder = join(lock, "pid");
  try {
    mkdirSync(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    // A runner that was killed leaves its lock behind.
    if (!existsSync(holder) || !hasExited(Number(readFileSync(holder, "utf8")))) {
      throw new Error("Another decision is in progress for this run.");
    }
    rmSync(lock, { recursive: true, force: true });
    mkdirSync(lock, { mode: 0o700 });
  }
  writeFileSync(holder, String(process.pid), { mode: 0o600 });
  return () => rmSync(lock, { recursive: true, force: true });
}

// The hub's playbook may be mid-edit; a recorded run still continues.
function loadHubFactory(run) {
  try {
    return loadFactory(playbook);
  } catch {
    return { name: run.name, workflows: { [run.workflow]: run.definition } };
  }
}

async function resume(id, rounds) {
  const directory = runDirectory(id);
  loadRun(id);
  const unlock = actionLock(directory);
  try {
    const { run } = loadRun(id);
    recoverInterrupted(run);
    const point = resumePoint(run);
    if (!point) {
      throw new Error(run.status === "running" ? "This run is still working."
        : "Nothing to continue in this run. It can continue after it stopped at a plan review, build, check or review station.");
    }
    grantResume(run, rounds);
    run.resumes = [...(run.resumes ?? []), { at: now(), station: point.station, visit: run.visits.length + 1 }];
    run.status = "running";
    run.pid = process.pid;
    refreshSettings(run);
    delete run.finishedAt;
    const context = { factory: loadHubFactory(run), run, directory };
    checkpoint(context);
    console.log("FACTORY_REPORT " + report(directory));
    await operate(context, point.station, point.input);
  } finally {
    unlock();
  }
}

async function deliver(id) {
  const directory = runDirectory(id);
  loadRun(id);
  const unlock = actionLock(directory);
  try {
    const { run } = loadRun(id);
    if (run.delivery) throw new Error("Already delivered: " + run.delivery.url);
    if (run.status !== "passed" || run.definition.stations[run.visits.at(-1)?.station]?.uses !== "factory.handoff") {
      throw new Error("Only a run with a verified patch can be delivered.");
    }
    const line = Boolean(run.work?.candidate);
    const patchPath = join(directory, line ? "result.patch" : "implementation/result.patch");
    if (line && sha256(readFileSync(patchPath)) !== run.work.candidate.sha256) throw new Error("The verified patch changed after the handoff.");
    const { project, config, taskDirectory } = openBrief(run.feature, directory, run.definition.budget);
    const result = { ...readJson(join(directory, line ? "result.json" : "implementation/result.json")), task: run.feature.task };
    const { publishPatch } = await import("./publish.mjs");
    run.delivery = await publishPatch({ project, config, taskDirectory, patchPath, result });
    checkpoint({ factory: loadHubFactory(run), run, directory });
  } finally {
    unlock();
  }
}

async function decide(id, action, ideaFile, slug) {
  const directory = runDirectory(id);
  loadRun(id);
  const unlock = actionLock(directory);
  try {
    const { run } = loadRun(id);
    const visit = run.visits.at(-1);
    const station = run.definition.stations[visit?.station];
    const expected = action === "approve" ? "factory.approval" : "factory.await-selection";
    if (run.status !== "waiting" || station?.uses !== expected) {
      throw new Error("Run is not waiting for " + action + ".");
    }
    const context = { factory: loadHubFactory(run), run, directory };
    if (action === "select") {
      const idea = run.ideas.find((item) => item.file === ideaFile);
      if (!idea) throw new Error("Choose an idea filename from this run's shortlist.");
      const source = join(directory, "discovery/ideas", idea.file);
      if (!/^\d{3}-[a-z0-9-]+\.md$/.test(idea.file) || !lstatSync(source).isFile() || sha256(readFileSync(source)) !== idea.digest) {
        throw new Error("The selected proposal no longer matches the recorded shortlist.");
      }
      const destination = selectIdea(source, slug);
      visit.status = "passed";
      visit.output = "Experiment draft: " + slug;
      visit.finishedAt = run.finishedAt = now();
      run.status = "passed";
      checkpoint(context);
      console.log("Experiment draft: " + destination);
      return;
    }
    const edge = station.on.approved;
    visit.status = "passed";
    // The approval adds no file. It passes on the brief the owner saw.
    visit.outputs = visit.inputs?.filter(({ kind }) => kind === "brief");
    visit.output = edge.artifact;
    visit.finishedAt = now();
    run.status = "running";
    run.pid = process.pid;
    refreshSettings(run);
    checkpoint(context);
    await operate(context, edge.to, edge.artifact);
  } finally {
    unlock();
  }
}

// What the next run would do differently from the last one.
function printChangedSettings(name, workflow, definition) {
  const settings = nextFeatureSettings(name, workflow, definition);
  const last = existsSync(runs) ? lastSettings(runsOf(loadHistory(), workflow, name)) : undefined;
  const offered = offeredInterface(name, definition);
  if (offered) console.log(workflow + " calls in " + name + ":\n" + interfaceText(offered));
  console.log("Settings of " + workflow + " " + fingerprint(settings).slice(0, 12));
  if (!last) return console.log("No earlier run to compare with.");
  const changes = changedSettings(last.settings.values, settings);
  console.log(changes.length ? "Changed since the last run:" : "Unchanged since the last run.");
  for (const change of changes) console.log("  " + [change.station, change.label].filter(Boolean).join(" · ") + ": " + changeText(change) + "  (" + change.path + ")");
}

export async function factoryCommand(args) {
  const [action = "open", ...rest] = args;
  if (action === "--help" || rest.includes("--help")) {
    console.log(help);
    return;
  }
  if (action === "check") {
    const { values } = parseArgs({ args: rest, options: { for: { type: "string" } } });
    const startup = values.for ? readStartupPlaybook(values.for) : null;
    const factory = startup?.factory ?? loadFactory(playbook);
    console.log("Factory workflows: " + Object.keys(factory.workflows).join(", "));
    if (startup) console.log(startup.factory ? "Startup playbook at " + startup.revision.slice(0, 12) : "Using the shared playbook.");
    if (startup?.configured) for (const [workflow, definition] of workflowsOf(factory, "feature")) printChangedSettings(values.for, workflow, definition);
    return;
  }
  ensureRunRoot();
  if (action === "report") {
    const { positionals, values } = parseArgs({ args: rest, allowPositionals: true, options: { open: { type: "boolean" } } });
    if (positionals.length !== 1) throw new Error(help);
    const { run, directory } = loadRun(positionals[0]);
    if (recoverInterrupted(run)) saveRun(run, directory);
    else writeReport(run, directory);
    console.log("FACTORY_REPORT " + report(directory));
    if (values.open) openBrowser(report(directory));
    return;
  }
  if (action === "approve" && rest.length === 1 || action === "select" && rest.length === 3) {
    await decide(rest[0], action, rest[1], rest[2]);
    return;
  }
  if (action === "resume") {
    const { positionals, values } = parseArgs({ args: rest, allowPositionals: true, options: { rounds: { type: "string" } } });
    if (positionals.length !== 1) throw new Error(help);
    if (values.rounds !== undefined && !/^[1-5]$/.test(values.rounds)) throw new Error("--rounds takes a number from 1 to 5.");
    await resume(positionals[0], values.rounds && Number(values.rounds));
    return;
  }
  if (action === "deliver" && rest.length === 1) {
    await deliver(rest[0]);
    return;
  }
  const factory = loadFactory(playbook);
  if (action === "open") {
    const { values } = parseArgs({ args: rest, options: { print: { type: "boolean" } } });
    writeIndex(factory);
    console.log("FACTORY_HALL " + index);
    if (!values.print) openBrowser(index);
  } else if (action === "run") {
    const { positionals, values } = parseArgs({
      args: rest, allowPositionals: true,
      options: Object.fromEntries([
        ...["for", "task", "engine", "model", "research-file"].map((key) => [key, { type: "string" }]),
        ["open", { type: "boolean" }],
      ]),
    });
    if (positionals.length !== 1) throw new Error(help);
    await start(factory, positionals[0], values);
  } else {
    throw new Error(help);
  }
}
