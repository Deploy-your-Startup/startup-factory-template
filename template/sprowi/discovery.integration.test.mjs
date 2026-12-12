import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fixture } from "./discovery-test-fixture.mjs";

test("GIVEN a completed day WHEN asking for ideas for one startup THEN a fresh focused batch is filed into ideas/ beside the daily one", async () => {
  const f = fixture();
  try {
    const daily = await f.run(["run", "--date", "2026-01-01", "--research-file", f.research]);
    assert.equal(daily.status, 0, daily.stdout + daily.stderr);
    // The fake model repeats its titles; distinct titles stand in for new ideas.
    writeFileSync(join(f.root, "title-prefix"), "Board club problem");
    const result = await f.ideas(["--for", "board-club", "--date", "2026-01-01", "--research-file", f.research]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const batch = JSON.parse(readFileSync(join(f.factory, "sprowi/discovery/state/history/2026-01-01-2/batch.json"), "utf8"));
    assert.equal(batch.focus, "board-club");
    assert.deepEqual(batch.ideas.map((idea) => idea.filedAs), ["004-customer-1.md", "005-customer-2.md", "006-customer-3.md"]);
    assert.match(f.git("log", "-1", "--format=%s"), /Add startup discovery ideas 2026-01-01-2/);
    assert.equal(f.git("status", "--porcelain"), "");
    const prompts = readFileSync(join(f.root, "prompts.log"), "utf8");
    assert.match(prompts, /Focus: ideas for the existing startup board-club/);
    assert.match(prompts, /names a focus startup/);
    const unknown = await f.ideas(["--for", "no-such-startup", "--research-file", f.research]);
    assert.equal(unknown.status, 1);
    const feedback = await f.run(["feedback", "2026-01-01-2", "005-customer-2.md", "interesting", "--reason", "Club members asked for it"]);
    assert.equal(feedback.status, 0, feedback.stderr);
  } finally { f.close(); }
});

test("GIVEN proposals with no Web experiment WHEN discovery reviews and archives them THEN the host refuses a paper-only batch despite a passing model review", async () => {
  const f = fixture();
  try {
    writeFileSync(join(f.root, "paper-only"), "omit the web experiment");
    const result = await f.run(["run", "--date", "2026-01-01", "--research-file", f.research]);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /missing or thin Web experiment/);
    assert.equal(existsSync(join(f.factory, "sprowi/discovery/state/history/2026-01-01/batch.json")), false);
    assert.equal(existsSync(join(f.factory, "ideas")), false);
    const attempts = join(f.factory, "sprowi/discovery/state/attempts");
    assert.equal(JSON.parse(readFileSync(join(attempts, readdirSync(attempts)[0], "attempt.json"), "utf8")).status, "failed");
  } finally { f.close(); }
});

