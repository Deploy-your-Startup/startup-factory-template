// What a run took, derived from its journal: time, rounds, tokens and cost.
// A value nobody recorded stays null, so it can be shown as unknown instead of
// counting as zero.

const humanStations = new Set(["factory.approval", "factory.await-selection"]);

function between(start, end) {
  const duration = Date.parse(end) - Date.parse(start);
  return Number.isFinite(duration) && duration >= 0 ? duration : null;
}

// Codex runs on a subscription and reports no cost. Claude names its cost in the
// last event, which a stopped call never sends.
function costOf(usage) {
  if (usage.costUsd > 0) return usage.costUsd;
  return usage.engine === "codex" || usage.complete === false || usage.limitReached ? null : 0;
}

// A station that loops on its own records one sum for several calls.
export function measureUsage(visits) {
  const total = { calls: 0, unreported: 0, unpriced: 0, tokens: 0, costUsd: 0 };
  for (const { call, usage } of visits) {
    if (!usage) {
      if (call) {
        total.calls += 1;
        total.unreported += 1;
      }
      continue;
    }
    const calls = usage.calls ?? 1;
    const unreported = usage.unreportedCalls ?? 0;
    const cost = costOf(usage);
    total.calls += calls + unreported;
    total.unreported += unreported;
    total.tokens += usage.totalTokens ?? 0;
    if (cost === null) total.unpriced += calls;
    else total.costUsd += cost;
  }
  return total;
}

function measureVisits(visits, stations) {
  const result = { visits: visits.length, workingMs: 0, waitingMs: 0, untimed: 0, open: 0, ...measureUsage(visits) };
  for (const visit of visits) {
    const duration = between(visit.startedAt, visit.finishedAt);
    if (duration === null) result[["running", "waiting"].includes(visit.status) ? "open" : "untimed"] += 1;
    else if (humanStations.has(stations[visit.station]?.uses)) result.waitingMs += duration;
    else result.workingMs += duration;
  }
  return result;
}

export const visitDuration = (visit) => between(visit.startedAt, visit.finishedAt);

export function measureRun(run) {
  const visits = run.visits ?? [];
  const stations = run.definition?.stations ?? {};
  const group = (key) => {
    const groups = new Map();
    for (const visit of visits) {
      if (visit[key] !== undefined) groups.set(visit[key], [...(groups.get(visit[key]) ?? []), visit]);
    }
    return [...groups].map(([name, members]) => ({ [key]: name, last: members.at(-1), ...measureVisits(members, stations) }));
  };
  const total = measureVisits(visits, stations);
  const elapsedMs = between(run.startedAt, run.finishedAt);
  return {
    ...total,
    elapsedMs,
    // The time a stopped run lay still before the owner resumed it.
    pausedMs: run.resumes?.length && elapsedMs !== null && !total.untimed ? Math.max(0, elapsedMs - total.workingMs - total.waitingMs) : 0,
    stations: group("station"),
    rounds: group("round"),
  };
}

// --- words ------------------------------------------------------------------

export const plural = (count, word, words = word + "s") => new Intl.NumberFormat("en").format(count) + " " + (count === 1 ? word : words);

export function durationLabel(milliseconds) {
  if (milliseconds === null) return "unknown";
  if (milliseconds < 9950) return (milliseconds / 1000).toFixed(1) + " s";
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return seconds + " s";
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? minutes + " min " + (seconds % 60) + " s" : Math.floor(minutes / 60) + " h " + (minutes % 60) + " min";
}

// A sum with gaps is a lower bound. Without any value there is nothing to show.
export const atLeast = (value, missing, known) => (!missing ? value : known ? "at least " + value : "unknown");
