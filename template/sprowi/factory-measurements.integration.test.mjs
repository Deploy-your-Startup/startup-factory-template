import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approved, finding, greeting, ids, lineFixture, measurements, readJson, succeed, visitPanel } from "./factory-line-test-fixture.mjs";

const kinds = (files = []) => files.map(({ kind, from }) => `${kind}@${from}`);

test("GIVEN a line with three rounds WHEN it ends THEN every input names the visit and the exact file it came from", async (t) => {
  const f = lineFixture(t, { script: {
    build: [{ files: greeting(ids, "Nope") }, { files: greeting(ids, "Hello!!!") }, { files: greeting(ids, "Hello") }],
    review: [{ findings: [finding] }, {}],
  } });

  const { run, html, directory } = await approved(f);
  for (const visit of run.visits) {
    for (const file of [...visit.inputs ?? [], ...visit.outputs ?? []]) {
      assert.equal(createHash("sha256").update(readFileSync(join(directory, file.path))).digest("hex"), file.sha256, file.path);
    }
    for (const input of visit.inputs ?? []) {
      assert.ok(input.from < visit.id);
      assert.ok(run.visits[input.from - 1].outputs.some(({ path, sha256 }) => path === input.path && sha256 === input.sha256));
    }
  }
  const visit = (id) => run.visits[id - 1];
  assert.deepEqual(kinds(visit(6).inputs), ["evidence@5"], "The first rework gets the failed check.");
  assert.deepEqual(kinds(visit(7).inputs).slice(-3), ["candidate@4", "feedback@6", "skill@1"]);
  assert.deepEqual(kinds(visit(10).inputs), ["review@9"], "The second rework gets the findings.");
  assert.deepEqual(kinds(visit(11).outputs), ["candidate@11", "changes@11"]);
  assert.deepEqual(kinds(visit(14).inputs), ["candidate@11", "evidence@12", "review@13"], "Only proof of the final patch is handed off.");

  const builds = f.calls().filter(({ mode }) => mode === "build");
  const content = (id, kind) => readFileSync(join(directory, visit(id).outputs.find((file) => file.kind === kind).path), "utf8");
  assert.ok(builds[2].prompt.includes(content(10, "feedback").trim()), "The file holds what the builder read.");
  assert.equal(visit(11).inputs.some(({ path }) => path === "brief/review.md"), false, "The builder never reads the review instructions.");
  assert.match(content(11, "changes"), /^-Hello!!!$[\s\S]*^\+Hello$/m);
  assert.doesNotMatch(content(11, "changes"), /Nothing yet/);

  const panel = visitPanel(html, 11);
  assert.match(panel, /href="#visit-10" data-visit-link>from Rework · round 2/);
  assert.match(panel, /href="#visit-12" data-visit-link>to [^<]+ · round 3/);
  assert.ok(panel.includes(visit(11).outputs[0].sha256.slice(0, 12)));
  assert.match(panel, /<span class="d-del">-Hello!!!<\/span>/);
  assert.match(html, /<h3>Round 3<\/h3>/);
});

test("GIVEN an engine that reports no cost WHEN the line runs THEN the report calls the cost unknown instead of free", async (t) => {
  const f = lineFixture(t, { script: { plan: [{ cost: 0.5 }], build: [{ files: greeting() }] } });
  const { directory, id } = await approved(f);
  // A subscription engine leaves tokens without a price in the same journal.
  const path = join(directory, "run.json");
  const run = readJson(path);
  Object.assign(run.visits[3].usage, { engine: "codex", costUsd: 0 });
  writeFileSync(path, JSON.stringify(run));

  await succeed(f.command("report", id));
  const text = measurements(f.read().html);
  assert.match(text, /Cost at least 0\.75 USD/);
  assert.match(text, /1 model call reported no cost\./);
  assert.match(text, /Build the change 1 [\d.]+ m?s 60 unknown/);
});

test("GIVEN a run recorded before handoffs and measurements WHEN rendering its report THEN its visits and files still show", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }] } });
  const { directory, id } = await approved(f);
  const path = join(directory, "run.json");
  const run = readJson(path);
  for (const visit of run.visits) {
    for (const key of ["inputs", "outputs", "call", "maxRounds"]) delete visit[key];
  }
  writeFileSync(path, JSON.stringify(run));

  await succeed(f.command("report", id));
  const { html } = f.read();
  assert.match(html, /href="implementation\/04-implement\/prompt\.md"/);
  assert.match(html, /3 model calls · 180 tokens · 0\.75 USD/);
  assert.match(visitPanel(html, 4), /3 rounds/);
});
