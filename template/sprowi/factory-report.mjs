import { createHash } from 'node:crypto';
import { renderFactoryFloor, renderHallScene } from './factory-hall.mjs';
import { renderKnobs } from './factory-knobs.mjs';
import { lookOf, workOf } from './factory-look.mjs';
import { atLeast, durationLabel, measureRun, measureUsage, plural, visitDuration } from './factory-metrics.mjs';
import { renderInterface } from './factory-interface.mjs';
import { renderPlaybook } from './factory-playbook.mjs';
import { hullParts, rocketParts } from './factory-rocket.mjs';
import { factoryReportStyle } from './factory-report-style.mjs';
import { createStage } from './factory-stage.mjs';
import { renderComparison, renderSettings } from './factory-tuning.mjs';
import { describeSettings } from './factory-settings.mjs';

const labels = {
  ready: 'Ready', running: 'Running', waiting: 'Waiting for you',
  passed: 'Passed', failed: 'Failed', interrupted: 'Interrupted', pending: 'Pending',
  setup: 'Needs setup', findings: 'Findings', unavailable: 'No verdict', skipped: 'Skipped', retry: 'Sent back',
};
const crewLabels = { human: 'Person', ai: 'Agent', pair: 'Person + agent', machine: 'Automated' };
const outcomeMessage = {
  ready: 'Ready for a run', setup: 'Connect the startup interface', running: 'Factory running', waiting: 'Waiting for your decision',
  passed: 'Run complete', failed: 'Run stopped', interrupted: 'Run interrupted',
};
const workflowLabel = id => String(id ?? '').replace(/^./, first => first.toUpperCase()).replaceAll('-', ' ');
const floorLabels = {
  'discovery.research': 'Research', 'sprowi.discovery': 'Ideas', 'factory.await-selection': 'Choose',
  'feature.prepare': 'Brief', 'factory.approval': 'Approve', 'sprowi.feature': 'Build',
  'sprowi.plan-review': 'Plan review', 'sprowi.implement': 'Build', 'sprowi.verify': 'Checks', 'sprowi.review': 'Review', 'factory.rework': 'Rework',
  'factory.handoff': 'Handoff', 'factory.stop': 'Stop',
};

function html(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]
  ));
}

function valueStatus(value, fallback = 'pending') {
  return Object.hasOwn(labels, value) ? value : fallback;
}

function pathUrl(path) {
  if (typeof path !== 'string' || !path.isWellFormed() || /[\\%\x00-\x1f\x7f]/.test(path) || /^[a-z][a-z0-9+.-]*:/i.test(path)) return;
  const segments = path.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) return;
  return segments.map(segment => encodeURIComponent(segment)).join('/');
}

function runDirectory(run) {
  return typeof run.id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(run.id) ? `${run.id}/` : '';
}

function time(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return '';
  return `<time datetime="${html(value)}">${html(new Date(value).toISOString().replace('T', ' ').slice(0, 16))} UTC</time>`;
}

