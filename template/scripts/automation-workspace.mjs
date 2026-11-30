#!/usr/bin/env node
// Host orchestration only: isolated Git checkout, explicit state migration, no publishing.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync, readdirSync, copyFileSync, realpathSync, rmSync } from "node:fs";
import { dirname, join, resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const [verb, name, ...args] = process.argv.slice(2);
function fail(message) { throw new Error(message); }
function git(root, ...args) {
  const p = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (p.status !== 0) fail(p.stderr.trim() || "Git operation failed");
  return p.stdout.trim();
}
function noLinks(path) {
  let current = resolve(path);
  for (;;) {
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) fail("Symlinked automation paths are refused");
    const parent = dirname(current); if (parent === current) break; current = parent;
  }
}
function copyState(from, to) {
  if (lstatSync(from).isSymbolicLink()) fail("State migration refuses symlinks");
  if (lstatSync(from).isDirectory()) {
    mkdirSync(to, { recursive: true, mode: 0o700 });
    for (const entry of readdirSync(from)) copyState(join(from, entry), join(to, entry));
  } else if (lstatSync(from).isFile()) {
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
    copyFileSync(from, to, 1); // exclusive: never overwrite runner state
  } else fail("State migration accepts regular files and directories only");
}
function validateTree(path) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) fail("Unsafe state migration input");
  if (stat.isDirectory()) for (const entry of readdirSync(path)) validateTree(join(path, entry));
}
try {
  if (!["prepare", "run", "path"].includes(verb) || !/^[a-z][a-z0-9-]{0,47}$/.test(name ?? "")) {
    fail("Usage: scripts/automation.sh prepare|path|run NAME [--source DIR] [--seed IGNORED_PATH] [-- COMMAND ...]");
  }
  let source = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const localMarker = join(source, ".git/factory-automation.json");
  if (existsSync(localMarker)) source = JSON.parse(readFileSync(localMarker, "utf8")).source;
  const seeds = []; let command = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--") { command = args.slice(i + 1); break; }
    if (args[i] === "--source" && args[i + 1]) source = resolve(args[++i]);
    else if (args[i] === "--seed" && args[i + 1] && verb === "prepare") seeds.push(args[++i]);
    else fail("Unknown or incomplete automation option");
  }
  noLinks(source); source = realpathSync(source);
  if (git(source, "rev-parse", "--show-toplevel") !== source) fail("Source must be a Git repository root");
  const origin = git(source, "remote", "get-url", "origin");
  // Origins containing inline credentials must never enter metadata or process arguments.
  if (/^https?:\/\/[^/]*@/.test(origin)) fail("Use an origin without inline credentials");
  const destination = join(dirname(source), `${source.split("/").at(-1)}-automation`, name);
  noLinks(destination);
  const marker = join(destination, ".git/factory-automation.json");
  if (verb === "path") { console.log(destination); process.exit(0); }
  mkdirSync(dirname(destination), { recursive: true });
  const lock = destination + ".lock";
  try { mkdirSync(lock); } catch { fail(`Automation is locked: ${lock}. Inspect the owning process before removing a stale lock.`); }
  writeFileSync(join(lock, "owner.json"), JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  try {
    const seedPaths = seeds.map((seed) => {
      if (isAbsolute(seed) || seed.split(/[\\/]/).some((p) => !p || p === "." || p === "..") || seed.startsWith(".git")) fail("Seed must be a relative ignored data path");
      const from = join(source, seed); noLinks(from);
      if (!existsSync(from)) fail(`Missing seed: ${seed}`);
      validateTree(from);
      if (git(source, "ls-files", "--", seed)) fail("Seed must contain only ignored, untracked data");
      const ignored = spawnSync("git", ["-C", source, "check-ignore", "--quiet", "--", seed]);
      if (ignored.status !== 0) fail("Seed must be ignored by Git");
      return { seed, from };
    });
    if (!existsSync(destination)) {
      const p = spawnSync("git", ["clone", "--no-local", "--", origin, destination], { encoding: "utf8" });
      if (p.status !== 0) fail(p.stderr.trim());
      writeFileSync(marker, JSON.stringify({ version: 1, source, name, origin, seeded: [] }, null, 2) + "\n", { mode: 0o600 });
    }
    if (!existsSync(marker)) fail("Existing destination is not a managed automation checkout");
    const metadata = JSON.parse(readFileSync(marker, "utf8"));
    if (metadata.source !== source || metadata.name !== name || metadata.origin !== origin || git(destination, "remote", "get-url", "origin") !== origin) fail("Automation checkout ownership/origin mismatch");
    if (git(destination, "status", "--porcelain")) fail("Automation checkout has local changes; preserve them before retrying");
    git(destination, "fetch", "origin");
    const branch = git(destination, "symbolic-ref", "--short", "refs/remotes/origin/HEAD").replace(/^origin\//, "");
    if (git(destination, "symbolic-ref", "--short", "HEAD") !== branch) fail("Automation checkout must stay on the default branch");
    // Refuse local commits, including interrupted pushes. Never push or reconcile here.
    if (git(destination, "rev-list", `origin/${branch}..HEAD`)) fail("Automation checkout has unpublished commits; reconcile explicitly");
    git(destination, "merge", "--ff-only", `origin/${branch}`);
    for (const { seed, from } of seedPaths) {
      if (metadata.seeded.includes(seed)) continue;
      const target = join(destination, seed); noLinks(target);
      if (git(destination, "ls-files", "--", seed)) fail("Seed would overwrite tracked runner files");
      if (existsSync(target)) fail("Runner state already exists; refusing to overwrite it");
      if (spawnSync("git", ["-C", destination, "check-ignore", "--quiet", "--", seed + (lstatSync(from).isDirectory() ? "/" : "")]).status !== 0) fail("Seed must also be ignored in the runner");
      copyState(from, target);
      metadata.seeded.push(seed); writeFileSync(marker, JSON.stringify(metadata, null, 2) + "\n", { mode: 0o600 });
    }
    console.log(`AUTOMATION_WORKSPACE ${destination}`);
    if (verb === "run") {
      if (!command.length) fail("Provide a command after --");
      const p = spawnSync(command[0], command.slice(1), { cwd: destination, env: process.env, stdio: "inherit" });
      if (p.error) fail(p.error.message);
      process.exitCode = p.status ?? 1;
    }
  } finally { rmSync(lock, { recursive: true, force: true }); }
} catch (error) { console.error(`Automation failed: ${error.message}`); process.exitCode = 1; }
