import { randomUUID } from "node:crypto";
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isEvidencePath, isEvidenceViewport } from "./lib.mjs";

const COLORS = new Map([
  ["active", "working"], ["running", "working"], ["waiting", "working"],
  ["passed", "good"], ["verified", "good"], ["checks-pass", "good"], ["published", "good"], ["succeeded", "good"],
  ["verified-with-findings", "warning"], ["findings", "warning"], ["unavailable", "warning"], ["skipped", "warning"],
  ["blocked", "warning"], ["failed", "bad"], ["interrupted", "bad"],
]);

const STYLES = `
:root{color-scheme:dark;--ground:#14181d;--steel:#222a32;--line:#52606d;--ink:#eef3f8;--muted:#afbcc9;--orange:#ffab73;--good:#a7e2b2;--warning:#f2d371;--bad:#ffa9a2}
*{box-sizing:border-box}body{margin:0;background:var(--ground);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{width:min(100% - 32px,1120px);margin:auto}header{padding:42px 0 28px;border-bottom:1px solid var(--line)}
h1,h2,h3,p{margin:0}h1{font-size:clamp(2rem,4.2vw,3.8rem);line-height:1.04;overflow-wrap:anywhere}h2{font-size:1.4rem}h3{font-size:1.1rem}
a{color:var(--orange);overflow-wrap:anywhere;text-underline-offset:.2em}a:focus-visible,summary:focus-visible{outline:2px solid var(--orange);outline-offset:3px}
.top,.stage-title,.handoff-title{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap}
.kicker{color:var(--orange);font-weight:700;letter-spacing:.08em}.project{color:var(--muted);margin:14px 0 4px}.meta{color:var(--muted);font-size:.875rem;overflow-wrap:anywhere}
.facts{display:flex;flex-wrap:wrap;gap:8px 24px;margin-top:16px}.facts span{display:inline-block}
.badge{font-size:.83rem;font-weight:650;color:var(--muted);padding:3px 9px;border:1px solid currentColor;border-radius:20px;white-space:nowrap}
.working{color:var(--orange)}.good{color:var(--good)}.warning{color:var(--warning)}.bad{color:var(--bad)}
section{margin:30px 0}.line{display:flex;gap:13px;flex-wrap:wrap;padding:16px;margin:12px 0 20px;list-style:none;background:var(--steel);border-inline-start:4px solid var(--orange);border-radius:8px}
.line li{display:flex;align-items:center;gap:13px}.line li:not(:last-child)::after{content:"→";color:var(--muted)}
.line a{color:var(--ink)}.line .dot{display:inline-block;margin-right:6px;color:var(--muted)}.line .dot.working{color:var(--orange)}.line .dot.good{color:var(--good)}.line .dot.warning{color:var(--warning)}.line .dot.bad{color:var(--bad)}
details{padding:12px 16px;margin:8px 0;border:1px solid var(--line);border-radius:8px;background:var(--steel)}details:target{border-color:var(--orange)}summary{cursor:pointer}summary .stage-title{display:inline-flex;width:calc(100% - 1.2em);vertical-align:middle}
.reason{white-space:pre-line;overflow-wrap:anywhere}.stage-body{border-top:1px solid var(--line);margin-top:12px;padding-top:12px}.stage-body>p{margin-bottom:8px}.ports{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.ports article{padding:10px 12px;border:1px solid var(--line);border-radius:6px}.ports ol,.files{padding-left:1.35em;margin:4px 0}.port-label{color:var(--orange);font-size:.875rem;font-weight:700}
.comparison{margin:14px 0 24px}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.pair figure{margin:0;background:var(--steel);border:1px solid var(--line);border-radius:8px;overflow:hidden}.pair img{width:100%;height:auto;display:block;background:var(--ground)}.pair figcaption{display:flex;flex-wrap:wrap;gap:3px 8px;padding:10px}
code{overflow-wrap:anywhere}footer{margin:25px 0 45px;padding-top:12px;border-top:1px solid var(--line)}
@media(max-width:620px){.ports,.pair{grid-template-columns:minmax(0,1fr)}header{padding-top:25px}.line{gap:9px}.line li{gap:9px}}
`;

