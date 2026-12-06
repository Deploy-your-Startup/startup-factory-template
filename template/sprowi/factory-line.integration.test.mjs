import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approved, finding, greeting, ids, lineFixture, measurements, readJson, refuse, stations, succeed, visitPanel } from "./factory-line-test-fixture.mjs";

test("GIVEN a brief with scenarios WHEN the owner approves it THEN every station leaves its evidence and the patch is ready", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }] } });

  const prepared = await succeed(f.start());
  const waiting = f.read();
  assert.equal(waiting.run.status, "waiting");
  assert.deepEqual(stations(waiting.run), ["prepare", "plan-review", "approve"]);
  assert.ok(prepared.stdout.includes(`factory approve ${waiting.id}`));
  assert.ok(waiting.html.includes(`factory approve ${waiting.id}`), "The report shows the next command.");
  assert.match(waiting.html, /To prove/);
  assert.match(measurements(waiting.html), /Approve the brief 1 not finished/);

  const approval = await succeed(f.command("approve", waiting.id));
  const { run, html, directory, id } = f.read();
  assert.equal(run.status, "passed");
  assert.deepEqual(stations(run).slice(3), ["implement", "verify", "review", "handoff"]);
  assert.deepEqual(f.calls().map(({ mode, model }) => [mode, model]), [
    ["plan", "claude-sonnet-5-5"], ["build", "claude-haiku-5-5"], ["review", "claude-sonnet-5-5"],
  ]);
  const [, build, review] = f.calls();
  for (const tag of ids) assert.ok(build.prompt.includes(`[scenario:${tag}]`));
  assert.ok(review.prompt.includes("greeting.test.mjs › greets [scenario:empty-name]"), "The reviewer sees the executed tests.");
  assert.match(review.diff, /^\+Hello$/m);

  const result = readJson(join(directory, "result.json"));
  assert.equal(result.status, "verified");
  assert.deepEqual(result.checks, ["checks.lint", "checks.test"]);
  assert.deepEqual(result.scenarios.map(({ id: scenario, tests }) => [scenario, tests.length]), ids.map((scenario) => [scenario, 1]));
  assert.match(readFileSync(join(directory, "result.patch"), "utf8"), /^\+Hello$/m);
  assert.match(html, /Verified patch ready/);
  assert.match(html, /3 model calls · 180 tokens · 0\.75 USD/);
  assert.match(html, /<span class="d-add">\+Hello<\/span>/);
  assert.match(html, /Proven/);
  assert.match(html, /checks\.lint<\/strong><span>Passed · [\d.]+ s/);
  assert.match(html, /href="implementation\/04-implement\/prompt\.md"/);
  assert.ok(approval.stdout.includes(`factory deliver ${id}`));
  assert.equal(f.projectGit("status", "--porcelain"), "", "The startup checkout stays untouched.");
});

test("GIVEN checks that pass without a test for a scenario WHEN verifying THEN rework asks for that test and a skipped one does not count", async (t) => {
  const f = lineFixture(t, { script: { build: [
    { files: greeting([ids[0]]) }, { files: greeting([ids[0], "skip:empty-name"]) },
  ] } });

  const { run, html } = await approved(f, refuse, /No progress/);
  assert.deepEqual(stations(run).slice(3), ["implement", "verify", "rework", "implement", "verify", "rework", "stop"]);
  assert.equal(run.visits[5].status, "retry");
  assert.match(run.visits[4].detail, /No passing test for \[scenario:empty-name\]/);
  const second = f.calls().filter(({ mode }) => mode === "build")[1];
  assert.match(second.prompt, /not every scenario is proven[\s\S]*\[scenario:empty-name\]/);
  assert.match(second.diff, /^\+Hello$/m, "The second round continues the first one's work.");
  assert.match(html, /No passing test/);
  assert.equal(f.calls().some(({ mode }) => mode === "review"), false);
});

test("GIVEN a failing check and then a review finding WHEN the line reworks THEN the builder gets each problem and the fixed patch is handed off", async (t) => {
  const f = lineFixture(t, { script: {
    build: [{ files: greeting(ids, "Nope") }, { files: greeting(ids, "Hello!!!") }, { files: greeting(ids, "Hello") }],
    review: [{ findings: [finding] }, {}],
  } });

  const { run, html, directory } = await approved(f);
  assert.deepEqual(stations(run).slice(3), [
    "implement", "verify", "rework", "implement", "verify", "review", "rework", "implement", "verify", "review", "handoff",
  ]);
  const builds = f.calls().filter(({ mode }) => mode === "build");
  assert.match(builds[1].prompt, /Expected a greeting, got none/);
  assert.match(builds[2].prompt, /Use a calm greeting/);
  assert.match(html, /Output of the failed check/);
  assert.match(html, /The greeting &lt;b&gt;shouts&lt;\/b&gt;\./);
  assert.doesNotMatch(html, /<b>shouts/);
  assert.match(html, /Round 3/);
  assert.equal(readJson(join(directory, "result.json")).rounds, 3);
  const patch = readFileSync(join(directory, "result.patch"), "utf8");
  assert.match(patch, /^\+Hello$/m);
  assert.doesNotMatch(patch, /!!!|Nope/);
});

