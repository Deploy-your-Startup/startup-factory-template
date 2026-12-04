import { createHash } from 'node:crypto';
import { factoryReportStyle } from './factory-report-style.mjs';

const labels = {
  ready: 'Ready', running: 'Running', waiting: 'Waiting for you',
  passed: 'Passed', failed: 'Failed', interrupted: 'Interrupted', pending: 'Pending',
  setup: 'Needs setup', findings: 'Findings', unavailable: 'No verdict', skipped: 'Skipped', retry: 'Retrying',
};
const crewLabels = { human: 'Person', ai: 'Agent', pair: 'Person + agent', machine: 'Automated' };
const outcomeMessage = {
  ready: 'Ready for a run', setup: 'Connect the startup interface', running: 'Factory running', waiting: 'Waiting for your decision',
  passed: 'Run complete', failed: 'Run stopped', interrupted: 'Run interrupted',
};
const workflowLabels = { discovery: 'Discovery', feature: 'Feature' };
const floorLabels = {
  'discovery.research': 'Research', 'sprowi.discovery': 'Ideas', 'factory.await-selection': 'Choose',
  'feature.prepare': 'Brief', 'factory.approval': 'Approve', 'sprowi.feature': 'Build',
  'factory.handoff': 'Handoff', 'factory.stop': 'Stop',
};
const floorWidth = 1000;
const floorHeight = 620;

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
  return 'work';
}

function stationCrew(station, role) {
  if (Object.hasOwn(crewLabels, station.crew)) return station.crew;
  if (role === 'approval') return 'human';
  if (role === 'work') return 'ai';
  return 'machine';
}

function resolveScene(run) {
  const definition = run.definition ?? {};
  const stations = new Map(Object.entries(definition.stations ?? {}).map(([id, definition], index) => {
    const role = stationRole(definition.uses);
    return [id, { ...definition, id, index, role, crew: stationCrew(definition, role) }];
  }));
  let workpiece = 'plan';
  const visits = (run.visits ?? []).map((visit, index, history) => {
    const data = stations.get(visit.station);
    const review = visit.checks?.findLast(check => check.station === 'review');
    const showReview = visit.status === 'passed' && data?.uses === 'sprowi.discovery' &&
      ['findings', 'unavailable'].includes(review?.status);
    const artifacts = visit.artifacts ?? (data?.uses === 'factory.await-selection' ? history[index - 1]?.artifacts : undefined);
    if (data?.role === 'work') {
      workpiece = ['running', 'failed', 'interrupted'].includes(visit.status) ? 'assembly' :
        run.workflow === 'discovery' ? 'concept' : 'ready';
    }
    if (data?.role === 'stop' && workpiece !== 'plan') workpiece = 'halt';
    return { ...visit, artifacts, status: valueStatus(showReview ? review.status : visit.status),
      index, anchor: `visit-${index + 1}`, data, workpiece };
  });
  const main = new Set();
  let head = stations.get(definition.entry);
  while (head && !main.has(head.id)) {
    main.add(head.id);
    const routes = Object.entries(head.on ?? {}).filter(([, route]) => {
      const target = stations.get(route.to);
      return target && target.role !== 'stop' && !main.has(target.id);
    });
    const primary = routes.find(([outcome]) => /^(passed|approved|selected|completed|prepared|ready|succeeded)$/.test(outcome));
    head = stations.get((primary ?? routes[0])?.[1]?.to);
  }
  const spine = [...main].map(id => stations.get(id));
  const sidings = [...stations.values()].filter(station => !main.has(station.id));
  const longest = Math.max(spine.length, sidings.length);
  const columns = Math.max(4, longest);
  const spacing = Math.min(130, 520 / Math.max(1, spine.length - 1));
  const firstX = 510 - spacing * Math.max(0, spine.length - 1) / 2;
  const lastX = firstX + spacing * Math.max(0, spine.length - 1);
  for (const [row, stack] of [spine, sidings].entries()) {
    for (const [column, station] of stack.entries()) {
      station.x = row === 0
        ? firstX + spacing * column
        : lastX - 120 - Math.min(120, (lastX - firstX) / Math.max(1, stack.length)) * column;
      station.y = railHeight(station.x) + row * 94;
      station.branch = row === 1;
      station.last = visits.findLast(visit => visit.station === station.id);
    }
  }
  const edges = new Map();
  for (const station of stations.values()) {
    for (const route of Object.values(station.on ?? {})) {
      const target = stations.get(route.to);
      if (!target || target === station) continue;
      const key = `${station.index}:${target.index}`;
      if (!edges.has(key)) edges.set(key, { key, source: station, target, branch: station.branch || target.branch || station.x > target.x });
    }
  }
  const travelled = new Set(visits.slice(1).map((visit, index) => `${visits[index].data?.index}:${visit.data?.index}`));
  const current = visits.at(-1);
  const entry = stations.get(definition.entry) ?? stations.values().next().value;
  const launch = run.workflow === 'feature' && run.status === 'passed' && current?.status === 'passed' && current.data?.role === 'handoff';
  return { stations, visits, edges, travelled, current, entry, launch, columns, spine };
}