function html(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function relativeLink(path) {
  if (typeof path !== "string") return null;
  const parts = path.split("/");
  if (!parts.every((part) => /^[\w.-]+$/.test(part) && part !== "." && part !== "..")) return null;
  return `./${parts.map(encodeURIComponent).join("/")}`;
}

function externalLink(url) {
  try {
    const address = new URL(url);
    return address.protocol === "https:" && !address.username && !address.password ? address.href : null;
  } catch {
    return null;
  }
}

function status(value) {
  return `<span class="badge ${COLORS.get(value) ?? ""}">${html(String(value ?? "pending").replaceAll("-", " "))}</span>`;
}

function artifactLink(artifact) {
  const target = relativeLink(artifact.path) ?? externalLink(artifact.url);
  const label = html(artifact.label ?? artifact.id);
  return target ? `<a href="${html(target)}" rel="noreferrer">${label}</a>` : label;
}

function port(label, ids, artifacts) {
  const items = (ids ?? []).map((id) => artifacts.get(id)).filter(Boolean);
  return `<article><div class="port-label">${label}</div>${items.length
    ? `<ol>${items.map((artifact) => `<li>${artifactLink(artifact)}</li>`).join("")}</ol>`
    : '<p class="meta">None recorded</p>'}</article>`;
}

function station(stage, artifacts) {
  const label = `${html(stage.label)}${stage.round ? ` <span class="meta">· Round ${html(stage.round)}</span>` : ""}`;
  const time = [stage.startedAt, stage.finishedAt].filter(Boolean).join(" → ");
  return `<details id="stage-${html(stage.id)}"${stage.status !== "pending" ? " open" : ""}>
<summary><span class="stage-title"><strong>${label}</strong>${status(stage.status)}</span></summary>
<div class="stage-body">${time ? `<p class="meta">${html(time)}</p>` : ""}${stage.reason ? `<p class="reason">${html(stage.reason)}</p>` : ""}
<div class="ports">${port("Rein", stage.inputs, artifacts)}${port("Raus", stage.outputs, artifacts)}</div></div></details>`;
}

function comparisonImage(artifact, label) {
  const url = html(relativeLink(artifact.path));
  const { width, height } = artifact.viewport;
  const revision = String(artifact.revision ?? "");
  const details = revision ? `<code title="${html(revision)}">${html(revision.slice(0, 12))}</code> · ` : "";
  return `<figure><a href="${url}"><img src="${url}" alt="${html(`${label} · ${artifact.label}`)}" width="${width}" height="${height}" loading="lazy"></a>
<figcaption><b>${html(label)}</b><span class="meta">${details}${width} × ${height}</span></figcaption></figure>`;
}

function comparisons(artifacts) {
  const groups = new Map();
  for (const artifact of artifacts.values()) {
    if (artifact.kind !== "screenshot" || artifact.mime !== "image/png" ||
        !artifact.pairId || !isEvidencePath(artifact.path) || !isEvidenceViewport(artifact.viewport)) continue;
    if (!groups.has(artifact.pairId)) groups.set(artifact.pairId, { before: null, after: [] });
    const group = groups.get(artifact.pairId);
    if (artifact.side === "before") group.before ??= artifact;
    if (artifact.side === "after") group.after.push(artifact);
  }
  const matched = [];
  for (const [id, { before, after }] of groups) {
    if (!before) continue;
    const pairs = after.filter((artifact) => artifact.viewport.width === before.viewport.width &&
      artifact.viewport.height === before.viewport.height);
    if (pairs.length) {
      matched.push(`<div class="comparison" id="pair-${html(id)}"><h3>${html(before.label)}</h3>${pairs.map((artifact) =>
        `<div class="pair">${comparisonImage(before, "Before")}${comparisonImage(artifact, `After${artifact.round ? ` · Round ${artifact.round}` : ""}`)}</div>`).join("")}</div>`);
    }
  }
  return `<section id="evidence" aria-labelledby="evidence-title"><h2 id="evidence-title">Visual evidence</h2>${matched.length
    ? matched.join("\n") : '<p class="meta">No matching before and after screenshots are available.</p>'}</section>`;
}

function renderReport(snapshot) {
  const artifacts = new Map((snapshot.artifacts ?? []).map((artifact) => [artifact.id, artifact]));
  const stages = snapshot.stages ?? [];
  const stageLinks = stages.map((stage) => `<li><a href="#stage-${html(encodeURIComponent(stage.id))}"><span class="dot ${COLORS.get(stage.status) ?? ""}" aria-hidden="true">●</span>${html(stage.label)}${stage.round ? ` · ${html(stage.round)}` : ""}</a></li>`);
  const files = [...artifacts.values()].filter((artifact) => artifact.kind !== "screenshot");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file:; base-uri 'none'; form-action 'none'">
<title>${html(snapshot.task || snapshot.project)} · Factory run</title><style>${STYLES}</style></head>
<body><main><header><div class="top"><span class="kicker">STARTUP FACTORY</span>${status(snapshot.status)}</div>
<p class="project">${html(snapshot.project)}</p><h1>${html(snapshot.task || snapshot.kind || "Factory run")}</h1>
<p class="facts meta">${[snapshot.engine, snapshot.model, snapshot.baseCommit, snapshot.startedAt, snapshot.finishedAt || snapshot.updatedAt].filter(Boolean).map((value) => `<span>${html(value)}</span>`).join("")}</p>
${snapshot.reason ? `<p class="reason">${html(snapshot.reason)}</p>` : ""}</header>
<section aria-labelledby="stations"><h2 id="stations">Stations</h2>${stageLinks.length
    ? `<ol class="line">${stageLinks.join("")}</ol>${stages.map((stage) => station(stage, artifacts)).join("\n")}`
    : '<p class="meta">The run has not recorded a station yet.</p>'}</section>
${comparisons(artifacts)}${files.length ? `<section aria-labelledby="files"><h2 id="files">Artifacts</h2><ul class="files">${files.map((artifact) => `<li>${artifactLink(artifact)}</li>`).join("")}</ul></section>` : ""}
<footer class="meta"><code>${html(snapshot.id)}</code></footer></main></body></html>\n`;
}

export function writeRunReport(directory, snapshot) {
  const report = join(directory, "report.html");
  const temporary = join(directory, `.report-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, renderReport(snapshot), { mode: 0o600, flag: "wx" });
    renameSync(temporary, report);
  } finally {
    rmSync(temporary, { force: true });
  }
  return report;
}
