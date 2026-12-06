// What travels between stations. A visit publishes outputs with a digest, and a
// later visit names the exact outputs it received and who made them. The files
// live in the run folder, outside everything a sandbox can write.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const sha256 = (content) => createHash("sha256").update(content).digest("hex");

export const visitName = (visit) => String(visit.id).padStart(2, "0") + "-" + visit.station;

// Publishes a file that already exists in the run folder, or writes `content` to it.
export function publish({ directory }, visit, { kind, label, path, content, ...facts }) {
  const file = join(directory, path);
  if (content !== undefined) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, content, { mode: 0o600, flag: "wx" });
  }
  const bytes = readFileSync(file);
  const output = { kind, label, path, sha256: sha256(bytes), bytes: bytes.length, from: visit.id, ...facts };
  visit.outputs = [...(visit.outputs ?? []), output];
  return output;
}

export const publishJson = (context, visit, { value, ...output }) =>
  publish(context, visit, { ...output, path: "handoffs/" + visitName(visit) + ".json", content: JSON.stringify(value, null, 2) + "\n" });

// The outputs a station works with. `earlier` are the visits before it. The
// owner approves every skill of the line, a model station gets only its own.
export function receivedBy({ uses, skills = [] }, earlier) {
  const made = earlier.flatMap((visit) => (visit.outputs ?? []).filter((output) => output.from === visit.id));
  const brief = made.filter(({ kind }) => kind === "brief");
  // Instructions for one kind of reviewer reach nobody else.
  const task = (own) => brief.filter(({ path }) => path === own || !["brief/review.md", "brief/plan-review.md"].includes(path));
  const last = (kind) => made.findLast((output) => output.kind === kind);
  const some = (...outputs) => outputs.filter(Boolean);
  const candidate = last("candidate");
  // The startup's own commands: the owner approves them, the checks run them.
  const commands = last("interface");
  // Several stations can each prove or review a part of the same candidate.
  const passed = (kind) => [...new Map(made
    .filter((output) => output.kind === kind && output.passed && output.candidate === candidate?.sha256)
    .map((output) => [earlier[output.from - 1].station, output])).values()];
  const inputs = {
    "sprowi.plan-review": () => task("brief/plan-review.md"),
    "factory.approval": () => [...brief, ...some(commands, last("plan-review"))],
    "sprowi.implement": () => [...task(), ...some(candidate, last("feedback"))],
    "sprowi.verify": () => some(commands, candidate),
    "sprowi.review": () => [...task("brief/review.md"), ...some(candidate), ...passed("evidence")],
    "factory.handoff": () => (candidate ? [candidate, ...passed("evidence"), ...passed("review")] : earlier.at(-1)?.outputs ?? []),
  }[uses];
  const pinned = made.filter(({ kind, name }) => kind === "skill" && (uses === "factory.approval" || skills.includes(name)));
  return [...(inputs ? inputs() : earlier.at(-1)?.outputs ?? []).filter(({ kind }) => kind !== "skill"), ...pinned];
}