function railHeight(x) {
  return 216 + (x - 260) * 0.575;
}

function point(station, x, y) {
  return `--${x}:${(station.x / floorWidth * 100).toFixed(3)}%;--${y}:${(station.y / floorHeight * 100).toFixed(3)}%`;
}

function renderTrack(edge, travelled) {
  const { source, target } = edge;
  const offset = (target.y - source.y) / 0.575 - (target.x - source.x);
  const turn = { x: source.x - offset / 2, y: source.y + offset * 0.575 / 2 };
  const path = edge.branch ? [source, turn, target] : [source, target];
  return path.slice(1).map((end, index) => {
    const start = path[index];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy) / floorWidth * 100;
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    return `<span class="track${edge.branch ? ' track-branch' : ''}" data-edge="${edge.key}" data-taken="${travelled.has(edge.key)}" style="${point(start, 'x', 'y')};--length:${length.toFixed(3)}%;--angle:${angle.toFixed(3)}deg"></span>`;
  }).join('');
}

function renderBuilding(spine) {
  const xStart = spine[0].x - 70;
  const xEnd = spine.at(-1).x + 112;
  const back = (x) => [x, railHeight(x) - 48];
  const front = (x) => [x - 189, back(x)[1] + 108];
  const shift = ([x, y], offset) => [x, y + offset];
  const shape = (...points) => 'clip-path:polygon(' + points.map(([x, y]) =>
    (x / floorWidth * 100).toFixed(2) + '% ' + (y / floorHeight * 100).toFixed(2) + '%').join(',') + ')';
  const base = [front(xStart), back(xStart), back(xEnd), front(xEnd)];
  const wall = [shift(back(xStart), -92), shift(back(xEnd), -92), back(xEnd), back(xStart)];
  const small = (x, y) => point({ x, y }, 'x', 'y');
  const windows = Array.from({ length: Math.floor((xEnd - xStart) / 61) }, (_, index) => {
    const x = xStart + 27 + index * 61;
    return `<span class="plant-window" style="${small(x, back(x)[1] - 61)}"></span>`;
  }).join('');
  const stacks = [0.26, 0.73].map(share => {
    const x = xStart + (xEnd - xStart) * share;
    const position = small(x, back(x)[1] - 123);
    return `<span class="plant-stack" style="${position}"></span><span class="plant-vent" style="${position}"></span>`;
  }).join('');
  const [signX, signY] = shift(wall[0], -15);
  return `<div class="floorplan" aria-hidden="true">
    <span class="floor-shadow" style="${shape(...base.map(coordinate => shift(coordinate, 26)))}"></span>
    <span class="floor-edge" style="${shape(base[0], base[3], base[2], shift(base[2], 17), shift(base[3], 17), shift(base[0], 17))}"></span>
    <span class="floorboard" style="${shape(...base)}"></span>
    <span class="wall" style="${shape(...wall)}"></span>
    <span class="wall-cap" style="${shape(wall[0], wall[1], shift(wall[1], 6), shift(wall[0], 6))}"></span>
    ${windows}${stacks}<span class="plant-sign" style="${small(signX, signY)}">STARTUP WORKS</span>
  </div>`;
}

