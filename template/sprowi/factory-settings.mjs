// Every setting that shapes a run: its value, the place that sets it and one
// fingerprint over all of them. Runs with the same fingerprint are comparable.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { budgetLimits, isModelStation, stepEngines } from "./factory-definition.mjs";
import { hubRoot, resolveEngine } from "./lib.mjs";

const hubConfig = "sprowi/config.default.json";
const promptFile = "sprowi/run-agent.mjs";
const loopStations = ["sprowi.feature", "sprowi.discovery"];
const sha256 = (content) => createHash("sha256").update(content).digest("hex");
const settingId = ({ station, name }) => (station ? "stations." + station + "." : "") + name;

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

// What a station adds to the engine it runs on. Settings it leaves out keep the hub's value.
// skills: the pinned copies of the skills the station names.
export function stationTuning({ effort, maxSteps, instructions } = {}, skills = []) {
  return {
    ...(effort === undefined ? {} : { reasoningEffort: effort }),
    ...(maxSteps === undefined ? {} : { maxSteps }),
    ...(instructions === undefined ? {} : { instructions }),
    ...(skills.length ? { skills } : {}),
  };
}

// The engine a model station calls, and what its visit records about it.
export function tuneStation(config, overrides, station, skills) {
  const { engine: name, model, source } = chooseModel(overrides, station);
  const engine = { ...resolveEngine(config, name), ...(model ? { model } : {}), ...stationTuning(station, skills) };
  if (engine.name === "claude" && engine.reasoningEffort === "none") {
    throw new Error((station.label ?? "Model station") + ": claude has no effort none. Use low, medium, high, xhigh or max.");
  }
  return {
    engine,
    machine: {
      engine: engine.name, model: engine.model, effort: engine.reasoningEffort ?? null,
      maxSteps: stepEngines.includes(engine.name) ? engine.maxSteps ?? config.limits.maxSteps : null,
      ...(station.skills ? { skills: station.skills } : {}), source,
    },
  };
}

// config: the resolved Sprowi configuration. Without it only the playbook's own
// values are known. profile: the project's part of it. commandsPath: the file
// that defines the checks, enginePath the one with the default engine when it is
// not the Sprowi configuration. documents: texts the models read, as { name, label,
// path, content }. skills: the resolved skills of all stations.
export function describeSettings({ workflow, definition, config, profile, overrides = {}, enginePath, commandsPath = hubConfig, documents = [], skills = [] }) {
  const base = "workflows." + workflow;
  const stations = Object.entries(definition?.stations ?? {});
  const values = [];
  const add = (name, label, value, path, { station, content } = {}) => values.push({
    ...(station ? { station } : {}), name, label, value, path, ...(content === undefined ? {} : { digest: sha256(content) }),
  });
  const hub = (pick) => (profile && pick(profile.values) !== undefined ? profile.path : hubConfig);

  add("line", "Stations", stations.map(([id]) => id), base + ".stations", {
    content: JSON.stringify(stations.map(([id, { uses, on = {} }]) =>
      [id, uses, Object.entries(on).map(([outcome, { to }]) => [outcome, to]).sort()]).sort()),
  });
  add("maxRounds", "Rounds", definition?.maxRounds ?? null, base + ".maxRounds");

  const engines = new Set();
  for (const [id, station] of stations) {
    const at = base + ".stations." + id + ".";
    const own = (name, label, value, path, content) => add(name, label, value, path, { station: id, content });
    if (isModelStation(station.uses)) {
      const chosen = chooseModel(overrides, station);
      const machine = config ? tuneStation(config, overrides, station).machine : chosen;
      const { engine } = machine;
      if (engine) engines.add(engine);
      own("engine", "Engine", engine ?? null, overrides.engine ? "--engine" : station.engine ? at + "engine" : enginePath ?? hub((values) => values.engine));
      own("model", "Model", machine.model ?? null,
        overrides.model ? "--model" : chosen.model ? at + "model" : hub((values) => values.engines?.[engine]?.model));
      if (config || station.effort) {
        own("effort", "Reasoning effort", station.effort ?? machine.effort, station.effort ? at + "effort" : hub((values) => values.engines?.[engine]?.reasoningEffort));
      }
      if (config || station.maxSteps) {
        own("maxSteps", "Steps per call", config ? machine.maxSteps : station.maxSteps, station.maxSteps ? at + "maxSteps" : hub((values) => values.limits?.maxSteps));
      }
      if (station.instructions) own("instructions", "Station instructions", preview(station.instructions), at + "instructions", station.instructions);
    }
    if (station.skills) {
      own("skills", "Skills", station.skills, at + "skills", JSON.stringify(station.skills.map((name) => [name, skills.find((skill) => skill.name === name)?.digest])));
    }
    if (station.uses === "sprowi.verify" || loopStations.includes(station.uses)) {
      const checks = station.checks ?? (config ? Object.keys(config.acceptanceCommands) : null);
      if (checks) {
        own("checks", "Checks", checks, station.checks ? at + "checks" : commandsPath,
          JSON.stringify(checks.map((check) => [check, config?.acceptanceCommands[check], config?.testReports?.[check]])));
      }
    }
  }

  for (const engine of engines) {
    const own = definition.budget?.[engine] ?? {};
    for (const [key, limit] of [...Object.entries(budgetLimits), ["outputTokens", "maxOutputTokensPerRequest"]]) {
      const value = config ? config.engines[engine].limits?.[limit] : own[key];
      if (value === undefined) continue;
      add("budget." + engine + "." + key, limitLabels[key] + " · " + engine, value,
        own[key] === undefined ? hub((values) => values.engines?.[engine]?.limits?.[limit]) : base + ".budget." + engine + "." + key);
    }
  }
  if (!config) return values;

  const setup = Object.entries(config.setupCommands ?? {});
  if (setup.length) add("setup", "Setup", setup.map(([name]) => name), commandsPath, { content: JSON.stringify(setup) });
  for (const [name, label] of [["maxPatchBytes", "Patch size"], ["maxChangedFiles", "Changed files"]]) {
    add(name, label, config.limits[name], hub((values) => values.limits?.[name]));
  }
  for (const [name, label] of [["allowedPaths", "Allowed paths"], ["protectedPaths", "Protected paths"]]) {
    add(name, label, config[name], hub((values) => values[name]));
  }
  const prompts = { name: "prompts", label: "Factory prompts", path: promptFile, content: readFileSync(join(hubRoot, promptFile)) };
  for (const { name, label, path, content } of [...documents, prompts]) {
    const digest = sha256(content);
    values.push({ name: "document." + name, label, value: digest.slice(0, 12), path, digest });
  }
  return values;
}

