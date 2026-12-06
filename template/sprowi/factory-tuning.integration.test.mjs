import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approved, finding, greeting, ids, lineFixture, readJson, refuse, section, stations, succeed, visitPanel } from "./factory-line-test-fixture.mjs";

// The startup gets its own copy of the shipped playbook, so a test can edit it.
const shipped = (yaml) => yaml;
const workshop = (f) => readFileSync(join(f.factory, "sprowi/runs/_factory/workshops/startup-demo.html"), "utf8");

// Changes the startup's committed playbook, as an owner does between two runs.
function turn(f, from, to) {
  const path = join(f.project, "factory.yaml");
  const yaml = readFileSync(path, "utf8");
  assert.ok(yaml.includes(from), from);
  writeFileSync(path, yaml.replace(from, to));
  f.projectGit("add", ".");
  f.projectGit("commit", "-qm", "turn a knob");
}

const build = "label: Build the change\n";

test("GIVEN effort, step limit and instructions on one station WHEN the line runs THEN only that station's call gets them and its visit shows them", async (t) => {
  const f = lineFixture(t, {
    script: { build: [{ files: greeting() }] },
    playbook: (yaml) => yaml.replace(build, build + "        effort: high\n        maxSteps: 25\n        instructions: |\n          Write the test first.\n          Keep <b>names</b> short.\n"),
  });

  const { run, html } = await approved(f);
  const calls = Object.fromEntries(f.calls().map((call) => [call.mode, call]));
  assert.deepEqual([calls.build.effort, calls.build.maxSteps], ["high", "25"]);
  assert.match(calls.build.prompt, /BEGIN STATION INSTRUCTIONS \(trusted[^\n]+\nWrite the test first\.\nKeep <b>names<\/b> short\.\n--- END/);
  for (const other of [calls.plan, calls.review]) {
    assert.deepEqual([other.effort, other.maxSteps], [null, "40"]);
    assert.doesNotMatch(other.prompt, /STATION INSTRUCTIONS/);
  }
  const visit = run.visits.find(({ station }) => station === "implement");
  assert.equal(visit.machine.effort, "high");
  assert.equal(visit.machine.maxSteps, 25);
  assert.equal(visit.usage.reasoningEffort, "high");

  const panel = visitPanel(html, visit.id);
  assert.match(panel, /25 steps[\s\S]*stations\.<wbr>implement\.<wbr>maxSteps/);
  assert.match(panel, /Keep &lt;b&gt;names&lt;\/b&gt; short/);
  assert.match(visitPanel(html, run.visits.find(({ station }) => station === "verify").id), /checks\.lint, checks\.test[\s\S]*startup-interface/);
});

test("GIVEN a line that ran WHEN the owner turns knobs THEN check and the next run name each change with its old and new value", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }, { files: greeting() }, { files: greeting() }] }, playbook: shipped });
  writeFileSync(join(f.project, "CLAUDE.md"), "Keep it simple.\n");
  symlinkSync("CLAUDE.md", join(f.project, "AGENTS.md"));
  f.projectGit("add", ".");
  f.projectGit("commit", "-qm", "link the repository instructions");
  const first = await approved(f);
  assert.ok(first.run.settings.values.some(({ name, path }) => name === "document.agents" && path === "demo/CLAUDE.md"));
  assert.match(section(first.html, "settings"), /The first run of this line with recorded settings/);
  assert.match((await succeed(f.command("check", "--for", "demo"))).stdout, /Unchanged since the last run/);

  const same = await approved(f);
  assert.equal(same.run.settings.fingerprint, first.run.settings.fingerprint, "The same settings have the same fingerprint.");
  assert.match(section(same.html, "settings"), /Same settings as the previous run/);

  turn(f, build + "        crew: ai\n        engine: claude\n        model: claude-haiku-5-5", build + "        crew: ai\n        engine: claude\n        model: claude-opus-5-5");
  writeFileSync(join(f.project, "docs/testing.md"), "Test what a visitor reads.\n");
  f.projectGit("commit", "-qam", "new policy");
  const check = await succeed(f.command("check", "--for", "demo"));
  assert.match(check.stdout, /implement · Model: claude-haiku-5-5 → claude-opus-5-5 {2}\(workflows\.feature\.stations\.implement\.model\)/);
  assert.match(check.stdout, /Testing policy: [a-f0-9]{12} → [a-f0-9]{12} {2}\(demo\/docs\/testing\.md\)/);

  const third = await approved(f);
  assert.deepEqual(third.run.settings.changes.map(({ station, name }) => [station, name]), [["implement", "model"], [undefined, "document.policy"]]);
  assert.equal(third.run.settings.previous, same.id);
  assert.notEqual(third.run.settings.fingerprint, first.run.settings.fingerprint);
  assert.match(section(third.html, "settings"), /Build the change · Model claude-haiku-5-5 → claude-opus-5-5/);
  assert.ok(third.html.includes(`href="../${same.id}/report.html"`));

  // An option for one run is a setting too.
  await succeed(f.start("--model", "claude-sonnet-5-5"));
  const override = f.read().run.settings;
  assert.ok(override.changes.some(({ station, path, to }) => station === "implement" && path === "--model" && to === "claude-sonnet-5-5"));
});