function renderHall(scene, run, summary) {
  const { stations, current, entry, launch } = scene;
  if (!entry) return '<div class="empty">This workflow has no configured stations.</div>';
  const pallet = current?.data ?? entry;
  const connections = [...scene.edges.values()].map(edge => renderTrack(edge, scene.travelled)).join('');
  const sites = [...stations.values()].map(station => {
    const status = station.last?.status ?? 'pending';
    const label = station.label ?? station.id;
    return `<a class="station" data-site="${station.index}" data-role="${station.role}" data-label="${html(label)}" data-state="${status}" data-selected="${station === pallet}" href="#${station.last?.anchor ?? `station-${station.index}`}" aria-label="${html(label)}, ${labels[status]}" title="${html(label)}" style="${point(station, 'x', 'y')}">
      <span class="station-shadow" aria-hidden="true"></span><span class="machine" aria-hidden="true"><span class="machine-top"></span><span class="machine-front"></span><span class="machine-side"></span><span class="machine-glyph glyph-${station.role}"></span><span class="machine-frame"></span><span class="stack-light"></span></span>
      <span class="station-tag">${html(floorLabels[station.uses] ?? label)}</span></a>`;
  }).join('');
  const stationLabel = current?.data?.label ?? current?.station;
  const meta = [current && elapsed(current, run), stationLabel !== summary && stationLabel].filter(Boolean).join(' · ');
  const playback = scene.visits.length > 1 ? `<div class="playback"><button type="button" data-action="previous" aria-label="Previous">‹</button><button type="button" data-action="play" aria-pressed="false">Play run</button><button type="button" data-action="next" aria-label="Next">›</button></div>` : '';
  const controls = `<div class="replay" hidden data-replay><button type="button" data-action="overview">Whole hall</button>${playback}<button type="button" data-action="details">Station details</button></div>`;
  return `<div class="scene-heading">
    <p class="scene-meta" data-scene-meta>${html(meta)}</p><h1>${html(run.title || run.name || 'Factory run')}</h1>
    <p class="scene-state" data-scene-state data-state="${valueStatus(run.status, 'ready')}">${summary}</p><p class="scene-output" data-scene-output>${html(current?.output ?? '')}</p>
  </div>
  <div class="hall-viewport" aria-label="Isometric factory floor">
    <div class="hall-canvas" data-density="${scene.columns > 5 ? 'compact' : 'standard'}" style="--scene-ratio:${floorWidth}/${floorHeight}">
      <div class="hall-camera" data-hall-camera data-motion="${run.status === 'running' ? 'moving' : 'idle'}">
        ${renderBuilding(scene.spine.length ? scene.spine : [entry])}
        <div class="tracks" aria-hidden="true">${connections}</div>${sites}
        <div class="pallet" aria-hidden="true" data-pallet data-flight="${launch}" data-workpiece="${current?.workpiece ?? 'plan'}" style="${point(pallet, 'x', 'y')}">
          <span class="carriage"></span><span class="blueprint"></span>
          <span class="rocket"><span class="rocket-tail"></span><span class="rocket-fin"></span><span class="rocket-body"></span><span class="rocket-window"></span></span>
        </div>
      </div>
    </div>
  </div>${controls}`;
}

function renderTimeline(scene, run) {
  if (!scene.visits.length) return '';
  const entries = scene.visits.map(visit => {
    const name = visit.data?.label ?? visit.station;
    const timeLabel = elapsed(visit, run);
    return `<li><a href="#${visit.anchor}" data-visit="${visit.index}" data-site-index="${visit.data?.index ?? ''}" data-status="${visit.status}" data-workpiece="${visit.workpiece}"${visit === scene.current ? ' aria-current="step"' : ''}>
      <span class="visit-dot" data-state="${visit.status}" aria-hidden="true"></span><span class="visit-name">${html(name)}</span><span class="visit-meta">${labels[visit.status]}${timeLabel ? ` · ${timeLabel}` : ''}</span><span class="visit-output">${html(visit.output)}</span></a></li>`;
  }).join('');
  return `<section class="timeline" aria-labelledby="activity-heading"><h2 id="activity-heading">Run activity</h2>
  <p class="screen-reader" data-announcement role="status" aria-atomic="true"></p><nav aria-label="Recorded visits"><ol>${entries}</ol></nav></section>`;
}

