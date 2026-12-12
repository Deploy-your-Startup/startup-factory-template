import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { validateEvidenceConfig } from "./lib.mjs";
import { collectEvidenceCapture, prepareEvidenceCapture } from "./run-evidence.mjs";
import { writeRunReport } from "./run-report.mjs";

const scenario = { id: "opening", label: "Opening view", path: "test-results/opening.png", viewport: { width: 2, height: 1 } };
const evidence = { command: ["node", "capture.mjs"], scenarios: [scenario] };
const baseCommit = "a".repeat(40);
const candidateTree = "b".repeat(40);

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "sprowi-evidence-test-"));
  const workspace = join(directory, "workspace");
  const output = join(directory, "run");
  mkdirSync(join(workspace, "test-results"), { recursive: true });
  mkdirSync(output);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { workspace, directory: output, evidence };
}

function pngChunk(type, bytes = Buffer.alloc(0)) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(bytes.length);
  header.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), bytes])));
  return Buffer.concat([header, bytes, crc]);
}

function screenshot({ width = 2, comment = false, filter = 0 } = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 2;
  const pixels = Buffer.alloc(1 + 3 * width);
  pixels[0] = filter;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    ...(comment ? [pngChunk("tEXt", Buffer.from("Comment\0ignored metadata"))] : []),
    pngChunk("IDAT", deflateSync(pixels)),
    pngChunk("IEND"),
  ]);
}

test("collects fresh screenshots of the exact viewport without carrying PNG metadata", (t) => {
  const capture = fixture(t);
  const source = join(capture.workspace, scenario.path);
  writeFileSync(source, screenshot());
  prepareEvidenceCapture(capture.workspace, evidence);
  assert.equal(existsSync(source), false);

  writeFileSync(source, screenshot({ comment: true }));
  const before = collectEvidenceCapture({ ...capture, side: "before", revision: baseCommit });
  const after = collectEvidenceCapture({ ...capture, side: "after", revision: candidateTree, round: 2 });
  assert.deepEqual(before.missing, []);
  assert.deepEqual(after.missing, []);
  assert.equal(before.artifacts[0].revision, baseCommit);
  assert.equal(after.artifacts[0].revision, candidateTree);
  assert.equal(after.artifacts[0].round, 2);
  for (const artifact of [...before.artifacts, ...after.artifacts]) {
    const saved = readFileSync(join(capture.directory, artifact.path));
    assert.deepEqual(saved, screenshot());
    assert.deepEqual(artifact.viewport, scenario.viewport);
    assert.equal(artifact.pairId, scenario.id);
    assert.equal(artifact.sha256, createHash("sha256").update(saved).digest("hex"));
  }
});

test("rejects unsafe output paths, symlinked directories, invalid PNGs and wrong dimensions", (t) => {
  const capture = fixture(t);
  const source = join(capture.workspace, scenario.path);
  for (const path of ["../escape.png", "/escape.png", "output/./unused.png", ".git/logs.png", "output\\wrong.png"]) {
    assert.match(validateEvidenceConfig({ ...evidence, scenarios: [{ ...scenario, path }] }).join(" "), /relative PNG/);
  }
  assert.match(validateEvidenceConfig({ ...evidence, scenarios: [scenario, scenario] }).join(" "), /unique/);

  const linked = { ...capture, evidence: { ...evidence, scenarios: [{ ...scenario, path: "link/opening.png" }] } };
  symlinkSync(join(capture.workspace, "test-results"), join(capture.workspace, "link"));
  assert.throws(() => prepareEvidenceCapture(capture.workspace, linked.evidence), /symbolic link/);
  const collect = (options = capture) => collectEvidenceCapture({ ...options, side: "before", revision: baseCommit });
  assert.match(collect(linked).missing[0].reason, /symbolic link/);
  assert.match(collect().missing[0].reason, /did not produce/);
  writeFileSync(source, screenshot({ width: 3 }));
  assert.match(collect().missing[0].reason, /does not match/);
  writeFileSync(source, screenshot({ filter: 5 }));
  assert.match(collect().missing[0].reason, /invalid PNG pixel data/);
  writeFileSync(source, Buffer.from("not an image"));
  assert.match(collect().missing[0].reason, /not a PNG/);
  writeFileSync(source, Buffer.alloc(4 * 1024 * 1024 + 1));
  assert.match(collect().missing[0].reason, /4 MiB/);
  assert.equal(existsSync(join(capture.directory, "evidence", "evidence-opening-before.png")), false);
});

