import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { hubRoot, isSafeRepositoryPath, mergeConfig, readJson, resolveProject, validateConfig } from "./lib.mjs";
import { configWithBudget, loadFactoryYaml, parseFactoryYaml } from "./factory-definition.mjs";
import { describeInterface } from "./factory-interface.mjs";
import { readScenarios } from "./factory-scenarios.mjs";
import { pinSkills, resolveSkills } from "./factory-skills.mjs";
import { describeSettings, stationTuning, tuneStation } from "./factory-settings.mjs";

const interfaceFile = "startup-interface.yaml";
const projectId = /^[a-z0-9][a-z0-9-]{0,80}$/;
const taskId = /^[a-z0-9][a-z0-9-]{0,100}$/;
const identifiers = /^(setup|checks)\.[a-z][a-z0-9.-]{0,60}$/;
const digest = (content) => createHash("sha256").update(content).digest("hex");

function git(directory, args) {
  return execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", maxBuffer: 512_000, stdio: ["ignore", "pipe", "pipe"] });
}

function readBlob(project, path, required = true) {
  const match = git(project.path, ["ls-tree", project.revision, "--", path]);
  if (!match && !required) return null;
  if (!/^100(?:644|755) blob /.test(match)) {
    throw new Error(project.name + ": expected " + path + " as a regular file at " + project.revision.slice(0, 12) + ".");
  }
  return git(project.path, ["show", project.revision + ":" + path]);
}

function readStartupInterface(project) {
  const yaml = readBlob(project, interfaceFile, false);
  if (yaml === null && existsSync(join(project.path, interfaceFile))) {
    throw new Error("Commit " + interfaceFile + " before asking the Factory to resolve it.");
  }
  if (yaml === null) return null;
  const definition = parseFactoryYaml(yaml, interfaceFile);
  if (definition?.version !== 1 || Object.keys(definition).some((key) => !["version", "resources", "actions"].includes(key))) {
    throw new Error(interfaceFile + ": expected version 1 with resources and actions.");
  }

  const resources = Object.create(null);
  for (const [id, resource] of Object.entries(definition.resources ?? {})) {
    const path = resource?.path;
    if (typeof path !== "string" || !isSafeRepositoryPath(path) || !/^[a-zA-Z0-9_./-]+\.md$/.test(path) || path.split("/").includes(".")) {
      throw new Error(interfaceFile + ": " + id + " needs a repository-relative Markdown path.");
    }
    const content = readBlob(project, path);
    if (!content.trim()) throw new Error(interfaceFile + ": " + id + " is empty.");
    resources[id] = { path, content };
  }
  if (!Object.hasOwn(resources, "testing.review-policy")) {
    throw new Error(interfaceFile + ": missing resource testing.review-policy for feature.prepare.");
  }

  const setupCommands = {};
  const acceptanceCommands = {};
  const testReports = {};
  for (const [id, action] of Object.entries(definition.actions ?? {})) {
    if (!identifiers.test(id) || !Array.isArray(action?.argv) || !action.argv.length ||
      action.argv.some((argument) => typeof argument !== "string" || !argument.trim() || argument.includes("\0"))) {
      throw new Error(interfaceFile + ": " + id + " must be a setup.* or checks.* action with a non-empty argv list.");
    }
    const commands = id.startsWith("setup.") ? setupCommands : acceptanceCommands;
    commands[id] = action.argv;
    if (action.report === undefined) continue;
    if (!id.startsWith("checks.") || typeof action.report !== "string" || !isSafeRepositoryPath(action.report) ||
      !/^[a-zA-Z0-9_.-][a-zA-Z0-9_./-]*\.xml$/.test(action.report) || action.report.split("/").some((part) => ["", ".", ".git"].includes(part))) {
      throw new Error(interfaceFile + ": " + id + ".report must be the repository-relative .xml file the check writes.");
    }
    if (readBlob(project, action.report, false) !== null) {
      throw new Error(interfaceFile + ": " + id + " writes " + action.report + " while it runs. Remove it from Git and ignore it.");
    }
    testReports[id] = action.report;
  }
  if (!Object.keys(acceptanceCommands).length) throw new Error(interfaceFile + ": add a checks.* action for sprowi.feature.");
  return { yaml, resources, setupCommands, acceptanceCommands, testReports };
}

