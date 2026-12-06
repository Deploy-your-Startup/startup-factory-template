#!/usr/bin/env node

// The host side of a Sprowi run: prepare two throwaway checkouts of the target
// project, create the agent and verifier sandboxes, then drive rounds of
// implement → patch policy → verify → review until the change is verified or
// the budget is gone. Nothing here trusts the sandbox: the patch is taken
// against a recorded baseline and checked by a verifier that has no
// credentials of its own.

import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  feedbackDocument,
  problemSignature,
  problemSummary,
  sumUsage,
} from "./feedback.mjs";
import { hubRoot, loadConfig, resolveEngine, validateConfig, validatePatch } from "./lib.mjs";
import { openSession } from "./run-session.mjs";

export async function runLoop({
  projectName, taskDirectory, engineName, model, tuning, rounds, publish, checkOnly,
  configuration, expectedRevision, outputDirectory, onProgress,
}) {
  const config = configuration ?? loadConfig(projectName);
  const configErrors = validateConfig(config);
  if (configErrors.length > 0) {
    throw new Error(`sprowi/projects/${projectName}.json is not usable:\n- ${configErrors.join("\n- ")}`);
  }
  // A run-scoped override: the effective config handed to the sandbox is built
  // from this object, so the sandbox sees the model the run actually uses.
  const engine = { ...resolveEngine(config, engineName), ...(model ? { model } : {}), ...tuning };
  const maxRounds = rounds ?? config.limits.maxRounds;
  const taskName = taskDirectory ? basename(taskDirectory) : "check";
  const runIdentifier = `${new Date().toISOString().replaceAll(/[:.]/g, "-")}-${taskName}`;
  const output = outputDirectory ?? join(hubRoot, "sprowi/runs", projectName, runIdentifier);
  const session = openSession({
    projectName, config, taskDirectory: checkOnly ? undefined : taskDirectory, expectedRevision, outputDirectory: output,
  });
  const { project, usages, emit, reviewEnabled } = session;

  console.log(`Sprowi is working on ${projectName} / ${taskName} with ${engine.name}.`);
  console.log(`Run directory: ${output}`);

  const result = {
    project: projectName,
    task: taskName,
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

  function observeStation(station, round, operation, describe) {
    if (!onProgress) return operation();
    const started = performance.now();
    onProgress({ station, round, phase: "started", at: new Date().toISOString() });
    const finish = (observation) => onProgress({
      station,
      round,
      phase: "finished",
      at: new Date().toISOString(),
      durationMs: Math.round(performance.now() - started),
      ...observation,
    });
    let value;
    try {
      value = operation();
    } catch (error) {
      finish({ outcome: "failed", details: { reason: error.message } });
      throw error;
    }
    finish(describe(value));
    return value;
  }

  let lastPatch = "";
  try {
    observeStation("verifier-setup", null, () => session.createVerifier(), () => ({ outcome: "passed" }));

    // A check-only run answers the question every real run depends on: do the
    // configured commands pass on an untouched checkout? If they do not, round
    // one fails for reasons that have nothing to do with the agent.
    if (checkOnly) {
      session.setupVerifier();
      const { failure } = session.verify("");
      if (failure) {
        throw new Error(
          `The check \`${failure.check}\` fails on an untouched checkout.\nCommand: ${failure.command}\n\n${failure.output}`,
        );
      }
      console.log(`All ${Object.keys(config.acceptanceCommands).length} checks pass on an untouched ${projectName}.`);
      return { project: projectName, status: "checks-pass" };
    }

    // Before the setup commands, because this is where the engine credential
    // is read: a missing one should cost seconds, not two dependency installs.
    observeStation("agent-setup", null, () => session.createAgent(engine), () => ({ outcome: "passed" }));
    observeStation("project-setup", null, () => {
      session.setupAgent();
      session.setupVerifier();
    }, () => ({ outcome: "passed" }));

    let previousSignature = null;
    let feedback;
    // A round with only review findings is publishable. If a later round
    // breaks the checks, the run falls back to that patch.
    let lastVerified = null;

    for (let round = 1; round <= maxRounds; round += 1) {
      result.rounds = round;
      emit({ type: "round", round, maxRounds });
      const implement = observeStation("implement", round,
        () => session.implement(engine, `round-${round}-implement`, { feedback }),
        (call) => call.ok ? { outcome: "passed" } : { outcome: "failed", details: { reason: call.reason } },
      );
      if (!implement.ok) {
        result.reason = implement.reason;
        break;
      }

      const patch = session.capturePatch();
      lastPatch = patch;
      let problems = observeStation("verify", round, () => {
        const policyErrors = validatePatch(config, patch).errors;
        if (policyErrors.length) return { patchErrors: policyErrors };
        const checkFailure = session.verify(patch).failure;
        return checkFailure ? { checkFailure } : null;
      }, (failure) => failure
        ? { outcome: "failed", details: failure }
        : { outcome: "passed", details: { checks: Object.keys(config.acceptanceCommands) } },
      );

      if (!problems) {
        emit({ type: "checks-passed", round, maxRounds });
        const review = observeStation("review", round, () => reviewEnabled
          ? session.review(engine, `round-${round}-review`, patch).verdict
          : { pass: true, findings: [], scenarios: [] }, (verdict) => {
          if (!reviewEnabled) return { outcome: "skipped" };
          if (!verdict) return { outcome: "unavailable", details: { reason: "The review produced no usable verdict." } };
          return verdict.pass ? { outcome: "passed" } : { outcome: "findings", details: { findings: verdict.findings } };
        });
        result.review = review;
        if (!review || review.pass) result.problems = null;
        if (!review) {
          result.status = "verified";
          result.reason = "The review produced no usable verdict.";
          break;
        }
        if (review.pass) {
          result.status = "verified";
          break;
        }
        result.status = "verified-with-findings";
        problems = { findings: review.findings };
        lastVerified = { round, patch, review, problems };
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
      observeStation("rework", round, () => {
        emit({ type: "retry", round, maxRounds, summary });
        feedback = feedbackDocument(round, maxRounds, problems);
      }, () => ({ outcome: "retry", details: { summary } }));
    }

    if (result.status === "failed" && lastVerified) {
      result.status = "verified-with-findings";
      result.reason = `${result.reason} Kept the verified patch from round ${lastVerified.round}.`;
      result.review = lastVerified.review;
      result.problems = lastVerified.problems;
      lastPatch = lastVerified.patch;
    }

    // Written only once the agent sandbox is gone, so nothing sandboxed can
    // replace the verified patch or the verdict afterwards.
    session.removeAgent();
    const patchPath = join(output, "result.patch");
    writeFileSync(patchPath, lastPatch);
    writeFileSync(join(output, "usage.json"), `${JSON.stringify({ ...sumUsage(engine, usages), unreportedCalls: session.unreportedCalls() }, null, 2)}\n`);
    const resultPath = join(output, "result.json");
    writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`);

    const usage = sumUsage(engine, usages);
    console.log(
      `Usage: ${usage.steps} steps, ${usage.totalTokens} tokens, $${usage.costUsd.toFixed(3)} over ${usage.calls} call(s).`,
    );
    console.log(`SPROWI_RESULT ${resultPath}`);

    if (result.status === "failed") {
      throw new Error(result.reason ?? "The loop did not converge.");
    }
    console.log(`Verified patch: ${patchPath}`);
    if (publish) {
      const { publishPatch } = await import("./publish.mjs");
      result.publication = await publishPatch({ project, config, taskDirectory, patchPath, result });
      writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`);
    }
    return result;
  } finally {
    session.close();
  }
}