test("GIVEN runs with two sets of settings WHEN opening the workshop THEN each set shows its results, the number of runs and what they cost per patch", async (t) => {
  const f = lineFixture(t, { playbook: shipped, script: {
    build: [{ files: greeting(ids, "Hello!!!") }, { files: greeting() }, { files: greeting(ids, "Nope") }, { files: greeting(ids, "Nope") }],
    review: [{ findings: [finding] }, {}],
  } });
  await approved(f);
  const failed = await approved(f, refuse, /No progress/);
  assert.equal(stations(failed.run).at(-1), "stop");

  turn(f, "maxRounds: 3\n    budget:\n      claude: { costUsd: 5 }", "maxRounds: 2\n    budget:\n      claude: { costUsd: 5 }");
  f.direct({ build: [{ files: greeting() }] });
  const { run } = await approved(f);

  const text = section(workshop(f), "comparison");
  const [, after, before] = text.split(new RegExp(`(?=${run.settings.fingerprint.slice(0, 12)}|${failed.run.settings.fingerprint.slice(0, 12)})`));
  // One patch in its first round: a plan review, a build and a review at 0.25 each.
  assert.match(after, /last run [\d-]+ 1 1 task 1 of 1 1 of 1 1 median of 1 patch [\d.]+ m?s 0\.75 USD – – Rounds 3 rounds → 2 rounds/);
  // Two runs, one patch in round 2. The failed run's calls count towards its cost: five plus three.
  assert.match(before, /last run [\d-]+ 2 1 task 1 of 2 0 of 2 2 median of 1 patch [\d.]+ m?s 2\.00 USD/);
  assert.match(before, /Run checks and prove scenarios 1 of 2 runs/);
  assert.match(before, /The first recorded settings/);
});

test("GIVEN a journal without settings and a run that was never approved WHEN comparing THEN neither counts as a result", async (t) => {
  const f = lineFixture(t, { playbook: shipped, script: { build: [{ files: greeting() }, { files: greeting() }] } });
  const old = await approved(f);
  const path = join(old.directory, "run.json");
  const journal = readJson(path);
  delete journal.settings;
  writeFileSync(path, JSON.stringify(journal));
  await succeed(f.command("report", old.id));
  assert.match(section(f.read().html, "settings"), /The playbook’s own values/);

  await approved(f);
  await succeed(f.start());
  const text = section(workshop(f), "comparison");
  assert.match(text, /1 run without recorded settings not compared/);
  assert.match(text, /2 1 task, 1 open 1 of 1 1 of 1/);
  assert.match(text, /0\.75 USD/, "The open run's plan review is not part of the result yet.");
});