const profilePath = (project) => "sprowi/projects/" + project.name + ".json";

function configuration(project, manifest, budget) {
  const defaults = readJson(join(hubRoot, "sprowi/config.default.json"));
  const profile = join(hubRoot, profilePath(project));
  if (!manifest && !existsSync(profile)) {
    throw new Error(project.name + ": add " + interfaceFile + " to enable Factory feature runs.");
  }
  const config = configWithBudget(mergeConfig(defaults, existsSync(profile) ? readJson(profile) : {}), budget);
  if (manifest) {
    config.setupCommands = manifest.setupCommands;
    config.acceptanceCommands = manifest.acceptanceCommands;
    config.testReports = manifest.testReports;
  }
  config.protectedPaths = [...new Set([...defaults.protectedPaths, ...config.protectedPaths, interfaceFile, "factory.yaml"])];
  const errors = validateConfig(config);
  if (errors.length) throw new Error(errors.join("\n"));
  const inputNames = Object.values(config.inputFiles);
  if (config.inputFiles.task !== "task.md" || new Set(inputNames).size !== inputNames.length || inputNames.includes("review.md") || inputNames.includes("plan-review.md") || inputNames.some((name) =>
    typeof name !== "string" || !isSafeRepositoryPath(name) || basename(name) !== name || !name.endsWith(".md"))) {
    throw new Error("Factory feature runs need task.md and flat Markdown input files.");
  }
  return config;
}

function checkout(projectName) {
  if (!projectId.test(projectName) || projectName === "startup-factory" || projectName === basename(hubRoot)) {
    throw new Error("Select a registered startup with --for.");
  }
  const project = resolveProject(projectName);
  const top = git(project.path, ["rev-parse", "--show-toplevel"]).trim();
  if (realpathSync(top) !== realpathSync(project.path)) throw new Error(project.name + ": expected an independent Git checkout.");
  return { ...project, revision: git(project.path, ["rev-parse", "HEAD"]).trim() };
}

export function readStartupPlaybook(name) {
  const project = checkout(name);
  const source = readBlob(project, "factory.yaml", false);
  const configured = readBlob(project, interfaceFile, false) !== null || existsSync(join(hubRoot, "sprowi/projects", name + ".json"));
  return { factory: source === null ? null : loadFactoryYaml(source, name + "/factory.yaml"), source, revision: project.revision, configured };
}

function writePrivate(path, content) {
  writeFileSync(path, content, { mode: 0o600, flag: "wx" });
}

function briefDigest(directory, filenames) {
  const files = filenames.map((name) => [name, digest(readFileSync(join(directory, name)))]);
  return digest(JSON.stringify(files));
}

// A line with its own verify stations must run every check the startup offers,
// and prove every scenario of the brief with a test from a JUnit report.
function resolveLine(definition, config, project, acceptanceTests) {
  const stations = Object.entries(definition?.stations ?? {}).filter(([, station]) => station.uses === "sprowi.verify");
  if (!stations.length) return [];
  const offered = Object.keys(config.acceptanceCommands);
  const used = new Set();
  for (const [id, station] of stations) {
    for (const check of station.checks ?? offered) {
      if (!offered.includes(check)) throw new Error("stations." + id + ".checks: " + project.name + " offers no " + check + ". Available: " + offered.join(", ") + ".");
      used.add(check);
    }
  }
  const unused = offered.filter((check) => !used.has(check));
  if (unused.length) throw new Error("No verify station runs " + unused.join(", ") + ". Add it to a station's checks in factory.yaml.");
  const scenarios = readScenarios(acceptanceTests);
  if (scenarios.length && !Object.keys(config.testReports ?? {}).length) {
    throw new Error("The brief has scenarios, but no check of " + project.name + " reports its tests. Name the JUnit file a check writes in " +
      interfaceFile + ", for example:\n  checks.test:\n    argv: [mise, run, test]\n    report: reports/junit.xml");
  }
  return scenarios;
}

