import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approved, greeting, lineFixture, refuse, section, succeed, visitPanel } from "./factory-line-test-fixture.mjs";

const runs = (f, path) => readFileSync(join(f.factory, "sprowi/runs/_factory", path), "utf8");
const skill = (description, text) => `---\nname: skill\ndescription: ${description}\n---\n\n${text}\n`;

function writeSkill(root, name, files) {
  for (const [path, content] of Object.entries(files)) {
    const target = join(root, "skills", name, path);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, content);
  }
}

function commit(f, message) {
  f.projectGit("add", ".");
  f.projectGit("commit", "-qm", message);
}

const withSkills = (yaml) => yaml
  .replace("skills: [deploy-your-startup]", "skills: [deploy-your-startup, greeting-style]")
  .replace("label: Review the change\n", "label: Review the change\n        skills: [tone]\n");

test("GIVEN skills on two stations WHEN the line runs THEN each call reads only its own pinned skills and the report shows them", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }] }, playbook: withSkills });
  writeSkill(f.project, "greeting-style", { "SKILL.md": skill("Greet like this: calm.", "See references/words.md."), "references/words.md": "Hello\n" });
  commit(f, "add a skill");
  // The startup's own skill wins over the hub's skill of the same name.
  writeSkill(f.factory, "greeting-style", { "SKILL.md": skill("From the hub.", "Never used.") });
  writeSkill(f.factory, "tone", { "SKILL.md": skill("How to judge the tone.", "Read it aloud.") });

  await succeed(f.start());
  const { id, html } = f.read();
  const approval = visitPanel(html, 3);
  for (const name of ["deploy-your-startup", "greeting-style", "tone"]) assert.ok(approval.includes(`href="skills/${name}/SKILL.md"`), "The owner sees " + name + " before approving.");
  // What the owner approved stays, even when the skill is edited afterwards.
  writeSkill(f.factory, "tone", { "SKILL.md": skill("Changed.", "Changed after the brief.") });
  await succeed(f.command("approve", id));

  const calls = Object.fromEntries(f.calls().map((call) => [call.mode, call]));
  assert.deepEqual(calls.plan.skills, []);
  assert.doesNotMatch(calls.plan.prompt, /SKILL\.md/);
  assert.deepEqual(calls.build.skills.map(({ name }) => name), ["deploy-your-startup", "greeting-style"]);
  assert.match(calls.build.prompt, /- greeting-style: Greet like this: calm\./);
  assert.equal(calls.build.skills[1].files["references/words.md"], "Hello\n");
  assert.deepEqual(calls.review.skills.map(({ name, offered }) => [name, offered]), [["tone", ["tone"]]], "The builder's skills are gone.");
  assert.match(calls.review.skills[0].files["SKILL.md"], /Read it aloud/);

  const done = f.read();
  const build = done.run.visits.find(({ station }) => station === "implement");
  assert.deepEqual(build.machine.skills, ["deploy-your-startup", "greeting-style"]);
  assert.deepEqual(build.inputs.filter(({ kind }) => kind === "skill").map(({ name }) => name), build.machine.skills);
  assert.equal(done.run.skills.find(({ name }) => name === "greeting-style").source, "demo/skills/greeting-style");
  assert.match(visitPanel(done.html, build.id), /deploy-your-startup, greeting-style[\s\S]*implement\.<wbr>skills/);

  // Editing a skill is a change of settings like any other.
  const check = await succeed(f.command("check", "--for", "demo"));
  assert.match(check.stdout, /review · Skills: text changed {2}\(workflows\.feature\.stations\.review\.skills\)/);
});

for (const [reason, prepare, message] of [
  ["that exists nowhere", () => {}, /stations\.implement\.skills: no skill greeting-style\. Add it as skills\/greeting-style\/SKILL\.md to demo or this hub/],
  ["with a link to another file", (f) => {
    writeSkill(f.factory, "greeting-style", { "SKILL.md": skill("Linked.", "See secret.txt.") });
    symlinkSync("/etc/hosts", join(f.factory, "skills/greeting-style/secret.txt"));
  }, /skills\/greeting-style: a skill may only contain regular files/],
]) {
  test(`GIVEN a skill ${reason} WHEN preparing a run THEN it stops before any model call`, async (t) => {
    const f = lineFixture(t, { playbook: (yaml) => yaml.replace("[deploy-your-startup]", "[greeting-style]") });
    prepare(f);
    await refuse(f.start(), message);
    assert.deepEqual(f.calls(), []);
  });
}

test("GIVEN a pinned skill that changed on disk WHEN the owner approves THEN the station refuses it", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }] } });
  await succeed(f.start());
  const { id, directory } = f.read();
  writeFileSync(join(directory, "skills/deploy-your-startup/SKILL.md"), "Do something else.\n");
  await refuse(f.command("approve", id), /The pinned skill deploy-your-startup changed/);
  assert.equal(f.calls().some(({ mode }) => mode === "build"), false);
});

// A second line beside the shipped one, with its own name and station IDs.
const bugfix = (yaml) => {
  const feature = yaml.slice(yaml.indexOf("  feature:\n"));
  return yaml.trimEnd() + "\n\n" + feature.replace("  feature:\n", "  bugfix:\n").replace("maxRounds: 3", "maxRounds: 1")
    .replace("      implement:\n", "      repair:\n").replaceAll("to: implement,", "to: repair,");
};

test("GIVEN a startup with a line of its own name WHEN it runs, stops and resumes THEN it has its own hall, comparison and settings", async (t) => {
  const f = lineFixture(t, { playbook: bugfix, script: { build: [{ files: greeting([], "Nope") }, { files: greeting() }, { files: greeting() }] } });
  const run = (workflow) => f.command("run", workflow, "--for", "demo", "--task", "001-greeting");
  await succeed(run("bugfix"));
  const { id } = f.read();
  await refuse(f.command("approve", id), /factory resume/);
  await succeed(f.command("resume", id));
  const fixed = f.read().run;
  assert.equal(fixed.workflow, "bugfix");
  assert.equal(fixed.status, "passed");
  assert.ok(fixed.settings.values.some(({ path }) => path === "workflows.bugfix.stations.repair.model"));

  await succeed(run("feature"));
  await succeed(f.command("approve", f.read().id));
  assert.equal(f.read().run.settings.previous, undefined, "Another line is no earlier run of this one.");
  assert.match(section(runs(f, "workshops/startup-demo__bugfix.html"), "comparison"), /1 1 task, 1 resumed 1 of 1 0 of 1/);
  assert.match(section(runs(f, "workshops/startup-demo.html"), "comparison"), /1 1 task 1 of 1 1 of 1/);
  assert.match(runs(f, "index.html"), /demo · bugfix/);
  const check = await succeed(f.command("check", "--for", "demo"));
  assert.match(check.stdout, /Settings of feature [a-f0-9]{12}\nUnchanged since the last run\.[\s\S]*Settings of bugfix [a-f0-9]{12}\nUnchanged/);

  await refuse(run("chores"), /demo has no workflow chores\. Available: discovery, feature, bugfix/);
  assert.equal(existsSync(join(f.factory, "sprowi/runs/_factory/workshops/startup-demo__chores.html")), false);
});
