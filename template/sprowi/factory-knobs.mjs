// The settings a station runs with, drawn as instruments with the place that
// sets each one.

import { isModelStation } from './factory-definition.mjs';
import { changeText, settingText } from './factory-settings.mjs';

const n = value => Number(value.toFixed(1));
const engines = ['claude', 'codex', 'opencode', 'copilot'];
const modelStep = model => /haiku|mini|flash/i.test(model) ? 0 : /sonnet/i.test(model) ? 1 : /opus|gpt-5|pro/i.test(model) ? 2 : 3;
const efforts = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];

const art = {
  dial(index, count) {
    const angle = -120 + 240 * index / Math.max(1, count - 1);
    const ticks = Array.from({ length: count }, (_, k) => {
      const t = (-120 + 240 * k / Math.max(1, count - 1) - 90) * Math.PI / 180;
      return `<circle class="${k === index ? 'hot' : 'tick'}" cx="${n(38 + Math.cos(t) * 36)}" cy="${n(38 + Math.sin(t) * 36)}" r="2.4"/>`;
    }).join('');
    return `<circle class="face" cx="38" cy="38" r="30"/>${ticks}<g transform="rotate(${n(angle)} 38 38)"><path class="hotline" d="M38 38V16"/><circle cx="38" cy="38" r="7" class="hub"/></g>`;
  },
  switch(index, count) {
    return `<rect class="face" x="4" y="28" width="68" height="20" rx="10"/>${Array.from({ length: count }, (_, k) => `<circle class="tick" cx="${14 + k * 16}" cy="38" r="2"/>`).join('')}
      <circle class="knob-hot" cx="${14 + Math.max(0, index) * 16}" cy="38" r="10"/><circle class="hub" cx="${14 + Math.max(0, index) * 16}" cy="38" r="3.5"/>`;
  },
  gauge() {
    return `<path class="face" d="M8 52a30 30 0 1 1 60 0z"/><path class="stroke" d="M14 50a24 24 0 0 1 48 0"/><path class="hotline" d="M38 50L56 30"/><circle class="hub" cx="38" cy="50" r="5"/>`;
  },
  list() {
    return `<rect class="face" x="12" y="8" width="52" height="60" rx="6"/>${[24, 38, 52].map(y => `<path class="hotline" d="M20 ${y}l4 4 6-8"/><path class="stroke" d="M36 ${y}h20"/>`).join('')}`;
  },
  sheet() {
    return `<path class="face" d="M14 6h34l14 14v50H14z"/><path class="stroke" d="M48 6v14h14"/>${[32, 42, 52].map((y, k) => `<path class="${k ? 'stroke' : 'hotline'}" d="M22 ${y}h${k === 2 ? 18 : 32}"/>`).join('')}`;
  },
  book() {
    return `<path class="face" d="M8 16q15-7 30 2q15-9 30-2v44q-15-7-30 2q-15-9-30-2z"/><path class="stroke" d="M38 18v44"/><path class="hotline" d="M16 28q8-3 15 1M16 38q8-3 15 1"/><path class="stroke" d="M45 29q7-4 15-1M45 39q7-4 15-1"/>`;
  },
  counter(value) {
    return String(value).padStart(2, '0').slice(-2).split('').map((digit, k) =>
      `<rect class="face" x="${10 + k * 30}" y="14" width="26" height="48" rx="5"/><text class="digit" x="${23 + k * 30}" y="48" text-anchor="middle">${digit}</text>`).join('');
  },
};

function drawing({ name, value }) {
  if (name === 'engine') return art.switch(engines.indexOf(value), engines.length);
  if (name === 'model') return art.dial(value ? modelStep(value) : 0, 4);
  if (name === 'effort') return art.dial(Math.max(0, efforts.indexOf(value)), efforts.length);
  if (name === 'maxRounds') return art.counter(value ?? 0);
  if (name === 'checks') return art.list();
  if (name === 'instructions') return art.sheet();
  if (name === 'skills') return art.book();
  return art.gauge();
}

// The card already shows the new value.
function changeNote(change) {
  if (change.from === undefined) return 'new';
  return Array.isArray(change.from) ? changeText(change) : `was ${settingText({ name: change.name, value: change.from })}`;
}

function card(setting, change, html) {
  const { label, path } = setting;
  const own = path.startsWith('workflows.') || path.startsWith('--');
  return `<li class="knob"${own ? '' : ' data-muted="true"'}><svg viewBox="0 0 76 76" aria-hidden="true">${drawing(setting)}</svg>
    <span class="knob-label">${html(label)}</span><strong>${html(settingText(setting))}</strong>${change ? `<span class="knob-change">${html(changeNote(change))}</span>` : ''}<code>${html(path).replaceAll('.', '.<wbr>')}</code></li>`;
}

// settings: what the run recorded, or what its playbook says. visit: what one
// visit ran with, which differs when a resume raised the rounds and in runs
// recorded before they kept their settings.
export function renderKnobs(station, { html, settings, changes = [], visit }) {
  if (!station) return '';
  const machine = visit?.machine;
  const own = settings.filter(setting => setting.station === station.id).map(setting =>
    machine?.[setting.name] === undefined || String(machine[setting.name]) === String(setting.value) ? setting
      : { ...setting, value: machine[setting.name], path: machine.source === 'run option' ? '--' + setting.name : setting.path });
  const engine = own.find(({ name }) => name === 'engine')?.value;
  const shared = isModelStation(station.uses) ? settings.filter(({ name }) => name.startsWith(`budget.${engine}.`) || name === 'maxRounds')
    .map(setting => setting.name === 'maxRounds' && visit?.maxRounds && visit.maxRounds !== setting.value
      ? { ...setting, value: visit.maxRounds, path: 'raised by factory resume' } : setting) : [];
  const shown = [...own, ...shared];
  if (!shown.length) return '';
  const changeOf = ({ station: id, name }) => changes.find(change => change.station === id && change.name === name);
  const text = station.instructions ? `<details class="evidence"><summary>Station instructions</summary><pre tabindex="0">${html(station.instructions)}</pre></details>` : '';
  return `<details class="knobs" open><summary>${machine ? 'Ran with' : 'Settings'}</summary>
    <ul class="knob-grid">${shown.map(setting => card(setting, changeOf(setting), html)).join('')}</ul></details>${text}`;
}
