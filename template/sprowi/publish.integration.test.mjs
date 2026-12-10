import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { copyFileSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { publishPatch } from "./publish.mjs";

test(`GIVEN an installed App with SPROWI options WHEN publishing a verified patch THEN real Git receives the patch and a draft PR uses its bot identity`, async () => {
  const directory = mkdtempSync(join(tmpdir(), "sprowi-publish-test-"));
  const previousEnvironment = { ...process.env };
  const previousFetch = globalThis.fetch;
  const realGit = spawnSync("which", ["git"], { encoding: "utf8" }).stdout.trim();
  const runGit = (cwd, ...args) => {
    const result = spawnSync(realGit, args, { cwd, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  try {
    // GIVEN real local Git repositories and a synthetic App key; only GitHub is a stand-in.
    const repository = join(directory, "repository");
    const remote = join(directory, "remote.git");
    const bin = join(directory, "bin");
    const task = join(directory, "task");
    for (const path of [repository, bin, task]) mkdirSync(path);
    runGit(directory, "init", "--bare", remote);
    runGit(repository, "init", "-b", "main");
    runGit(repository, "config", "user.name", "Test owner");
    runGit(repository, "config", "user.email", "owner@example.invalid");
    runGit(repository, "config", "commit.gpgsign", "false");
    runGit(repository, "config", "core.hooksPath", "/dev/null");
    writeFileSync(join(repository, "feature.txt"), "before\n");
    runGit(repository, "add", ".");
    runGit(repository, "commit", "-m", "baseline");
    const baseCommit = runGit(repository, "rev-parse", "HEAD");
    runGit(repository, "remote", "add", "origin", remote);
    runGit(repository, "config", `url.file://${remote}.insteadOf`, "https://github.com/example/demo.git");
    writeFileSync(join(repository, "feature.txt"), "after\n");
    const patch = join(directory, "verified.patch");
    writeFileSync(patch, runGit(repository, "diff") + "\n");
    runGit(repository, "add", "feature.txt");
    const verifiedTree = runGit(repository, "write-tree");
    runGit(repository, "restore", "--staged", "--worktree", "feature.txt");
    writeFileSync(join(repository, "new-head.txt"), "A later commit on main.\n");
    runGit(repository, "add", "new-head.txt");
    runGit(repository, "commit", "-m", "advance main");
    writeFileSync(join(task, "task.md"), "# Task\nShip the feature\n\nKeep this description multiline.\n");
    const key = join(directory, "key.pem");
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    writeFileSync(key, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    const trace = join(directory, "arguments.jsonl");
    writeFileSync(join(bin, "git"), `#!/usr/bin/env node
import {appendFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
appendFileSync(process.env.SPROWI_TEST_TRACE, JSON.stringify(process.argv.slice(2))+'\\n');
const result=spawnSync(${JSON.stringify(realGit)},process.argv.slice(2),{stdio:'inherit'});
process.exit(result.status ?? 1);
`, { mode: 0o755 });
    writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
import {readFileSync,writeFileSync} from 'node:fs';
const args=process.argv.slice(2);
if(args[0]==='repo') console.log('main');
else if(args[0]==='pr') {
 const index=args.indexOf('--body-file');
 if(index<0 || !args.includes('--draft')) process.exit(2);
 writeFileSync(process.env.SPROWI_TEST_PR,JSON.stringify({args,body:readFileSync(args[index+1],'utf8'),tokenPresent:process.env.GH_TOKEN==='synthetic-installation-token'}));
 console.log('https://github.com/example/demo/pull/1');
} else process.exit(2);
`, { mode: 0o755 });
    for (const suffix of ["GITHUB_TOKEN", "GITHUB_APP_KEY", "GITHUB_APP_ID"]) delete process.env[`SPROWI_${suffix}`];
    process.env[`SPROWI_GITHUB_APP_KEY`] = key;
    process.env[`SPROWI_GITHUB_APP_ID`] = "123";
    process.env.PATH = `${bin}:${process.env.PATH}`;
    process.env.SPROWI_TEST_TRACE = trace;
    process.env.SPROWI_TEST_PR = join(directory, "pr.json");
    const requests = [];
    globalThis.fetch = async (url, options) => {
      requests.push({ url, body: options.body && JSON.parse(options.body) });
      let response;
      if (url.endsWith("/repos/example/demo/installation")) response = { id: 456 };
      else if (url.endsWith("/app/installations/456/access_tokens")) response = { token: "synthetic-installation-token" };
      else if (url.endsWith("/app")) response = { slug: "factory-sprowi" };
      else if (url.includes("/users/")) response = { id: 789 };
      else throw new Error("Unexpected GitHub request");
      return new Response(JSON.stringify(response), { status: 200 });
    };
    // WHEN the public publisher applies the verified patch and pushes it.
    const options = {
      project: { name: "demo", slug: "example/demo", path: repository },
      config: { publish: { app: { id: 123 }, author: { name: "Fallback", email: "fallback@example.invalid" }, branchPrefix: "sprowi/", draft: true }, inputFiles: { task: "task.md" } },
      taskDirectory: task, patchPath: patch,
      result: { task: "feature", engine: "codex", rounds: 1, status: "verified", review: { findings: [] }, baseCommit, verifiedTree },
    };
    await assert.rejects(publishPatch({ ...options, result: { ...options.result, verifiedTree: "0".repeat(40) } }),
      /does not match the independently verified tree/);
    const result = await publishPatch(options);
    // THEN the real remote contains the patch, authored by the App, with safe PR arguments.
    assert.equal(runGit(remote, "show", "sprowi/feature:feature.txt"), "after");
    assert.equal(runGit(remote, "rev-parse", "sprowi/feature^"), baseCommit);
    assert.equal(runGit(remote, "rev-parse", "sprowi/feature^{tree}"), verifiedTree);
    assert.equal(runGit(remote, "show", "-s", "--format=%an <%ae>", "sprowi/feature"), "factory-sprowi[bot] <789+factory-sprowi[bot]@users.noreply.github.com>");
    assert.equal(readFileSync(join(repository, "feature.txt"), "utf8"), "before\n");
    assert.equal(runGit(repository, "status", "--porcelain"), "");
    assert.equal(runGit(repository, "worktree", "list", "--porcelain").split("worktree ").length, 2);
    const pr = JSON.parse(readFileSync(process.env.SPROWI_TEST_PR, "utf8"));
    assert.ok(pr.body.includes("Keep this description multiline."));
    assert.ok(pr.tokenPresent);
    assert.equal(result.url, "https://github.com/example/demo/pull/1");
    assert.deepEqual(requests.find(request => request.url.endsWith("/access_tokens")).body.repositories, ["demo"]);
    assert.ok(!readFileSync(trace, "utf8").includes("synthetic-installation-token"));
    assert.ok(!readFileSync(trace, "utf8").includes("BEGIN PRIVATE KEY"));
  } finally {
    globalThis.fetch = previousFetch;
    for (const key of Object.keys(process.env)) if (!(key in previousEnvironment)) delete process.env[key];
    Object.assign(process.env, previousEnvironment);
    rmSync(directory, { recursive: true, force: true });
  }
});

test("GIVEN paired PNGs WHEN publishing THEN only the configured private repository supplies PR image links", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "sprowi-publish-evidence-"));
  const previousEnvironment = { ...process.env };
  t.after(() => {
    for (const key of Object.keys(process.env)) if (!(key in previousEnvironment)) delete process.env[key];
    Object.assign(process.env, previousEnvironment);
    rmSync(directory, { recursive: true, force: true });
  });
  const repository = join(directory, "repository");
  const remote = join(directory, "remote.git");
  const bin = join(directory, "bin");
  const publisher = join(directory, "sprowi");
  const scripts = join(directory, "scripts");
  for (const path of [repository, bin, publisher, scripts]) mkdirSync(path);
  for (const file of ["lib.mjs", "publish.mjs"]) copyFileSync(new URL(file, import.meta.url), join(publisher, file));
  copyFileSync(new URL("../scripts/registry.sh", import.meta.url), join(scripts, "registry.sh"));
  writeFileSync(join(directory, "projects.yaml"), "evidence_repo: example/evidence\nprojects: []\ntooling: []\n");
  const { publishPatch: publish } = await import(pathToFileURL(join(publisher, "publish.mjs")));
  const runGit = (cwd, ...args) => {
    const command = spawnSync("git", args, { cwd, encoding: "utf8" });
    assert.equal(command.status, 0, command.stderr);
    return command.stdout.trim();
  };
  runGit(directory, "init", "--bare", remote);
  runGit(repository, "init", "-b", "main");
  runGit(repository, "config", "user.name", "Test owner");
  runGit(repository, "config", "user.email", "owner@example.invalid");
  runGit(repository, "config", "commit.gpgsign", "false");
  runGit(repository, "config", "core.hooksPath", "/dev/null");
  runGit(repository, "remote", "add", "origin", remote);
  writeFileSync(join(repository, "feature.txt"), "before\n");
  runGit(repository, "add", ".");
  runGit(repository, "commit", "-m", "baseline");
  const baseCommit = runGit(repository, "rev-parse", "HEAD");
  writeFileSync(join(repository, "feature.txt"), "after\n");
  const patchPath = join(directory, "verified.patch");
  writeFileSync(patchPath, runGit(repository, "diff") + "\n");
  runGit(repository, "add", ".");
  const verifiedTree = runGit(repository, "write-tree");
  runGit(repository, "restore", "--staged", "--worktree", "feature.txt");
  writeFileSync(join(directory, "task.md"), "# Task\nShow the change\n");
  const pictures = ["before.png", "after.png", "unpaired.png"].map((name) => join(directory, name));
  for (const picture of pictures) writeFileSync(picture, "Synthetic host evidence fixture");
  const sha256 = createHash("sha256").update(readFileSync(pictures[0])).digest("hex");
  const viewport = { width: 390, height: 844 };
  const visualEvidence = [
    { file: pictures[0], pairId: "opening", side: "before", label: "Booster opening", viewport, revision: baseCommit, sha256 },
    { file: pictures[1], pairId: "opening", side: "after", label: "Booster opening", viewport, revision: verifiedTree, sha256 },
    { file: pictures[2], pairId: "unpaired", side: "before", label: "Other", viewport, revision: baseCommit },
  ];

  // Only external GitHub and Startup evidence actions are stood in.
  writeFileSync(join(bin, "gh"), `#!${process.execPath}
import { appendFileSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
const [command, verb] = args;
const trace = (value) => appendFileSync(process.env.TEST_EVIDENCE_TRACE, JSON.stringify(value) + "\\n");
trace({ args, scoped: process.env.GH_TOKEN === "synthetic-owner-credential" });
if (command === "repo" && verb === "view") {
  console.log(args.includes("defaultBranchRef") ? "main" : process.env.TEST_EVIDENCE_MODE === "public" ? "PUBLIC" : "PRIVATE");
} else if (command === "pr" && verb === "create") {
  if (!args.includes("--draft")) process.exit(1);
  console.log("https://github.com/example/demo/pull/42");
} else if (command === "pr" && verb === "edit") {
  trace({ body: readFileSync(args[args.indexOf("--body-file") + 1], "utf8") });
} else if (command !== "repo" || verb !== "create") process.exit(1);
`, { mode: 0o755 });
  writeFileSync(join(bin, "startup"), `#!${process.execPath}
import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename } from "node:path";
const args = process.argv.slice(2);
const [, , prFlag, pr, repoFlag, repository, ...files] = args;
if (args[0] !== "evidence" || args[1] !== "upload" || prFlag !== "--pr" || repoFlag !== "--repo") process.exit(1);
appendFileSync(process.env.TEST_EVIDENCE_TRACE, JSON.stringify({ upload: files, pr, repository }) + "\\n");
const mode = process.env.TEST_EVIDENCE_MODE;
if (mode === "try-create") {
  const attempt = spawnSync("gh", ["repo", "create", repository, "--private"]);
  process.exit(attempt.status ?? 1);
}
const visibility = spawnSync("gh", ["repo", "view", repository, "--json", "name"]);
if (visibility.status !== 0) process.exit(1);
for (const file of files) {
  const name = basename(file);
  const destination = mode === "link-outsider" ? "other/repo" : repository;
  console.log("![" + name + "](https://github.com/" + destination + "/blob/" + "a".repeat(40) + "/demo/pr-42/" + name + "?raw=true)");
}
`, { mode: 0o755 });
  process.env.PATH = `${bin}:${process.env.PATH}`;
  process.env.SPROWI_GITHUB_TOKEN = "synthetic-owner-credential";
  process.env.TEST_EVIDENCE_TRACE = join(directory, "evidence.jsonl");
  const options = {
    project: { name: "demo", slug: "example/demo", path: repository },
    config: { publish: { author: { name: "Owner", email: "owner@example.invalid" }, branchPrefix: "sprowi/", draft: true }, inputFiles: { task: "task.md" } },
    taskDirectory: directory, patchPath, visualEvidence,
  };

  for (const mode of ["valid", "link-outsider", "try-create", "public", "changed"]) {
    process.env.TEST_EVIDENCE_MODE = mode;
    writeFileSync(process.env.TEST_EVIDENCE_TRACE, "");
    if (mode === "changed") writeFileSync(pictures[1], "Different content");
    const published = await publish({
      ...options,
      result: { task: mode, engine: "codex", rounds: 1, status: "verified", baseCommit, verifiedTree },
    });
    assert.equal(published.published, true);
    assert.equal(published.url, "https://github.com/example/demo/pull/42");
    const seen = readFileSync(process.env.TEST_EVIDENCE_TRACE, "utf8").trim().split("\n").map(JSON.parse);
    const edited = seen.find((entry) => entry.body);
    const upload = seen.find((entry) => entry.upload);
    assert.ok(seen.filter((entry) => entry.args).every((entry) => entry.scoped));
    assert.ok(!seen.some((entry) => entry.args?.slice(0, 2).join(" ") === "repo create"));
    if (mode === "valid") {
      assert.equal(published.evidence.status, "attached");
      assert.equal(published.evidence.repository, "example/evidence");
      assert.equal(published.evidence.pairs, 1);
      assert.deepEqual(published.evidence.links, ["before.png", "after.png"].map((name) =>
        `https://github.com/example/evidence/blob/${"a".repeat(40)}/demo/pr-42/${name}?raw=true`,
      ));
      assert.deepEqual(upload.upload, pictures.slice(0, 2));
      assert.equal(upload.repository, "example/evidence");
      assert.equal(upload.pr, published.url);
      assert.match(edited.body, /Booster opening · 390 × 844 viewport/);
      assert.match(edited.body, /\*\*Before\*\*[\s\S]+before\.png\?raw=true/);
      assert.match(edited.body, /\*\*After\*\*[\s\S]+after\.png\?raw=true/);
    } else {
      assert.equal(published.evidence.status, "failed");
      assert.equal(edited, undefined);
      assert.equal(Boolean(upload), ["link-outsider", "try-create"].includes(mode));
    }
  }
});
