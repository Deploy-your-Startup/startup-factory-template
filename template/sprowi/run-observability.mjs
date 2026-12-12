// The host records progress independently of the model's output. Readers can
// open run.json during a run without seeing a partially written update.
import { randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";

const SCHEMA_VERSION = 1;
const MAX_RUNS = 30;
const MANIFEST = "run.json";

function isRelativePath(path) {
  return (
    typeof path === "string" &&
    !/[\\:\0-\x1f\x7f]/.test(path) &&
    path.split("/").every((part) => part && part !== "." && part !== "..")
  );
}

function inspect(path) {
  return lstatSync(path, { throwIfNoEntry: false });
}

function isLocalFile(directory, path) {
  const parts = path.split("/");
  let current = directory;
  for (const part of parts.slice(0, -1)) {
    current = join(current, part);
    if (!inspect(current)?.isDirectory()) return false;
  }
  return inspect(join(current, parts.at(-1)))?.isFile() ?? false;
}

function externalUrl(url) {
  if (typeof url !== "string") return null;
  const parsed = URL.parse(url);
  return parsed?.protocol === "https:" &&
    !parsed.username && !parsed.password ? parsed.href : null;
}

function text(value) {
  return typeof value === "string" ? value : null;
}

function strings(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

function artifactMetadata(artifact) {
  const { id, kind, label, path, url, pairId, side, viewport, revision, sha256, mime, round } = artifact;
  const link = externalUrl(url);
  const metadata = { id, kind, label };
  if (isRelativePath(path)) metadata.path = path;
  if (link) metadata.url = link;
  for (const [key, value] of Object.entries({ pairId, side, revision, sha256, mime })) {
    if (typeof value === "string") metadata[key] = value;
  }
  if (Number.isSafeInteger(round)) metadata.round = round;
  if (Number.isSafeInteger(viewport?.width) && viewport.width > 0 &&
      Number.isSafeInteger(viewport?.height) && viewport.height > 0) {
    metadata.viewport = { width: viewport.width, height: viewport.height };
  }
  return metadata;
}

export function createRunObserver({ directory, project, task, kind, baseCommit, engine, model, onUpdate }) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!inspect(directory)?.isDirectory()) throw new Error("Run directory must be a real directory.");

  const startedAt = new Date().toISOString();
  const record = {
    schemaVersion: SCHEMA_VERSION,
    id: basename(directory),
    project,
    task: task ?? null,
    kind,
    status: "running",
    reason: null,
    baseCommit: baseCommit ?? null,
    engine: engine ?? null,
    model: model ?? null,
    startedAt,
    updatedAt: startedAt,
    finishedAt: null,
    stages: [],
    artifacts: [],
  };
  const destination = join(directory, MANIFEST);

  function write(updatedAt = new Date().toISOString()) {
    record.updatedAt = updatedAt;
    const temporary = `${destination}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600, flag: "wx" });
      renameSync(temporary, destination);
    } finally {
      rmSync(temporary, { force: true });
    }
    onUpdate?.(structuredClone(record));
  }

  write(startedAt);
  return {
    metadata({ baseCommit, engine, model }) {
      if (baseCommit !== undefined) record.baseCommit = baseCommit;
      if (engine !== undefined) record.engine = engine;
      if (model !== undefined) record.model = model;
      write();
    },
    start(id, { label, round = null, inputs = [] }) {
      if (record.stages.some((stage) => stage.id === id)) {
        throw new Error(`Run stage already started: ${id}`);
      }
      const time = new Date().toISOString();
      record.stages.push({
        id, label, round, status: "running", startedAt: time,
        finishedAt: null, inputs: [...inputs], outputs: [], reason: null,
      });
      write(time);
    },
    finish(id, { status, reason = null, outputs = [] }) {
      const stage = record.stages.find((entry) => entry.id === id);
      if (!stage || stage.finishedAt) throw new Error(`Run stage is not active: ${id}`);
      const time = new Date().toISOString();
      Object.assign(stage, { status, reason, outputs: [...outputs], finishedAt: time });
      write(time);
    },
    artifact(artifact) {
      const metadata = artifactMetadata(artifact);
      if ((artifact.path !== undefined && (!metadata.path || !isLocalFile(directory, metadata.path))) ||
          (artifact.url !== undefined && !metadata.url)) {
        throw new Error(`Invalid run artifact location: ${artifact.id}`);
      }
      if (record.artifacts.some((entry) => entry.id === artifact.id)) {
        throw new Error(`Run artifact already recorded: ${artifact.id}`);
      }
      record.artifacts.push(metadata);
      write();
      return artifact.id;
    },
    close(status, reason = null) {
      const time = new Date().toISOString();
      for (const stage of record.stages) {
        if (stage.finishedAt) continue;
        Object.assign(stage, {
          status: "failed",
          reason: reason ?? "The run ended before this stage finished.",
          finishedAt: time,
        });
      }
      Object.assign(record, { status, reason, finishedAt: time });
      write(time);
    },
    snapshot() {
      return structuredClone(record);
    },
  };
}

function readDocument(directory, name) {
  if (!isLocalFile(directory, name)) return null;
  try {
    return JSON.parse(readFileSync(join(directory, name), "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError || error.code === "ENOENT") return null;
    throw error;
  }
}

function readStage(value) {
  return {
    id: value.id,
    label: text(value.label),
    round: Number.isSafeInteger(value.round) ? value.round : null,
    status: text(value.status),
    startedAt: text(value.startedAt),
    finishedAt: text(value.finishedAt),
    inputs: strings(value.inputs),
    outputs: strings(value.outputs),
    reason: text(value.reason),
  };
}

function readArtifact(directory, value) {
  const artifact = artifactMetadata(value);
  if (artifact.path && !isLocalFile(directory, artifact.path)) delete artifact.path;
  return artifact.path || artifact.url || (value.path === undefined && value.url === undefined)
    ? artifact
    : null;
}

function readManifest(directory, project, id, manifest) {
  if (manifest?.schemaVersion !== SCHEMA_VERSION || manifest.project !== project ||
      manifest.id !== id || !Array.isArray(manifest.stages) || !Array.isArray(manifest.artifacts)) {
    return null;
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    project,
    task: text(manifest.task),
    kind: text(manifest.kind),
    status: text(manifest.status),
    reason: text(manifest.reason),
    baseCommit: text(manifest.baseCommit),
    engine: text(manifest.engine),
    model: text(manifest.model),
    startedAt: text(manifest.startedAt),
    updatedAt: text(manifest.updatedAt),
    finishedAt: text(manifest.finishedAt),
    stages: manifest.stages.filter((stage) => text(stage?.id)).map(readStage),
    artifacts: manifest.artifacts
      .filter((artifact) => text(artifact?.id) && text(artifact.kind) && text(artifact.label))
      .map((artifact) => readArtifact(directory, artifact))
      .filter(Boolean),
    directory,
  };
}

function readLegacy(directory, project, id) {
  const result = readDocument(directory, "result.json");
  if (result?.project !== project || !text(result.status)) return null;
  const stamp = /^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z(?:-|$)/.exec(id);
  const startedAt = stamp ? `${stamp[1]}:${stamp[2]}:${stamp[3]}.${stamp[4]}Z` : null;
  const artifacts = [
    { id: "result", kind: "result", label: "Run result", path: "result.json" },
    { id: "patch", kind: "patch", label: "Result patch", path: "result.patch" },
    { id: "usage", kind: "usage", label: "Engine usage", path: "usage.json" },
    { id: "report", kind: "report", label: "Archived run report", path: "factory-bericht.html" },
  ].filter(({ path }) => isLocalFile(directory, path));
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    project,
    task: text(result.task),
    kind: "run",
    status: result.status,
    reason: text(result.reason),
    baseCommit: null,
    engine: text(result.engine),
    model: null,
    startedAt,
    updatedAt: null,
    finishedAt: null,
    stages: [],
    artifacts,
    directory,
  };
}

function directories(path) {
  if (!inspect(path)?.isDirectory()) return [];
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

export function readRuns(root, { project, run } = {}) {
  const runs = [];
  const rootDirectory = resolve(root);
  for (const projectName of directories(rootDirectory)) {
    if (project && projectName !== project) continue;
    const projectDirectory = join(rootDirectory, projectName);
    for (const id of directories(projectDirectory)) {
      if (run && id !== run) continue;
      const directory = join(projectDirectory, id);
      const manifest = readDocument(directory, MANIFEST);
      const entry = readManifest(directory, projectName, id, manifest) ??
        readLegacy(directory, projectName, id);
      if (entry) runs.push(entry);
    }
  }
  runs.sort((left, right) =>
    (right.startedAt ?? "").localeCompare(left.startedAt ?? "") ||
    right.id.localeCompare(left.id) ||
    left.project.localeCompare(right.project),
  );
  return { schemaVersion: SCHEMA_VERSION, runs: runs.slice(0, MAX_RUNS) };
}