// The reviewer follows the task's own instructions, else the project's, else the hub's.
function reviewInstructions(project, task) {
  const path = [
    ...(task ? ["sprowi/tasks/" + project.name + "/" + task + "/review.md"] : []),
    "sprowi/projects/" + project.name + ".review.md",
    "sprowi/review.default.md",
  ].find((name) => existsSync(join(hubRoot, name)) && lstatSync(join(hubRoot, name)).isFile());
  return { path, content: path ? readFileSync(join(hubRoot, path), "utf8") : "" };
}

// Often one of the two files is a link to the other.
function repositoryInstructions(project) {
  const path = ["AGENTS.md", "CLAUDE.md"].find((name) => /^100/.test(git(project.path, ["ls-tree", project.revision, "--", name])));
  return path && { path, content: readBlob(project, path) };
}

const planInstructions = "sprowi/plan-review.default.md";
const reviewsPlan = (definition) => Object.values(definition?.stations ?? {}).some((station) => station.uses === "sprowi.plan-review");

// Everything that shapes a run besides its task and the startup's code.
function featureSettings({ workflow, project, manifest, config, definition, overrides, review, skills }) {
  const profile = join(hubRoot, profilePath(project));
  const policy = manifest?.resources["testing.review-policy"];
  const product = manifest?.resources["product.context"];
  const agents = repositoryInstructions(project);
  const own = (path) => project.name + "/" + path;
  return describeSettings({
    workflow, definition, config, overrides, skills,
    profile: existsSync(profile) ? { path: profilePath(project), values: readJson(profile) } : undefined,
    commandsPath: manifest ? own(interfaceFile) : profilePath(project),
    documents: [
      review.content && { name: "review", label: "Review instructions", ...review },
      reviewsPlan(definition) && { name: "plan-review", label: "Plan review instructions", path: planInstructions, content: readFileSync(join(hubRoot, planInstructions)) },
      policy && { name: "policy", label: "Testing policy", path: own(policy.path), content: policy.content },
      product && { name: "product", label: "Product context", path: own(product.path), content: product.content },
      agents && { name: "agents", label: "Repository instructions", path: own(agents.path), content: agents.content },
    ].filter(Boolean),
  });
}

// The settings the next run of a startup would get, without preparing one.
export function nextFeatureSettings(name, workflow, definition) {
  const project = checkout(name);
  const manifest = readStartupInterface(project);
  const config = configuration(project, manifest, definition.budget);
  resolveLine(definition, config, project, "");
  return featureSettings({
    workflow, project, manifest, config, definition, overrides: {}, review: reviewInstructions(project), skills: resolveSkills(definition, project),
  });
}

// What the startup offers to a line now. Nothing for a startup without the file.
export function offeredInterface(name, definition) {
  const manifest = readStartupInterface(checkout(name));
  return manifest ? describeInterface(manifest, definition) : undefined;
}

