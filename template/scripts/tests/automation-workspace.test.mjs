import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, existsSync, rmSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
function fixture(t) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), "automation-test-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const origin = join(base, "origin.git"), source = join(base, "factory");
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" };
  function run(cwd, cmd, args, ok = true) {
    const r = spawnSync(cmd, args, { cwd, env, encoding: "utf8", timeout: 30000 });
    if (ok) assert.equal(r.status, 0, r.stderr + r.stdout); return r;
  }
  run(base, "git", ["init", "--bare", "--initial-branch=main", origin]);
  run(base, "git", ["clone", origin, source]);
  mkdirSync(join(source, "scripts"));
  for (const f of ["automation.sh", "automation-workspace.mjs"]) copyFileSync(new URL("../" + f, import.meta.url), join(source, "scripts", f));
  writeFileSync(join(source, ".gitignore"), "state/\n"); writeFileSync(join(source, "owner.json"), '{"language":"Owner language"}');
  run(source, "git", ["add", "."]); run(source, "git", ["commit", "-m", "baseline"]); run(source, "git", ["push", "origin", "main"]);
  const runner = join(base, "factory-automation", "discovery");
  const invoke = (...args) => run(source, "bash", ["scripts/automation.sh", ...args], false);
  return { source, runner, origin, base, run, invoke };
}
test("GIVEN dirty development work WHEN preparing and running automation THEN remote main and private history are isolated and retained", (t) => {
  const f = fixture(t);
  f.run(f.source, "git", ["switch", "-c", "work"]);
  writeFileSync(join(f.source, "owner.json"), 'unfinished owner work');
  mkdirSync(join(f.source, "state")); writeFileSync(join(f.source, "state/history.json"), 'private history');
  let r = f.invoke("prepare", "discovery", "--seed", "state"); assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(f.runner, "owner.json"), "utf8"), '{"language":"Owner language"}');
  assert.equal(readFileSync(join(f.runner, "state/history.json"), "utf8"), 'private history');
  writeFileSync(join(f.runner, "state/history.json"), 'new runner history');
  r = f.invoke("prepare", "discovery", "--seed", "state"); assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(f.runner, "state/history.json"), "utf8"), 'new runner history');
  r = f.invoke("run", "discovery", "--", "node", "-e", 'require("fs").writeFileSync("state/result", process.cwd())'); assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(f.runner, "state/result"), "utf8"), f.runner);
  assert.equal(readFileSync(join(f.source, "owner.json"), "utf8"), 'unfinished owner work');
  assert.equal(f.run(f.source, "git", ["branch", "--show-current"]).stdout.trim(), "work");
  r = f.invoke("run", "marketing", "--", "node", "-e", 'process.exit(7)'); assert.equal(r.status, 7);
  assert.ok(!existsSync(join(f.base, "factory-automation/marketing.lock")));
});
test("GIVEN owner data or an unsafe destination WHEN preparing THEN the runner refuses without overwriting", (t) => {
  const f = fixture(t);
  for (const name of ["../escape", "", "a/b"]) assert.notEqual(f.invoke("prepare", name).status, 0);
  assert.notEqual(f.invoke("prepare", "discovery", "--seed", "owner.json").status, 0);
  mkdirSync(join(f.source, "state")); symlinkSync(join(f.source, "owner.json"), join(f.source, "state/link"));
  assert.notEqual(f.invoke("prepare", "discovery", "--seed", "state").status, 0);
  assert.equal(existsSync(f.runner), false);
  mkdirSync(f.runner, { recursive: true }); writeFileSync(join(f.runner, "keep"), "owner");
  assert.notEqual(f.invoke("prepare", "discovery").status, 0);
  assert.equal(readFileSync(join(f.runner, "keep"), "utf8"), "owner");
});
test("GIVEN runner edits, unpublished commits or a concurrent run WHEN starting THEN automation fails closed", (t) => {
  const f = fixture(t); assert.equal(f.invoke("prepare", "discovery").status, 0);
  writeFileSync(join(f.runner, "owner.json"), "local runner edit");
  assert.notEqual(f.invoke("run", "discovery", "--", "true").status, 0);
  f.run(f.runner, "git", ["add", "."]); f.run(f.runner, "git", ["commit", "-m", "unpublished"]);
  assert.match(f.invoke("prepare", "discovery").stderr, /unpublished commits/);
  mkdirSync(f.runner + ".lock");
  assert.match(f.invoke("prepare", "discovery").stderr, /locked/);
  assert.ok(existsSync(f.runner + ".lock"));
});

test("GIVEN a newer remote default branch WHEN preparing again THEN only the automation clone advances", (t) => {
  const f = fixture(t); assert.equal(f.invoke("prepare", "discovery").status, 0);
  const writer = join(f.base, "writer"); f.run(f.base, "git", ["clone", f.origin, writer]);
  writeFileSync(join(writer, "new-rule"), "remote update");
  f.run(writer, "git", ["add", "."]); f.run(writer, "git", ["commit", "-m", "remote change"]); f.run(writer, "git", ["push", "origin", "main"]);
  assert.equal(f.invoke("prepare", "discovery").status, 0);
  assert.equal(readFileSync(join(f.runner, "new-rule"), "utf8"), "remote update");
  assert.equal(existsSync(join(f.source, "new-rule")), false);
});
