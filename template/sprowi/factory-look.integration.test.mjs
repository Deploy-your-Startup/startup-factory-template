import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixture } from "./discovery-test-fixture.mjs";
import { approved, finding, greeting, lineFixture, refuse, stations, succeed } from "./factory-line-test-fixture.mjs";

// What the page reads when it stages a run. A browser test of the motion itself
// would need a dependency this repository does not have.
const attributes = (tag) => Object.fromEntries([...tag.matchAll(/\sdata-([a-z-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
const all = (html, pattern) => [...html.matchAll(pattern)].map(([tag]) => attributes(tag));
const hall = (html) => ({
  run: all(html, /<section class="run"[^>]*>/g)[0],
  rocket: all(html, /<div class="pallet"[^>]*>/g)[0],
  work: Object.fromEntries(all(html, /<a class="hall-station[^>]*>/g).map(({ label, work }) => [label, work])),
  working: all(html, /<a class="hall-station[^>]*>/g).filter(({ working }) => working === "true").map(({ label }) => label),
  visits: all(html, /<a href="#visit-\d+" data-visit=[^>]*>/g),
  sign: /<text class="big"[^>]*>([^<]*)</.exec(html)[1],
});
// The rocket after each visit. The hull is base, core and top.
const rocket = (html) => hall(html).visits.map(({ workpiece, parts }) => `${workpiece} ${parts}`.trim().replace("base core top fins nose", "complete").replace("base core top", "hull"));

// The shipped feature line under other station IDs, with a second review before the handoff.
const names = { prepare: "intake", "plan-review": "advice", approve: "consent", implement: "forge", verify: "proof", review: "critic", rework: "again", handoff: "pad", stop: "end" };
function renamed(yaml, look = "", stationLook = "") {
  const [shared, feature] = yaml.split("  feature:\n");
  return shared + "  feature:\n" + feature
    .replace(/^ {6}([a-z-]+):$/gm, (line, id) => `      ${names[id]}:`)
    .replace(/\b(to|entry): ([a-z-]+)/g, (text, key, id) => `${key}: ${names[id]}`)
    .replace("    maxRounds: 3\n", `    maxRounds: 3\n${look}`)
    .replace("passed: { to: pad, artifact: Verified patch }", "passed: { to: critic-two, artifact: Reviewed patch }")
    .replace("      again:\n", `      critic-two:
        uses: sprowi.review
        label: Second opinion
${stationLook}        on:
          passed: { to: pad, artifact: Twice reviewed patch }
          findings: { to: again, artifact: Review findings }
          failed: { to: end, artifact: Review failure }
      again:
`);
}

test("GIVEN a playbook without any look WHEN its run needs a second round THEN the rocket is built up, loses its checks and is counted down", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting([]) }, { files: greeting() }] } });

  await succeed(f.start());
  const waiting = hall(f.read().html);
  assert.deepEqual(waiting.working, ["Approve the brief"], "Only the station the run waits at works.");
  assert.deepEqual([waiting.rocket.work, waiting.rocket.working, waiting.rocket.parts, waiting.rocket.flight], ["stamp", "true", "", "false"]);

  await succeed(f.command("approve", f.read().id));
  const { run, html } = f.read();
  assert.deepEqual(stations(run).slice(3), ["implement", "verify", "rework", "implement", "verify", "review", "handoff"]);
  assert.deepEqual(rocket(html), ["plan", "plan", "plan", "assembly hull", "assembly hull", "assembly", "assembly hull", "assembly hull fins", "ready complete", "ready complete"]);
  const scene = hall(html);
  assert.deepEqual(scene.visits.slice(3, 7).map(({ during }) => during), ["", "base core top", "base core top", ""], "The second round builds the hull again.");
  assert.equal(scene.run["run-id"], run.id);
  assert.deepEqual([scene.run.launch, scene.run.opening, scene.run.countdown], ["true", "rise", "5"]);
  assert.deepEqual([scene.rocket.flight, scene.rocket.finale, scene.rocket.working], ["true", "liftoff", "false"]);
  assert.deepEqual(Object.values(scene.work), ["scan", "inspect", "stamp", "build", "test", "inspect", "none", "repair", "none"]);
  assert.equal(scene.sign, "STARTUP WORKS");
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; script-src 'sha256-[^']+'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"/);
  assert.match(html, /prefers-reduced-motion: reduce\) \{\s+\*, \*::before, \*::after \{ animation: none !important/);
});

test("GIVEN renamed stations, a second review and an own look WHEN the line runs THEN the hall follows the file and the settings stay the same", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }, { files: greeting() }, { files: greeting() }], review: [{}, { findings: [finding] }] }, playbook: (yaml) => renamed(yaml) });
  const plain = await approved(f);
  assert.deepEqual(stations(plain.run).slice(3), ["forge", "proof", "critic", "critic-two", "again", "forge", "proof", "critic", "critic-two", "pad"]);
  assert.deepEqual(rocket(plain.html).slice(3), ["assembly hull", "assembly hull fins", "assembly hull fins", "assembly hull fins", "assembly", "assembly hull", "assembly hull fins", "assembly hull fins", "ready complete", "ready complete"]);
  assert.equal(hall(plain.html).rocket.flight, "true");

  writeFileSync(join(f.project, "factory.yaml"), renamed(readFileSync(join(f.factory, "factory.yaml"), "utf8"),
    "    look: { opening: none, countdown: 3, finale: fireworks, sign: Tea & rockets }\n", "        look: { icon: shield, short: 2nd opinion, work: think }\n"));
  f.projectGit("commit", "-qam", "another look");
  assert.match((await succeed(f.command("check", "--for", "demo"))).stdout, /Unchanged since the last run/);

  const { run, html } = await approved(f);
  const scene = hall(html);
  assert.equal(run.settings.fingerprint, plain.run.settings.fingerprint, "A look is not a setting.");
  assert.deepEqual([scene.run.opening, scene.run.countdown, scene.rocket.finale], ["none", "3", "fireworks"]);
  assert.equal(scene.sign, "TEA &amp; ROCKETS");
  assert.equal(scene.work["Second opinion"], "think");
  assert.equal(scene.work["Review the change"], "inspect");
});

