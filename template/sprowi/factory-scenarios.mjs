// Scenarios connect the owner's brief to executed tests. Every "##" heading in
// acceptance-tests.md is a scenario with a stable ID, and a test proves it by
// carrying [scenario:<id>] in its name in a JUnit report.

import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const MAX_REPORT_BYTES = 16 * 1024 * 1024;
const tag = /\[scenario:([a-z0-9][a-z0-9-]{0,79})\]/g;

function slug(title) {
  return title.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
}

export function readScenarios(markdown, source = "acceptance-tests.md") {
  const scenarios = [];
  let fenced = false;
  let stray = "";
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = !fenced && /^##\s+(.+?)\s*#*$/.exec(line)?.[1];
    if (heading) {
      const explicit = [...heading.matchAll(tag)].map((match) => match[1]);
      const title = heading.replace(tag, "").trim();
      if (explicit.length > 1 || /^<.*>$/.test(title)) throw new Error(`${source}: give "${heading}" a real name and at most one [scenario:<id>].`);
      const id = explicit[0] ?? slug(title);
      if (!id) throw new Error(`${source}: "${heading}" needs an ID, for example "## ${heading} [scenario:my-id]".`);
      if (scenarios.some((scenario) => scenario.id === id)) throw new Error(`${source}: the scenario ID ${id} appears twice.`);
      scenarios.push({ id, title: title || id, text: "" });
    } else if (scenarios.length) scenarios.at(-1).text += `${line}\n`;
    else if (!/^#\s/.test(line)) stray += line.trim();
  }
  if (!scenarios.length && stray) {
    throw new Error(`${source}: start every scenario with its own "## <name>" heading, so a test can prove it.`);
  }
  for (const { title, text } of scenarios) {
    const missing = ["GIVEN", "WHEN", "THEN"].filter((word) => !new RegExp(`\\b${word}\\b`, "i").test(text));
    if (missing.length) throw new Error(`${source}: the scenario "${title}" has no ${missing.join(", ")}.`);
  }
  return scenarios.map(({ id, title }) => ({ id, title }));
}

// The testcases of a JUnit report, read with the yq the hub already requires.
// A test counts only when it ran: failed, broken and skipped ones prove nothing.
export function readTestReport(file) {
  if (statSync(file).size > MAX_REPORT_BYTES) throw new Error("The JUnit report is larger than 16 MB.");
  const result = spawnSync("yq", ["--input-format=xml", "--output-format=json", "--indent=0", ".", "-"], {
    input: readFileSync(file), encoding: "utf8", timeout: 30000, maxBuffer: 8 * MAX_REPORT_BYTES,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Could not read the JUnit report with yq v4: ${result.error?.message ?? result.stderr.trim()}`);
  }
  const tests = [];
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
      if (key !== "testcase") {
        visit(value);
        continue;
      }
      for (const testcase of [value].flat()) {
        const name = testcase?.["+@name"];
        if (typeof name !== "string") continue;
        const passed = !["failure", "error", "skipped"].some((state) => Object.hasOwn(testcase, state));
        const group = testcase["+@file"] ?? testcase["+@classname"];
        tests.push({ name, passed, label: (group && group !== "test" ? `${group} › ${name}` : name).slice(0, 800) });
      }
    }
  };
  visit(JSON.parse(result.stdout));
  return tests;
}

// Each scenario with the passing tests that carry its ID.
export function proveScenarios(scenarios, tests) {
  return scenarios.map(({ id, title }) => ({
    id, title,
    tests: [...new Set(tests.filter(({ name, passed }) => passed && [...name.matchAll(tag)].some((match) => match[1] === id))
      .map(({ label }) => label))],
  }));
}