function renderArtifacts(artifacts, prefix) {
  const items = (artifacts ?? []).map(({ label, path }) => {
    const url = pathUrl(path);
    return url ? `<li><a href="${prefix}${html(url)}">${html(label || path)}</a></li>` : '';
  }).join('');
  return items ? `<div class="artifacts"><h4>Artifacts</h4><ul>${items}</ul></div>` : '';
}

function renderChecks(checks) {
  if (!Array.isArray(checks) || !checks.length) return '';
  return `<div class="checks"><h4>Checks</h4><ul>${checks.map(check => {
    const status = valueStatus(check.status);
    return `<li><span class="visit-dot" data-state="${status}" aria-hidden="true"></span><strong>${html(check.label)}</strong><span>${labels[status]}</span>${check.detail ? `<p>${html(check.detail)}</p>` : ''}</li>`;
  }).join('')}</ul></div>`;
}

function renderInspector(scene, prefix) {
  if (!scene.entry) return '';
  const visits = scene.visits.map(visit => {
    const station = visit.data;
    return `<article class="inspector-card" id="${visit.anchor}" tabindex="-1"${visit === scene.current ? ' data-default' : ''}>
      <div class="section-heading"><h3>${html(station?.label ?? visit.station)}</h3><span class="status-pill" data-state="${visit.status}">${labels[visit.status]}</span></div>
      <p class="inspector-meta">${[station && crewLabels[station.crew], time(visit.startedAt), time(visit.finishedAt)].filter(Boolean).join(' <span aria-hidden="true">/</span> ')}</p>
      ${visit.input || visit.output ? `<dl class="io">${visit.input ? `<div><dt>Input</dt><dd>${html(visit.input)}</dd></div>` : ''}${visit.output ? `<div><dt>Output</dt><dd>${html(visit.output)}</dd></div>` : ''}</dl>` : ''}
      ${visit.detail ? `<p class="visit-detail">${html(visit.detail)}</p>` : ''}${renderChecks(visit.checks)}${renderArtifacts(visit.artifacts, prefix)}</article>`;
  }).join('');
  const stations = [...scene.stations.values()].map(station => {
    const outcomes = Object.entries(station.on ?? {}).map(([outcome, route]) => {
      const target = scene.stations.get(route.to);
      return `<div><dt>${html(outcome)}</dt><dd>${html(route.artifact)}${target ? `<small>Next station · ${html(target.label ?? target.id)}</small>` : ''}</dd></div>`;
    }).join('');
    return `<article class="inspector-card" id="station-${station.index}" tabindex="-1"${station === scene.entry && !scene.current ? ' data-default' : ''}>
      <div class="section-heading"><h3>${html(station.label ?? station.id)}</h3><span class="status-pill" data-state="pending">Planned</span></div>
      <p class="inspector-meta">${crewLabels[station.crew]} <span aria-hidden="true">/</span> <code>${html(station.uses)}</code></p>
      ${outcomes ? `<dl class="io">${outcomes}</dl>` : ''}</article>`;
  }).join('');
  return `<section class="inspector" aria-labelledby="inspector-heading"><h2 id="inspector-heading">Station details</h2>${visits}${stations}</section>`;
}

function renderRunBody(run, scene, { prefix = '', reportLink = '', indexLink = '', index = false } = {}) {
  const status = valueStatus(run.status, 'ready');
  let summary = scene.launch ? 'Verified patch ready' : outcomeMessage[status] ?? labels[status];
  if (status === 'waiting' && scene.current?.data?.uses === 'factory.await-selection') summary = 'Choose an idea to continue';
  return `<section class="run" data-run data-entry="${scene.entry?.index ?? ''}" data-launch="${scene.launch}" aria-label="${html(run.name || 'Factory run')}">
    <nav class="hall-nav" aria-label="Factory navigation">${indexLink}<div>${reportLink}${index || status === 'running' || status === 'waiting' ? '<button type="button" data-action="refresh" hidden>Refresh</button>' : ''}</div></nav>
    <section class="hall" aria-labelledby="hall-heading"><h2 id="hall-heading" class="screen-reader">Factory hall</h2>${renderHall(scene, run, summary)}${renderTimeline(scene, run)}</section>
    ${renderInspector(scene, prefix)}</section>`;
}