function elapsed(visit, run) {
  const seconds = Math.round((Date.parse(visit.startedAt) - Date.parse(run.startedAt)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  return `T+${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function stationRole(uses) {
  if (uses === 'factory.handoff') return 'handoff';
  if (uses === 'factory.stop') return 'stop';
  if (uses === 'factory.approval' || uses === 'factory.await-selection') return 'approval';
  if (uses === 'discovery.research' || uses === 'feature.prepare') return 'intake';
  if (uses === 'sprowi.verify' || uses === 'factory.rework') return 'machine';
  return uses === 'sprowi.plan-review' ? 'planning' : 'work';
}

function stationCrew(station, role) {
  if (Object.hasOwn(crewLabels, station.crew)) return station.crew;
  if (role === 'approval') return 'human';
  if (role === 'work' || role === 'planning') return 'ai';
  return 'machine';
}

// The station a visit that went well leads to, as long as it is not in seen.
function onward(stations, station, seen) {
  const routes = Object.entries(station.on ?? {}).filter(([, route]) => {
    const target = stations.get(route.to);
    return target && target.role !== 'stop' && !seen.has(target.id);
  });
  const primary = routes.find(([outcome]) => /^(passed|patched|approved|selected|completed|prepared|ready|succeeded)$/.test(outcome));
  return stations.get((primary ?? routes[0])?.[1]?.to);
}

function wayFrom(stations, station) {
  const way = new Set();
  for (let head = station; head; head = onward(stations, head, way)) way.add(head.id);
  return [...way].map(id => stations.get(id));
}

const builds = ['sprowi.implement', 'sprowi.feature'];
const judges = ['sprowi.verify', 'sprowi.review'];

// Which parts the rocket has after the passed stations, with these still ahead.
// The builds of the route share the hull in line order, the first check or review
// adds the fins, and whatever comes last completes the rocket.
function partsOf(passed, ahead) {
  const count = (stations, kinds) => stations.filter(({ uses }) => kinds.includes(uses)).length;
  const made = count(passed, builds);
  if (!made) return [];
  if (!count(ahead, [...builds, ...judges])) return rocketParts;
  const share = Math.max(1, Math.round(hullParts.length * made / (made + count(ahead, builds))));
  return [...hullParts.slice(0, share), ...(count(passed, judges) ? ['fins'] : [])];
}

// Follows the workpiece through the visits. Work that is sent back loses what the
// stations from there on will make again, wherever on the line that is. Each visit
// gets the parts it starts with, those it makes and those it leaves.
function followWorkpiece(stations) {
  let kind = 'plan';
  let passed = [];
  let parts = [];
  return (station, status) => {
    let during = parts;
    let adds = [];
    if (station?.uses === 'sprowi.discovery') {
      kind = 'concept';
      [during, adds] = [[], rocketParts];
    } else if (builds.includes(station?.uses) || kind === 'assembly' && judges.includes(station?.uses)) {
      const way = wayFrom(stations, station);
      kind = 'assembly';
      passed = passed.filter(item => !way.includes(item));
      during = partsOf(passed, way);
      adds = partsOf([...passed, station], way.slice(1)).filter(part => !during.includes(part));
      if (status === 'passed') passed.push(station);
    }
    parts = status === 'passed' ? [...during, ...adds] : during;
    if (kind === 'assembly' && status === 'retry') {
      const way = wayFrom(stations, stations.get(station.on?.retry?.to));
      passed = passed.filter(item => !way.includes(item));
      parts = partsOf(passed, way);
    }
    const halted = station?.role === 'stop' && kind !== 'plan';
    return { during, adds, parts, workpiece: halted ? 'halt' : kind === 'assembly' && parts.length === rocketParts.length ? 'ready' : kind };
  };
}

function resolveScene(run) {
  const definition = run.definition ?? {};
  const stations = new Map(Object.entries(definition.stations ?? {}).map(([id, definition], index) => {
    const role = stationRole(definition.uses);
    return [id, { ...definition, id, index, role, crew: stationCrew(definition, role) }];
  }));
  const workpiece = followWorkpiece(stations);
  const visits = (run.visits ?? []).map((visit, index, history) => {
    const data = stations.get(visit.station);
    const review = visit.checks?.findLast(check => check.station === 'review');
    const showReview = visit.status === 'passed' && data?.uses === 'sprowi.discovery' &&
      ['findings', 'unavailable'].includes(review?.status);
    // Runs recorded before handoffs had digests list their files as artifacts.
    const artifacts = visit.artifacts ?? (!visit.inputs && data?.uses === 'factory.await-selection' ? history[index - 1]?.artifacts : undefined);
    return { ...visit, artifacts, status: valueStatus(showReview ? review.status : visit.status),
      index, anchor: `visit-${index + 1}`, data, ...workpiece(data, visit.status) };
  });
  const spine = wayFrom(stations, stations.get(definition.entry));
  const columns = Math.max(4, spine.length, stations.size - spine.length);
  for (const station of stations.values()) station.last = visits.findLast(visit => visit.station === station.id);
  const edges = new Map();
  for (const station of stations.values()) {
    for (const route of Object.values(station.on ?? {})) {
      const target = stations.get(route.to);
      if (!target || target === station) continue;
      const key = `${station.index}:${target.index}`;
      if (!edges.has(key)) edges.set(key, { key, source: station, target });
    }
  }
  const travelled = new Set(visits.slice(1).map((visit, index) => `${visits[index].data?.index}:${visit.data?.index}`));
  const current = visits.at(-1);
  const entry = stations.get(definition.entry) ?? stations.values().next().value;
  const launch = run.status === 'passed' && current?.status === 'passed' && current.data?.role === 'handoff';
  return { stations, visits, edges, travelled, current, entry, launch, columns, spine, look: lookOf(definition) };
}

function renderHall(scene, run, summary) {
  const { current, entry, launch, look } = scene;
  if (!entry) return '<div class="empty">This workflow has no configured stations.</div>';
  const pallet = current?.data ?? entry;
  const hrefOf = station => `#${station.last?.anchor ?? `station-${station.index}`}`;
  const playbook = renderPlaybook(run.playbook, {
    html, workflow: run.workflow,
    stationLink: id => {
      const station = scene.stations.get(id);
      return station && { href: hrefOf(station), index: station.index };
    },
  });
  const hall = renderHallScene(scene, {
    html, selected: pallet, workpiece: current?.workpiece ?? 'plan', parts: current?.parts ?? [], adds: current?.adds ?? [],
    working: current?.status === 'running' || current?.status === 'waiting',
    flight: launch && look.finale !== 'none', finale: look.finale,
    live: run.status === 'running', name: run.name, sign: look.sign, workOf,
    labelOf: station => station.label ?? station.id,
    shortOf: station => station.look?.short ?? floorLabels[station.uses] ?? station.label ?? station.id,
    stateOf: station => station.last?.status ?? 'pending',
    hrefOf,
  });
  const stationLabel = current?.data?.label ?? current?.station;
  const meta = [current && elapsed(current, run), stationLabel !== summary && stationLabel].filter(Boolean).join(' · ');
  const playback = scene.visits.length > 1 ? `<div class="playback"><button type="button" data-action="previous" aria-label="Previous">‹</button><button type="button" data-action="play" aria-pressed="false">Play run</button><button type="button" data-action="next" aria-label="Next">›</button></div>` : '';
  const controls = `<div class="replay" hidden data-replay><button type="button" data-action="overview">Whole hall</button>${playback}<button type="button" data-action="details">Station details</button></div>`;
  return `<div class="scene-heading">
    <p class="scene-meta" data-scene-meta>${html(meta)}</p><h1>${html(run.title || run.name || 'Factory run')}</h1>
    <p class="scene-state" data-scene-state data-state="${valueStatus(run.status, 'ready')}">${summary}</p><p class="scene-output" data-scene-output>${html(current ? handoffLine(current) : '')}</p>${renderNext(run)}
  </div>
  <div class="hall-stage" data-yaml="shown"><button type="button" class="yaml-toggle" data-action="yaml" aria-pressed="true" hidden>Hide YAML</button><div class="hall-viewport" aria-label="Isometric factory floor">
    <div class="hall-canvas" data-density="${scene.columns > 5 ? 'compact' : 'standard'}" style="--scene-ratio:${hall.ratio};--scene-aspect:${hall.aspect}">
      <div class="hall-camera" data-hall-camera data-motion="${run.status === 'running' ? 'moving' : 'idle'}">${hall.markup}</div>
    </div>
  </div>${playbook}</div>${controls}`;
}

function handoffLine({ input, output }) {
  return [input && `In: ${input}`, output && `Out: ${output}`].filter(Boolean).join(' → ');
}

// The visits in the order the run took them. Every further round starts a row.
function timelineRows(visits) {
  const rows = [];
  let round = 0;
  for (const visit of visits) {
    if (!rows.length || visit.round > Math.max(1, round)) rows.push([]);
    round = Math.max(round, visit.round ?? 0);
    rows.at(-1).push(visit);
  }
  return rows;
}

function renderTimeline(scene, run) {
  if (!scene.visits.length) return '';
  const entry = visit => {
    const name = visit.data?.label ?? visit.station;
    const timeLabel = [visit.round > 1 && `Round ${visit.round}`, elapsed(visit, run)].filter(Boolean).join(' · ');
    return `<li><a href="#${visit.anchor}" data-visit="${visit.index}" data-site-index="${visit.data?.index ?? ''}" data-status="${visit.status}" data-workpiece="${visit.workpiece}" data-during="${visit.during.join(' ')}" data-adds="${visit.adds.join(' ')}" data-parts="${visit.parts.join(' ')}" data-handoff="${html(handoffLine(visit))}"${visit === scene.current ? ' aria-current="step"' : ''}>
      <span class="visit-dot" data-state="${visit.status}" aria-hidden="true"></span><span class="visit-name">${html(name)}</span><span class="visit-meta">${labels[visit.status]}${timeLabel ? ` · ${timeLabel}` : ''}</span><span class="visit-output">${html(visit.output)}</span></a></li>`;
  };
  const rows = timelineRows(scene.visits);
  const entries = rows.map((visits, index) => `${rows.length > 1 ? `<h3>Round ${index + 1}</h3>` : ''}<ol>${visits.map(entry).join('')}</ol>`).join('');
  return `<section class="timeline" aria-labelledby="activity-heading"><h2 id="activity-heading">Run activity</h2>
  <p class="screen-reader" data-announcement role="status" aria-atomic="true"></p><nav aria-label="Recorded visits">${entries}</nav></section>`;
}

function renderArtifacts(artifacts, prefix) {
  const items = (artifacts ?? []).map(({ label, path }) => {
    const url = pathUrl(path);
    return url ? `<li><a href="${prefix}${html(url)}">${html(label || path)}</a></li>` : '';
  }).join('');
  return items ? `<div class="artifacts"><h4>Files of this visit</h4><ul>${items}</ul></div>` : '';
}

const renderText = (summary, text, note = '') => text ? `<details class="evidence"><summary>${summary}</summary>${note}<pre tabindex="0">${html(text.slice(0, PATCH_LIMIT))}</pre></details>` : '';

// What the model did in its call, in its own order.
function renderActivity({ activity }, readPatch) {
  if (!activity) return '';
  const facts = [plural(activity.steps, 'step'), activity.commands && plural(activity.commands, 'command'), activity.edits && `${plural(activity.edits, 'file')} changed`, activity.failed && `${activity.failed} failed`];
  const note = activity.unread?.length ? `<p class="knob-note">Not opened: skill ${html(activity.unread.join(', '))}. It cannot have helped this call.</p>` : '';
  return renderText(`What the model did · ${facts.filter(Boolean).join(' · ')}`, readPatch?.({ path: activity.log }), note);
}

function renderChecks(checks, title, readPatch) {
  if (!Array.isArray(checks) || !checks.length) return '';
  return `<div class="checks"><h4>${title}</h4><ul>${checks.map(check => {
    const status = valueStatus(check.status);
    return `<li><span class="visit-dot" data-state="${status}" aria-hidden="true"></span><strong>${html(check.label)}</strong><span>${labels[status]}${check.duration ? ` · ${html(check.duration)}` : ''}</span>${check.detail ? `<p>${html(check.detail)}</p>` : ''}${check.log ? renderText('Output', readPatch?.({ path: check.log })) : ''}</li>`;
  }).join('')}</ul></div>`;
}

const numbers = new Intl.NumberFormat('en');
const tokensLabel = usage => atLeast(numbers.format(usage.tokens), usage.unreported, usage.tokens);
const costLabel = usage => atLeast(`${usage.costUsd.toFixed(2)} USD`, usage.unreported + usage.unpriced, usage.costUsd);

function usageLabel(usage) {
  if (usage.unreported && !usage.tokens) return 'usage unknown';
  return `${tokensLabel(usage)} tokens · ${costLabel(usage).replace('unknown', 'cost unknown')}`;
}

// What the owner can do now, and what the run has cost so far.
function renderNext(run) {
  const usage = measureUsage(run.visits ?? []);
  const delivery = /^https:\/\/[^\s"'<>]+$/.test(run.delivery?.url ?? '') ? run.delivery.url : '';
  return (run.next ? `<p class="next"><span>${html(run.next.label)}</span><code>${html(run.next.command)}</code></p>` : '') +
    (delivery ? `<p class="next"><a href="${html(delivery)}">Open the draft pull request</a></p>` : '') +
    (usage.calls ? `<p class="run-usage">${plural(usage.calls, 'model call')} · ${usageLabel(usage)}</p>` : '');
}

// Before verification a scenario is only listed; afterwards it names its proof.
function renderScenarios(scenarios) {
  if (!Array.isArray(scenarios) || !scenarios.length) return '';
  return `<div class="checks"><h4>Scenarios</h4><ul>${scenarios.map(({ id, title, tests }) => {
    const status = !tests ? 'pending' : tests.length ? 'passed' : 'failed';
    const word = { pending: 'To prove', passed: 'Proven', failed: 'No passing test' }[status];
    return `<li><span class="visit-dot" data-state="${status}" aria-hidden="true"></span><strong>${html(title)}</strong><span>${word}</span><p><code>[scenario:${html(id)}]</code>${(tests ?? []).map(test => `<br>${html(test)}`).join('')}</p></li>`;
  }).join('')}</ul></div>`;
}

function renderFindings(findings) {
  if (!Array.isArray(findings) || !findings.length) return '';
  return `<div class="checks"><h4>Findings</h4><ul>${findings.map(finding => `<li><span class="visit-dot" data-state="findings" aria-hidden="true"></span><strong>${html(finding.rule || 'Finding')}</strong><span>${html(finding.file)}</span>
    <p>${html(finding.problem)}</p><p>Fix: ${html(finding.fix)}</p></li>`).join('')}</ul></div>`;
}

const PATCH_LIMIT = 60_000;

function renderPatch({ label, path }, readPatch) {
  const patch = readPatch?.({ path });
  if (!patch) return '';
  const lines = patch.slice(0, PATCH_LIMIT).split('\n').map(line => {
    const kind = /^(diff |index |\+\+\+|---)/.test(line) ? 'file' : line.startsWith('@@') ? 'hunk' : line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : '';
    return kind ? `<span class="d-${kind}">${html(line)}</span>` : html(line);
  }).join('\n');
  const files = patch.match(/^diff --git /gm)?.length ?? 0;
  const note = patch.length > PATCH_LIMIT ? '<p class="knob-note">Shortened. The artifact has the whole patch.</p>' : '';
  return `<details class="evidence"><summary>${html(label)} · ${files} ${files === 1 ? 'file' : 'files'}</summary><pre tabindex="0">${lines}</pre>${note}</details>`;
}

const renderLog = log => log ? `<details class="evidence" open><summary>Output of the failed check</summary><pre tabindex="0">${html(log)}</pre></details>` : '';

// The files a visit made, readable in place: what changed first, then the whole.
function renderContents(visit, readPatch) {
  const made = (visit.outputs ?? []).filter(output => output.from === visit.id);
  const patches = made.filter(({ path }) => String(path).endsWith('.patch'))
    .sort((a, b) => Number(b.kind === 'changes') - Number(a.kind === 'changes'));
  const feedback = made.find(({ kind }) => kind === 'feedback');
  const text = feedback && readPatch?.({ path: feedback.path });
  return patches.map(patch => renderPatch(patch, readPatch)).join('') +
    (text ? `<details class="evidence" open><summary>${html(feedback.label)}</summary><pre tabindex="0">${html(text.slice(0, PATCH_LIMIT))}</pre></details>` : '');
}

const sameFile = (a, b) => a.from === b.from && a.path === b.path;

// Both ends of every handoff: an input links to the visit that made it, an
// output to the visits that used it. The digest shows it is the same file.
function renderHandoffs(visit, scene, prefix) {
  const visitLink = (id, word) => {
    const other = scene.visits.find(item => item.id === id);
    return other ? `<a href="#${other.anchor}" data-visit-link>${word} ${html(other.data?.label ?? other.station)}${other.round ? ` · round ${other.round}` : ''}</a>` : '';
  };
  const item = (file, links) => {
    const url = pathUrl(file.path);
    const name = html(file.label);
    return `<li>${url ? `<a class="handoff-file" href="${prefix}${html(url)}">${name}</a>` : name}<code title="SHA-256 ${html(file.sha256)}">${html(String(file.sha256).slice(0, 12))}</code>${links}</li>`;
  };
  const inputs = (visit.inputs ?? []).map(file => item(file, visitLink(file.from, 'from')));
  const outputs = (visit.outputs ?? []).map(file => item(file, scene.visits
    .filter(other => other.index > visit.index && other.inputs?.some(input => sameFile(input, file)))
    .filter((other, index, users) => users.findIndex(user => user.station === other.station) === index)
    .map(other => visitLink(other.id, 'to')).join('')));
  const port = (title, label, files) => label || files.length
    ? `<div><dt>${title}</dt><dd>${html(label)}${files.length ? `<ul class="handoff">${files.join('')}</ul>` : ''}</dd></div>` : '';
  const ports = port('Input', visit.input, inputs) + port('Output', visit.output, outputs);
  return ports ? `<dl class="io">${ports}</dl>` : '';
}

// Where the run spent its time and its model budget.
function renderMeasurements(scene, run) {
  if (!scene.visits.length) return '';
  const measured = measureRun(run);
  const longest = Math.max(1, ...measured.stations.map(({ workingMs }) => workingMs));
  const time = ({ workingMs, waitingMs, untimed, open }) => open && !(workingMs + waitingMs) ? 'not finished'
    : atLeast(durationLabel(workingMs + waitingMs), untimed + open, workingMs + waitingMs);
  const usage = row => row.calls ? `<td>${tokensLabel(row)}</td><td>${costLabel(row)}</td>` : '<td>–</td><td>–</td>';
  const stations = measured.stations.map(row => `<tr><th scope="row">${html(scene.stations.get(row.station)?.label ?? row.station)}</th><td>${row.visits}</td>
    <td>${row.waitingMs ? `${time(row)} waiting` : time(row)}<span class="share" style="width:${(row.workingMs / longest * 100).toFixed(1)}%"></span></td>${usage(row)}</tr>`).join('');
  const rounds = measured.rounds.map(row => `<tr><th scope="row">Round ${row.round}</th><td>${html(scene.stations.get(row.last.station)?.label ?? row.last.station)}: ${labels[valueStatus(row.last.status)]}</td>
    <td>${time(row)}</td>${usage(row)}</tr>`).join('');
  const table = (caption, second, rows) => `<div class="table-scroll"><table><caption>${caption}</caption><thead><tr><th scope="col">${caption === 'By round' ? 'Round' : 'Station'}</th><th scope="col">${second}</th><th scope="col">Time</th><th scope="col">Tokens</th><th scope="col">Cost</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  const facts = [
    ['Working', atLeast(durationLabel(measured.workingMs), measured.untimed, measured.workingMs)],
    measured.waitingMs && ['Waiting for you', durationLabel(measured.waitingMs)],
    measured.pausedMs && ['Stopped before resume', durationLabel(measured.pausedMs)],
    measured.calls && ['Model calls', numbers.format(measured.calls)],
    measured.calls && ['Tokens', tokensLabel(measured)],
    measured.calls && ['Cost', costLabel(measured)],
  ].filter(Boolean);
  const gaps = [
    measured.unreported && `${plural(measured.unreported, 'model call')} ended without reporting usage.`,
    measured.unpriced && `${plural(measured.unpriced, 'model call')} reported no cost.`,
    measured.untimed && `${plural(measured.untimed, 'visit')} ended without a recorded time.`,
  ].filter(Boolean).join(' ');
  return `<section class="measurements" aria-labelledby="measurements-heading"><h2 id="measurements-heading">Time and usage</h2>
    <dl class="facts">${facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>${gaps ? `<p class="knob-note">${gaps}</p>` : ''}
    ${table('By station', 'Visits', stations)}${rounds ? table('By round', 'Ended at', rounds) : ''}</section>`;
}

function renderInspector(scene, run, settings, prefix, readPatch) {
  if (!scene.entry) return '';
  const knobs = { html, settings, changes: run.settings?.changes };
  const visits = scene.visits.map(visit => {
    const station = visit.data;
    return `<article class="inspector-card" id="${visit.anchor}" tabindex="-1"${visit === scene.current ? ' data-default' : ''}>
      <div class="section-heading"><h3>${html(station?.label ?? visit.station)}</h3><span class="status-pill" data-state="${visit.status}">${labels[visit.status]}</span></div>
      <p class="inspector-meta">${[station && crewLabels[station.crew], time(visit.startedAt), visitDuration(visit) !== null && durationLabel(visitDuration(visit)), visit.round && `Round ${visit.round}`, (visit.usage || visit.call && visit.status !== 'running') && usageLabel(measureUsage([visit]))].filter(Boolean).join(' <span aria-hidden="true">/</span> ')}</p>
      ${renderHandoffs(visit, scene, prefix)}
      ${visit.detail ? `<p class="visit-detail">${html(visit.detail)}</p>` : ''}${renderKnobs(station, { ...knobs, visit })}${renderFindings(visit.findings)}${renderChecks(visit.setup, 'Setup', readPatch)}${renderActivity(visit, readPatch)}${renderChecks(visit.checks, 'Checks', readPatch)}${renderLog(visit.log)}${renderScenarios(visit.scenarios)}${renderContents(visit, readPatch)}${renderArtifacts(visit.artifacts, prefix)}</article>`;
  }).join('');
  const stations = [...scene.stations.values()].map(station => {
    const outcomes = Object.entries(station.on ?? {}).map(([outcome, route]) => {
      const target = scene.stations.get(route.to);
      return `<div><dt>${html(outcome)}</dt><dd>${html(route.artifact)}${target ? `<small>Next station · ${html(target.label ?? target.id)}</small>` : ''}</dd></div>`;
    }).join('');
    return `<article class="inspector-card" id="station-${station.index}" tabindex="-1"${station === scene.entry && !scene.current ? ' data-default' : ''}>
      <div class="section-heading"><h3>${html(station.label ?? station.id)}</h3><span class="status-pill" data-state="pending">Planned</span></div>
      <p class="inspector-meta">${crewLabels[station.crew]} <span aria-hidden="true">/</span> <code>${html(station.uses)}</code></p>
      ${outcomes ? `<dl class="io">${outcomes}</dl>` : ''}${renderKnobs(station, knobs)}</article>`;
  }).join('');
  return `<section class="inspector" aria-labelledby="inspector-heading"><h2 id="inspector-heading">Station details</h2>${visits}${stations}</section>`;
}

function renderRunBody(run, scene, { prefix = '', reportLink = '', indexLink = '', index = false, runsPrefix = '../', comparison, readPatch } = {}) {
  const status = valueStatus(run.status, 'ready');
  let summary = scene.launch ? 'Verified patch ready' : outcomeMessage[status] ?? labels[status];
  if (status === 'waiting' && scene.current?.data?.uses === 'factory.await-selection') summary = 'Choose an idea to continue';
  // A run without recorded settings shows what its playbook says.
  const settings = run.settings?.values ?? describeSettings({ workflow: run.workflow, definition: run.definition });
  return `<section class="run" data-run data-run-id="${html(run.id)}" data-entry="${scene.entry?.index ?? ''}" data-launch="${scene.launch}" data-opening="${scene.look.opening}" data-countdown="${scene.look.countdown}" aria-label="${html(run.name || 'Factory run')}">
    <nav class="hall-nav" aria-label="Factory navigation">${indexLink}<div>${reportLink}${index || status === 'running' || status === 'waiting' ? '<button type="button" data-action="refresh" hidden>Refresh</button>' : ''}</div></nav>
    <section class="hall" aria-labelledby="hall-heading"><h2 id="hall-heading" class="screen-reader">Factory hall</h2>${renderHall(scene, run, summary)}${renderTimeline(scene, run)}</section>
    ${renderInspector(scene, run, settings, prefix, readPatch)}${renderMeasurements(scene, run)}${renderInterface(run.feature?.interface ?? run.offers, run.feature?.project ?? run.target, { html })}${renderSettings(run, settings, { html, runsPrefix })}${renderComparison(comparison, { html, runsPrefix, current: run.settings?.fingerprint })}</section>`;
}

function renderHistory(runs, prefix = '') {
  const rows = runs.map(run => {
    const directory = runDirectory(run);
    if (!directory) return '';
    const status = valueStatus(run.status);
    return `<li><a href="${prefix}${directory}report.html"><span class="history-name">${html(run.title || run.name || run.id)}</span><span>${html(workflowLabel(run.workflow))}</span>${time(run.startedAt)}<span class="status-pill" data-state="${status}">${labels[status]}</span></a></li>`;
  }).join('');
  return rows ? `<section class="history" aria-labelledby="history-heading"><h2 id="history-heading">Recent runs</h2><ul>${rows}</ul></section>` : '';
}

// One entry per station of the workshop's line, stop stations left out, in the
// state of the latest visit of the shown run.
function workshopStations(workshop) {
  const stations = Object.entries(workshop.definition?.stations ?? {}).filter(([, station]) => station.uses !== 'factory.stop');
  const visits = workshop.run?.visits ?? [];
  return stations.map(([id]) => valueStatus(visits.findLast(visit => visit.station === id)?.status));
}

function renderWorkshops(factory, workshops, runs, playbook) {
  const shown = workshops.flatMap(workshop => {
    const url = pathUrl(workshop.href);
    if (!url) return [];
    const status = valueStatus(workshop.run?.status ?? workshop.status, 'ready');
    const hubWorkflow = playbook && workshop.playbook?.path === playbook.path ? workshop.workflow : '';
    return [{ ...workshop, href: html(url), status, statusLabel: labels[status], stations: workshopStations(workshop), hubWorkflow: html(hubWorkflow ?? '') }];
  });
  const rows = shown.map(workshop => `<li><a class="workshop" href="${workshop.href}" data-state="${workshop.status}">
      <span class="workshop-type">${html(workflowLabel(workshop.workflow))}</span><span class="workshop-name">${html(workshop.label)}</span>
      <span class="workshop-note">${html(workshop.description ?? '')}</span><span class="status-pill" data-state="${workshop.status}">${labels[workshop.status]}</span></a></li>`).join('');
  return `<section class="portfolio" data-run aria-labelledby="portfolio-heading"><div class="section-heading"><h1 id="portfolio-heading">${html(factory.name)}</h1><button type="button" data-action="refresh" hidden>Refresh</button></div>
    <div class="hall-stage campus-stage" data-yaml="shown"><button type="button" class="yaml-toggle" data-action="yaml" aria-pressed="true" hidden>Hide YAML</button><div class="campus">${renderFactoryFloor(shown, { html, title: factory.name })}</div>${renderPlaybook(playbook, { html })}</div>
    <h2>Workshops</h2><ul class="workshop-list">${rows}</ul></section>${renderHistory(runs)}`;
}

const script = `(() => {
  const root = document.querySelector('[data-run]');
  const sites = [...root.querySelectorAll('[data-site]')];
  const edges = [...root.querySelectorAll('[data-edge]')];
  const visits = [...root.querySelectorAll('[data-visit]')];
  const panels = [...root.querySelectorAll('.inspector-card')];
  const pallet = root.querySelector('[data-pallet]');
  const camera = root.querySelector('[data-hall-camera]');
  const refresh = root.querySelector('[data-action="refresh"]');
  const controls = root.querySelector('[data-replay]');
  const announcement = root.querySelector('[data-announcement]');
  const caption = root.querySelector('[data-scene-state]');
  const captionMeta = root.querySelector('[data-scene-meta]');
  const captionOutput = root.querySelector('[data-scene-output]');
  const finalCaption = caption && [caption.textContent, caption.dataset.state, captionMeta.textContent, captionOutput.textContent];
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const code = root.querySelector('[data-playbook]');
  const blocks = [...root.querySelectorAll('[data-yaml-station]')];
  let moment = null; // what the stage shows now; otherwise the end of the selected visit
  let playing = false;
  let shownBlock;
  ${createStage}
  const stage = createStage({
    root, sites, edges, visits, blocks, pallet, still: () => motion.matches,
    show(index, phase) {
      if (playing && visits[index].hash !== window.location.hash) window.history.replaceState(null, '', visits[index].hash);
      moment = { index, phase };
      update();
    },
    finish() { halt(); update(); },
  });

  // The hall and its factory.yaml point at each other: hovering either marks both.
  function hover(id, on) {
    for (const site of sites) if (site.dataset.site === id) site.dataset.hover = String(on);
    for (const block of blocks) if (block.dataset.yamlStation === id) block.dataset.hover = String(on);
  }
  for (const element of [...sites, ...blocks]) {
    const id = element.dataset.site ?? element.dataset.yamlStation;
    element.addEventListener('pointerenter', () => hover(id, true));
    element.addEventListener('pointerleave', () => hover(id, false));
  }
  for (const plot of root.querySelectorAll('[data-workflow]')) {
    const marked = root.querySelectorAll('[data-yaml-workflow="' + plot.dataset.workflow + '"]');
    plot.addEventListener('pointerenter', () => { for (const block of marked) block.dataset.hover = 'true'; });
    plot.addEventListener('pointerleave', () => { for (const block of marked) block.dataset.hover = 'false'; });
  }

  // The panel opens at once where it belongs: a hall without visits at its own workflow, a run at its station.
  function reveal(id, whole) {
    const block = blocks.find(item => item.dataset.yamlStation === id);
    for (const item of blocks) item.dataset.selected = String(item === block);
    const target = whole ? block?.closest('[data-yaml-workflow]') : block;
    if (!code || !target || target === shownBlock) return;
    const first = !shownBlock;
    shownBlock = target;
    code.scrollTo({ top: Math.max(0, target.offsetTop - (whole ? 8 : code.clientHeight / 4)), behavior: motion.matches || first ? 'instant' : 'smooth' });
  }

  function frame(site, near) {
    if (!camera) return;
    if (!site) {
      camera.style.removeProperty('--camera-x');
      camera.style.removeProperty('--camera-y');
      camera.style.removeProperty('--camera-scale');
      return;
    }
    const scale = (camera.clientWidth < 560 ? 1.75 : 1.6) + (near ? .5 : 0);
    const x = parseFloat(site.style.getPropertyValue('--x'));
    const y = parseFloat(site.style.getPropertyValue('--y'));
    camera.style.setProperty('--camera-x', (50 - x * scale) + '%');
    camera.style.setProperty('--camera-y', (57 - (y - 11) * scale) + '%');
    camera.style.setProperty('--camera-scale', scale);
  }

  function current() {
    return visits.findIndex(visit => visit.hash === window.location.hash);
  }

  function update() {
    const selected = current();
    const last = visits.length - 1;
    const index = moment?.index ?? (selected < 0 ? last : selected);
    const phase = moment?.phase ?? 'done';
    const visit = visits[index];
    const prefix = visits.slice(0, index + 1);
    const before = phase === 'travel' || phase === 'open' && index === 0;
    const reached = before ? prefix.slice(0, -1) : prefix;
    const taken = new Set(prefix.slice(1).map((visit, age) => prefix[age].dataset.siteIndex + ':' + visit.dataset.siteIndex));
    const siteIndex = prefix.at(-1)?.dataset.siteIndex || root.dataset.entry;
    const planned = /^#station-([0-9]+)$/.exec(window.location.hash)?.[1];
    const currentSite = sites.find(site => site.dataset.site === siteIndex);
    const busyState = currentSite?.dataset.role === 'approval' ? 'waiting' : 'running';
    const working = phase === 'work' || phase === 'done' && index === last && /^(running|waiting)$/.test(visit?.dataset.status);
    const flight = (phase === 'done' || phase === 'launch') && index === last && root.dataset.launch === 'true' && pallet?.dataset.finale !== 'none';
    for (const site of sites) {
      const latest = prefix.findLast(visit => visit.dataset.siteIndex === site.dataset.site);
      const arrived = reached.findLast(visit => visit.dataset.siteIndex === site.dataset.site);
      site.dataset.state = phase === 'work' && site === currentSite ? busyState : arrived?.dataset.status ?? 'pending';
      site.dataset.working = String(working && site === currentSite);
      site.dataset.selected = String(site.dataset.site === (planned ?? siteIndex));
      const state = latest?.querySelector('.visit-meta').textContent.split(' · ')[0] ?? 'Pending';
      site.setAttribute('aria-label', site.dataset.label + ', ' + state);
    }
    for (const edge of edges) edge.dataset.taken = String(taken.has(edge.dataset.edge));
    reveal(planned ?? siteIndex, !planned && !visits.length);
    for (const [position, visit] of visits.entries()) {
      if (position === index && !planned) visit.setAttribute('aria-current', 'step');
      else visit.removeAttribute('aria-current');
    }
    const activePanel = panels.find(panel => '#' + panel.id === window.location.hash) ?? panels.find(panel => panel.hasAttribute('data-default'));
    for (const panel of panels) panel.dataset.shown = String(panel === activePanel);
    if (pallet && currentSite) {
      for (const name of ['--x', '--y', '--climb']) pallet.style.setProperty(name, currentSite.style.getPropertyValue(name));
      const piece = (before ? visits[index - 1] : visit)?.dataset;
      pallet.dataset.flight = String(flight);
      pallet.dataset.work = currentSite.dataset.work;
      pallet.dataset.working = String(working);
      pallet.dataset.workpiece = piece?.workpiece ?? 'plan';
      pallet.dataset.parts = (phase === 'work' ? piece?.during : piece?.parts) ?? '';
      pallet.dataset.adds = piece?.adds ?? '';
    }
    const previous = controls?.querySelector('[data-action="previous"]');
    const next = controls?.querySelector('[data-action="next"]');
    if (previous) previous.disabled = index <= 0;
    if (next) next.disabled = index >= visits.length - 1;
    const overview = controls?.querySelector('[data-action="overview"]');
    if (overview) overview.disabled = !window.location.hash;
    frame(planned !== undefined ? sites.find(site => site.dataset.site === planned)
      : phase === 'countdown' || phase === 'launch' || selected >= 0 && phase !== 'open' && !flight ? currentSite : null, phase === 'countdown' || phase === 'launch');
    if (camera) camera.dataset.motion = moment || finalCaption[1] === 'running' ? 'moving' : 'idle';
    if (caption) {
      const plannedSite = sites.find(site => site.dataset.site === planned);
      let [headline, state, meta, artifact] = finalCaption;
      if (plannedSite) [headline, state, meta, artifact] = [plannedSite.dataset.label, 'ready', 'Planned station', ''];
      else if (selected >= 0 && selected < last) {
        [headline, state, meta, artifact] = [visit.querySelector('.visit-name').textContent, visit.dataset.status,
          visit.querySelector('.visit-meta').textContent, visit.dataset.handoff];
        if (phase !== 'done') [state, meta] = [busyState, meta.replace(/^[^·]+?(?= ·|$)/, busyState === 'waiting' ? 'Waiting for you' : 'Running')];
      }
      caption.textContent = headline;
      caption.dataset.state = state;
      captionMeta.textContent = meta;
      captionOutput.textContent = artifact;
    }
    if (announcement && selected >= 0) {
      const name = visits[selected].querySelector('.visit-name').textContent;
      const meta = visits[selected].querySelector('.visit-meta').textContent;
      announcement.textContent = 'Visit ' + (selected + 1) + ' of ' + visits.length + '. ' + name + '. ' + meta + '.';
    }
  }

  function select(index) {
    if (index < 0 || index >= visits.length) return;
    window.history.replaceState(null, '', visits[index].hash);
    update();
  }

  function halt() {
    stage.cancel();
    moment = null;
    playing = false;
    const play = controls?.querySelector('[data-action="play"]');
    if (!play) return;
    play.textContent = 'Play run';
    play.setAttribute('aria-pressed', 'false');
  }

  if (controls) {
    controls.hidden = false;
    const play = controls.querySelector('[data-action="play"]');
    function syncMotion() {
      if (play) play.hidden = motion.matches;
      if (motion.matches && (playing || moment)) { halt(); update(); }
    }
    motion.addEventListener('change', syncMotion);
    syncMotion();
    controls.addEventListener('click', event => {
      const action = event.target.dataset.action;
      const index = current();
      if (action === 'overview') {
        halt();
        window.history.pushState(null, '', window.location.pathname + window.location.search);
        update();
      } else if (action === 'details') {
        const panel = panels.find(item => item.dataset.shown === 'true');
        panel?.focus({ preventScroll: true });
        panel?.scrollIntoView({ block: 'start', behavior: motion.matches ? 'instant' : 'smooth' });
      } else if (action === 'play') {
        if (playing) { halt(); update(); return; }
        halt();
        const first = index < 0 || index === visits.length - 1 ? 0 : index;
        playing = true;
        play.textContent = 'Pause';
        play.setAttribute('aria-pressed', 'true');
        stage.play(first, { opens: first === 0 });
      } else if (action === 'previous' || action === 'next') {
        halt();
        select(action === 'previous' ? (index < 0 ? visits.length - 2 : index - 1) : index + 1);
      }
    });
  }

  // The factory.yaml beside the hall can be folded away; the page remembers the choice.
  const hallStage = root.querySelector('.hall-stage');
  const yamlToggle = root.querySelector('[data-action="yaml"]');
  if (hallStage && yamlToggle) {
    const remembered = () => { try { return window.localStorage.getItem('factory-yaml'); } catch { return null; } };
    const showYaml = shown => {
      hallStage.dataset.yaml = shown ? 'shown' : 'hidden';
      yamlToggle.setAttribute('aria-pressed', String(shown));
      yamlToggle.textContent = shown ? 'Hide YAML' : 'Show YAML';
    };
    showYaml(remembered() !== 'hidden');
    yamlToggle.hidden = false;
    yamlToggle.addEventListener('click', event => {
      const shown = hallStage.dataset.yaml !== 'shown';
      showYaml(shown);
      try { window.localStorage.setItem('factory-yaml', shown ? 'shown' : 'hidden'); } catch {}
      if (event.detail) yamlToggle.blur();
      shownBlock = undefined;
      update();
    });
  }

  if (refresh) {
    refresh.hidden = false;
    refresh.addEventListener('click', () => window.location.reload());
    window.setInterval(() => {
      if (document.visibilityState === 'visible' && !window.location.hash && !stage.busy() &&
        !window.getSelection()?.toString() && document.activeElement === document.body) window.location.reload();
    }, 8000);
  }

  root.addEventListener('click', event => {
    const link = event.target.closest('a[data-site], a[data-visit], a[data-visit-link], a[data-yaml-station]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
    event.preventDefault();
    halt();
    window.history.pushState(null, '', link.getAttribute('href'));
    update();
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && window.location.hash) controls?.querySelector('[data-action="overview"]').click();
  });
  window.addEventListener('resize', update);
  window.addEventListener('hashchange', () => { halt(); update(); });
  update();
  stage.open();
})();`;

const scriptHash = createHash('sha256').update(script).digest('base64');

function document(title, brand, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${html(title)} · Startup Factory</title><style>${factoryReportStyle}</style></head>
<body><header class="topbar"><div class="shell mast"><span class="brand-mark" aria-hidden="true"></span><span class="brand">${html(brand)}</span></div></header>
<main class="shell">${body}</main><script>${script}</script></body></html>\n`;
}

export function renderFactoryReport(run, { artifactPrefix = '', indexPath = '../index.html', reportPath, history = [], comparison, monitor = false, readPatch } = {}) {
  const indexLink = `<a class="text-link" href="${html(indexPath)}">Factory overview</a>`;
  const reportLink = reportPath ? `<a class="text-link" href="${html(reportPath)}">Open run report</a>` : '';
  const body = renderRunBody(run, resolveScene(run), { prefix: html(artifactPrefix), indexLink, reportLink, index: monitor, comparison, readPatch });
  return document(run.name ?? 'Factory run', 'Startup Factory', body + renderHistory(history, '../'));
}

export function renderFactoryIndex(factory, runs, { workshops, playbook } = {}) {
  if (workshops?.length) return document(factory.name, factory.name, renderWorkshops(factory, workshops, runs, playbook));
  const [workflow, definition] = Object.entries(factory.workflows ?? {})[0] ?? [];
  const view = runs[0] ?? { workflow, definition, playbook, name: factory.name, status: 'ready', visits: [] };
  const prefix = runDirectory(view);
  const reportLink = prefix ? `<a class="text-link" href="${prefix}report.html">Open run report</a>` : '';
  const body = renderRunBody(view, resolveScene(view), { prefix, reportLink, index: true, runsPrefix: '' }) + renderHistory(runs);
  return document(factory.name, factory.name, body);
}