for (const engine of ["claude", "codex"]) {
  test(`GIVEN ${engine} and current sbx create flags WHEN the real discovery CLI runs twice THEN one checked ranked batch is archived and filed into ideas/ once`, async () => {
    const f = fixture(engine);
    try {
      const first = await f.run(["run", "--date", "2026-01-01", "--research-file", f.research]);
      assert.equal(first.status, 0, first.stdout + first.stderr);
      const archive = join(f.factory, "sprowi/discovery/state/history/2026-01-01");
      const batch = JSON.parse(readFileSync(join(archive, "batch.json"), "utf8"));
      assert.equal(batch.engine, engine); assert.equal(batch.status, "complete");
      assert.deepEqual(batch.ideas.map((idea) => idea.rank), [1, 2, 3]);
      for (const name of ["research.json", "result.patch", "result.json", "usage.json", "summary.md"]) assert.ok(existsSync(join(archive, name)));
      assert.equal(readdirSync(join(archive, "ideas")).length, 3);
      assert.deepEqual(readdirSync(join(f.factory, "ideas")).sort(), ["001-customer-1.md", "002-customer-2.md", "003-customer-3.md"]);
      assert.doesNotMatch(readFileSync(join(f.factory, "ideas/001-customer-1.md"), "utf8"), /## Rank/);
      assert.match(readFileSync(join(f.factory, "ideas/001-customer-1.md"), "utf8"), /## Personas\n\n- \*\*User:\*\*/);
      assert.equal(f.git("status", "--porcelain"), "", "Filed ideas are committed; inputs and results stay private and gitignored.");
      assert.match(f.git("log", "-1", "--format=%s"), /Add startup discovery ideas 2026-01-01/);
      const calls = readFileSync(join(f.root, "prompts.log"), "utf8");
      assert.match(calls, /- \*\*Verdict:\*\* test \| sharpen/);
      assert.match(calls, /NEW markets are allowed/); assert.match(calls, /Provided research is supplied evidence/);
      assert.match(calls, /## Web experiment/);
      assert.match(calls, /build, instrument and ship/);
      assert.match(calls, /Reject a paper\/PDF checklist/);
      assert.match(calls, /eligible audience and time anchor/);
      assert.match(calls, /"project": "board-club"/); assert.match(calls, /Friends draw one board game a month/);
      const again = await f.run(["run", "--date", "2026-01-01", "--research-file", f.research]);
      assert.equal(again.status, 0); assert.match(again.stdout, /Already complete/);
      assert.equal(readFileSync(join(f.root, "prompts.log"), "utf8"), calls);
      assert.equal(readdirSync(join(f.factory, "ideas")).length, 3, "A repeated date files nothing twice.");
      const decision = await f.run(["feedback", "2026-01-01", batch.ideas[0].file, "rejected", "--reason", "Cannot reach these customers"]);
      assert.equal(decision.status, 0, decision.stderr);
      const invalid = await f.run(["feedback", "2026-01-01", "../escape", "test", "--reason", "bad"]);
      assert.equal(invalid.status, 1); assert.match(invalid.stderr, /Unknown idea/);
      const next = await f.run(["run", "--date", "2026-01-02", "--research-file", f.research]);
      assert.equal(next.status, 1); assert.match(next.stderr, /same idea already exists/);
      const prompts = readFileSync(join(f.root, "prompts.log"), "utf8");
      assert.match(prompts, /Cannot reach these customers/); assert.match(prompts, /Distinct customer problem 1/);
      assert.equal(existsSync(join(f.factory, "sprowi/discovery/state/run.lock")), false);
    } finally { f.close(); }
  });
}

test("GIVEN a hand-written idea WHEN a new batch completes THEN discovery files its ideas under the next free numbers", async () => {
  const f = fixture();
  try {
    // The fake model reuses numbers 001-003 and ignores the existing idea 005.
    writeFileSync(join(f.root, "reuse-numbers"), "ignore existing numbers");
    mkdirSync(join(f.factory, "ideas"));
    const hand = "# A hand-written idea\n" + ["Problem", "Smallest test", "Assumption"].map((h) => `\n## ${h}\n\nIf at least three club members use the shared calendar within a week, keep going.\n`).join("");
    writeFileSync(join(f.factory, "ideas/005-hand-written.md"), hand);
    f.git("add", "-A"); f.git("commit", "-qm", "hand-written idea");
    const result = await f.run(["run", "--date", "2026-01-01", "--research-file", f.research]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /DISCOVERY_IDEA 1 .*006-customer-1\.md/);
    assert.deepEqual(readdirSync(join(f.factory, "ideas")).sort(), ["005-hand-written.md", "006-customer-1.md", "007-customer-2.md", "008-customer-3.md"]);
    assert.equal(readFileSync(join(f.factory, "ideas/005-hand-written.md"), "utf8"), hand);
    const batch = JSON.parse(readFileSync(join(f.factory, "sprowi/discovery/state/history/2026-01-01/batch.json"), "utf8"));
    assert.deepEqual(batch.ideas.map((idea) => idea.filedAs), ["006-customer-1.md", "007-customer-2.md", "008-customer-3.md"]);
    const decision = await f.run(["feedback", "2026-01-01", "007-customer-2.md", "interesting", "--reason", "Reachable through a club"]);
    assert.equal(decision.status, 0, decision.stderr);
  } finally { f.close(); }
});

test("GIVEN proposals without personas or with a drop verdict WHEN discovery archives them THEN the host refuses the batch", async () => {
  for (const flag of ["no-personas", "drop-verdict"]) {
    const f = fixture();
    try {
      writeFileSync(join(f.root, flag), flag);
      const result = await f.run(["run", "--date", "2026-01-01", "--research-file", f.research]);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stderr, flag === "no-personas" ? /no `## Personas` section/ : /verdict is drop/);
      assert.equal(existsSync(join(f.factory, "ideas")), false);
    } finally { f.close(); }
  }
});

test("GIVEN a public source endpoint WHEN collecting research THEN retrieved text and source errors are archived and passed to the agent", async () => {
  const f = fixture();
  const server = createServer((_req, response) => response.end("<p>Owners complain about repeatedly copying the same information between incompatible tools.</p>"));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const configPath = join(f.factory, "sprowi/discovery/config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    const url = `http://127.0.0.1:${server.address().port}/complaint`;
    config.research.urls = [url, "http://127.0.0.1:1/unavailable"];
    writeFileSync(configPath, JSON.stringify(config)); f.git("add", "-A"); f.git("commit", "-qm", "source fixture");
    // The provider returns its fixed synthetic citation, so the host must reject
    // it even though the external reviewer reports pass.
    const result = await f.run(["run", "--date", "2026-01-01"]);
    assert.equal(result.status, 1); assert.match(result.stderr, /cite a supplied research URL/);
    const attempts = join(f.factory, "sprowi/discovery/state/attempts");
    const report = JSON.parse(readFileSync(join(attempts, readdirSync(attempts)[0], "research.json"), "utf8"));
    assert.equal(report.mode, "fetched"); assert.equal(report.sources[0].url, url);
    assert.match(report.sources[0].text, /Owners complain/); assert.equal(report.errors.length, 1);
    assert.match(readFileSync(join(f.root, "prompts.log"), "utf8"), /Owners complain/);
  } finally { server.close(); f.close(); }
});

test("GIVEN denied sandbox access or invalid research WHEN discovery runs THEN it records failure without a completed batch or provider switch", async () => {
  const f = fixture();
  try {
    writeFileSync(join(f.root, "deny-sbx"), "denied");
    const denied = await f.run(["run", "--date", "2026-01-01", "--research-file", f.research]);
    assert.equal(denied.status, 1); assert.match(denied.stderr, /Sandboxes is not authenticated/);
    assert.equal(existsSync(join(f.root, "prompts.log")), false);
    const invalid = await f.run(["run", "--date", "../../escape"]);
    assert.equal(invalid.status, 1); assert.match(invalid.stderr, /real YYYY-MM-DD/);
    writeFileSync(f.research, JSON.stringify({ sources: [{ url: "file:///private", text: "invalid" }] }));
    const badSource = await f.run(["run", "--date", "2026-01-02", "--research-file", f.research]);
    assert.equal(badSource.status, 1); assert.match(badSource.stderr, /HTTP/);
    assert.equal(existsSync(join(f.factory, "sprowi/discovery/state/history")), false);
    const attempts = join(f.factory, "sprowi/discovery/state/attempts");
    assert.ok(readdirSync(attempts).every((name) => JSON.parse(readFileSync(join(attempts, name, "attempt.json"), "utf8")).status === "failed"));
  } finally { f.close(); }
});

test("GIVEN an old sbx without skills isolation WHEN discovery runs THEN it requests an upgrade before creating a sandbox", async () => {
  const f = fixture();
  try {
    writeFileSync(join(f.root, "old-sbx"), "unsupported");
    const result = await f.run(["run", "--date", "2026-01-01", "--research-file", f.research]);
    assert.equal(result.status, 1); assert.match(result.stderr, /lacks --skills=off support/);
    assert.match(result.stderr, /Do not remove sandboxOptions.skills: off/);
    assert.equal(existsSync(join(f.root, "sandboxes.json")), false);
    assert.equal(existsSync(join(f.root, "prompts.log")), false);
  } finally { f.close(); }
});

test("GIVEN duplicate ranks or concurrent execution WHEN discovery runs THEN invalid completion and parallel model runs are refused", async () => {
  const f = fixture();
  try {
    writeFileSync(join(f.root, "duplicate-rank"), "duplicate");
    const bad = await f.run(["run", "--date", "2026-01-01", "--research-file", f.research]);
    assert.equal(bad.status, 1); assert.match(bad.stderr, /each rank exactly once/);
    mkdirSync(join(f.factory, "sprowi/discovery/state/run.lock"));
    const locked = await f.run(["run", "--date", "2026-01-02", "--research-file", f.research]);
    assert.equal(locked.status, 1); assert.match(locked.stderr, /already running/);
  } finally { f.close(); }
});

test("GIVEN a chosen engine WHEN previewing the schedule THEN a portable invocation is written without enabling a job", async () => {
  const f = fixture("codex");
  try {
    const preview = await f.run(["schedule", "--at", "09:17", "--timezone", "UTC"]);
    assert.equal(preview.status, 0, preview.stderr); assert.match(preview.stdout, /Nothing installed/);
    const xml = readFileSync(join(f.factory, "sprowi/discovery/state/schedule.plist"), "utf8");
    assert.match(xml, /<string>codex<\/string>/); assert.match(xml, /<integer>9<\/integer>/); assert.match(xml, /<integer>17<\/integer>/);
    assert.match(xml, /<string>run<\/string>/); assert.doesNotMatch(xml, /token|secret|publish/i);
    assert.equal(existsSync(join(f.factory, "sprowi/discovery/state/schedule.json")), false);
    const invalid = await f.run(["schedule", "--at", "25:00"]);
    assert.equal(invalid.status, 1); assert.match(invalid.stderr, /24-hour/);
    const zone = await f.run(["schedule", "--timezone", "Europe/Berlin"]);
    assert.equal(zone.status, 1); assert.match(zone.stderr, /machine timezone/);
  } finally { f.close(); }
});

test("GIVEN explicit schedule installation WHEN using the CLI THEN only its own LaunchAgent is enabled and conflicting replacements are refused", async () => {
  const f = fixture("claude");
  try {
    const home = join(f.root, "home"); mkdirSync(home);
    const serviceState = join(f.root, "launchctl-loaded");
    writeFileSync(join(f.root, "bin/launchctl"), `#!${process.execPath}\n
import {existsSync,writeFileSync} from 'node:fs';
if(process.argv[2]==='print')process.exit(existsSync(${JSON.stringify(serviceState)})?0:1);
if(process.argv[2]==='bootstrap'){writeFileSync(${JSON.stringify(serviceState)},'loaded');process.exit(0);}
process.exit(95);\n`, { mode: 0o755 });
    const result = await f.run(["schedule", "--at", "08:00", "--timezone", "UTC", "--install"], { HOME: home });
    if (process.platform !== "darwin") {
      assert.equal(result.status, 1); assert.match(result.stderr, /requires macOS/);
      assert.equal(existsSync(serviceState), false); return;
    }
    assert.equal(result.status, 0, result.stderr); assert.equal(readFileSync(serviceState, "utf8"), "loaded");
    const agents = join(home, "Library/LaunchAgents");
    assert.equal(readdirSync(agents).length, 1);
    const installed = join(agents, readdirSync(agents)[0]);
    const valid = spawnSync("plutil", ["-lint", installed], { encoding: "utf8" });
    assert.equal(valid.status, 0, valid.stderr);
    const again = await f.run(["schedule", "--at", "08:00", "--timezone", "UTC", "--install"], { HOME: home });
    assert.equal(again.status, 0, again.stderr);
    const conflict = await f.run(["schedule", "--at", "09:00", "--timezone", "UTC", "--install"], { HOME: home });
    assert.equal(conflict.status, 1); assert.match(conflict.stderr, /different schedule exists/);
    assert.match(readFileSync(installed, "utf8"), /<integer>8<\/integer>/);
  } finally { f.close(); }
});
