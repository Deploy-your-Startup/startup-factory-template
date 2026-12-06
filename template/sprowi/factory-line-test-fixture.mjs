import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixture } from "./discovery-test-fixture.mjs";

export const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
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
export const ids = ["greeting-names-the-visitor", "empty-name"];
// What the scripted engine writes: the product, and one test per listed tag.
export const greeting = (tags = ids, value = "Hello") => ({ "greeting.txt": `${value}\n`, "cases.json": JSON.stringify(tags) });
export const finding = { rule: "Scope", file: "greeting.txt", problem: "The greeting <b>shouts</b>.", fix: "Use a calm greeting." };

// A startup whose check writes a real JUnit file, and an engine that follows a
// script: plan, build and review each take the next entry of their list.
export function lineFixture(t, { script = {}, brief = scenarios, report = true, playbook } = {}) {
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
const option = (name) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null;
const [model, effort, maxSteps] = ["--model", "--effort", "--max-turns"].map(option);
const diff = execFileSync("git", ["diff", "HEAD"], { encoding: "utf8" });
// Like a real engine, it opens the skill files its prompt names.
const skills = [...prompt.matchAll(/^  (\\/.+\\/skills\\/([a-z0-9-]+))\\/SKILL\\.md$/gm)].map(([, folder, name]) => ({
  name, files: Object.fromEntries(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => [(entry.parentPath + "/" + entry.name).slice(folder.length + 1), readFileSync(entry.parentPath + "/" + entry.name, "utf8")])),
  offered: readdirSync(dirname(folder)),
}));
appendFileSync(${JSON.stringify(join(f.root, "calls.log"))}, JSON.stringify({ mode, model, effort, maxSteps, skills, prompt, diff }) + "\\n");
for (const [path, content] of Object.entries(step.files ?? {})) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}
for (const event of step.events ?? []) console.log(JSON.stringify(event));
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

export const stations = (run) => run.visits.map(({ station }) => station);
export const visitPanel = (html, id) => new RegExp(`<article[^>]*id="visit-${id}"[\\s\\S]*?</article>`).exec(html)[0];
const plain = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
export const section = (html, heading) => plain(new RegExp(`<section class="tuning" aria-labelledby="${heading}-heading">[\\s\\S]*?</section>`).exec(html)?.[0] ?? "");
export const measurements = (html) => plain(/<section class="measurements"[\s\S]*?<\/section>/.exec(html)[0]);

export async function succeed(promise) {
  const result = await promise;
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result;
}

export async function refuse(promise, reason) {
  const result = await promise;
  assert.equal(result.status, 1, result.stdout + result.stderr);
  if (reason) assert.match(result.stderr, reason);
  return result;
}

// Prepares the brief, approves it and returns the run as it ended.
export async function approved(f, outcome = succeed, reason) {
  await succeed(f.start());
  const result = await outcome(f.command("approve", f.read().id), reason);
  return { ...f.read(), result };
}
