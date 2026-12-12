#!/usr/bin/env node

// The host side of a Sprowi run: prepare two throwaway checkouts of the target
// project, create the agent and verifier sandboxes, then drive rounds of
// implement → patch policy → verify → review until the change is verified or
// the budget is gone. Nothing here trusts the sandbox: the patch is taken
// against a recorded baseline and checked by a verifier that has no
// credentials of its own.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  cpSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import {
  feedbackDocument,
  parseReview,
  problemSignature,
  problemSummary,
  remainingEngine,
  sumUsage,
} from "./feedback.mjs";
import {
  hubRoot,
  loadConfig,
  resolveEngine,
  resolveProject,
  supportsSandboxSkillIsolation,
  validateConfig,
  validatePatch,
} from "./lib.mjs";
import { createRunObserver } from "./run-observability.mjs";
import { collectEvidenceCapture } from "./run-evidence.mjs";
import { writeRunReport } from "./run-report.mjs";

// Only these are copied into the read-only input mount. The sandbox runs them,
// so its own workspace copy of anything must never be what executes.
const TRUSTED_SCRIPTS = ["lib.mjs", "feedback.mjs", "run-agent.mjs", "run-commands.mjs", "run-evidence.mjs", "engines"];

function failureReason(error) {
  return String(error instanceof Error ? error.message : error).split("\n", 1)[0].slice(0, 300);
}

// Sandbox outputs are diagnostic inputs, separate from the host-owned run.
// Copy only expected regular files and bound their size before reading them.
function readSandboxFile(root, relativePath, maxBytes) {
  let path = root;
  for (const component of relativePath.split("/")) {
    path = join(path, component);
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (!entry || entry.isSymbolicLink()) return null;
  }
  const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(file);
    if (!info.isFile() || info.size > maxBytes) return null;
    const bytes = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = readSync(file, bytes, length, bytes.length - length);
      if (read === 0) break;
      length += read;
    }
    return length === info.size ? bytes.subarray(0, length) : null;
  } finally {
    closeSync(file);
  }
}

export async function runLoop(options) {
  const { projectName, taskDirectory, checkOnly } = options;
  const project = resolveProject(projectName);
  const taskName = taskDirectory ? basename(taskDirectory) : "check";
  const root = join(hubRoot, "sprowi/runs", projectName);
  const timestamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  mkdirSync(root, { recursive: true });
  const output = mkdtempSync(join(root, `${timestamp}-${taskName}-`));
  let hasReportedViewFailure = false;
  const observer = createRunObserver({
    directory: output,
    project: projectName,
    task: taskName,
    kind: checkOnly ? "check" : "run",
    onUpdate(snapshot) {
      try {
        writeRunReport(output, snapshot);
      } catch {
        if (!hasReportedViewFailure) console.error("Could not update report.html. Run status remains available in run.json.");
        hasReportedViewFailure = true;
      }
    },
  });
  console.log(`Run directory: ${output}`);
  observer.start("prepare", { label: "Prepare" });
  try {
    const result = await executeRun({ ...options, project, taskName, output, observer });
    observer.close(result.status, result.reason);
    return result;
  } catch (error) {
    observer.close(error.sprowiStatus ?? "failed", failureReason(error));
    throw error;
  }
}