export function prepareFeature(options, directory) {
  if (!taskId.test(options.task ?? "")) throw new Error("Choose a Sprowi task with --task <task>.");
  const project = checkout(options.for ?? "");
  if (options.startupRevision && project.revision !== options.startupRevision) {
    throw new Error("The startup revision changed while the Factory was opening its playbook.");
  }
  if (git(project.path, ["status", "--porcelain", "--untracked-files=all"])) {
    throw new Error(project.name + ": use a clean checkout before preparing a Factory run.");
  }
  const manifest = readStartupInterface(project);
  const config = configuration(project, manifest, options.budget);
  const skills = resolveSkills(options.definition, project);
  const source = join(hubRoot, "sprowi/tasks", project.name, options.task);
  const target = join(directory, "brief");
  mkdirSync(target, { mode: 0o700 });
  const copied = [];
  const product = manifest?.resources["product.context"];
  for (const name of Object.values(config.inputFiles)) {
    const path = join(source, name);
    const needsProduct = name === config.inputFiles.loop && product;
    const present = existsSync(path);
    if (!present && name !== "task.md" && !needsProduct) continue;
    if ((present && !lstatSync(path).isFile()) || (!present && name === "task.md")) throw new Error("Missing brief file " + path + ".");
    const content = present ? readFileSync(path, "utf8") : "";
    const guidance = needsProduct ? "\n\n## Startup product context\n\n" + product.content.trim() + "\n" : "";
    writePrivate(join(target, name), content + guidance);
    copied.push(name);
  }

  const review = reviewInstructions(project, options.task);
  const policy = manifest?.resources["testing.review-policy"];
  const policyText = policy ? "\n\n## Startup testing policy\n\n" + policy.content.trim() + "\n" : "";
  if (review.content || policyText) {
    writePrivate(join(target, "review.md"), review.content + policyText);
    copied.push("review.md");
  }
  if (reviewsPlan(options.definition)) {
    writePrivate(join(target, "plan-review.md"), readFileSync(join(hubRoot, planInstructions), "utf8") + policyText);
    copied.push("plan-review.md");
  }
  const acceptanceTests = join(target, config.inputFiles.acceptanceTests);
  const scenarios = resolveLine(options.definition, config, project, existsSync(acceptanceTests) ? readFileSync(acceptanceTests, "utf8") : "");
  if (manifest) writePrivate(join(directory, interfaceFile), manifest.yaml);
  const inputNames = copied.sort();
  const heading = /^# (.+)$/m.exec(readFileSync(join(target, "task.md"), "utf8"))?.[1];
  const sources = policy ? interfaceFile + " · " + policy.path : "legacy Sprowi project profile";
  return {
    project: project.name, revision: project.revision, task: options.task, title: heading?.slice(0, 120) ?? options.task,
    provenance: project.name + " · " + project.revision.slice(0, 12) + " · " + sources +
      " · checks: " + Object.keys(config.acceptanceCommands).join(", "),
    settings: featureSettings({
      workflow: options.workflow, project, manifest, config, definition: options.definition, overrides: options.overrides, review, skills,
    }),
    skills: pinSkills(skills, directory),
    ...(manifest ? { interface: describeInterface(manifest, options.definition) } : {}),
    configDigest: digest(JSON.stringify(config)),
    scenarios,
    inputNames,
    briefDigest: briefDigest(target, inputNames),
  };
}

// The pinned inputs of a run, refused when anything moved since the owner saw them.
export function openBrief(brief, directory, budget) {
  const project = checkout(brief.project);
  if (project.revision !== brief.revision) {
    throw new Error("The startup revision changed after this brief was prepared. Prepare a new run for approval.");
  }
  const config = configuration(project, readStartupInterface(project), budget);
  const taskDirectory = join(directory, "brief");
  if (digest(JSON.stringify(config)) !== brief.configDigest || briefDigest(taskDirectory, brief.inputNames) !== brief.briefDigest) {
    throw new Error("The pinned brief or checks changed. Prepare a new run for approval.");
  }
  return { project, config, taskDirectory };
}

// A station that builds, checks and reviews on its own.
export async function buildFeature(brief, directory, { station, skills, overrides, rounds, budget, onStart, onProgress }) {
  const { project, config, taskDirectory } = openBrief(brief, directory, budget);
  const { engine, machine } = tuneStation(config, overrides, station, skills);
  onStart(machine);
  const { runLoop } = await import("./run-local.mjs");
  let reviewedRound;
  const progress = (event) => {
    if (event.station === "review" && event.phase === "finished" && event.outcome === "passed") reviewedRound = event.round;
    onProgress(event);
  };
  const outputDirectory = join(directory, "implementation");
  const result = await runLoop({
    projectName: project.name, taskDirectory, rounds, onProgress: progress, outputDirectory,
    engineName: engine.name, model: engine.model, tuning: stationTuning(station, skills), publish: false,
    configuration: config, expectedRevision: project.revision,
  });
  const passed = result.status === "verified" && reviewedRound === result.rounds && readFileSync(join(outputDirectory, "result.patch")).length > 0;
  const detail = passed ? "Project checks and review passed." : result.reason ??
    (result.review?.pass === true ? "The verified result contains no change." : "A passing review is required for handoff.");
  return { passed, detail, artifacts: [
    { label: "Sprowi result", path: "implementation/result.json" },
    { label: "Usage", path: "implementation/usage.json" },
  ] };
}