// The Factory may have been updated between a brief and its approval or resume.
export function withCurrentPrompts(values) {
  const digest = sha256(readFileSync(join(hubRoot, promptFile)));
  return values.map((setting) => (setting.name === "document.prompts" ? { ...setting, value: digest.slice(0, 12), digest } : setting));
}

// Where a value is set does not matter, only the value itself.
export function fingerprint(values) {
  return sha256(JSON.stringify(values.map((setting) => [settingId(setting), setting.digest ?? setting.value])
    .sort(([a], [b]) => (a < b ? -1 : 1))));
}

export function changedSettings(before, after) {
  const earlier = new Map(before.map((setting) => [settingId(setting), setting]));
  const later = new Map(after.map((setting) => [settingId(setting), setting]));
  const content = (setting) => JSON.stringify(setting && (setting.digest ?? setting.value));
  return [...new Set([...later.keys(), ...earlier.keys()])].flatMap((id) => {
    const [from, to] = [earlier.get(id), later.get(id)];
    if (content(from) === content(to)) return [];
    const { station, name, label, path } = to ?? from;
    return [{ ...(station ? { station } : {}), name, label, path, ...(from ? { from: from.value } : {}), ...(to ? { to: to.value } : {}) }];
  });
}

// --- words ------------------------------------------------------------------

const limitLabels = { costUsd: "Cost limit", tokens: "Token guard", credits: "AI credits", outputTokens: "Output per request" };
const number = new Intl.NumberFormat("en");
const units = {
  maxRounds: ["round", "rounds"], maxSteps: ["step", "steps"], maxPatchBytes: ["byte", "bytes"], maxChangedFiles: ["file", "files"],
  costUsd: ["USD", "USD"], tokens: ["token", "tokens"], credits: ["credit", "credits"], outputTokens: ["token", "tokens"],
};

function preview(text) {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length > 80 ? line.slice(0, 79) + "…" : line;
}

export function settingText({ name, value }) {
  if (value === null || value === undefined) {
    return name === "maxSteps" ? "not limited by this engine" : name === "effort" ? "engine default" : "hub default";
  }
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value !== "number") return String(value);
  const unit = units[name.split(".").at(-1)];
  return number.format(value) + (unit ? " " + unit[value === 1 ? 0 : 1] : "");
}

export function changeText({ name, from, to }) {
  if (from === undefined) return "new: " + settingText({ name, value: to });
  if (to === undefined) return "removed, was " + settingText({ name, value: from });
  if (Array.isArray(from) && Array.isArray(to)) {
    const moved = [...to.filter((item) => !from.includes(item)).map((item) => "+" + item),
      ...from.filter((item) => !to.includes(item)).map((item) => "−" + item)];
    return moved.join(", ") || ({ line: "other routes", skills: "text changed" }[name] ?? "other commands or order");
  }
  const [before, after] = [from, to].map((value) => settingText({ name, value }));
  return before === after ? "text changed" : before + " → " + after;
}