async function executeRun({ projectName, project, taskName, output, observer, taskDirectory, engineName, model, rounds, publish, checkOnly }) {
  const config = loadConfig(projectName);
  const configErrors = validateConfig(config);
  if (configErrors.length > 0) {
    throw new Error(`sprowi/projects/${projectName}.json is not usable:\n- ${configErrors.join("\n- ")}`);
  }
  // A run-scoped override: the effective config handed to the sandbox is built
  // from this object, so the sandbox sees the model the run actually uses.
  const engine = { ...resolveEngine(config, engineName), ...(model ? { model } : {}) };
  const maxRounds = rounds ?? config.limits.maxRounds;
  observer.metadata({ engine: engine.name, model: checkOnly ? null : engine.model });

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

  if (!checkOnly && !lstatSync(taskDirectory, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`No such task: ${taskDirectory}\nCreate one with: scripts/sprowi.sh new ${projectName} <slug>`);
  }
  if (!checkOnly && !existsSync(join(taskDirectory, config.inputFiles.task))) {
    throw new Error(`The task directory has no ${config.inputFiles.task}: ${taskDirectory}`);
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
  const baseCommit = run("git", ["rev-parse", "HEAD"], { capture: true }).stdout.trim();
  observer.metadata({ baseCommit });
  const baseArtifact = observer.artifact({ id: "base", kind: "commit", label: "Base revision", revision: baseCommit });

  // --- layout -------------------------------------------------------------

  const temporaryRoot = mkdtempSync(join(tmpdir(), `sprowi-${projectName}-`));
  const workspace = join(temporaryRoot, "workspace");
  const verifiedWorkspace = join(temporaryRoot, "verified");
  const input = join(temporaryRoot, "input");
  const agentOutput = join(temporaryRoot, "agent-output");
  const verifierOutput = join(temporaryRoot, "verifier-output");
  const feedbackPath = join(input, "feedback.md");
  const candidatePatchPath = join(temporaryRoot, "candidate.patch");
  const agentSandbox = `sprowi-${projectName}-${process.pid}`;
  const verifierSandbox = `sprowi-verify-${projectName}-${process.pid}`;
  const definitions = join(hubRoot, "sprowi/sandbox");

  function recordFile(id, kind, label, path, bytes, metadata = {}) {
    const destination = join(output, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, bytes, { mode: 0o600 });
    return observer.artifact({
      id, kind, label, path,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      ...metadata,
    });
  }

  const taskArtifacts = [];
  const reviewInstructions = [
    ...(taskDirectory ? [join(taskDirectory, "review.md")] : []),
    join(hubRoot, "sprowi/projects", `${projectName}.review.md`),
    join(hubRoot, "sprowi/review.default.md"),
  ].find((path) => existsSync(path));
  const reviewEnabled = Boolean(reviewInstructions);
  const effectiveConfigPath = join(input, "config.json");

  console.log(`Sprowi is working on ${projectName} / ${taskName} with ${engine.name}.`);

  // --- workspaces ---------------------------------------------------------

  // Dependency directories survive a reset, so setupCommands run once per
  // sandbox instead of once per round. They are excluded from git as well, so
  // they can never end up in the patch.
  const cleanExcludes = config.cachePaths.flatMap((path) => ["-e", path]);

  function restoreBaseline(destination) {
    mkdirSync(destination, { recursive: true });
    const archive = run("git", ["-c", "core.fsmonitor=false", "archive", "--format=tar", baseCommit], {
      capture: true,
      encoding: null,
    }).stdout;
    run("tar", ["-xf", "-", "-C", destination], { capture: true, input: archive, encoding: null });
    run("git", ["init", "--quiet"], { cwd: destination });
    // .sprowi holds the reports an engine call writes; excluding it keeps them
    // out of the patch even when a call leaves one behind.
    writeFileSync(
      join(destination, ".git/info/exclude"),
      `${[...config.cachePaths, ".sprowi/"].join("\n")}\n`,
    );
    run("git", ["config", "user.name", "sprowi"], { cwd: destination });
    run("git", ["config", "user.email", "sprowi@users.noreply.github.com"], { cwd: destination });
    run("git", ["add", "--all"], { cwd: destination });
    run("git", ["commit", "--quiet", "-m", "baseline"], { cwd: destination });
    return run("git", ["rev-parse", "HEAD"], { cwd: destination, capture: true }).stdout.trim();
  }

  function resetWorkspace(destination, baseline) {
    run("git", ["reset", "--quiet", "--hard", baseline], { cwd: destination });
    run("git", ["clean", "-fdxq", ...cleanExcludes], { cwd: destination });
  }

  function capturePatch(destination, baseline) {
    run("git", ["add", "--all"], { cwd: destination });
    return run(
      "git",
      ["--no-pager", "diff", "--cached", "--binary", "--full-index", baseline, "--", "."],
      { cwd: destination, capture: true },
    ).stdout;
  }

  // --- sandboxes ----------------------------------------------------------

  function environmentFor(files, environmentArguments) {
    return [
      ...files.map((file) => join(definitions, file)),
      ...Object.entries(environmentArguments).flatMap(([key, value]) => ["--env-arg", `${key}=${value}`]),
    ];
  }

  function createSandbox(environment, credentialService) {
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
    throw new Error(
      credentialService
        ? `Creating the ${engine.name} sandbox failed. If sbx could not resolve the secret "${credentialService}", store it once:\n  security add-generic-password -U -a "$USER" -s ${credentialService} -T "" -w\nThen check the machine with: scripts/sprowi.sh doctor --engine ${engine.name}`
        : "Creating the verifier sandbox failed.",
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
  const secretCommand =
    process.env.SPROWI_SECRET_COMMAND ??
    engine.credential.command ??
    `security find-generic-password -s ${shellQuote(engine.credential.service)} -w | tr -d '[:space:]'`;

  // Not a secret, so it is read here and handed over as a plain value.
  function hostValue(command, what) {
    const result = spawnSync("bash", ["-lc", command], { encoding: "utf8" });
    if (result.status !== 0 || !result.stdout.trim()) {
      throw new Error(
        `Could not read ${what} for the ${engine.name} engine. The command was:\n  ${command}`,
      );
    }
    return result.stdout.trim();
  }

  let agentEnvironment;
  const verifierEnvironment = environmentFor(["verifier.sbxenv.yaml"], {
    name: verifierSandbox,
    workspace: verifiedWorkspace,
    input,
    output: verifierOutput,
    config: effectiveConfigPath,
  });

  function prepareInputs() {
    for (const directory of [input, agentOutput, verifierOutput]) mkdirSync(directory);
    for (const [role, filename] of taskDirectory ? Object.entries(config.inputFiles) : []) {
      if (basename(filename) !== filename || [".", ".."].includes(filename)) {
        throw new Error(`inputFiles.${role} must name a file in the task directory.`);
      }
      const source = join(taskDirectory, filename);
      if (!lstatSync(source, { throwIfNoEntry: false })) continue;
      const bytes = readSandboxFile(taskDirectory, filename, 1024 * 1024);
      if (!bytes) throw new Error(`Input must be a regular file of at most 1 MiB: ${filename}`);
      writeFileSync(join(input, filename), bytes);
      taskArtifacts.push(recordFile(`task-${role}`, "task", filename, `inputs/${filename}`, bytes));
    }
    for (const entry of TRUSTED_SCRIPTS) {
      cpSync(join(hubRoot, "sprowi", entry), join(input, "sprowi", entry), { recursive: true });
    }
    if (reviewEnabled) {
      const bytes = readSandboxFile(dirname(reviewInstructions), basename(reviewInstructions), 1024 * 1024);
      if (!bytes) throw new Error("Review instructions must be a regular file of at most 1 MiB.");
      writeFileSync(join(input, "review.md"), bytes);
      taskArtifacts.push(recordFile("review-instructions", "task", "Review instructions", "inputs/review/instructions.md", bytes));
    }
    writeFileSync(effectiveConfigPath, `${JSON.stringify(config, null, 2)}\n`);
  }

  function runSetup(sandbox, directory) {
    if (Object.keys(config.setupCommands).length === 0) return;
    console.log(`SPROWI_EVENT ${JSON.stringify({ type: "setup", sandbox })}`);
    run("sbx", [
      "exec", "--workdir", directory, sandbox,
      "node", join(input, "sprowi/run-commands.mjs"),
      "--config", effectiveConfigPath,
      "--group", "setupCommands",
    ]);
  }

  // --- the loop ------------------------------------------------------------

  const usages = [];
  const result = {
    project: projectName,
    task: taskName,
    baseCommit,
    engine: engine.name,
    status: "failed",
    rounds: 0,
    maxRounds,
    reason: null,
    problems: null,
    review: null,
    artifacts: {
      directory: output,
      patch: join(output, "result.patch"),
      result: join(output, "result.json"),
      usage: join(output, "usage.json"),
    },
  };

  function emit(event) {
    console.log(`SPROWI_EVENT ${JSON.stringify(event)}`);
  }

  // The limits cover the whole run: each call gets what the earlier calls left.
  function runEngine(mode, round, extraArguments) {
    const budget = remainingEngine(engine, usages);
    if (!budget) return { ok: false, reason: "The run budget is used up.", outputs: [] };
    const { name, ...settings } = budget;
    writeFileSync(
      effectiveConfigPath,
      `${JSON.stringify({ ...config, engine: name, engines: { ...config.engines, [name]: settings } }, null, 2)}\n`,
    );
    const relativeDirectory = `round-${round}-${mode}`;
    const callOutput = join(agentOutput, relativeDirectory);
    const call = run(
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
    const outputs = [];
    const usagePath = `${relativeDirectory}/usage.json`;
    const usage = readSandboxFile(agentOutput, usagePath, 64 * 1024);
    if (usage) {
      usages.push(JSON.parse(usage));
      outputs.push(recordFile(`${relativeDirectory}-usage`, "usage", "Model usage", usagePath, usage));
    }
    const eventsPath = `${relativeDirectory}/events.ndjson`;
    const events = readSandboxFile(agentOutput, eventsPath, 32 * 1024 * 1024);
    if (events) outputs.push(recordFile(`${relativeDirectory}-events`, "log", "Engine events", eventsPath, events));
    if (call.status === 78) return { ok: false, reason: "The run budget is used up.", outputs };
    if (call.status !== 0) {
      return { ok: false, reason: `The ${mode} call exited with status ${call.status}.`, outputs };
    }
    return { ok: true, outputs };
  }

  // The independent verifier: the trusted baseline plus this patch, checked in
  // the sandbox that has no credentials. Returns the first failure, or null.
  function verifierRevision(ref = "HEAD") {
    return run("git", ["rev-parse", ref], { cwd: verifiedWorkspace, capture: true }).stdout.trim();
  }

  function verifyCandidate(patch, baseline) {
    resetWorkspace(verifiedWorkspace, baseline);
    if (patch.trim()) {
      writeFileSync(candidatePatchPath, patch);
      const apply = run("git", ["apply", candidatePatchPath], {
        cwd: verifiedWorkspace,
        allowFailure: true,
        capture: true,
      });
      if (apply.status !== 0) {
        return { check: "apply", command: "git apply", output: apply.stderr };
      }
    }
    run("git", ["add", "--all"], { cwd: verifiedWorkspace });
    run("git", ["commit", "--quiet", "--allow-empty", "-m", "candidate"], { cwd: verifiedWorkspace });
    const revision = verifierRevision();

    const reportPath = join(verifierOutput, "acceptance.json");
    rmSync(reportPath, { force: true });
    rmSync(join(output, "acceptance.json"), { force: true });
    const acceptance = run(
      "sbx",
      [
        "exec", "--workdir", verifiedWorkspace, verifierSandbox,
        "node", join(input, "sprowi/run-commands.mjs"),
        "--config", effectiveConfigPath,
        "--group", "acceptanceCommands",
        "--report", reportPath,
      ],
      { allowFailure: true },
    );
    if (acceptance.status !== 0) {
      const report = readSandboxFile(verifierOutput, "acceptance.json", 512 * 1024);
      if (report) writeFileSync(join(output, "acceptance.json"), report, { mode: 0o600 });
      return report
        ? JSON.parse(report)
        : {
            check: "acceptance",
            command: "run-commands.mjs",
            output: `The acceptance run exited with status ${acceptance.status} before a check reported.`,
          };
    }
    // A check that changes files means generated or formatted output is
    // missing from the patch.
    const changes = run("git", ["status", "--porcelain", "--untracked-files=all"], {
      cwd: verifiedWorkspace,
      capture: true,
    }).stdout.trim();
    if (changes || verifierRevision() !== revision) {
      return {
        check: "generated-files",
        command: "git status --porcelain",
        output: `The checks changed the candidate checkout. Run any required formatters or generators and include their result in the patch.\n${changes}`,
      };
    }
    return null;
  }

  function verifyStage({ id, label, round, inputs, patch, baseline }) {
    observer.start(id, { label, round, inputs });
    const failure = verifyCandidate(patch, baseline);
    const tree = failure ? null : verifierRevision("HEAD^{tree}");
    const report = {
      status: failure ? "failed" : "passed",
      baseCommit,
      tree,
      patchSha256: createHash("sha256").update(patch).digest("hex"),
      checks: Object.keys(config.acceptanceCommands),
      failure,
    };
    const artifact = recordFile(`${id}-result`, "verification", "Verification result",
      `checks/${id}.json`, `${JSON.stringify(report, null, 2)}\n`, tree ? { revision: tree } : {});
    observer.finish(id, { status: report.status, reason: failure ? `${failure.check} failed.` : null, outputs: [artifact] });
    return { failure, artifact, tree };
  }

  function captureEvidence(side, revision, inputs, round) {
    if (!config.evidence) return [];
    const id = round ? `evidence-${round}` : "evidence-baseline";
    const label = side === "before" ? "Capture before" : "Capture after";
    observer.start(id, { label, round, inputs });
    try {
      const head = verifierRevision();
      for (const { path } of config.evidence.scenarios) {
        const ignored = run("git", ["check-ignore", "--quiet", "--", path], {
          cwd: verifiedWorkspace, allowFailure: true, capture: true,
        });
        if (ignored.status !== 0) throw new Error(`Evidence output must be ignored by Git: ${path}`);
      }
      const capture = run("sbx", [
        "exec", "--workdir", verifiedWorkspace, verifierSandbox,
        "node", join(input, "sprowi/run-commands.mjs"),
        "--config", effectiveConfigPath, "--group", "evidence",
      ], { allowFailure: true });
      if (capture.status !== 0) throw new Error(`Evidence command exited with status ${capture.status}.`);
      const changes = run("git", ["status", "--porcelain", "--untracked-files=all"], {
        cwd: verifiedWorkspace, capture: true,
      }).stdout.trim();
      if (changes || verifierRevision() !== head) throw new Error("The evidence command changed the checkout.");
      const { artifacts, missing } = collectEvidenceCapture({
        workspace: verifiedWorkspace, directory: output, evidence: config.evidence, side, revision, round,
      });
      const outputs = artifacts.map((artifact) => observer.artifact(artifact));
      observer.finish(id, {
        status: missing.length ? "unavailable" : "passed",
        reason: missing.length ? missing.map(({ id, reason }) => `${id}: ${reason}`).join("\n") : null,
        outputs,
      });
      return outputs;
    } catch (error) {
      observer.finish(id, { status: "unavailable", reason: failureReason(error) });
      return [];
    }
  }

  // The reviewer may not change the workspace; whatever it touched is undone.
  function reviewCandidate(round, patch, baseline) {
    if (!reviewEnabled) return { review: { pass: true, findings: [], scenarios: [] }, outputs: [] };
    const relativePath = `round-${round}-review/review.json`;
    const reportName = `review-${round}.json`;
    const reportPath = join(agentOutput, reportName);
    rmSync(reportPath, { force: true });
    const call = runEngine("review", round, [
      "--review-instructions", join(input, "review.md"),
      "--review-report", reportPath,
    ]);
    const report = readSandboxFile(agentOutput, reportName, 512 * 1024);
    if (report) call.outputs.push(recordFile(`review-${round}`, "review", "Review findings", relativePath, report));
    if (capturePatch(workspace, baseline) !== patch) {
      resetWorkspace(workspace, baseline);
      if (patch.trim()) run("git", ["apply", candidatePatchPath], { cwd: workspace });
    }
    return {
      review: call.ok && report ? parseReview(report.toString("utf8")) : null,
      outputs: call.outputs,
      reason: call.reason,
    };
  }

  let lastPatch = "";
  let candidate;
  let finalCandidate;
  let feedbackArtifact;
  try {
    prepareInputs();
    observer.finish("prepare", { status: "passed", outputs: [baseArtifact, ...taskArtifacts] });
    observer.start("setup", { label: "Set up sandboxes", inputs: [baseArtifact] });
    const verifiedBaseline = restoreBaseline(verifiedWorkspace);
    createSandbox(verifierEnvironment);

    // A check-only run answers the question every real run depends on: do the
    // configured commands pass on an untouched checkout? If they do not, round
    // one fails for reasons that have nothing to do with the agent.
    if (checkOnly) {
      runSetup(verifierSandbox, verifiedWorkspace);
      observer.finish("setup", { status: "passed" });
      const { failure } = verifyStage({
        id: "baseline", label: "Check baseline", inputs: [baseArtifact], patch: "", baseline: verifiedBaseline,
      });
      if (failure) {
        throw new Error(
          `The check \`${failure.check}\` fails on an untouched checkout.\nCommand: ${failure.command}\n\n${failure.output}`,
        );
      }
      console.log(`All ${Object.keys(config.acceptanceCommands).length} checks pass on an untouched ${projectName}.`);
      return { project: projectName, status: "checks-pass" };
    }

    const agentBaseline = restoreBaseline(workspace);
    // Before the setup commands, because this is where the engine credential
    // is read: a missing one should cost seconds, not two dependency installs.
    agentEnvironment = environmentFor(["agent.sbxenv.yaml", `${engine.name}.sbxenv.yaml`], {
      name: agentSandbox,
      engine: engine.name,
      workspace,
      input,
      output: agentOutput,
      config: effectiveConfigPath,
      secretCommand,
      ...(engine.cli ? { cli: engine.cli } : {}),
      ...(engine.name === "opencode" ? { modelHost: new URL(engine.upstreamUrl).host } : {}),
      ...(engine.name === "codex"
        ? { accountId: hostValue(engine.accountIdCommand, "the ChatGPT account id") }
        : {}),
    });
    createSandbox(agentEnvironment, engine.credential.service);
    runSetup(agentSandbox, workspace);
    runSetup(verifierSandbox, verifiedWorkspace);
    observer.finish("setup", { status: "passed" });
    const beforeEvidence = captureEvidence("before", baseCommit, [baseArtifact]);

    let previousSignature = null;
    // A round with only review findings is publishable. If a later round
    // breaks the checks, the run falls back to that patch.
    let lastVerified = null;

    for (let round = 1; round <= maxRounds; round += 1) {
      result.rounds = round;
      const implementationId = `implement-${round}`;
      const policyId = `policy-${round}`;
      observer.start(implementationId, {
        label: "Implement", round,
        inputs: [baseArtifact, ...taskArtifacts, ...(feedbackArtifact ? [feedbackArtifact] : [])],
      });
      emit({ type: "round", round, maxRounds });
      const implement = runEngine("implement", round, round > 1 ? ["--feedback", feedbackPath] : []);
      const patch = capturePatch(workspace, agentBaseline);
      const policyErrors = validatePatch(config, patch).errors;

      // Keep a policy-compliant candidate for diagnosis even after an engine
      // failure. It only becomes a publishable result after verification.
      const patchArtifact = !policyErrors.length && patch.trim()
        ? recordFile(`candidate-${round}`, "candidate-patch", "Candidate patch", `round-${round}.patch`, patch)
        : null;
      const outputs = [...implement.outputs, ...(patchArtifact ? [patchArtifact] : [])];
      observer.finish(implementationId, { status: implement.ok ? "passed" : "failed", reason: implement.reason, outputs });
      if (!implement.ok) {
        result.reason = implement.reason;
        break;
      }

      lastPatch = policyErrors.length ? "" : patch;
      observer.start(policyId, { label: "Check patch policy", round, inputs: patchArtifact ? [patchArtifact] : outputs });
      const policyArtifact = recordFile(`${policyId}-result`, "policy", "Patch policy result",
        `checks/${policyId}.json`, `${JSON.stringify({ errors: policyErrors }, null, 2)}\n`);
      observer.finish(policyId, { status: policyErrors.length ? "failed" : "passed", outputs: [policyArtifact] });
      const verificationInputs = [baseArtifact, policyArtifact, ...(patchArtifact ? [patchArtifact] : [])];
      candidate = { round, patch, artifacts: verificationInputs, tree: null, evidence: [] };
      const verification = policyErrors.length ? null : verifyStage({
        id: `verify-${round}`, label: "Verify in clean sandbox", round,
        inputs: verificationInputs, patch, baseline: verifiedBaseline,
      });
      const checkFailure = verification?.failure;
      if (verification) candidate.artifacts.push(verification.artifact);
      let problems = policyErrors.length
        ? { patchErrors: policyErrors }
        : checkFailure
          ? { checkFailure }
          : null;

      if (!problems) {
        candidate.tree = verification.tree;
        emit({ type: "checks-passed", round, maxRounds });
        const evidence = captureEvidence("after", verification.tree, [verification.artifact, ...beforeEvidence], round);
        candidate.evidence = [...beforeEvidence, ...evidence];
        const reviewId = `review-${round}`;
        observer.start(reviewId, { label: "Review", round, inputs: [...candidate.artifacts, ...candidate.evidence] });
        const { review, outputs: reviewOutputs, reason } = reviewCandidate(round, patch, agentBaseline);
        observer.finish(reviewId, {
          status: !reviewEnabled ? "skipped" : !review ? "unavailable" : review.pass ? "passed" : "findings",
          reason: reason ?? (reviewEnabled && !review ? "The review produced no usable verdict." : null),
          outputs: reviewOutputs,
        });
        candidate.artifacts.push(...reviewOutputs);
        result.review = review;
        if (!review || review.pass) result.problems = null;
        if (!review) {
          result.status = "verified";
          result.reason = "The review produced no usable verdict.";
          finalCandidate = candidate;
          break;
        }
        if (review.pass) {
          result.status = "verified";
          finalCandidate = candidate;
          break;
        }
        result.status = "verified-with-findings";
        problems = { findings: review.findings };
        lastVerified = { ...candidate, review, problems };
      } else {
        result.status = "failed";
      }

      result.problems = problems;
      const summary = problemSummary(problems);
      const signature = problemSignature(problems);
      if (signature === previousSignature) {
        result.reason = `No progress: ${summary} failed the same way twice.`;
        break;
      }
      previousSignature = signature;
      if (round === maxRounds) {
        result.reason = `Still failing ${summary} after ${maxRounds} rounds.`;
        break;
      }
      emit({ type: "retry", round, maxRounds, summary });
      const feedbackId = `feedback-${round}`;
      observer.start(feedbackId, { label: "Send back for rework", round, inputs: candidate.artifacts });
      const document = feedbackDocument(round, maxRounds, problems);
      writeFileSync(feedbackPath, document);
      feedbackArtifact = recordFile(`${feedbackId}-document`, "feedback", "Feedback for next round", `round-${round}-feedback.md`, document);
      observer.finish(feedbackId, { status: "passed", reason: summary, outputs: [feedbackArtifact] });
    }

    if (!finalCandidate && lastVerified) {
      result.status = "verified-with-findings";
      result.reason = `${result.reason ?? "Review findings remain."} Kept the verified patch from round ${lastVerified.round}.`;
      result.review = lastVerified.review;
      result.problems = lastVerified.problems;
      lastPatch = lastVerified.patch;
      finalCandidate = lastVerified;
    }

    // Written only once the agent sandbox is gone, so nothing sandboxed can
    // replace the verified patch or the verdict afterwards.
    removeSandbox(agentEnvironment);
    agentEnvironment = null;
    if (finalCandidate) {
      result.verifiedRound = finalCandidate.round;
      result.verifiedTree = finalCandidate.tree;
    }
    const finalInputs = finalCandidate ? [...finalCandidate.artifacts, ...finalCandidate.evidence] : candidate?.artifacts ?? [];
    observer.start("result", { label: "Archive result", inputs: finalInputs });
    const patchPath = join(output, "result.patch");
    const finalOutputs = [];
    if (lastPatch.trim()) {
      finalOutputs.push(recordFile("result-patch", finalCandidate ? "verified-patch" : "candidate-patch",
        finalCandidate ? "Verified patch" : "Unverified result patch", "result.patch", lastPatch,
        finalCandidate ? { revision: finalCandidate.tree } : {}));
    } else writeFileSync(patchPath, lastPatch, { mode: 0o600 });
    const usage = sumUsage(engine, usages);
    finalOutputs.push(recordFile("total-usage", "usage", "Total usage", "usage.json", `${JSON.stringify(usage, null, 2)}\n`));
    const resultPath = join(output, "result.json");
    writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
    // The compatibility result may gain publication metadata below; its
    // contents are not the immutable patch handoff.
    finalOutputs.push(observer.artifact({ id: "result-json", kind: "result", label: "Run result", path: "result.json" }));
    observer.finish("result", { status: result.status, reason: result.reason, outputs: finalOutputs });

    console.log(
      `Usage: ${usage.steps} steps, ${usage.totalTokens} tokens, $${usage.costUsd.toFixed(3)} over ${usage.calls} call(s).`,
    );
    console.log(`SPROWI_RESULT ${resultPath}`);

    if (result.status === "failed") {
      throw new Error(result.reason ?? "The loop did not converge.");
    }
    console.log(`Verified patch: ${patchPath}`);
    if (publish) {
      observer.start("publish", { label: "Publish draft pull request", inputs: [...finalOutputs, ...finalCandidate.evidence] });
      try {
        const { publishPatch } = await import("./publish.mjs");
        const selectedImages = new Set(finalCandidate.evidence);
        const visualEvidence = observer.snapshot().artifacts
          .filter((artifact) => selectedImages.has(artifact.id))
          .map((artifact) => ({ ...artifact, file: join(output, artifact.path) }));
        result.publication = await publishPatch({ project, config, taskDirectory: input, patchPath, result, visualEvidence });
        writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`);
        const outputs = [recordFile("publication", "publication", "Publication result", "publication.json",
          `${JSON.stringify(result.publication, null, 2)}\n`)];
        if (result.publication.url) outputs.push(observer.artifact({
          id: "pull-request", kind: "pull-request", label: "Draft pull request", url: result.publication.url,
        }));
        observer.finish("publish", {
          status: result.publication.published ? "passed" : "skipped",
          reason: result.publication.reason ?? (result.publication.evidence?.status === "failed" ? result.publication.evidence.reason : null),
          outputs,
        });
      } catch (error) {
        observer.finish("publish", { status: "failed", reason: failureReason(error) });
        const failure = new Error(failureReason(error), { cause: error });
        failure.sprowiStatus = result.status;
        throw failure;
      }
    }
    return result;
  } finally {
    if (agentEnvironment) removeSandbox(agentEnvironment);
    removeSandbox(verifierEnvironment);
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
}
