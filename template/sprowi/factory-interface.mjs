// What a startup offers to a line, and which stations use it. A line names an
// ID such as checks.test; startup-interface.yaml says what it means.

const reviewers = ["sprowi.review", "sprowi.plan-review", "sprowi.feature"];
const models = [...reviewers, "sprowi.implement"];

export function describeInterface({ resources, setupCommands, acceptanceCommands, testReports }, definition) {
  const stations = Object.values(definition.stations);
  const labels = (matches) => stations.filter(matches).map(({ label }) => label);
  const readers = { "testing.review-policy": reviewers, "product.context": models };
  return [
    ...Object.entries(setupCommands).map(([id, argv]) => ({ id, calls: argv.join(" "), usedBy: ["Every sandbox"] })),
    ...Object.entries(acceptanceCommands).map(([id, argv]) => ({
      id, calls: argv.join(" "), ...(testReports[id] ? { report: testReports[id] } : {}),
      usedBy: labels(({ uses, checks }) => uses === "sprowi.feature" || uses === "sprowi.verify" && (!checks || checks.includes(id))),
    })),
    ...Object.entries(resources).map(([id, { path }]) => ({ id, calls: path, usedBy: labels(({ uses }) => readers[id]?.includes(uses)) })),
  ];
}

export function interfaceText(entries) {
  const width = Math.max(...entries.map(({ id }) => id.length));
  return entries.map(({ id, calls, usedBy }) => "  " + id.padEnd(width) + "  " + calls + "  → " + (usedBy.join(", ") || "no station uses it")).join("\n");
}

export function renderInterface(entries, startup, { html }) {
  if (!entries?.length) return "";
  const rows = entries.map(({ id, calls, report, usedBy }) => `<tr><th scope="row"><code>${html(id)}</code></th><td><code>${html(calls)}</code>${report ? `<small>proves scenarios with ${html(report)}</small>` : ""}</td><td>${usedBy.length ? html(usedBy.join(", ")) : "No station uses it"}</td></tr>`).join("");
  return `<section class="tuning" aria-labelledby="interface-heading"><h2 id="interface-heading">Startup interface</h2>
    <p class="knob-note">What the line calls in ${html(startup)}, as its <code>startup-interface.yaml</code> defines it.</p>
    <div class="table-scroll"><table><thead><tr><th scope="col">The line asks for</th><th scope="col">The startup answers with</th><th scope="col">Used by</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}