test("GIVEN a line that used all its rounds WHEN the owner resumes it THEN the kept patch is finished without a new approval", async (t) => {
  const f = lineFixture(t, {
    script: { build: [{ files: greeting([]) }], review: [] },
    playbook: (text) => text.replace("maxRounds: 3", "maxRounds: 1"),
  });
  const stopped = await approved(f, refuse, /Continue with: .*factory resume/);
  assert.equal(stopped.run.status, "failed");
  assert.ok(stopped.html.includes(`factory resume ${stopped.id}`));

  f.direct({ build: [{ files: { "cases.json": JSON.stringify(ids) } }] });
  await refuse(f.command("resume", stopped.id, "--rounds", "9"), /from 1 to 5/);
  await succeed(f.command("resume", stopped.id, "--rounds", "2"));
  const { run, html } = f.read();
  assert.equal(run.status, "passed");
  assert.match(visitPanel(html, 4), /1 round<\/strong><code>workflows\./);
  assert.match(visitPanel(html, stopped.run.visits.length + 1), /3 rounds<[\s\S]*raised by factory resume/);
  assert.deepEqual(stations(run).slice(stopped.run.visits.length), ["implement", "verify", "review", "handoff"]);
  assert.equal(run.resumes.length, 1);
  assert.match(f.calls().filter(({ mode }) => mode === "build")[1].diff, /^\+Hello$/m);
  await refuse(f.command("resume", run.id), /Nothing to continue/);
});

test("GIVEN a review without a verdict WHEN the owner resumes THEN only the review runs again on the checked patch", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }], review: [{ silent: true }] } });
  const stopped = await approved(f, refuse, /no usable verdict/);
  assert.deepEqual(stations(stopped.run).slice(-2), ["review", "stop"]);

  await succeed(f.command("resume", stopped.id));
  const { run } = f.read();
  assert.deepEqual(stations(run).slice(stopped.run.visits.length), ["review", "handoff"]);
  assert.equal(f.calls().filter(({ mode }) => mode === "build").length, 1);
});

test("GIVEN a build that used up the budget WHEN the owner resumes THEN a fresh budget continues its unfinished work", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: { "greeting.txt": "Hello\n" }, cost: 50 }] } });
  const stopped = await approved(f, refuse, /budget is used up/);
  assert.equal(stopped.run.work.candidate.round, 1);

  f.direct({ build: [{ files: { "cases.json": JSON.stringify(ids) } }] });
  await succeed(f.command("resume", stopped.id));
  const { run, directory } = f.read();
  assert.equal(run.status, "passed");
  assert.match(readFileSync(join(directory, "result.patch"), "utf8"), /^\+Hello$/m);
});

for (const [signal, expected, usage] of [
  ["SIGINT", "You stopped the line here.", "120 tokens · 0.50 USD"],
  ["SIGKILL", "The runner stopped before it recorded an outcome.", "at least 60 tokens · at least 0.25 USD"],
]) {
  test(`GIVEN a runner that receives ${signal} while building WHEN the owner resumes THEN the line continues at the build`, async (t) => {
    const f = lineFixture(t, { script: { build: [{ files: greeting(), killRunner: signal }] } });
    await succeed(f.start());
    const { id } = f.read();
    const interrupted = await f.command("approve", id);
    assert.notEqual(interrupted.status, 0, interrupted.stdout + interrupted.stderr);
    await succeed(f.command("report", id));
    const stopped = f.read();
    assert.equal(stopped.run.status, "interrupted");
    assert.equal(stopped.run.visits.at(-1).detail, expected);
    assert.ok(stopped.html.includes(`2 model calls · ${usage}<`), "A call that never reported is unknown, not free.");
    assert.equal(/1 model call ended without reporting usage\./.test(stopped.html), signal === "SIGKILL");
    assert.match(measurements(stopped.html), /Waiting for you/);
    assert.equal(/ended without a recorded time/.test(stopped.html), signal === "SIGKILL");

    f.direct({ build: [{ files: greeting() }] });
    await succeed(f.command("resume", id));
    assert.deepEqual(stations(f.read().run).slice(3), ["implement", "implement", "verify", "review", "handoff"]);
  });
}