function renderHistory(runs, prefix = '') {
  const rows = runs.map(run => {
    const directory = runDirectory(run);
    if (!directory) return '';
    const status = valueStatus(run.status);
    return `<li><a href="${prefix}${directory}report.html"><span class="history-name">${html(run.title || run.name || run.id)}</span><span>${html(workflowLabels[run.workflow] ?? run.workflow)}</span>${time(run.startedAt)}<span class="status-pill" data-state="${status}">${labels[status]}</span></a></li>`;
  }).join('');
  return rows ? `<section class="history" aria-labelledby="history-heading"><h2 id="history-heading">Recent runs</h2><ul>${rows}</ul></section>` : '';
}

function renderWorkshops(factory, workshops, runs) {
  const rooms = workshops.map(workshop => {
    const url = pathUrl(workshop.href);
    if (!url) return '';
    const status = valueStatus(workshop.run?.status ?? workshop.status, 'ready');
    return `<li><a class="workshop" href="${html(url)}" data-state="${status}">
      <span class="workshop-model" aria-hidden="true"><span class="workshop-floor"></span><span class="workshop-wall"></span><span class="workshop-roof"></span><span class="workshop-gate"></span><span class="visit-dot" data-state="${status}"></span></span>
      <div class="workshop-info"><span class="workshop-type">${html(workflowLabels[workshop.workflow] ?? workshop.workflow)}</span><h3>${html(workshop.label)}</h3>${workshop.description ? `<p>${html(workshop.description)}</p>` : ''}
      <span class="workshop-link">Enter hall <span aria-hidden="true">↗</span></span></div><span class="status-pill" data-state="${status}">${labels[status]}</span></a></li>`;
  }).join('');
  return `<section class="portfolio" data-run aria-labelledby="portfolio-heading"><div class="section-heading"><h1 id="portfolio-heading">${html(factory.name)}</h1><button type="button" data-action="refresh" hidden>Refresh</button></div><h2>Workshops</h2><ul>${rooms}</ul></section>${renderHistory(runs)}`;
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
  let timer;

  function frame(site) {
    if (!camera) return;
    if (!site) {
      camera.style.removeProperty('--camera-x');
      camera.style.removeProperty('--camera-y');
      camera.style.removeProperty('--camera-scale');
      return;
    }
    const scale = camera.clientWidth < 560 ? 1.75 : 1.6;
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
    const index = selected < 0 ? visits.length - 1 : selected;
    const prefix = visits.slice(0, index + 1);
    const taken = new Set(prefix.slice(1).map((visit, age) => prefix[age].dataset.siteIndex + ':' + visit.dataset.siteIndex));
    const siteIndex = prefix.at(-1)?.dataset.siteIndex || root.dataset.entry;
    const planned = /^#station-([0-9]+)$/.exec(window.location.hash)?.[1];
    const currentSite = sites.find(site => site.dataset.site === siteIndex);
    for (const site of sites) {
      const latest = prefix.findLast(visit => visit.dataset.siteIndex === site.dataset.site);
      site.dataset.state = latest?.dataset.status ?? 'pending';
      site.dataset.selected = String(site.dataset.site === (planned ?? siteIndex));
      const state = latest?.querySelector('.visit-meta').textContent.split(' · ')[0] ?? 'Pending';
      site.setAttribute('aria-label', site.dataset.label + ', ' + state);
    }
    for (const edge of edges) edge.dataset.taken = String(taken.has(edge.dataset.edge));
    for (const [position, visit] of visits.entries()) {
      if (position === index && !planned) visit.setAttribute('aria-current', 'step');
      else visit.removeAttribute('aria-current');
    }
    const activePanel = panels.find(panel => '#' + panel.id === window.location.hash) ?? panels.find(panel => panel.hasAttribute('data-default'));
    for (const panel of panels) panel.dataset.shown = String(panel === activePanel);
    if (pallet && currentSite) {
      pallet.style.setProperty('--x', currentSite.style.getPropertyValue('--x'));
      pallet.style.setProperty('--y', currentSite.style.getPropertyValue('--y'));
      pallet.dataset.flight = String(index === visits.length - 1 && root.dataset.launch === 'true');
      pallet.dataset.workpiece = visits[index]?.dataset.workpiece ?? 'plan';
    }
    const previous = controls?.querySelector('[data-action="previous"]');
    const next = controls?.querySelector('[data-action="next"]');
    if (previous) previous.disabled = index <= 0;
    if (next) next.disabled = index >= visits.length - 1;
    const overview = controls?.querySelector('[data-action="overview"]');
    if (overview) overview.disabled = !window.location.hash;
    frame(planned !== undefined ? sites.find(site => site.dataset.site === planned) : selected >= 0 ? currentSite : null);
    if (camera) camera.dataset.motion = timer || finalCaption[1] === 'running' ? 'moving' : 'idle';
    if (caption) {
      const visit = visits[selected];
      const plannedSite = sites.find(site => site.dataset.site === planned);
      let [headline, state, meta, artifact] = finalCaption;
      if (plannedSite) [headline, state, meta, artifact] = [plannedSite.dataset.label, 'ready', 'Planned station', ''];
      else if (visit && selected < visits.length - 1) {
        [headline, state, meta, artifact] = [visit.querySelector('.visit-name').textContent, visit.dataset.status,
          visit.querySelector('.visit-meta').textContent, visit.querySelector('.visit-output').textContent];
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

  function stop() {
    if (timer) window.clearInterval(timer);
    timer = undefined;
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
      if (motion.matches) stop();
    }
    motion.addEventListener('change', syncMotion);
    syncMotion();
    controls.addEventListener('click', event => {
      const action = event.target.dataset.action;
      const index = current();
      if (action === 'overview') {
        stop();
        window.history.pushState(null, '', window.location.pathname + window.location.search);
        update();
      } else if (action === 'details') {
        const panel = panels.find(item => item.dataset.shown === 'true');
        panel?.focus({ preventScroll: true });
        panel?.scrollIntoView({ block: 'start', behavior: motion.matches ? 'instant' : 'smooth' });
      } else if (action === 'play') {
        if (timer) { stop(); update(); return; }
        select(index < 0 || index === visits.length - 1 ? 0 : index);
        play.textContent = 'Pause';
        play.setAttribute('aria-pressed', 'true');
        timer = window.setInterval(() => {
          const next = current() + 1;
          select(next);
          if (next >= visits.length - 1) { stop(); update(); }
        }, 1750);
        update();
      } else if (action === 'previous' || action === 'next') {
        stop();
        select(action === 'previous' ? (index < 0 ? visits.length - 2 : index - 1) : index + 1);
      }
    });
  }

  if (refresh) {
    refresh.hidden = false;
    refresh.addEventListener('click', () => window.location.reload());
    window.setInterval(() => {
      if (document.visibilityState === 'visible' && !window.location.hash && !timer &&
        !window.getSelection()?.toString() && document.activeElement === document.body) window.location.reload();
    }, 8000);
  }

  root.addEventListener('click', event => {
    const link = event.target.closest('a[data-site], a[data-visit]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
    event.preventDefault();
    stop();
    window.history.pushState(null, '', link.hash);
    update();
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && window.location.hash) controls?.querySelector('[data-action="overview"]').click();
  });
  window.addEventListener('resize', update);
  window.addEventListener('hashchange', () => { stop(); update(); });
  update();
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

export function renderFactoryReport(run, { artifactPrefix = '', indexPath = '../index.html', reportPath, history = [], monitor = false } = {}) {
  const indexLink = `<a class="text-link" href="${html(indexPath)}">Factory overview</a>`;
  const reportLink = reportPath ? `<a class="text-link" href="${html(reportPath)}">Open run report</a>` : '';
  const body = renderRunBody(run, resolveScene(run), { prefix: html(artifactPrefix), indexLink, reportLink, index: monitor });
  return document(run.name ?? 'Factory run', 'Startup Factory', body + renderHistory(history, '../'));
}

export function renderFactoryIndex(factory, runs, { workshops } = {}) {
  if (workshops?.length) return document(factory.name, factory.name, renderWorkshops(factory, workshops, runs));
  const [workflow, definition] = Object.entries(factory.workflows ?? {})[0] ?? [];
  const view = runs[0] ?? { workflow, definition, name: factory.name, status: 'ready', visits: [] };
  const prefix = runDirectory(view);
  const reportLink = prefix ? `<a class="text-link" href="${prefix}report.html">Open run report</a>` : '';
  const body = renderRunBody(view, resolveScene(view), { prefix, reportLink, index: true }) + renderHistory(runs);
  return document(factory.name, factory.name, body);
}
