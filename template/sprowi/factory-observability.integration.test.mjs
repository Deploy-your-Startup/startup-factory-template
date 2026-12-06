import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approved, greeting, lineFixture, refuse, section, succeed, visitPanel } from "./factory-line-test-fixture.mjs";

const call = (id, name, input) => ({ type: "tool_use", id, name, input });
const says = (...content) => ({ type: "assistant", message: { content } });

// The startup of the fixture with a setup command and a script of its own.
function connected(t, options, { setup = "console.log('tools are ready')" } = {}) {
  const f = lineFixture(t, options);
  writeFileSync(join(f.project, "prepare.mjs"), setup + ";\n");
  writeFileSync(join(f.project, "size.mjs"), "import { readFileSync } from 'node:fs';\nconsole.log('greeting has ' + readFileSync('greeting.txt').length + ' bytes');\n");
  const path = join(f.project, "startup-interface.yaml");
  writeFileSync(path, readFileSync(path, "utf8").replace("actions:\n", `  docs.unused: { path: docs/testing.md }
actions:
  setup.tools: { argv: [node, prepare.mjs] }
  checks.size: { argv: [node, size.mjs] }
`));
  f.projectGit("add", ".");
  f.projectGit("commit", "-qm", "Connect the startup");
  return f;
}

test("GIVEN a startup with its own script WHEN the line calls it THEN the run keeps what every step printed and what the model did", async (t) => {
  const f = connected(t, { script: { build: [{ files: greeting(), events: [
    says({ type: "text", text: "I read the <b>task</b> first." }, call("1", "Read", { file_path: "greeting.txt" })),
    says(call("2", "Bash", { command: "node check.mjs" })),
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "2", is_error: true, content: "no greeting" }] } },
    says(call("3", "Write", { file_path: "greeting.txt" })),
  ] }] } });
  const check = await succeed(f.command("check", "--for", "demo"));
  assert.match(check.stdout, /checks\.size +node size\.mjs {2}→ Run checks and prove scenarios\n/);
  assert.match(check.stdout, /docs\.unused +docs\/testing\.md {2}→ no station uses it/);

  const { run, html, directory } = await approved(f);
  const visit = (station) => run.visits.find((item) => item.station === station);
  const text = (path) => readFileSync(join(directory, path), "utf8");
  const verify = visit("verify");
  assert.match(text(verify.setup[0].log), /^\$ node prepare\.mjs\ntools are ready/);
  assert.match(text(verify.checks.find(({ label }) => label === "checks.size").log), /greeting has 6 bytes/);
  assert.match(visitPanel(html, verify.id), /checks\.size[\s\S]*greeting has 6 bytes/);

  // The same pinned file goes from the preparation to the owner and the checks.
  const made = visit("prepare").outputs.find(({ kind }) => kind === "interface");
  for (const station of ["approve", "verify"]) {
    assert.equal(visit(station).inputs.find(({ kind }) => kind === "interface").sha256, made.sha256);
  }
  assert.match(section(html, "interface"), /checks\.size node size\.mjs Run checks[\s\S]*docs\.unused docs\/testing\.md No station uses it/);

  const { activity, id } = visit("implement");
  assert.deepEqual([activity.steps, activity.commands, activity.edits, activity.failed], [4, 1, 1, 1]);
  assert.equal(text(activity.log), "  1  says   I read the <b>task</b> first.\n  2  read   greeting.txt\n  3  run    node check.mjs  [failed]\n  4  edit   greeting.txt\n");
  const panel = visitPanel(html, id);
  assert.match(panel, /What the model did · 4 steps · 1 command · 1 file changed · 1 failed/);
  assert.match(panel, /I read the &lt;b&gt;task/);
  assert.match(panel, /Not opened: skill deploy-your-startup/);
  assert.equal(visit("review").activity, undefined, "Events without a readable step are unknown, not zero steps.");
});

test("GIVEN a setup that fails WHEN the line prepares the sandbox THEN the station shows what it printed", async (t) => {
  const f = connected(t, { script: { build: [{ files: greeting() }] } }, { setup: "console.error('registry is down'); process.exit(3)" });
  await refuse(f.start());
  const { run, html, directory } = f.read();
  const failed = run.visits.find(({ setup }) => setup?.[0].status === "failed");
  assert.match(readFileSync(join(directory, failed.setup[0].log), "utf8"), /registry is down/);
  assert.match(visitPanel(html, failed.id), /Prepare agent sandbox[\s\S]*registry is down/);
});

// Both stand-ins print events in the format of the real CLI and then build.
for (const [engine, events] of [
  ["codex", [
    { type: "item.completed", item: { type: "command_execution", command: "cat docs/testing.md", exit_code: 0 } },
    { type: "item.completed", item: { type: "file_change", changes: [{ path: "greeting.txt", kind: "update" }, { path: "cases.json", kind: "add" }] } },
    { type: "item.completed", item: { type: "agent_message", text: "Done." } },
    { type: "turn.completed", usage: { input_tokens: 40, output_tokens: 20 } },
  ]],
  ["opencode", [
    { type: "tool_use", part: { tool: "bash", state: { status: "completed", input: { command: "cat docs/testing.md" } } } },
    { type: "tool_use", part: { tool: "write", state: { status: "completed", input: { filePath: "greeting.txt" } } } },
    { type: "tool_use", part: { tool: "write", state: { status: "completed", input: { filePath: "cases.json" } } } },
    { type: "text", part: { text: "Done." } },
    { type: "step_finish", part: { tokens: { input: 40, output: 20 } } },
  ]],
]) {
  test(`GIVEN a build with ${engine} WHEN the line runs THEN its steps are readable too`, async (t) => {
    const f = lineFixture(t, { playbook: (yaml) => yaml.replace(/(label: Build the change\n[\s\S]*?)engine: claude\n\s+model: \S+/, `$1engine: ${engine}`)
      .replace("claude: { costUsd: 5 }", engine === "codex" ? "claude: { costUsd: 5 }\n      codex: { tokens: 1000 }" : "claude: { costUsd: 5 }\n      opencode: { costUsd: 1 }") });
    f.executable(engine, `import { writeFileSync } from "node:fs";
for (const [path, content] of Object.entries(${JSON.stringify(greeting())})) writeFileSync(path, content);
for (const event of ${JSON.stringify(events)}) console.log(JSON.stringify(event));
`);
    const { run, directory } = await approved(f);
    const { activity } = run.visits.find(({ station }) => station === "implement");
    assert.deepEqual([activity.steps, activity.commands, activity.edits], [4, 1, 2]);
    assert.match(readFileSync(join(directory, activity.log), "utf8"), /run +cat docs\/testing\.md\n[\s\S]*edit +cases\.json\n[\s\S]*says +Done\./);
  });
}