test("GIVEN open points in the plan WHEN preparing a run THEN the owner sees them before any code is written", async (t) => {
  const f = lineFixture(t, { script: { plan: [{ findings: [{ ...finding, problem: "Two names are not covered." }] }] } });

  await succeed(f.start());
  const { run, html } = f.read();
  assert.equal(run.status, "waiting");
  assert.equal(run.visits[1].status, "findings");
  assert.match(run.visits[2].detail, /1 open point/);
  assert.match(html, /Two names are not covered\./);
  assert.deepEqual(f.calls().map(({ mode }) => mode), ["plan"]);
});

const verifyOnly = (checks) => (text) => text.replace("uses: sprowi.verify\n", `uses: sprowi.verify\n        checks: [${checks}]\n`);
for (const [given, options, reason] of [
  ["scenarios but no JUnit report", { report: false }, /no check of demo reports its tests/],
  ["a check no station runs", { playbook: verifyOnly("checks.test") }, /No verify station runs checks\.lint/],
  ["a check the startup does not offer", { playbook: verifyOnly("checks.lint, checks.e2e") }, /offers no checks\.e2e/],
  ["a scenario without an outcome", { brief: "## Greeting\n\nGIVEN a visitor\nWHEN greeted\n" }, /has no THEN/],
]) {
  test(`GIVEN ${given} WHEN preparing a run THEN it stops before any model call`, async (t) => {
    const f = lineFixture(t, options);
    await refuse(f.start(), reason);
    assert.equal(f.calls().length, 0);
  });
}

for (const [given, edit, reason] of [
  ["a line that builds without approval", (text) => text.replace("passed: { to: approve, artifact: Reviewed brief }", "passed: { to: implement, artifact: Reviewed brief }"), /implement cannot receive a brief/],
  ["a line that hands off without a review", (text) => text.replace("passed: { to: review, artifact: Checked patch and test evidence }", "passed: { to: handoff, artifact: Checked patch }"), /handoff cannot receive a checked candidate/],
  ["a line that reviews without checks", (text) => text.replace("patched: { to: verify", "patched: { to: review"), /review cannot receive a candidate/],
  ["an unknown station icon", (text) => text.replace("uses: sprowi.verify\n", "uses: sprowi.verify\n        look: { icon: dragon }\n"), /look\.icon: use one of/],
]) {
  test(`GIVEN ${given} WHEN checking the playbook THEN the Factory refuses it`, async (t) => {
    const f = lineFixture(t, { playbook: edit });
    await refuse(f.command("check", "--for", "demo"), reason);
  });
}

test("GIVEN two verify stations with their own look WHEN the line runs THEN together they prove the scenarios", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }] }, playbook: (text) => text
    .replace("patched: { to: verify,", "patched: { to: lint,")
    .replace("      verify:\n", `      lint:
        uses: sprowi.verify
        label: Lint
        look: { icon: shield, short: Lint }
        checks: [checks.lint]
        on:
          passed: { to: verify, artifact: Linted patch }
          failed: { to: rework, artifact: Lint failure }
      verify:
`).replace("label: Run checks and prove scenarios\n", "label: Test\n        checks: [checks.test]\n") });

  const { run, html, directory } = await approved(f);
  assert.deepEqual(stations(run).slice(3), ["implement", "lint", "verify", "review", "handoff"]);
  assert.deepEqual(readJson(join(directory, "result.json")).checks, ["checks.lint", "checks.test"]);
  assert.match(html, />LINT<\/text>/);
});

const twoBuilds = (text) => text
  .replace("label: Build the change\n", "label: Build the greeting\n")
  .replace("patched: { to: verify, artifact: Candidate patch }", "patched: { to: cover, artifact: Greeting }")
  .replace("      verify:\n", `      cover:
        uses: sprowi.implement
        label: Cover the scenarios
        instructions: Only write tests.
        on:
          patched: { to: verify, artifact: Greeting with tests }
          failed: { to: stop, artifact: Build failure }
      verify:
`);

