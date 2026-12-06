// The sandboxes and checkouts behind a Sprowi run. A session keeps two
// throwaway checkouts of the project, one agent sandbox and one verifier
// sandbox, and offers the steps a run is made of: implement, verify, review.
// Nothing here trusts the sandbox: the patch is taken against a recorded
// baseline and checked by a verifier that has no credentials of its own.

import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";
import { tmpdir } from "node:os";
import { parseReview, remainingEngine } from "./feedback.mjs";
import { hubRoot, resolveProject, supportsSandboxSkillIsolation } from "./lib.mjs";
import { readTestReport } from "./factory-scenarios.mjs";

// Only these are copied into the read-only input mount. The sandbox runs them,
// so its own workspace copy of anything must never be what executes.
const TRUSTED_SCRIPTS = ["lib.mjs", "feedback.mjs", "run-agent.mjs", "run-commands.mjs", "engines"];
const BUDGET_USED = "The run budget is used up.";

export function openSession({ projectName, config, taskDirectory, expectedRevision, outputDirectory, usages = [] }) {
  const project = resolveProject(projectName);

  function run(command, args, options = {}) {
    const { allowFailure = false, capture = false, ...spawnOptions } = options;
    const result = spawnSync(command, args, {
      cwd: project.path,
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024,
      stdio: capture ? "pipe" : "inherit",
      ...spawnOptions,
    });
    if (result.error) throw result.error;
    if (result.status !== 0 && !allowFailure) {
      throw new Error(
        `${command} failed with status ${result.status}${capture ? `: ${result.stderr?.trim()}` : ""}`,
      );
    }
    return result;
  }

  // --- preconditions ------------------------------------------------------

  if (taskDirectory && !existsSync(join(taskDirectory, config.inputFiles.task))) {
    throw new Error(`The task directory has no ${config.inputFiles.task}: ${taskDirectory}`);
  }
  if (expectedRevision) {
    const revision = run("git", ["rev-parse", "HEAD"], { capture: true }).stdout.trim();
    if (revision !== expectedRevision) {
      throw new Error(`${project.name} is at ${revision}; this run requires ${expectedRevision}.`);
    }
  }
  run("sbx", ["version"], { capture: true });
  if (!supportsSandboxSkillIsolation()) {
    throw new Error("Installed sbx lacks --skills=off support required by Sprowi's sandbox isolation. Upgrade Docker Sandboxes with `brew upgrade --cask docker/tap/sbx`, then rerun. Do not remove sandboxOptions.skills: off.");
  }
  if (run("sbx", ["ls", "--json"], { allowFailure: true, capture: true }).status !== 0) {
    throw new Error("Docker Sandboxes is not authenticated. Run: sbx login && sbx policy init balanced");
  }
  // Task documents are inputs, not part of the change: they are copied into the
  // sandbox by value and never read from the workspace. Exempting them matters
  // when the hub is the target, because then writing a brief would otherwise
  // block the run that the brief was written for.
  const dirty = run("git", ["status", "--porcelain", "--untracked-files=all"], { capture: true })
    .stdout.split("\n")
    .filter(Boolean)
    .filter((line) => !line.slice(3).startsWith("sprowi/tasks/"));
  if (dirty.length > 0) {
    throw new Error(
      `${project.name} has uncommitted changes. Commit or stash them; the patch is taken against HEAD:\n${dirty.join("\n")}`,
    );
  }

  // --- layout -------------------------------------------------------------

  const output = outputDirectory;
  const temporaryRoot = mkdtempSync(join(tmpdir(), `sprowi-${projectName}-`));
  const workspace = join(temporaryRoot, "workspace");
  const verifiedWorkspace = join(temporaryRoot, "verified");
  const input = join(temporaryRoot, "input");
  const feedbackPath = join(input, "feedback.md");
  // Outside every mount: sandboxed processes can write the output directory,
  // so the patch that was verified is kept where they cannot reach it.
  const candidatePatchPath = join(temporaryRoot, "candidate.patch");
  const agentSandbox = `sprowi-${projectName}-${process.pid}`;
  const verifierSandbox = `sprowi-verify-${projectName}-${process.pid}`;
  const definitions = join(hubRoot, "sprowi/sandbox");
  const effectiveConfigPath = join(input, "config.json");
  const verifierConfigPath = join(input, "verifier.json");

  mkdirSync(input, { recursive: true });
  mkdirSync(output, { recursive: true });
  for (const filename of taskDirectory ? Object.values(config.inputFiles) : []) {
    const source = join(taskDirectory, filename);
    if (existsSync(source)) cpSync(source, join(input, filename));
  }
  for (const entry of TRUSTED_SCRIPTS) {
    cpSync(join(hubRoot, "sprowi", entry), join(input, "sprowi", entry), { recursive: true });
  }
  function instructions(name, candidates) {
    const source = candidates.find((path) => existsSync(path));
    if (source) cpSync(source, join(input, name));
    return Boolean(source);
  }
  const ownInstructions = (name) => (taskDirectory ? [join(taskDirectory, name)] : []);
  const reviewEnabled = instructions("review.md", [
    ...ownInstructions("review.md"),
    join(hubRoot, "sprowi/projects", `${projectName}.review.md`),
    join(hubRoot, "sprowi/review.default.md"),
  ]);
  instructions("plan-review.md", [...ownInstructions("plan-review.md"), join(hubRoot, "sprowi/plan-review.default.md")]);
  const writeConfig = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
  writeConfig(effectiveConfigPath, config);
  writeConfig(verifierConfigPath, config);

  // --- workspaces ---------------------------------------------------------

  // Dependency directories survive a reset, so setupCommands run once per
  // sandbox instead of once per round. They are excluded from git as well, so
  // they can never end up in the patch.
  const cleanExcludes = config.cachePaths.flatMap((path) => ["-e", path]);
  const checkouts = new Map();

  // Sandboxed processes can write everything in the workspace, including its
  // .git directory, and Git runs commands named in a repository's config. The
  // host therefore works with its own metadata outside every mount. The copy in
  // the workspace only serves the agent's own git status and git diff.
  function git(destination, args, options = {}) {
    const { metadata } = checkouts.get(destination);
    return run("git", [
      "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null",
      `--git-dir=${metadata}`, `--work-tree=${destination}`, ...args,
    ], { cwd: destination, ...options });
  }

  function restoreBaseline(destination, name) {
    if (checkouts.has(destination)) return;
    mkdirSync(destination, { recursive: true });
    const archive = run("git", ["-c", "core.fsmonitor=false", "archive", "--format=tar", expectedRevision ?? "HEAD"], {
      capture: true,
      encoding: null,
    }).stdout;
    run("tar", ["-xf", "-", "-C", destination], { capture: true, input: archive, encoding: null });
    const metadata = join(temporaryRoot, `${name}.git`);
    const pristine = join(temporaryRoot, `${name}-pristine.git`);
    run("git", ["init", "--quiet"], { cwd: destination });
    // .sprowi holds the reports an engine call writes; excluding it keeps them
    // out of the patch even when a call leaves one behind.
    writeFileSync(
      join(destination, ".git/info/exclude"),
      `${[...config.cachePaths, ".sprowi/"].join("\n")}\n`,
    );
    run("git", ["config", "user.name", "sprowi"], { cwd: destination });
    run("git", ["config", "user.email", "sprowi@users.noreply.github.com"], { cwd: destination });
    run("git", ["config", "commit.gpgsign", "false"], { cwd: destination });
    run("git", ["add", "--all"], { cwd: destination });
    run("git", ["commit", "--quiet", "--allow-empty", "-m", "baseline"], { cwd: destination });
    const baseline = run("git", ["rev-parse", "HEAD"], { cwd: destination, capture: true }).stdout.trim();
    cpSync(join(destination, ".git"), metadata, { recursive: true });
    cpSync(join(destination, ".git"), pristine, { recursive: true });
    checkouts.set(destination, { metadata, pristine, baseline });
  }

  function resetWorkspace(destination) {
    git(destination, ["reset", "--quiet", "--hard", checkouts.get(destination).baseline]);
    git(destination, ["clean", "-fdxq", ...cleanExcludes]);
  }

  function capturePatch() {
    const { baseline } = checkouts.get(workspace);
    // Starting from the baseline index keeps an earlier round's nested
    // repositories out of it, so Git never looks inside them.
    git(workspace, ["read-tree", baseline]);
    git(workspace, ["add", "--all"], { capture: true });
    return git(workspace, ["--no-pager", "diff", "--cached", "--binary", "--full-index", baseline, "--", "."], { capture: true }).stdout;
  }

  // The checkout as a Git tree, so two states of it can be compared.
  function snapshot() {
    const patch = capturePatch();
    return { patch, tree: git(workspace, ["write-tree"], { capture: true }).stdout.trim() };
  }

  function changesBetween(before, after) {
    return git(workspace, ["--no-pager", "diff", "--binary", "--full-index", before.tree, after.tree], { capture: true }).stdout;
  }

  // Puts the agent's checkout at the baseline plus this patch, with fresh Git
  // metadata, so git diff HEAD shows exactly the candidate.
  function placeCandidate(patch) {
    if (capturePatch() !== patch) {
      resetWorkspace(workspace);
      if (patch.trim()) {
        writeFileSync(candidatePatchPath, patch);
        git(workspace, ["apply", "--whitespace=nowarn", candidatePatchPath], { capture: true });
      }
    }
    rmSync(join(workspace, ".git"), { recursive: true, force: true });
    cpSync(checkouts.get(workspace).pristine, join(workspace, ".git"), { recursive: true });
  }

  // --- sandboxes ----------------------------------------------------------

  function environmentFor(files, environmentArguments) {
    return [
      ...files.map((file) => join(definitions, file)),
      ...Object.entries(environmentArguments).flatMap(([key, value]) => ["--env-arg", `${key}=${value}`]),
    ];
  }

  function createSandbox(environment, engine) {
    // An SSH agent socket would be a way out of the microVM that nothing in
    // the run needs.
    const { SSH_AUTH_SOCK: _ignored, ...environmentWithoutSshAgent } = process.env;
    const create = run("sbx", ["env", "create", "--force", ...environment], {
      env: environmentWithoutSshAgent,
      allowFailure: true,
    });
    if (create.status === 0) return;
    // sbx resolves the credential on the host while it creates the sandbox, so
    // a missing Keychain entry surfaces here rather than at the first request.
    const service = engine?.credential.service;
    throw new Error(
      service
        ? `Creating the ${engine.name} sandbox failed. If sbx could not resolve the secret "${service}", store it once:\n  security add-generic-password -U -a "$USER" -s ${service} -T "" -w\nThen check the machine with: scripts/sprowi.sh doctor --engine ${engine.name}`
        : engine ? `Creating the ${engine.name} sandbox failed.` : "Creating the verifier sandbox failed.",
    );
  }

  function removeSandbox(environment) {
    run("sbx", ["env", "rm", "--force", "--prune-bindings", ...environment], {
      allowFailure: true,
      capture: true,
    });
  }

  function shellQuote(value) {
    return `'${String(value).replaceAll("'", "'\\''")}'`;
  }

  // sbx runs this on the host and keeps the value out of this process and out
  // of the sandbox. Only the placeholder ever reaches the engine.
  // An engine may name its own way of producing the credential — codex does,
  // because its subscription token is refreshed in place every few days and a
  // copy in the Keychain would go stale. The trailing `tr` is not cosmetic: a
  // value pasted with a stray newline is stored as pasted, and the 401 it
  // produces is indistinguishable from a genuinely invalid credential.
  const secretCommand = (engine) =>
    process.env.SPROWI_SECRET_COMMAND ??
    engine.credential.command ??
    `security find-generic-password -s ${shellQuote(engine.credential.service)} -w | tr -d '[:space:]'`;

  // Not a secret, so it is read here and handed over as a plain value.
  function hostValue(engine, command, what) {
    const result = spawnSync("bash", ["-lc", command], { encoding: "utf8" });
    if (result.status !== 0 || !result.stdout.trim()) {
      throw new Error(
        `Could not read ${what} for the ${engine.name} engine. The command was:\n  ${command}`,
      );
    }
    return result.stdout.trim();
  }

  const agentEnvironment = (engine) => environmentFor(["agent.sbxenv.yaml", `${engine.name}.sbxenv.yaml`], {
    name: agentSandbox,
    engine: engine.name,
    workspace,
    input,
    output,
    config: effectiveConfigPath,
    secretCommand: secretCommand(engine),
    ...(engine.cli ? { cli: engine.cli } : {}),
    ...(engine.name === "opencode" ? { modelHost: new URL(engine.upstreamUrl).host } : {}),
    ...(engine.name === "codex"
      ? { accountId: hostValue(engine, engine.accountIdCommand, "the ChatGPT account id") }
      : {}),
  });
  const verifierEnvironment = environmentFor(["verifier.sbxenv.yaml"], {
    name: verifierSandbox,
    workspace: verifiedWorkspace,
    input,
    output,
    config: verifierConfigPath,
  });

  // What the last commands printed. The sandbox writes the file, so the host
  // takes only a plain file and takes it once.
  const logPath = join(output, "commands.log");
  function takeLog() {
    const log = existsSync(logPath) && lstatSync(logPath).isFile() ? readFileSync(logPath, "utf8") : "";
    rmSync(logPath, { recursive: true, force: true });
    return log;
  }

  // Returns what the setup printed. A failed setup carries it on its error.
  function runSetup(sandbox, directory) {
    if (Object.keys(config.setupCommands).length === 0) return "";
    emit({ type: "setup", sandbox });
    takeLog();
    try {
      run("sbx", [
        "exec", "--workdir", directory, sandbox,
        "node", join(input, "sprowi/run-commands.mjs"),
        "--config", verifierConfigPath,
        "--group", "setupCommands",
        "--log", logPath,
      ]);
    } catch (error) {
      throw Object.assign(error, { log: takeLog() });
    }
    return takeLog();
  }

  function emit(event) {
    console.log(`SPROWI_EVENT ${JSON.stringify(event)}`);
  }

  let agent = null;
  let verifier = null;
  let unreportedCalls = 0;

  function removeAgent() {
    if (agent) removeSandbox(agent.environment);
    agent = null;
  }

  function createVerifier() {
    restoreBaseline(verifiedWorkspace, "verified");
    verifier = { ready: false };
    createSandbox(verifierEnvironment);
  }

  function setupVerifier() {
    const log = runSetup(verifierSandbox, verifiedWorkspace);
    verifier.ready = true;
    return log;
  }

  function createAgent(engine) {
    restoreBaseline(workspace, "workspace");
    const environment = agentEnvironment(engine);
    agent = { engine: engine.name, environment, ready: false };
    createSandbox(environment, engine);
  }

  function setupAgent() {
    const log = runSetup(agentSandbox, workspace);
    agent.ready = true;
    return log;
  }

  // One agent sandbox at a time: a station on another engine gets a new one, so
  // nothing the previous engine left running can touch the next one's work.
  // Returns the setup's output, or null when the sandbox was ready.
  function prepareAgent(engine) {
    if (agent && agent.engine !== engine.name) removeAgent();
    if (!agent) createAgent(engine);
    return agent.ready ? null : setupAgent();
  }

  function prepareVerifier() {
    if (!verifier) createVerifier();
    return verifier.ready ? null : setupVerifier();
  }

  // --- the steps ------------------------------------------------------------

  // The limits cover the whole run: each call gets what the earlier calls left.
  function runEngine(engine, mode, call, extraArguments, context = {}) {
    const budget = remainingEngine(engine, usages.filter((usage) => usage.engine === engine.name));
    if (!budget) return { ok: false, reason: BUDGET_USED, limitReached: true };
    // A Factory station can bring its own step limit, instructions and skills.
    // The sandbox reads the skills from its read-only input, for this call only.
    const { name, maxSteps = config.limits.maxSteps, instructions, skills = [], ...settings } = budget;
    rmSync(join(input, "skills"), { recursive: true, force: true });
    for (const skill of skills) cpSync(skill.folder, join(input, "skills", skill.name), { recursive: true });
    writeConfig(effectiveConfigPath, {
      ...config, ...context, instructions, skills: skills.map(({ name, description }) => ({ name, description })), limits: { ...config.limits, maxSteps },
      engine: name, engines: { ...config.engines, [name]: settings },
    });
    const callOutput = join(output, call);
    const result = run(
      "sbx",
      [
        "exec", "--workdir", workspace, agentSandbox,
        "node", join(input, "sprowi/run-agent.mjs"),
        "--mode", mode,
        "--output", callOutput,
        ...extraArguments,
      ],
      { allowFailure: true },
    );
    const usagePath = join(callOutput, "usage.json");
    const usage = existsSync(usagePath) ? JSON.parse(readFileSync(usagePath, "utf8")) : null;
    if (usage) usages.push(usage);
    else unreportedCalls += 1;
    if (result.status === 78) return { ok: false, reason: BUDGET_USED, limitReached: true, usage };
    if (result.status !== 0) {
      return { ok: false, reason: `The ${mode} call exited with status ${result.status}.`, usage };
    }
    return { ok: true, usage };
  }

  function implement(engine, call, { feedback, context } = {}) {
    if (feedback) writeFileSync(feedbackPath, feedback);
    return runEngine(engine, "implement", call, feedback ? ["--feedback", feedbackPath] : [], context);
  }

  // A path the verifier wrote, only when it is a plain file inside its checkout.
  function verifierFile(path) {
    const file = join(verifiedWorkspace, path);
    if (!existsSync(dirname(file))) return null;
    const parent = realpathSync(dirname(file));
    const root = realpathSync(verifiedWorkspace);
    return parent === root || parent.startsWith(root + sep) ? file : null;
  }

  function collectTests(check, path) {
    const file = verifierFile(path);
    if (!file || !existsSync(file) || !lstatSync(file).isFile()) {
      throw new Error(`The check ${check} passed without writing its JUnit report to ${path}.`);
    }
    // Some reporters write absolute paths; the evidence names files in the repository.
    const roots = [realpathSync(verifiedWorkspace), verifiedWorkspace].map((root) => root + sep);
    return readTestReport(file).map((entry) => ({ ...entry, label: roots.reduce((label, root) => label.replace(root, ""), entry.label) }));
  }

  // The independent verifier: the trusted baseline plus this patch, checked in
  // the sandbox that has no credentials. Returns the first failure, or null,
  // and the tests its JUnit reports name.
  function verify(patch, { checks = Object.keys(config.acceptanceCommands), onCheck = () => {} } = {}) {
    const reports = config.testReports ?? {};
    const failed = (failure) => ({ failure, tests: [] });
    resetWorkspace(verifiedWorkspace);
    if (patch.trim()) {
      writeFileSync(candidatePatchPath, patch);
      const apply = git(verifiedWorkspace, ["apply", candidatePatchPath], { allowFailure: true, capture: true });
      if (apply.status !== 0) {
        return failed({ check: "apply", command: "git apply", output: apply.stderr });
      }
    }
    git(verifiedWorkspace, ["add", "--all"]);
    git(verifiedWorkspace, ["commit", "--quiet", "--no-gpg-sign", "--allow-empty", "-m", "candidate"]);
    const reportPaths = Object.values(reports);
    const committed = reportPaths.length
      ? git(verifiedWorkspace, ["ls-files", "--", ...reportPaths], { capture: true }).stdout.trim() : "";
    if (committed) {
      return failed({
        check: "test-report", command: "git ls-files",
        output: `The change contains a test report. The check writes it while it runs, so remove it from the change:\n${committed}`,
      });
    }

    const tests = [];
    for (const check of checks) {
      const started = performance.now();
      onCheck({ check, phase: "started" });
      const finish = (outcome) => onCheck({ check, phase: "finished", outcome, durationMs: Math.round(performance.now() - started), log: takeLog() });
      takeLog();
      const stale = reports[check] && verifierFile(reports[check]);
      if (stale) rmSync(stale, { recursive: true, force: true });
      const reportPath = join(output, "acceptance.json");
      rmSync(reportPath, { force: true });
      const acceptance = run(
        "sbx",
        [
          "exec", "--workdir", verifiedWorkspace, verifierSandbox,
          "node", join(input, "sprowi/run-commands.mjs"),
          "--config", verifierConfigPath,
          "--group", "acceptanceCommands",
          "--only", check,
          "--report", reportPath,
          "--log", logPath,
        ],
        { allowFailure: true },
      );
      if (acceptance.status !== 0) {
        finish("failed");
        return failed(existsSync(reportPath)
          ? JSON.parse(readFileSync(reportPath, "utf8"))
          : {
              check,
              command: config.acceptanceCommands[check].join(" "),
              output: `The check exited with status ${acceptance.status} before it reported.`,
            });
      }
      if (reports[check]) {
        try {
          tests.push(...collectTests(check, reports[check]));
        } catch (error) {
          finish("failed");
          return failed({ check, command: config.acceptanceCommands[check].join(" "), output: error.message });
        }
      }
      finish("passed");
    }
    // A check that changes files means generated or formatted output is
    // missing from the patch.
    const changes = git(verifiedWorkspace, [
      "status", "--porcelain", "--untracked-files=all", "--", ".", ...reportPaths.map((path) => `:(exclude,literal)${path}`),
    ], { capture: true }).stdout.trim();
    if (changes) {
      return failed({
        check: "generated-files",
        command: "git status --porcelain",
        output: `The checks changed files, so generated or formatted output is missing from the change. Run the formatters and generators and keep their result:\n${changes}`,
      });
    }
    return { failure: null, tests };
  }

  // A verdict from a reviewer that may read everything and change nothing.
  // Engines write their reports into the workspace's ignored .sprowi directory.
  // Each is read right after its call and removed, so a later call cannot
  // leave one behind for the host to pick up.
  function judge(engine, mode, call, patch, context) {
    placeCandidate(patch);
    const reportPath = join(workspace, ".sprowi", `${mode}.json`);
    rmSync(join(workspace, ".sprowi"), { recursive: true, force: true });
    mkdirSync(dirname(reportPath), { recursive: true });
    const result = runEngine(engine, mode, call, [
      "--review-instructions", join(input, `${mode}.md`),
      "--review-report", reportPath,
    ], context);
    let text = null;
    if (existsSync(dirname(reportPath)) && realpathSync(dirname(reportPath)) === join(realpathSync(workspace), ".sprowi") &&
      existsSync(reportPath) && lstatSync(reportPath).isFile()) {
      text = readFileSync(reportPath, "utf8");
      mkdirSync(join(output, call), { recursive: true });
      writeFileSync(join(output, call, "review.json"), text);
      rmSync(reportPath, { force: true });
    }
    placeCandidate(patch);
    return { ...result, verdict: result.ok && text !== null ? parseReview(text) : null };
  }

  return {
    project, output, usages, reviewEnabled, emit,
    sandboxFolders: [workspace, input],
    createVerifier, setupVerifier, prepareVerifier,
    createAgent, setupAgent, prepareAgent, removeAgent,
    capturePatch, placeCandidate, snapshot, changesBetween, implement, verify,
    unreportedCalls: () => unreportedCalls,
    review: (engine, call, patch, context) => judge(engine, "review", call, patch, context),
    reviewPlan: (engine, call, context) => judge(engine, "plan-review", call, "", context),
    close() {
      removeAgent();
      if (verifier) removeSandbox(verifierEnvironment);
      verifier = null;
      rmSync(temporaryRoot, { recursive: true, force: true });
    },
  };
}