test("GIVEN a line without plan review that builds in one station WHEN its patch is verified THEN the rocket is finished there and stays with finale none", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }] }, playbook: () => `version: 1
name: Small works
workflows:
  feature:
    entry: brief
    maxRounds: 1
    look: { countdown: 0, finale: none }
    stations:
      brief:
        uses: feature.prepare
        label: Brief
        on: { ready: { to: ok, artifact: Brief }, failed: { to: halt, artifact: Failure } }
      ok:
        uses: factory.approval
        label: Approve
        on: { approved: { to: all-in-one, artifact: Approved brief } }
      all-in-one:
        uses: sprowi.feature
        label: Build
        on: { passed: { to: done, artifact: Patch }, failed: { to: halt, artifact: Failure } }
      done: { uses: factory.handoff, label: Done }
      halt: { uses: factory.stop, label: Halt }
` });

  const { html } = await approved(f);
  const scene = hall(html);
  assert.deepEqual(rocket(html), ["plan", "plan", "ready complete", "ready complete"]);
  assert.deepEqual([scene.visits[2].during, scene.visits[2].adds], ["", "base core top fins nose"]);
  assert.deepEqual([scene.run.launch, scene.run.countdown, scene.rocket.flight], ["true", "0", "false"]);
  assert.match(html, /Verified patch ready/);
});

test("GIVEN a run that stops after its last round WHEN the owner resumes it THEN the halted rocket goes on and no stopped run lifts off", async (t) => {
  const f = lineFixture(t, { script: { build: [{ files: greeting() }], review: [{ silent: true }] } });
  const stopped = await approved(f, refuse, /no usable verdict/);
  assert.equal(rocket(stopped.html).at(-1), "halt hull fins");
  assert.deepEqual([hall(stopped.html).run.launch, hall(stopped.html).rocket.flight], ["false", "false"]);

  await succeed(f.command("resume", stopped.id));
  assert.deepEqual(rocket(f.read().html).slice(-3), ["halt hull fins", "ready complete", "ready complete"]);
  assert.equal(hall(f.read().html).rocket.flight, "true");
});