test("the capture argv runs with the same closed environment as verification", (t) => {
  const capture = fixture(t);
  const stale = join(capture.workspace, scenario.path);
  writeFileSync(stale, screenshot());
  const config = join(capture.directory, "config.json");
  writeFileSync(config, JSON.stringify({ evidence: {
    ...evidence, command: [process.execPath, "-e",
      "console.log(process.env.CI, process.env.TEST_SECRET_INPUT, require('node:fs').existsSync('test-results/opening.png'))"],
  } }));
  const output = execFileSync(process.execPath, [fileURLToPath(new URL("./run-commands.mjs", import.meta.url)),
    "--config", config, "--group", "evidence"], {
    cwd: capture.workspace, env: { ...process.env, TEST_SECRET_INPUT: "fixture-token" }, encoding: "utf8",
  });
  assert.match(output, /true undefined false/);
  assert.doesNotMatch(output, /fixture-token/);
  assert.equal(existsSync(stale), false);
});

test("the offline report links stages and safe artifacts and embeds only matching screenshots", (t) => {
  const capture = fixture(t);
  const photo = { id: "before", kind: "screenshot", mime: "image/png", pairId: "opening", side: "before",
    label: "Opening <script>", path: "evidence/before.png", viewport: scenario.viewport, revision: baseCommit };
  const after = { ...photo, id: "after", side: "after", path: "evidence/after.png", revision: candidateTree, round: 2 };
  const snapshot = {
    id: "run-1", project: "example-app", task: "Render <img src=x>", status: "verified",
    stages: [{ id: "stage-1", label: "Verify", round: 2, status: "passed", inputs: ["task"], outputs: ["pr"], reason: "& safe" }],
    artifacts: [
      { id: "task", kind: "task", label: "Task", path: "task.md" },
      { id: "pr", kind: "pr", label: "Draft PR", url: "https://github.com/example/app/pull/42" },
      { id: "bad", kind: "link", label: "Unsafe link", path: "../private", url: "javascript:alert(1)" },
      photo, after, { ...after, id: "different-width", path: "evidence/other.png", viewport: { width: 3, height: 1 } },
    ],
  };
  const report = writeRunReport(capture.directory, snapshot);
  const markup = readFileSync(report, "utf8");
  assert.match(markup, /href="#stage-stage-1"/);
  assert.match(markup, /Rein[\s\S]*href="\.\/task.md"/);
  assert.match(markup, /Raus[\s\S]*href="https:\/\/github.com\/example\/app\/pull\/42"/);
  assert.match(markup, /id="pair-opening"/);
  assert.match(markup, /Render &lt;img src=x&gt;/);
  assert.match(markup, /href="\.\/evidence\/before\.png"><img src="\.\/evidence\/before\.png"/);
  assert.match(markup, /href="\.\/evidence\/after\.png"><img src="\.\/evidence\/after\.png"/);
  assert.equal([...markup.matchAll(/<img /g)].length, 2);
  assert.doesNotMatch(markup, /href="(?:\.\.\/|javascript:)|evidence\/other.png|<script>/);
  assert.equal(readFileSync(writeRunReport(capture.directory, snapshot), "utf8"), markup);

  snapshot.artifacts = [photo];
  const partial = readFileSync(writeRunReport(capture.directory, snapshot), "utf8");
  assert.match(partial, /No matching before and after screenshots/);
  assert.doesNotMatch(partial, /<img /);
});