test("GIVEN two build stations WHEN a check sends the work back THEN each builds its part on the other's patch and a round counts once", async (t) => {
  const { "greeting.txt": text, "cases.json": cases } = greeting();
  const f = lineFixture(t, { playbook: twoBuilds, script: { build: [
    { files: { "greeting.txt": text } }, { files: { "cases.json": JSON.stringify(ids.slice(0, 1)) } },
    {}, { files: { "cases.json": cases } },
  ] } });

  const { run, directory } = await approved(f);
  assert.equal(run.status, "passed");
  assert.deepEqual(run.visits.slice(3).map(({ station, round }) => [station, round]), [
    ["implement", 1], ["cover", 1], ["verify", 1], ["rework", 1], ["implement", 2], ["cover", 2], ["verify", 2], ["review", 2], ["handoff", undefined],
  ]);
  assert.equal(readJson(join(directory, "result.json")).rounds, 2);
  const patch = readFileSync(join(directory, "result.patch"), "utf8");
  assert.match(patch, /\+Hello/);
  assert.match(patch, /empty-name/);

  const [first, second, , again] = f.calls().filter(({ mode }) => mode === "build");
  assert.match(first.prompt, /Yours is "Build the greeting"[\s\S]*Still to come: Cover the scenarios/);
  assert.doesNotMatch(first.prompt, /Already done|Only write tests/);
  assert.match(second.prompt, /Already done, in the working tree: Build the greeting[\s\S]*Only write tests/);
  assert.match(second.diff, /\+Hello/, "The second station starts from the first one's patch.");
  assert.match(again.prompt, /BEGIN FEEDBACK[\s\S]*empty-name/);
  assert.deepEqual(run.visits[4].inputs.filter(({ kind }) => kind === "candidate").map(({ from }) => from), [4]);
});

test("GIVEN two build stations WHEN the second one stops and the owner resumes THEN only the second builds again, in the same round", async (t) => {
  const { "greeting.txt": text, "cases.json": cases } = greeting();
  const f = lineFixture(t, { playbook: twoBuilds, script: { build: [
    { files: { "greeting.txt": text } }, { cost: 100 }, { files: { "cases.json": cases } },
  ] } });
  const stopped = await approved(f, refuse);
  assert.deepEqual(stations(stopped.run).slice(3), ["implement", "cover", "stop"]);

  await succeed(f.command("resume", stopped.id));
  const { run } = f.read();
  assert.deepEqual(run.visits.slice(6).map(({ station, round }) => [station, round]), [["cover", 1], ["verify", 1], ["review", 1], ["handoff", undefined]]);
  assert.match(f.calls().filter(({ mode }) => mode === "build").at(-1).diff, /\+Hello/);
});

test("GIVEN a saved candidate that changed on disk WHEN the owner resumes THEN the line refuses it", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }], review: [{ silent: true }] } });
  const stopped = await approved(f, refuse, /no usable verdict/);
  const candidate = join(stopped.directory, stopped.run.work.candidate.path);
  writeFileSync(candidate, readFileSync(candidate, "utf8").replace("+Hello", "+Hijacked"));

  await refuse(f.command("resume", stopped.id), /changed after it was recorded/);
  assert.equal(existsSync(join(stopped.directory, "result.patch")), false);
});

test("GIVEN an agent that plants a command in its Git configuration WHEN the host takes the patch THEN the command never runs", async (t) => {
  const f = lineFixture(t);
  const marker = join(f.root, "ran-on-host");
  const hook = join(f.root, "hook.sh");
  writeFileSync(hook, `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o755 });
  f.direct({ build: [{ files: greeting(), gitConfig: ["core.fsmonitor", hook] }] });

  const { run } = await approved(f);
  assert.equal(run.status, "passed");
  assert.equal(existsSync(marker), false);
});

test("GIVEN a verified patch WHEN the owner delivers it THEN Git receives it once and the draft names each scenario's test", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }] } });
  const remote = join(f.root, "demo.git");
  f.git("init", "--bare", "-q", remote);
  f.projectGit("remote", "add", "origin", remote);
  f.executable("gh", `
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args[0] === "repo") console.log("main");
else {
  writeFileSync(${JSON.stringify(join(f.root, "pr.json"))}, JSON.stringify({ args, body: readFileSync(args[args.indexOf("--body-file") + 1], "utf8") }));
  console.log("https://github.com/example-owner/demo/pull/7");
}`);
  const deliver = (id) => f.sprowi(["factory", "deliver", id], { SPROWI_GITHUB_TOKEN: "synthetic" });

  await succeed(f.start());
  const { id } = f.read();
  await refuse(deliver(id), /Only a run with a verified patch/);
  await succeed(f.command("approve", id));
  await succeed(deliver(id));

  const { run, html } = f.read();
  assert.equal(run.delivery.url, "https://github.com/example-owner/demo/pull/7");
  assert.match(html, /href="https:\/\/github\.com\/example-owner\/demo\/pull\/7"/);
  assert.equal(run.next, undefined);
  const pullRequest = readJson(join(f.root, "pr.json"));
  assert.ok(pullRequest.args.includes("--draft"));
  assert.match(pullRequest.body, /Greeting names the visitor: `greeting\.test\.mjs › greets \[scenario:greeting-names-the-visitor\]`/);
  assert.equal(f.git("-C", remote, "show", `${run.delivery.branch}:greeting.txt`), "Hello\n");
  await refuse(deliver(id), /Already delivered/);
});