// The shipped line with more build stations. They stand at the end of the file, the
// last one first, so only the routes tell their order.
const moreBuilds = (ids, retry) => (yaml) => yaml
  .replace("patched: { to: verify, artifact: Candidate patch }", `patched: { to: ${ids[0]}, artifact: First piece }`)
  .replace("retry: { to: implement,", `retry: { to: ${retry},`).trimEnd() + "\n" + ids.map((id, index) => `      ${id}:
        uses: sprowi.implement
        label: Build ${id}
        on:
          patched: { to: ${ids[index + 1] ?? "verify"}, artifact: Next piece }
          failed: { to: stop, artifact: Build failure }
`).reverse().join("");
const visited = (html) => hall(html).visits.map(({ adds }, index) => [rocket(html)[index], adds]);

for (const { builds, retry, first, again } of [
  {
    builds: ["shop"], retry: "implement",
    first: [["assembly base core", "base core"], ["assembly hull", "top"]],
    again: [["assembly", ""], ["assembly base core", "base core"], ["assembly hull", "top"]],
  },
  {
    builds: ["shop", "garden"], retry: "shop",
    first: [["assembly base", "base"], ["assembly base core", "core"], ["assembly hull", "top"]],
    again: [["assembly base", ""], ["assembly base core", "core"], ["assembly hull", "top"]],
  },
]) {
  test(`GIVEN ${builds.length + 1} build stations WHEN a check sends the work back to ${retry} THEN they share the hull and only what is built again comes off`, async (t) => {
    const script = { build: [...first.map(() => ({ files: greeting([]) })), { files: greeting() }] };
    const { run, html } = await approved(lineFixture(t, { playbook: moreBuilds(builds, retry), script }));
    const round = ["implement", ...builds];
    assert.deepEqual(stations(run).slice(3), [...round, "verify", "rework", ...round.slice(round.indexOf(retry)), "verify", "review", "handoff"]);
    assert.deepEqual(visited(html).slice(3), [
      ...first, ["assembly hull", "fins"], ...again,
      ["assembly hull fins", "fins"], ["ready complete", "nose"], ["ready complete", ""],
    ]);
  });
}

test("GIVEN two build stations WHEN the second one stops and the owner resumes THEN the first one's part stays on the rocket", async (t) => {
  const f = lineFixture(t, { playbook: moreBuilds(["shop"], "implement"), script: { build: [{ files: greeting([]) }, { cost: 100 }, { files: greeting() }] } });
  const stopped = await approved(f, refuse);
  assert.deepEqual(visited(stopped.html).slice(3), [["assembly base core", "base core"], ["assembly base core", "top"], ["halt base core", ""]]);
  await succeed(f.command("resume", stopped.id));
  const { run, html } = f.read();
  assert.deepEqual(stations(run).slice(6), ["shop", "verify", "review", "handoff"]);
  assert.deepEqual(visited(html).slice(6), [["assembly hull", "top"], ["assembly hull fins", "fins"], ["ready complete", "nose"], ["ready complete", ""]]);
});

for (const workflow of ["discovery", "idea-hunt"]) {
  test(`GIVEN a Discovery line called ${workflow} WHEN its run waits for a choice THEN its rocket is a concept that stays`, async (t) => {
    const f = fixture();
    t.after(f.close);
    const playbook = join(f.factory, "factory.yaml");
    writeFileSync(playbook, readFileSync(playbook, "utf8").replace("  discovery:\n", `  ${workflow}:\n`));
    f.git("-C", f.factory, "commit", "-qam", "name the line", "--allow-empty");
    const { stdout } = await succeed(f.sprowi(["factory", "run", workflow, "--research-file", f.research]));
    const html = readFileSync(/^FACTORY_REPORT (.+)$/m.exec(stdout)[1], "utf8");
    assert.deepEqual(rocket(html), ["plan", "concept complete", "concept complete"]);
    assert.deepEqual(Object.values(hall(html).work), ["scan", "think", "stamp", "none"]);
    assert.deepEqual(hall(html).working, ["Choose an idea"]);
    assert.equal(hall(html).run.launch, "false");
  });
}

