// How a line looks and moves in the hall. Everything here is appearance: it has
// a default, so a playbook without a look is complete, and it never counts as a
// setting of the run.

export const stationIcons = ["draft", "scan", "stamp", "build", "flask", "lens", "shield", "wrench", "launch", "stop", "package"];
export const stationWork = ["scan", "think", "stamp", "build", "test", "inspect", "repair", "none"];
export const openings = ["rise", "none"];
export const finales = ["liftoff", "fireworks", "none"];
export const longestCountdown = 10;

const workFor = {
  "discovery.research": "scan", "sprowi.discovery": "think", "factory.await-selection": "stamp",
  "feature.prepare": "scan", "sprowi.plan-review": "inspect", "factory.approval": "stamp",
  "sprowi.feature": "build", "sprowi.implement": "build", "sprowi.verify": "test", "sprowi.review": "inspect",
  "factory.rework": "repair",
};
const lineLook = { opening: "rise", countdown: 5, finale: "liftoff", sign: "Startup works" };

// What moves at the rocket while the station works.
export const workOf = (station) => station.look?.work ?? workFor[station.uses] ?? "none";

// The look of a whole workflow with its defaults filled in.
export const lookOf = (workflow) => ({ ...lineLook, ...workflow?.look });
