// The settings a model station runs with, drawn as instruments with the
// factory.yaml path that sets each one.

const n = value => Number(value.toFixed(1));
const engines = ['claude', 'codex', 'opencode', 'copilot'];
const modelStep = model => /haiku|mini|flash/i.test(model) ? 0 : /sonnet/i.test(model) ? 1 : /opus|gpt-5|pro/i.test(model) ? 2 : 3;
const modelStations = new Set(['sprowi.discovery', 'sprowi.feature', 'sprowi.plan-review', 'sprowi.implement', 'sprowi.review']);
const number = new Intl.NumberFormat('en');
const budgetKnobs = {
  costUsd: { label: 'Cost limit', value: v => `${number.format(v)} USD` },
  tokens: { label: 'Token guard', value: v => `${number.format(v)} tokens` },
  credits: { label: 'AI credits', value: v => `${number.format(v)} credits` },
};
const sources = {
  'factory.yaml': 'Set in factory.yaml.',
  'run option': 'Overridden for this run with --engine or --model.',
  'Sprowi config': 'Not set in factory.yaml: Sprowi’s hub configuration chose it.',
};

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
  counter(value) {
    return String(value).padStart(2, '0').slice(-2).split('').map((digit, k) =>
      `<rect class="face" x="${10 + k * 30}" y="14" width="26" height="48" rx="5"/><text class="digit" x="${23 + k * 30}" y="48" text-anchor="middle">${digit}</text>`).join('');
  },
};

function card({ label, value, path, drawing, muted = false }, html) {
  return `<li class="knob"${muted ? ' data-muted="true"' : ''}><svg viewBox="0 0 76 76" aria-hidden="true">${drawing}</svg>
    <span class="knob-label">${html(label)}</span><strong>${html(value)}</strong><code>${html(path).replaceAll('.', '.<wbr>')}</code></li>`;
}

// station: its factory.yaml entry; machine: what a visit recorded it ran with.
// maxRounds: the limit a visit ran with, which a resumed run raises.
export function renderKnobs(station, { html, workflow, definition, machine, maxRounds = definition?.maxRounds }) {
  if (!modelStations.has(station?.uses)) return '';
  const base = `workflows.${workflow}`;
  const at = `${base}.stations.${station.id}`;
  const engine = machine?.engine ?? station.engine;
  const model = machine?.model ?? station.model;
  const fallback = 'sprowi/config.default.json';
  const knobs = [
    { label: 'Engine', value: engine ?? 'Hub default', path: station.engine ? `${at}.engine` : fallback,
      drawing: art.switch(engines.indexOf(engine), engines.length), muted: !station.engine },
    { label: 'Model', value: model ?? 'Hub default', path: station.model ? `${at}.model` : fallback,
      drawing: art.dial(model ? modelStep(model) : 0, 4), muted: !station.model },
    ...Object.entries(definition?.budget?.[engine] ?? {}).map(([key, value]) => ({
      label: budgetKnobs[key].label, value: budgetKnobs[key].value(value), path: `${base}.budget.${engine}.${key}`, drawing: art.gauge(),
    })),
    { label: 'Rounds max.', value: `${maxRounds} ${maxRounds === 1 ? 'round' : 'rounds'}`,
      path: maxRounds === definition?.maxRounds ? `${base}.maxRounds` : 'raised by factory resume', drawing: art.counter(maxRounds ?? 0) },
  ];
  const note = machine ? sources[machine.source] ?? '' : station.engine || station.model ? sources['factory.yaml'] : sources['Sprowi config'];
  return `<details class="knobs" open><summary>${machine ? 'Ran with' : 'Settings'}</summary>
    <ul class="knob-grid">${knobs.map(knob => card(knob, html)).join('')}</ul><p class="knob-note">${html(note)}</p></details>`;
}