// The shipped workflows plus a line with its own name, stations and look at the end of the file.
const repairs = (yaml) => `${yaml.trimEnd()}\n\n  repairs:\n` +
  renamed(yaml, "    look: { countdown: 4, finale: fireworks, sign: Bug garage }\n").split("  feature:\n")[1];

test("GIVEN another line at the end of the file WHEN it runs THEN it lifts off with its own look and its hall marks its own YAML", async (t) => {
  const f = lineFixture(t, { playbook: repairs, script: { build: [{ files: greeting() }] } });
  await succeed(f.command("run", "repairs", "--for", "demo", "--task", "001-greeting"));
  await succeed(f.command("approve", f.read().id));
  const { run, html } = f.read();
  assert.equal(run.workflow, "repairs");
  assert.deepEqual(stations(run), ["intake", "advice", "consent", "forge", "proof", "critic", "critic-two", "pad"]);
  const { run: page, rocket: shown, sign } = hall(html);
  assert.deepEqual([page.launch, page.countdown, shown.flight, shown.finale, sign], ["true", "4", "true", "fireworks", "BUG GARAGE"]);
  const workshop = readFileSync(join(f.factory, "sprowi/runs/_factory/workshops/startup-demo__repairs.html"), "utf8");
  for (const drawn of [html, workshop]) {
    assert.deepEqual(all(drawn, /<span class="yaml-workflow"[^>]*>/g).filter(({ focus }) => focus === "true").map((block) => block["yaml-workflow"]), ["repairs"]);
    const own = drawn.slice(drawn.indexOf('data-yaml-workflow="repairs"'));
    assert.equal(all(drawn, /<a class="yaml-station"[^>]*>/g).length, 10);
    assert.equal(all(own, /<a class="yaml-station"[^>]*>/g).length, 10);
  }
});

const line = (look) => (yaml) => yaml.replace("  feature:\n", `  feature:\n    look: ${look}\n`);
for (const [look, reason] of [
  ["{ countdown: 11 }", /workflows\.feature\.look\.countdown: expected whole seconds from 0 to 10\./],
  ["{ countdown: 2.5 }", /workflows\.feature\.look\.countdown: expected whole seconds/],
  ["{ finale: parade }", /workflows\.feature\.look\.finale: use one of liftoff, fireworks, none\./],
  ["{ opening: curtain }", /workflows\.feature\.look\.opening: use one of rise, none\./],
  ["{ sign: A sign that is far too long }", /workflows\.feature\.look\.sign: expected a name of 1–16 characters\./],
  ["{ colour: red }", /workflows\.feature\.look: unknown field colour\./],
  ["loud", /workflows\.feature\.look: expected a mapping\./],
]) {
  test(`GIVEN the workflow look ${look} WHEN checking the playbook THEN the Factory names the place and the valid values`, async (t) => {
    await refuse(lineFixture(t, { playbook: line(look) }).command("check", "--for", "demo"), reason);
  });
}

test("GIVEN a work animation that does not exist or a countdown without a handoff WHEN checking the playbook THEN the Factory refuses it", async (t) => {
  const f = lineFixture(t);
  const path = join(f.factory, "factory.yaml");
  const yaml = readFileSync(path, "utf8");
  writeFileSync(path, yaml.replace("uses: sprowi.verify\n", "uses: sprowi.verify\n        look: { work: dance }\n"));
  await refuse(f.command("check"), /workflows\.feature\.stations\.verify\.look\.work: use one of scan, think, stamp, build, test, inspect, repair, none\./);
  writeFileSync(path, yaml.replace("  discovery:\n", "  discovery:\n    look: { countdown: 5 }\n"));
  await refuse(f.command("check"), /workflows\.discovery\.look\.countdown: only a line with a factory\.handoff station has a lift-off\./);
  writeFileSync(path, yaml.replace("  discovery:\n", "  discovery:\n    look: { sign: Idea works }\n"));
  await succeed(f.command("check"));
});
