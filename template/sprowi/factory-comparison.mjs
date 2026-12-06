// What the runs of one line achieved, grouped by the settings they ran with.
// Every figure keeps the number of runs behind it, and a value nobody recorded
// stays unknown instead of counting as zero.

import { measureRun } from "./factory-metrics.mjs";
import { changedSettings } from "./factory-settings.mjs";

const usesOf = (run, visit) => run.definition?.stations?.[visit?.station]?.uses;
const ended = (run) => ["passed", "failed"].includes(run.status);

function median(numbers) {
  if (!numbers.length) return null;
  const sorted = numbers.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// A station that loops on its own names the round in each of its steps.
function roundsOf(run) {
  const rounds = (run.visits ?? []).flatMap(({ round, checks }) => [round, ...(checks ?? []).map((check) => check.round)]).filter(Number.isInteger);
  return rounds.length ? Math.max(...rounds) : null;
}

// The visits whose result went to rework.
const sentBack = (run) => (run.visits ?? []).filter((_, index) => usesOf(run, run.visits[index + 1]) === "factory.rework");

// Rework and stop only carry on a problem. The station before them found it.
function stoppedAt(run) {
  return run.status === "failed" ? run.visits.findLast((visit) => !["factory.stop", "factory.rework"].includes(usesOf(run, visit))) : undefined;
}

// Stations by how many of the runs they concern, most first.
function countStations(runs, visitsOf) {
  const counts = new Map();
  for (const run of runs) {
    for (const station of new Set(visitsOf(run).map((visit) => visit.station))) {
      const entry = counts.get(station) ?? { label: run.definition.stations[station]?.label ?? station, runs: 0 };
      counts.set(station, { ...entry, runs: entry.runs + 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.runs - a.runs);
}

function measureGroup(runs) {
  const finished = runs.filter(ended);
  const verified = finished.filter(({ status }) => status === "passed");
  const rounds = verified.map(roundsOf).filter((round) => round !== null);
  // Failed and interrupted runs cost something too, so a patch carries their share.
  const spent = runs.filter((run) => ended(run) || run.status === "interrupted").map(measureRun);
  const sum = (key) => spent.reduce((total, measured) => total + measured[key], 0);
  return {
    runs: runs.length,
    tasks: new Set(runs.map(({ feature }) => feature?.task)).size,
    ended: finished.length,
    interrupted: runs.filter(({ status }) => status === "interrupted").length,
    open: runs.filter(({ status }) => ["running", "waiting"].includes(status)).length,
    resumed: runs.filter(({ resumes }) => resumes?.length).length,
    verified: verified.length,
    firstRound: verified.filter((run) => roundsOf(run) === 1 && !run.resumes?.length).length,
    unknownRounds: verified.length - rounds.length,
    rounds: median(rounds),
    spent: Object.fromEntries(["calls", "unreported", "unpriced", "costUsd", "tokens", "workingMs", "untimed"].map((key) => [key, sum(key)])),
    stopped: countStations(finished, (run) => [stoppedAt(run)].filter(Boolean)),
    sentBack: countStations(finished, sentBack),
  };
}

// runs: newest first, all of one line. The groups come back newest first, each
// with what changed since the settings used before it.
export function compareRuns(runs) {
  const groups = new Map();
  for (const run of runs) {
    if (!run.settings) continue;
    const key = run.settings.fingerprint;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(run);
  }
  const compared = [...groups].map(([fingerprint, members]) => ({
    fingerprint, values: members[0].settings.values, lastRun: members[0].id, lastAt: members[0].startedAt, definition: members[0].definition,
    ...measureGroup(members),
  }));
  return {
    groups: compared.map((group, index) => ({
      ...group, changes: compared[index + 1] ? changedSettings(compared[index + 1].values, group.values) : null,
    })),
    unrecorded: runs.filter(({ settings }) => !settings).length,
  };
}
