import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { ENGINES } from "./lib.mjs";

const identifier = /^[a-z][a-z0-9-]{0,47}$/;
const crews = ["human", "pair", "ai", "machine"];

const handlers = {
  "discovery.research": { receives: "start", outcomes: { ready: "research", failed: "failure" } },
  "sprowi.discovery": { receives: "research", outcomes: { ready: "ideas", failed: "failure" }, model: true },
  "factory.await-selection": { receives: "ideas", outcomes: {} },
  "feature.prepare": { receives: "start", outcomes: { ready: "brief", failed: "failure" } },
  "factory.approval": { receives: "brief", outcomes: { approved: "brief" } },
  "sprowi.feature": { receives: "brief", outcomes: { passed: "patch", failed: "failure" }, model: true },
  "factory.handoff": { receives: "patch", outcomes: {} },
  "factory.stop": { receives: "failure", outcomes: {} },
};

function yq(input, expression, source) {
  const result = spawnSync("yq", ["--output-format=json", "--indent=0", expression, "-"], {
    input, encoding: "utf8", timeout: 10000, maxBuffer: 512_000,
  });
  if (result.error || result.status !== 0) {
    throw new Error(source + ": could not read YAML with yq v4: " + (result.error?.message ?? result.stderr.trim()));
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(source + ": expected exactly one YAML document.");
  }
}

export function parseFactoryYaml(input, source) {
  if (Buffer.byteLength(input) > 128_000) throw new Error(source + ": YAML exceeds 128 KB.");
  const duplicates = yq(input, '[.. | select(tag == "!!map") | to_entries | group_by(.key) | .[] | select(length > 1) | .[0].key]', source);
  if (!Array.isArray(duplicates) || duplicates.length) {
    throw new Error(source + ": duplicate YAML keys: " + duplicates.join(", "));
  }
  return yq(input, ".", source);
}

function requireShape(value, allowed, location) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(location + ": expected a mapping.");
  }
  if (allowed) {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) throw new Error(location + ": unknown field " + key + ".");
    }
  }
}

function label(value, location) {
  if (typeof value !== "string" || !value.trim() || value.length > 120 || /[\r\n]/.test(value)) {
    throw new Error(location + ": expected a label of 1–120 characters.");
  }
}

// factory.yaml budgets map onto the engine limits of the Sprowi configuration.
export const budgetLimits = { costUsd: "maxCostUsd", tokens: "maxTotalTokens", credits: "maxAiCredits" };
const budgetCeilings = { costUsd: 1000, tokens: 100_000_000, credits: 100_000 };

function limitsFor(budget, engine) {
  return Object.fromEntries(Object.entries(budget?.[engine] ?? {}).map(([key, value]) => [budgetLimits[key], value]));
}

// A whole Sprowi configuration with the workflow's budget laid over every engine it names.
export function configWithBudget(config, budget) {
  if (!budget) return config;
  const engines = { ...config.engines };
  for (const name of Object.keys(budget)) {
    if (engines[name]) engines[name] = { ...engines[name], limits: { ...engines[name].limits, ...limitsFor(budget, name) } };
  }
  return { ...config, engines };
}

function validateBudget(budget, location) {
  requireShape(budget, ENGINES, location);
  for (const [engine, limits] of Object.entries(budget)) {
    requireShape(limits, Object.keys(budgetLimits), location + "." + engine);
    for (const [key, value] of Object.entries(limits)) {
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > budgetCeilings[key]) {
        throw new Error(location + "." + engine + "." + key + ": expected a number above 0 and at most " + budgetCeilings[key] + ".");
      }
    }
  }
}

function validateModelSettings(station, location) {
  if (station.engine === undefined && station.model === undefined) return;
  if (!handlers[station.uses].model) throw new Error(location + ": only model stations take engine or model.");
  if (station.engine !== undefined && !ENGINES.includes(station.engine)) {
    throw new Error(location + ".engine: use one of " + ENGINES.join(", ") + ".");
  }
  if (station.model !== undefined && (typeof station.model !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(station.model))) {
    throw new Error(location + ".model: expected a model name of 1–120 characters.");
  }
}

function validateWorkflow(workflow, path) {
  requireShape(workflow, ["entry", "maxRounds", "budget", "stations"], path);
  const { entry, maxRounds, stations } = workflow;
  if (workflow.budget !== undefined) validateBudget(workflow.budget, path + ".budget");
  if (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > 5) {
    throw new Error(path + ".maxRounds: expected an integer from 1 to 5.");
  }
  requireShape(stations, null, path + ".stations");
  if (Object.keys(stations).length > 16) throw new Error(path + ": use at most 16 stations.");
  if (!identifier.test(entry) || !Object.hasOwn(stations, entry)) throw new Error(path + ".entry: station not found.");

  for (const [id, station] of Object.entries(stations)) {
    const location = path + ".stations." + id;
    if (!identifier.test(id)) throw new Error(location + ": invalid station ID.");
    requireShape(station, ["uses", "label", "crew", "engine", "model", "on"], location);
    if (!Object.hasOwn(handlers, station.uses)) throw new Error(location + ": unknown handler " + station.uses + ".");
    validateModelSettings(station, location);
    label(station.label, location + ".label");
    if (station.crew !== undefined && !crews.includes(station.crew)) throw new Error(location + ": invalid crew.");
    const { outcomes } = handlers[station.uses];
    const transitions = station.on ?? {};
    requireShape(transitions, Object.keys(outcomes), location + ".on");
    for (const [outcome, artifact] of Object.entries(outcomes)) {
      const transition = transitions[outcome];
      const edgeLocation = location + ".on." + outcome;
      requireShape(transition, ["to", "artifact"], edgeLocation);
      if (typeof transition.to !== "string" || !Object.hasOwn(stations, transition.to)) {
        throw new Error(edgeLocation + ": unknown target " + transition.to + ".");
      }
      const target = handlers[stations[transition.to]?.uses];
      if (!target || target.receives !== artifact) {
        throw new Error(edgeLocation + ": " + transition.to + " cannot receive " + artifact + ".");
      }
      label(transition.artifact, edgeLocation + ".artifact");
    }
  }
  if (handlers[stations[entry].uses].receives !== "start") throw new Error(path + ".entry: handler needs an input.");

  const reachable = new Set();
  function visit(id, ancestors = []) {
    if (ancestors.includes(id)) throw new Error(path + ": cycle at " + id + ".");
    if (reachable.has(id)) return;
    reachable.add(id);
    for (const { to } of Object.values(stations[id].on ?? {})) visit(to, [...ancestors, id]);
  }
  visit(entry);
  for (const id of Object.keys(stations)) {
    if (!reachable.has(id)) throw new Error(path + ": unreachable station " + id + ".");
  }
}

export function loadFactory(file) {
  return loadFactoryYaml(readFileSync(file, "utf8"), file);
}

export function loadFactoryYaml(contents, source) {
  const factory = parseFactoryYaml(contents, source);
  requireShape(factory, ["version", "name", "workflows"], "factory.yaml");
  if (factory.version !== 1) throw new Error("factory.yaml: expected version 1.");
  label(factory.name, "factory.yaml.name");
  requireShape(factory.workflows, null, "factory.yaml.workflows");
  const workflows = Object.entries(factory.workflows);
  if (!workflows.length) throw new Error("factory.yaml: define at least one workflow.");
  for (const [id, workflow] of workflows) {
    if (!identifier.test(id)) throw new Error("factory.yaml: invalid workflow ID " + id + ".");
    validateWorkflow(workflow, "workflows." + id);
  }
  return factory;
}
