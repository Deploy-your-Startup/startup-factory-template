import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixture } from "./discovery-test-fixture.mjs";

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const scenarios = `# Acceptance tests

## Greeting names the visitor

GIVEN a visitor called Ada
WHEN the page greets her
THEN it says "Hello Ada"

## Nobody is greeted by accident [scenario:empty-name]

GIVEN no name
WHEN the page greets
THEN it says "Hello"
`;
const ids = ["greeting-names-the-visitor", "empty-name"];
// What the scripted engine writes: the product, and one test per listed tag.
const greeting = (tags = ids, value = "Hello") => ({ "greeting.txt": `${value}\n`, "cases.json": JSON.stringify(tags) });
const finding = { rule: "Scope", file: "greeting.txt", problem: "The greeting <b>shouts</b>.", fix: "Use a calm greeting." };

// A startup whose check writes a real JUnit file, and an engine that follows a
// script: plan, build and review each take the next entry of their list.
function lineFixture(t, { script = {}, brief = scenarios, report = true, playbook } = {}) {
  const f = fixture();
  t.after(f.close);
  const scriptPath = join(f.root, "script.json");
  const direct = (steps) => writeFileSync(scriptPath, JSON.stringify({ plan: [], build: [], review: [], ...steps }));
  direct(script);
  f.executable("claude", `
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
const prompt = process.argv.slice(2).find((value) => value.includes("BEGIN TASK DOCUMENT"));
const mode = prompt.startsWith("Judge") ? "plan" : prompt.startsWith("Review") ? "review" : "build";
const script = JSON.parse(readFileSync(${JSON.stringify(scriptPath)}, "utf8"));
const step = script[mode].shift() ?? {};
writeFileSync(${JSON.stringify(scriptPath)}, JSON.stringify(script));
const model = process.argv[process.argv.indexOf("--model") + 1];
const diff = execFileSync("git", ["diff", "HEAD"], { encoding: "utf8" });
appendFileSync(${JSON.stringify(join(f.root, "calls.log"))}, JSON.stringify({ mode, model, prompt, diff }) + "\\n");
for (const [path, content] of Object.entries(step.files ?? {})) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}
if (step.gitConfig) execFileSync("git", ["config", ...step.gitConfig]);
if (mode !== "build" && !step.silent) {
  const path = /write your verdict as JSON to (.+)\\nand nothing/.exec(prompt)[1];
  writeFileSync(path, JSON.stringify({ pass: !step.findings, findings: step.findings ?? [] }));
}
if (step.killRunner) {
  const runs = ${JSON.stringify(join(f.factory, "sprowi/runs/_factory"))};
  const id = readdirSync(runs).filter((name) => /^\\d{4}-/.test(name)).sort().at(-1);
  process.kill(JSON.parse(readFileSync(runs + "/" + id + "/run.json", "utf8")).pid, step.killRunner);
}
console.log(JSON.stringify({ type: "assistant", message: { usage: { input_tokens: 40, output_tokens: 20 } } }));
console.log(JSON.stringify({ type: "result", num_turns: 1, total_cost_usd: step.cost ?? 0.25 }));
`);
  writeFileSync(join(f.factory, "projects.yaml"), "projects:\n  - name: demo\n    repo: https://github.com/example-owner/demo.git\ntooling: []\n");
  const project = join(f.factory, "projects/startups/demo");
  mkdirSync(join(project, "docs"), { recursive: true });
  writeFileSync(join(project, "docs/testing.md"), "Test what a visitor sees.\n");
  writeFileSync(join(project, ".gitignore"), "reports/\n");
  writeFileSync(join(project, "greeting.txt"), "Nothing yet\n");
  writeFileSync(join(project, "startup-interface.yaml"), `version: 1
resources:
  testing.review-policy: { path: docs/testing.md }
actions:
  checks.lint: { argv: [node, lint.mjs] }
  checks.test: { argv: [node, check.mjs]${report ? ", report: reports/junit.xml" : ""} }
`);
  writeFileSync(join(project, "lint.mjs"), "console.log('lint is clean');\n");
  writeFileSync(join(project, "check.mjs"), `import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
if (!/^Hello/.test(readFileSync("greeting.txt", "utf8"))) { console.error("Expected a greeting, got none"); process.exit(1); }
const file = process.cwd() + "/greeting.test.mjs";
const cases = existsSync("cases.json") ? JSON.parse(readFileSync("cases.json", "utf8")) : [];
mkdirSync("reports", { recursive: true });
writeFileSync("reports/junit.xml", '<testsuites><testsuite name="greeting">' + cases.map((id) => id.startsWith("skip:")
  ? '<testcase name="[scenario:' + id.slice(5) + ']" file="' + file + '"><skipped/></testcase>'
  : '<testcase name="greets [scenario:' + id + ']" file="' + file + '"/>').join("") + "</testsuite></testsuites>");
`);
  if (playbook) writeFileSync(join(project, "factory.yaml"), playbook(readFileSync(join(f.factory, "factory.yaml"), "utf8")));
  const projectGit = (...args) => f.git("-C", project, ...args);
  projectGit("init", "-q");
  projectGit("add", ".");
  projectGit("commit", "-qm", "initial demo");
  const task = join(f.factory, "sprowi/tasks/demo/001-greeting");
  mkdirSync(task, { recursive: true });
  writeFileSync(join(task, "task.md"), "# Greet visitors\n\nGreet a visitor by name.\n");
  if (brief) writeFileSync(join(task, "acceptance-tests.md"), brief);

  const runs = join(f.factory, "sprowi/runs/_factory");
  const command = (...args) => f.sprowi(["factory", ...args]);
  const read = () => {
    const id = readdirSync(runs).filter((name) => /^\d{4}-/.test(name)).sort().at(-1);
    const directory = join(runs, id);
    return { id, directory, run: readJson(join(directory, "run.json")), html: readFileSync(join(directory, "report.html"), "utf8") };
  };
  return {
    ...f, project, projectGit, direct, command, read,
    start: (...args) => command("run", "feature", "--for", "demo", "--task", "001-greeting", ...args),
    calls: () => existsSync(join(f.root, "calls.log"))
      ? readFileSync(join(f.root, "calls.log"), "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [],
  };
}

const stations = (run) => run.visits.map(({ station }) => station);

async function succeed(promise) {
  const result = await promise;
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result;
}

async function refuse(promise, reason) {
  const result = await promise;
  assert.equal(result.status, 1, result.stdout + result.stderr);
  if (reason) assert.match(result.stderr, reason);
  return result;
}

// Prepares the brief, approves it and returns the run as it ended.
async function approved(f, outcome = succeed, reason) {
  await succeed(f.start());
  const result = await outcome(f.command("approve", f.read().id), reason);
  return { ...f.read(), result };
}

test("GIVEN a brief with scenarios WHEN the owner approves it THEN every station leaves its evidence and the patch is ready", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }] } });

  const prepared = await succeed(f.start());
  const waiting = f.read();
  assert.equal(waiting.run.status, "waiting");
  assert.deepEqual(stations(waiting.run), ["prepare", "plan-review", "approve"]);
  assert.ok(prepared.stdout.includes(`factory approve ${waiting.id}`));
  assert.ok(waiting.html.includes(`factory approve ${waiting.id}`), "The report shows the next command.");
  assert.match(waiting.html, /To prove/);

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
  const { run } = f.read();
  assert.equal(run.status, "passed");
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

for (const [signal, expected] of [["SIGINT", "You stopped the line here."], ["SIGKILL", "The runner stopped before it recorded an outcome."]]) {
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
