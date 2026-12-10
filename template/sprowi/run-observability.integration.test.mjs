import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createRunObserver } from "./run-observability.mjs";

function workspace(t) {
  const directory = mkdtempSync(join(tmpdir(), "sprowi-run-history-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const sprowi = join(directory, "sprowi");
  mkdirSync(sprowi);
  for (const file of ["cli.mjs", "lib.mjs", "experiment.mjs", "run-observability.mjs"]) {
    copyFileSync(new URL(file, import.meta.url), join(sprowi, file));
  }
  const cli = join(sprowi, "cli.mjs");
  return {
    root: join(sprowi, "runs"),
    run(...args) {
      const { stdout, stderr, status } = spawnSync(process.execPath, [cli, "runs", ...args], { encoding: "utf8" });
      assert.equal(status, 0, stdout + stderr);
      return stdout;
    },
  };
}

test("GIVEN a live run WHEN stages hand off artifacts THEN the CLI shows durable progress and final outcomes", (t) => {
  const hub = workspace(t);
  assert.deepEqual(JSON.parse(hub.run("--json")), { schemaVersion: 1, runs: [] });
  const id = "2026-01-03T10-20-30-000Z-improve-cards";
  const directory = join(hub.root, "card-catalogue", id);
  const seen = [];
  const observe = createRunObserver({
    directory, project: "card-catalogue", task: "improve-cards", kind: "run",
    onUpdate(snapshot) {
      assert.deepEqual(JSON.parse(readFileSync(join(directory, "run.json"), "utf8")), snapshot);
      seen.push(snapshot.status);
    },
  });
  observe.start("prepare", { label: "Prepare" });
  observe.metadata({ baseCommit: "a".repeat(40), engine: "codex", model: "example" });
  writeFileSync(join(directory, "task.md"), "A local task.");
  assert.equal(observe.artifact({ id: "task", kind: "input", label: "Task", path: "task.md" }), "task");
  observe.finish("prepare", { status: "passed", outputs: ["task"] });
  observe.start("verify", { label: "Verify", round: 1, inputs: ["task"] });

  const [live] = JSON.parse(hub.run("--project", "card-catalogue", "--run", id, "--json")).runs;
  assert.equal(live.directory, realpathSync(directory));
  assert.equal(live.status, "running");
  assert.equal(live.baseCommit, "a".repeat(40));
  assert.equal(live.model, "example");
  assert.deepEqual(live.stages.map(({ status, inputs, outputs }) => ({ status, inputs, outputs })), [
    { status: "passed", inputs: [], outputs: ["task"] },
    { status: "running", inputs: ["task"], outputs: [] },
  ]);
  assert.equal(live.artifacts[0].path, "task.md");
  assert.equal(live.finishedAt, null);

  observe.close("failed", "The check did not start.");
  const [finished] = JSON.parse(hub.run("--json")).runs;
  assert.equal(finished.status, "failed");
  assert.equal(finished.reason, "The check did not start.");
  assert.equal(finished.stages[1].reason, finished.reason);
  assert.equal(finished.stages[1].finishedAt, finished.finishedAt);
  assert.equal(finished.stages[1].status, "failed");
  assert.equal(seen.at(-1), "failed");
  assert.match(hub.run("--run", id), /card-catalogue\/improve-cards\s+failed/);
});

test("GIVEN older runs and linked paths WHEN reading history THEN results are bounded and use safe artifact references", (t) => {
  const hub = workspace(t);
  const project = "card-catalogue";
  for (let day = 1; day <= 31; day++) {
    const id = `2026-01-${String(day).padStart(2, "0")}T10-20-30-000Z-old`;
    const directory = join(hub.root, project, id);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "result.json"), JSON.stringify({
      project, task: "old", status: "verified", engine: "codex",
      artifacts: { usage: "/outside-the-run" }, log: "Private engine output",
    }));
    writeFileSync(join(directory, "result.patch"), "Legacy patch.");
    if (day === 31) writeFileSync(join(directory, "factory-bericht.html"), "<h1>Archived report</h1>");
  }
  const id = "2026-02-01T10-20-30-000Z-new";
  const directory = join(hub.root, project, id);
  const observe = createRunObserver({ directory, project, kind: "check" });
  const manifest = join(directory, "run.json");
  symlinkSync(manifest, join(directory, "linked.png"));
  writeFileSync(join(directory, "screen.png"), "Local evidence.");
  assert.throws(() => observe.artifact({
    id: "unsafe", kind: "image", label: "Outside", path: "../outside",
  }), /Invalid run artifact location/);
  assert.throws(() => observe.artifact({
    id: "unsafe-link", kind: "pull-request", label: "Unencrypted", url: "http://example.test/",
  }), /Invalid run artifact location/);
  assert.throws(() => observe.artifact({
    id: "linked", kind: "image", label: "Linked", path: "linked.png",
  }), /Invalid run artifact location/);
  observe.artifact({
    id: "screen", kind: "image", label: "Mobile capture", path: "screen.png",
    pairId: "opening", side: "after", viewport: { width: 390, height: 844 }, round: 1,
  });
  observe.artifact({ id: "base", kind: "commit", label: "Base revision", revision: "a".repeat(40) });
  observe.artifact({ id: "review", kind: "pull-request", label: "Review", url: "https://example.test/pull/42" });
  observe.close("checks-pass");
  const record = JSON.parse(readFileSync(manifest, "utf8"));
  record.artifacts.push({ id: "linked", kind: "image", label: "Linked", path: "linked.png" });
  writeFileSync(manifest, JSON.stringify(record));
  symlinkSync(directory, join(hub.root, "linked-project"));

  const history = JSON.parse(hub.run("--project", project, "--json"));
  assert.equal(history.runs.length, 30);
  const [latest, legacy] = history.runs;
  assert.equal(latest.id, id);
  assert.deepEqual(latest.artifacts.map((artifact) => artifact.id), ["screen", "base", "review"]);
  assert.deepEqual(latest.artifacts[0].viewport, { width: 390, height: 844 });
  assert.equal(latest.artifacts[0].round, 1);
  assert.equal(latest.artifacts[1].revision, "a".repeat(40));
  assert.equal(legacy.startedAt, "2026-01-31T10:20:30.000Z");
  assert.equal(legacy.status, "verified");
  assert.deepEqual(legacy.stages, []);
  assert.deepEqual(legacy.artifacts.map((artifact) => artifact.path), ["result.json", "result.patch", "factory-bericht.html"]);
  assert.doesNotMatch(JSON.stringify(history), /Private engine output|outside-the-run/);
  assert.deepEqual(JSON.parse(hub.run("--project", "linked-project", "--json")).runs, []);
});
