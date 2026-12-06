import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fixture } from "./discovery-test-fixture.mjs";

function factoryFixture(t) {
  const f = fixture();
  t.after(f.close);
  return {
    ...f,
    playbook: join(f.factory, "factory.yaml"),
    runs: join(f.factory, "sprowi/runs/_factory"),
    discoveryHistory: join(f.factory, "sprowi/discovery/state/history"),
    command: (...args) => f.sprowi(["factory", ...args]),
  };
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function logLines(f, name) {
  return readFileSync(join(f.root, name), "utf8").trim().split("\n").map((line) => JSON.parse(line));
}

// The model each engine call received and the cost limit of each sandboxed call.
function modelCalls(f) {
  const costs = logLines(f, "limits.log").map(({ maxCostUsd }) => maxCostUsd);
  return logLines(f, "models.log").map(({ model }) => ({ model, maxCostUsd: new Set(costs).size === 1 ? costs[0] : costs }));
}

function readRun(f, result) {
  const output = `${result.stdout}\n${result.stderr}`;
  const reportedPath = /^FACTORY_REPORT (.+)$/m.exec(output)?.[1];
  assert.ok(reportedPath, output);
  const report = resolve(f.factory, reportedPath);
  const run = readJson(join(dirname(report), "run.json"));
  assert.equal(report, join(f.runs, run.id, "report.html"));
  return { run, report, html: readFileSync(report, "utf8") };
}

function enablePublication(f) {
  const path = join(f.factory, "sprowi/discovery/config.json");
  writeFileSync(path, JSON.stringify({
    ...readJson(path), publish: { enabled: true, repository: "example-owner/private-factory" },
  }));
  f.git("add", "sprowi/discovery/config.json");
  f.git("commit", "-qm", "enable discovery publication");
  const remote = join(f.root, "origin.git");
  f.git("init", "--bare", "-q", remote);
  f.git("remote", "add", "origin", remote);
  f.git("push", "-q", "origin", "HEAD:refs/heads/main");
  const calls = join(f.root, "github-calls");
  f.executable("gh", `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(calls)}, "unexpected GitHub contact");
process.exit(91);`);
  return calls;
}

test("GIVEN Discovery auto-publishes WHEN the Factory runs it THEN ranked proposals and their hall stay local and await selection", async (t) => {
  const f = factoryFixture(t);
  const githubCalls = enablePublication(f);
  const head = f.git("rev-parse", "HEAD");
  const before = f.git("ls-remote", "origin");
  const canonicalBatch = join(f.discoveryHistory, "2000-01-01");
  mkdirSync(canonicalBatch, { recursive: true });
  writeFileSync(join(canonicalBatch, "summary.md"), "Existing Discovery archive\n");

  const check = await f.command("check");
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.equal(existsSync(f.runs), false, "Checking configuration does not start a run.");

  const result = await f.command("run", "discovery", "--research-file", f.research, "--model", "claude-fable-5-2");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const { run, report, html } = readRun(f, result);
  assert.equal(run.workflow, "discovery");
  assert.deepEqual(run.visits[1].machine, { engine: "claude", model: "claude-fable-5-2", effort: null, maxSteps: 40, source: "run option" });
  assert.ok(modelCalls(f).every(({ model, maxCostUsd }) => model === "claude-fable-5-2" && maxCostUsd === 3));
  assert.match(html, /<strong>claude-fable-5-2<\/strong>[^\n]*<code>--model<\/code>/);
  assert.equal(run.status, "waiting");
  assert.deepEqual(run.visits.map(({ station }) => station), ["research", "proposals", "selection"]);
  assert.equal(run.visits.at(-1).status, "waiting");
  assert.ok(run.visits[1].usage.calls >= 1, "Discovery records its model calls.");
  assert.match(html, /class="run-usage">\d+ model calls? · [\d,]+ tokens/);
  assert.ok(run.visits[1].inputs.length && run.visits[1].inputs.every(({ from }) => from === 1), "The ideas name the research they used.");
  assert.ok(run.visits[2].inputs.length && run.visits[2].inputs.every(({ from }) => from === 2));
  assert.match(html, /<h2\b[^>]*>Factory hall<\/h2>/);
  assert.match(html, /Choose an idea to continue/);
  assert.doesNotMatch(html, /<(?:div|g) class="sprowi[^"]*"/, "The Discovery hall leaves the floor clear.");
  assert.match(html, /Build and review ideas/);
  assert.match(html, /href="#visit-1"/);

  const archive = join(dirname(report), "discovery");
  const batch = readJson(join(archive, "batch.json"));
  assert.deepEqual(batch.ideas.map(({ rank }) => rank), [1, 2, 3]);
  assert.equal(readdirSync(join(archive, "ideas")).length, 3);
  assert.match(readFileSync(join(archive, "summary.md"), "utf8"), /Distinct customer problem 1/);
  const research = readJson(join(archive, "research.json"));
  assert.equal(research.mode, "provided");
  assert.equal(research.sources[0].url, "https://example.invalid/evidence");
  assert.match(readFileSync(join(f.root, "prompts.log"), "utf8"), /BEGIN TASK DOCUMENT/);
  f.git("check-ignore", relative(f.factory, report), relative(f.factory, archive));
  assert.equal(existsSync(join(f.factory, "ideas")), false);
  assert.deepEqual(readdirSync(f.discoveryHistory), ["2000-01-01"]);
  assert.equal(readFileSync(join(canonicalBatch, "summary.md"), "utf8"), "Existing Discovery archive\n");
  assert.equal(f.git("status", "--porcelain"), "");
  assert.equal(f.git("rev-parse", "HEAD"), head);
  assert.equal(f.git("ls-remote", "origin"), before);
  assert.equal(existsSync(githubCalls), false);

  const open = await f.command("open", "--print");
  assert.equal(open.status, 0, open.stdout + open.stderr);
  const index = join(f.runs, "index.html");
  assert.ok(open.stdout.includes(index), open.stdout);
  const overview = readFileSync(index, "utf8");
  assert.ok(overview.includes(`${run.id}/report.html`), "The Factory index links the recorded run.");
  assert.equal(overview.match(/<(?:div|g) class="sprowi[^"]*"/g)?.length, 1, "Only the overview has a single Sprowi figure.");
  assert.match(overview, /<g class="sprowi-floor" aria-hidden="true" transform="translate\([^)]*\) scale\(0\.56\)">/);

  const experiment = join(f.factory, "sprowi/experiments/shortcut-probe");
  const invalid = await f.command("select", run.id, "../other.md", "shortcut-probe");
  assert.equal(invalid.status, 1, invalid.stdout + invalid.stderr);
  assert.match(invalid.stderr, /filename from this run's shortlist/);
  assert.equal(existsSync(experiment), false);
  assert.equal(readRun(f, result).run.status, "waiting");

  const selection = await f.command("select", run.id, batch.ideas[0].file, "shortcut-probe");
  assert.equal(selection.status, 0, selection.stdout + selection.stderr);
  assert.equal(readRun(f, result).run.status, "passed");
  assert.equal(readFileSync(join(experiment, "idea.md"), "utf8"), readFileSync(join(archive, "ideas", batch.ideas[0].file), "utf8"));
  assert.match(readJson(join(experiment, "experiment.json")).audience, /Operators who copy data by hand/);
  assert.equal(readJson(join(experiment, "observation.json")).eventCount, null);
  assert.equal(f.git("rev-parse", "HEAD"), head);
  assert.equal(existsSync(githubCalls), false);
});

test("GIVEN an edited route and budget WHEN the Factory runs and replays it THEN execution and replay follow the recorded playbook", async (t) => {
  const f = factoryFixture(t);
  const custom = readFileSync(f.playbook, "utf8")
    .replace("maxRounds: 2", "maxRounds: 3")
    .replace("to: selection", "to: owner-choice")
    .replace("      selection:", "      owner-choice:")
    .replace("label: Choose an idea", "label: Pick a candidate idea")
    .replace("model: claude-haiku-5-5", "model: claude-sonnet-5-5\n        effort: low\n        maxSteps: 12\n        instructions: Prefer ideas for craft businesses.")
    .replace("claude: { costUsd: 3 }", "claude: { costUsd: 2 }");
  writeFileSync(f.playbook, custom);
  f.git("add", "factory.yaml");
  f.git("commit", "-qm", "customize the Discovery line");
  const result = await f.command("run", "discovery", "--research-file", f.research);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const { run, report, html } = readRun(f, result);
  const originalCalls = readFileSync(join(f.root, "prompts.log"), "utf8");
  assert.equal(run.definition.maxRounds, 3);
  assert.equal(readJson(join(dirname(report), "discovery/result.json")).maxRounds, 3);
  assert.deepEqual(run.visits.map(({ station }) => station), ["research", "proposals", "owner-choice"]);
  assert.match(html, /Pick a candidate idea/);
  assert.deepEqual(run.visits[1].machine, { engine: "claude", model: "claude-sonnet-5-5", effort: "low", maxSteps: 12, source: "factory.yaml" });
  assert.equal(run.visits[1].usage.reasoningEffort, "low");
  assert.equal(originalCalls.split("Prefer ideas for craft businesses.").length - 1, run.visits[1].usage.calls, "Every call of the station gets its instructions.");
  assert.ok(run.settings.values.some(({ name, path }) => name === "document.task" && path === "sprowi/discovery/task.md"));
  const calls = modelCalls(f);
  assert.ok(calls.length > 0 && calls.every(({ model, maxCostUsd }) => model === "claude-sonnet-5-5" && maxCostUsd === 2), JSON.stringify(calls));
  assert.match(html, /workflows\.<wbr>discovery\.<wbr>stations\.<wbr>proposals\.<wbr>model/);
  assert.match(html, /workflows\.<wbr>discovery\.<wbr>budget\.<wbr>claude\.<wbr>costUsd/);
  assert.deepEqual(run.playbook, { path: "factory.yaml", source: custom });
  assert.match(html, /<a class="yaml-station" href="#visit-3" data-yaml-station="\d+"><span class="yaml-line" data-n="\d+">      <span class="yk">owner-choice<\/span>:/);

  writeFileSync(f.playbook, custom.replace("Pick a candidate idea", "Choose a different candidate"));
  rmSync(report);
  const replay = await f.command("report", run.id);
  assert.equal(replay.status, 0, replay.stdout + replay.stderr);
  const replayed = readRun(f, replay);
  assert.deepEqual(replayed.run, run);
  assert.equal(replayed.html, html);
  assert.equal(readFileSync(join(f.root, "prompts.log"), "utf8"), originalCalls);
});

test("GIVEN a research file without sources WHEN the Factory runs Discovery THEN the report stops before the model and explains the failure", async (t) => {
  const f = factoryFixture(t);
  writeFileSync(f.research, JSON.stringify({ sources: [] }));

  const result = await f.command("run", "discovery", "--research-file", f.research);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const { run, report, html } = readRun(f, result);
  assert.equal(run.status, "failed");
  assert.deepEqual(run.visits.map(({ station }) => station), ["research", "stop"]);
  assert.equal(run.visits[0].status, "failed");
  assert.match(html, /Run stopped/);
  assert.match(html, /No usable research sources/);
  assert.equal(existsSync(join(f.root, "prompts.log")), false);
  assert.equal(existsSync(join(dirname(report), "discovery", "batch.json")), false);
  assert.equal(existsSync(f.discoveryHistory), false);
  assert.equal(f.git("status", "--porcelain"), "");
});

test("GIVEN proposals that fail the archive gate WHEN the Factory runs Discovery THEN the verifier cannot advance the run to selection", async (t) => {
  const f = factoryFixture(t);
  writeFileSync(join(f.root, "paper-only"), "omit Web experiment");

  const result = await f.command("run", "discovery", "--research-file", f.research);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const { run, report, html } = readRun(f, result);
  assert.equal(run.status, "failed");
  assert.deepEqual(run.visits.map(({ station }) => station), ["research", "proposals", "stop"]);
  assert.equal(run.visits[1].status, "failed");
  assert.match(html, /missing or thin Web experiment/);
  assert.match(html, /href="discovery-work\/runner\/result\.json"/);
  assert.equal(readJson(join(dirname(report), "discovery-work/runner/result.json")).status, "verified");
  assert.match(readFileSync(join(f.root, "prompts.log"), "utf8"), /Review/);
  assert.equal(existsSync(join(dirname(report), "discovery", "batch.json")), false);
  assert.equal(existsSync(f.discoveryHistory), false);
  assert.equal(f.git("status", "--porcelain"), "");
});

test("GIVEN a missing handoff station WHEN checking or running the Factory THEN validation fails before research", async (t) => {
  const f = factoryFixture(t);
  const broken = readFileSync(f.playbook, "utf8").replace("to: proposals", "to: missing-station");
  writeFileSync(f.playbook, broken);
  const diagnostic = /workflows\.discovery\.stations\.research\.on\.ready: unknown target missing-station/;
  const missingResearch = join(f.root, "missing-research.json");

  const check = await f.command("check");
  assert.equal(check.status, 1, check.stdout + check.stderr);
  assert.match(check.stderr, diagnostic);
  const run = await f.command("run", "discovery", "--research-file", missingResearch);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, diagnostic);
  assert.doesNotMatch(run.stderr, /missing-research\.json/);
  assert.equal(existsSync(join(f.runs, "index.html")), false);
  const files = existsSync(f.runs) ? readdirSync(f.runs, { recursive: true }) : [];
  assert.equal(files.some((file) => file.endsWith("run.json")), false);
  assert.equal(existsSync(join(f.root, "prompts.log")), false);
});

test("GIVEN model settings on the wrong station or an unknown budget WHEN checking the Factory THEN validation names the YAML path", async (t) => {
  const f = factoryFixture(t);
  const original = readFileSync(f.playbook, "utf8");
  const cases = [
    [original.replace("uses: discovery.research\n", "uses: discovery.research\n        model: claude-opus-5-5\n"),
      /workflows\.discovery\.stations\.research: only model stations take engine, model, effort, maxSteps, instructions, skills/],
    [original.replace("engine: claude", "engine: gemini"), /workflows\.discovery\.stations\.proposals\.engine: use one of claude, codex, opencode, copilot/],
    [original.replace("engine: claude", "engine: claude\n        effort: none"), /stations\.proposals\.effort: use one of low, medium, high, xhigh, max/],
    [original.replace("engine: claude", "engine: codex\n        maxSteps: 20"), /stations\.proposals\.maxSteps: codex has no step limit/],
    [original.replace("engine: claude", "engine: claude\n        instructions: ' '"), /stations\.proposals\.instructions: expected a text/],
    [original.replace("engine: claude", "engine: claude\n        skills: [../secrets]"), /stations\.proposals\.skills: list 1–8 skill names/],
    [original.replace("claude: { costUsd: 3 }", "claude: { dollars: 3 }"), /workflows\.discovery\.budget\.claude: unknown field dollars/],
    [original.replace("claude: { costUsd: 3 }", "claude: { costUsd: 0 }"), /workflows\.discovery\.budget\.claude\.costUsd: expected a number above 0/],
  ];
  for (const [playbook, diagnostic] of cases) {
    writeFileSync(f.playbook, playbook);
    const check = await f.command("check");
    assert.equal(check.status, 1, check.stdout + check.stderr);
    assert.match(check.stderr, diagnostic);
  }
});

function featureFixture(t) {
  const f = factoryFixture(t);
  const project = join(f.factory, "projects/startups/demo");
  mkdirSync(join(project, "docs"), { recursive: true });
  writeFileSync(join(f.factory, "projects.yaml"), "projects:\n  - name: demo\n    repo: https://github.com/example-owner/demo.git\ntooling: []\n");
  writeFileSync(join(project, "factory.yaml"), `version: 1
name: Demo Shortcut Workshop
workflows:
  feature:
    entry: prepare
    maxRounds: 4
    budget:
      claude: { costUsd: 1.5 }
    stations:
      prepare:
        uses: feature.prepare
        label: Read the demo brief
        on:
          ready: { to: approve, artifact: Demo brief }
          failed: { to: stop, artifact: Demo brief error }
      approve:
        uses: factory.approval
        label: Approve the shortcut
        on:
          approved: { to: build, artifact: Approved shortcut }
      build:
        uses: sprowi.feature
        label: Build the demo shortcut
        engine: claude
        model: claude-opus-5-5
        on:
          passed: { to: handoff, artifact: Verified demo patch }
          failed: { to: stop, artifact: Demo check errors }
      handoff:
        uses: factory.handoff
        label: Hand off the demo patch
      stop:
        uses: factory.stop
        label: Stop the demo line
`);
  writeFileSync(join(project, "startup-interface.yaml"), `version: 1
resources:
  testing.review-policy:
    path: docs/testing.md
actions:
  checks.shortcut:
    argv: [node, check.mjs]
`);
  writeFileSync(join(project, "docs/testing.md"), "# Shortcut checks\n\nCheck the keyboard shortcut with the demo's explicit acceptance command.\n");
  writeFileSync(join(project, "feature.txt"), "Keyboard shortcut disabled.\n");
  writeFileSync(join(project, "check.mjs"), `import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
assert.equal(readFileSync("feature.txt", "utf8"), ${JSON.stringify("Keyboard shortcut enabled.\n")}, "Expected shortcut value");
`);
  const git = (...args) => f.git("-C", project, ...args);
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "initial demo");

  const task = "001-keyboard-shortcut";
  const folder = join(f.factory, "sprowi/tasks/demo", task);
  mkdirSync(folder, { recursive: true });
  const brief = "# Add a keyboard shortcut to the fixture\n\nEnable the shortcut in feature.txt and check the existing acceptance command.\n";
  writeFileSync(join(folder, "task.md"), brief);
  return { ...f, project, projectGit: git, brief, start: () => f.command("run", "feature", "--for", "demo", "--task", task) };
}

test("GIVEN a registered startup with a committed factory WHEN opening the portfolio before a run THEN its workshop shows its own stations", async (t) => {
  const f = featureFixture(t);

  const open = await f.command("open", "--print");
  assert.equal(open.status, 0, open.stdout + open.stderr);
  const index = readFileSync(join(f.runs, "index.html"), "utf8");
  assert.match(index, /href="workshops\/discovery\.html"/);
  assert.match(index, /href="workshops\/startup-demo\.html"/);
  const demo = readFileSync(join(f.runs, "workshops/startup-demo.html"), "utf8");
  assert.match(demo, /Ready for a run/);
  assert.match(demo, /Build the demo shortcut/);
  assert.match(demo, /href="\.\.\/index\.html"/);
  assert.doesNotMatch(demo, /id="visit-1"/);
  assert.match(demo, /demo\/factory\.yaml · @ [0-9a-f]{12} · workflow feature/);
  assert.match(index, /data-yaml-workflow="discovery"/);
  assert.match(demo, /<button type="button" class="yaml-toggle" data-action="yaml" aria-pressed="true" hidden>Hide YAML<\/button>/);
  assert.equal(existsSync(join(f.root, "prompts.log")), false);
  assert.equal(existsSync(join(f.root, "sandboxes.json")), false);
});

test("GIVEN a startup with its own workshop WHEN Discovery is focused on it THEN the run stays in the Discovery hall", async (t) => {
  const f = featureFixture(t);
  writeFileSync(f.research, JSON.stringify({ sources: [] }));

  const result = await f.command("run", "discovery", "--for", "demo", "--research-file", f.research);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const { run } = readRun(f, result);
  assert.equal(run.workflow, "discovery");
  assert.equal(run.target, "demo");
  const discovery = readFileSync(join(f.runs, "workshops/discovery.html"), "utf8");
  const demo = readFileSync(join(f.runs, "workshops/startup-demo.html"), "utf8");
  assert.ok(discovery.includes(`href="../${run.id}/report.html"`));
  assert.match(discovery, /No usable research sources/);
  assert.match(demo, /Ready for a run/);
  assert.match(demo, /Build the demo shortcut/);
  assert.equal(demo.includes(run.id), false);
});

test("GIVEN a committed startup factory and interface WHEN the owner approves THEN Sprowi uses the pinned startup line even if the hub YAML has changed", async (t) => {
  const f = featureFixture(t);
  const head = f.projectGit("rev-parse", "HEAD");

  const preparation = await f.start();
  assert.equal(preparation.status, 0, preparation.stdout + preparation.stderr);
  const { run, report, html } = readRun(f, preparation);
  assert.equal(run.status, "waiting");
  assert.equal(run.name, "Demo Shortcut Workshop");
  assert.equal(run.target, "demo");
  assert.equal(run.definition.maxRounds, 4);
  assert.equal(run.playbook.path, "demo/factory.yaml");
  assert.equal(run.playbook.revision, head.trim());
  assert.match(run.playbook.source, /maxRounds: 4/);
  assert.ok(html.includes(`demo/factory.yaml · @ ${head.slice(0, 12)}`));
  assert.deepEqual(run.visits.map(({ station }) => station), ["prepare", "approve"]);
  assert.match(html, /Waiting for your decision/);
  assert.match(html, /Build the demo shortcut/);
  assert.match(html, /checks\.shortcut/);
  assert.equal(readFileSync(join(dirname(report), "brief/task.md"), "utf8"), f.brief);
  assert.equal(existsSync(join(f.root, "prompts.log")), false);
  assert.equal(existsSync(join(f.root, "sandboxes.json")), false);
  const workshop = readFileSync(join(f.runs, "workshops/startup-demo.html"), "utf8");
  assert.ok(workshop.includes(`href="../${run.id}/report.html"`));
  assert.match(workshop, /Waiting for your decision/);
  assert.doesNotMatch(workshop, /<(?:div|g) class="sprowi[^"]*"/);

  // An owner can still approve the stored run when editing the hub's next playbook.
  writeFileSync(f.playbook, "workflows: [\n");
  const approval = await f.command("approve", run.id);
  assert.equal(approval.status, 0, approval.stdout + approval.stderr);
  const completed = readRun(f, preparation);
  assert.equal(completed.run.status, "passed");
  assert.deepEqual(completed.run.visits[2].machine, { engine: "claude", model: "claude-opus-5-5", effort: null, maxSteps: 40, source: "factory.yaml" });
  const calls = modelCalls(f);
  assert.ok(calls.length > 0 && calls.every(({ model, maxCostUsd }) => model === "claude-opus-5-5" && maxCostUsd === 1.5), JSON.stringify(calls));
  assert.equal(completed.run.visits[2].usage.calls, calls.length);
  assert.ok(completed.html.includes(`class="run-usage">${calls.length} model calls`));
  assert.ok(completed.run.visits[3].inputs.length && completed.run.visits[3].inputs.every(({ from }) => from === 3));
  assert.match(completed.html, /Ran with/);
  assert.match(completed.html, /workflows\.<wbr>feature\.<wbr>stations\.<wbr>build\.<wbr>model/);
  assert.deepEqual(completed.run.visits.map(({ station }) => station), ["prepare", "approve", "build", "handoff"]);
  assert.match(completed.html, /Verified patch ready/);
  assert.doesNotMatch(completed.html, /<(?:div|g) class="sprowi[^"]*"/);
  const implementation = join(dirname(report), "implementation");
  const outcome = readJson(join(implementation, "result.json"));
  assert.equal(outcome.status, "verified");
  assert.equal(outcome.maxRounds, 4);
  assert.equal(outcome.review.pass, true);
  assert.match(readFileSync(join(implementation, "result.patch"), "utf8"), /^\+Keyboard shortcut enabled\./m);
  assert.match(approval.stdout, /checks\.shortcut: node check\.mjs/);
  const checks = completed.run.visits[2].checks;
  assert.equal(checks.find(({ station }) => station === "verify").status, "passed");
  assert.equal(checks.find(({ station }) => station === "review").status, "passed");
  assert.match(readFileSync(join(f.root, "prompts.log"), "utf8"), /Check the keyboard shortcut with the demo's explicit acceptance command/);
  assert.equal(f.projectGit("rev-parse", "HEAD"), head);
  assert.equal(f.projectGit("status", "--porcelain"), "");
  assert.equal(readFileSync(join(f.project, "feature.txt"), "utf8"), "Keyboard shortcut disabled.\n");
});

test("GIVEN a waiting feature run WHEN the startup revision changes THEN approval stops before starting the sandbox", async (t) => {
  const f = featureFixture(t);
  const preparation = await f.start();
  assert.equal(preparation.status, 0, preparation.stdout + preparation.stderr);
  const { run, report } = readRun(f, preparation);
  assert.equal(run.status, "waiting");
  writeFileSync(join(f.project, "note.txt"), "An independent startup change\n");
  f.projectGit("add", "note.txt");
  f.projectGit("commit", "-qm", "independent startup change");

  const approval = await f.command("approve", run.id);
  assert.equal(approval.status, 1, approval.stdout + approval.stderr);
  const stopped = readRun(f, preparation);
  assert.equal(stopped.run.status, "failed");
  assert.deepEqual(stopped.run.visits.map(({ station }) => station), ["prepare", "approve", "build", "stop"]);
  assert.match(stopped.html, /startup revision changed/);
  assert.equal(existsSync(join(dirname(report), "implementation")), false);
  assert.equal(existsSync(join(f.root, "prompts.log")), false);
  assert.equal(existsSync(join(f.root, "sandboxes.json")), false);
});

for (const scenario of [
  { flag: "omit-review", description: "the review gives no verdict", status: "verified", reason: /no usable verdict/ },
  { flag: "no-feature-change", description: "the agent makes no change", status: "failed", reason: /the patch policy/ },
]) {
  test(`GIVEN ${scenario.description} WHEN the owner approves a feature THEN the Factory refuses a success handoff`, async (t) => {
    const f = featureFixture(t);
    writeFileSync(join(f.root, scenario.flag), "external fake-model behavior");
    const preparation = await f.start();
    assert.equal(preparation.status, 0, preparation.stdout + preparation.stderr);
    const { run, report } = readRun(f, preparation);

    const approval = await f.command("approve", run.id);
    assert.equal(approval.status, 1, approval.stdout + approval.stderr);
    const stopped = readRun(f, preparation);
    assert.equal(stopped.run.status, "failed");
    assert.deepEqual(stopped.run.visits.map(({ station }) => station), ["prepare", "approve", "build", "stop"]);
    assert.match(stopped.run.visits[2].detail, scenario.reason);
    assert.match(stopped.html, /href="implementation\/result\.json"/);
    const implementation = join(dirname(report), "implementation");
    const outcome = readJson(join(implementation, "result.json"));
    assert.equal(outcome.status, scenario.status);
    if (scenario.flag === "no-feature-change") {
      assert.deepEqual(outcome.problems.patchErrors, ["The patch is empty."]);
      assert.equal(readFileSync(join(implementation, "result.patch"), "utf8"), "");
    } else {
      assert.equal(outcome.review, null);
      const checks = stopped.run.visits[2].checks;
      assert.equal(checks.find(({ station }) => station === "review").status, "unavailable");
    }
    assert.equal(f.projectGit("status", "--porcelain"), "");
  });
}
