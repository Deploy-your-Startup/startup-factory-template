// The two views an owner tunes a line with: every setting of a run with its
// source, and what the runs achieved with each set of settings.

import { atLeast, durationLabel, plural } from './factory-metrics.mjs';
import { changeText, settingText } from './factory-settings.mjs';

const shownGroups = 12;
const short = fingerprint => String(fingerprint).slice(0, 12);

function renderChanges(changes, stations, html) {
  return `<ul class="changes">${changes.map(change => `<li><strong>${html([stations?.[change.station]?.label ?? change.station, change.label].filter(Boolean).join(' · '))}</strong> ${html(changeText(change))}</li>`).join('')}</ul>`;
}

const reportLink = (id, runsPrefix, text, html) => /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id) ? `<a href="${runsPrefix}${html(id)}/report.html">${text}</a>` : text;

export function renderSettings(run, settings, { html, runsPrefix }) {
  const stations = run.definition?.stations ?? {};
  const recorded = run.settings;
  const changed = change => recorded?.changes?.some(({ station, name }) => station === change.station && name === change.name);
  const row = setting => `<tr><td>${html(setting.label)}</td><td>${html(settingText(setting))}${changed(setting) ? ' <span class="knob-change">changed</span>' : ''}</td><td><code>${html(setting.path)}</code></td></tr>`;
  const group = (title, rows) => rows.length ? `<tbody><tr class="group"><th scope="rowgroup" colspan="3">${html(title)}</th></tr>${rows.map(row).join('')}</tbody>` : '';
  const documents = settings.filter(({ name }) => name.startsWith('document.'));
  const table = group('Whole line', settings.filter(setting => !setting.station && !documents.includes(setting))) +
    Object.entries(stations).map(([id, station]) => group(station.label ?? id, settings.filter(setting => setting.station === id))).join('') +
    group('Texts the models read', documents);
  const previous = recorded?.previous && reportLink(recorded.previous, runsPrefix, 'the previous run', html);
  const summary = !recorded ? '<p class="knob-note">The playbook’s own values. The first station of a run adds the hub’s defaults.</p>'
    : !previous ? '<p class="knob-note">The first run of this line with recorded settings.</p>'
    : recorded.changes.length ? `<p class="knob-note">Changed since ${previous}:</p>${renderChanges(recorded.changes, stations, html)}`
    : `<p class="knob-note">Same settings as ${previous}.</p>`;
  return `<section class="tuning" aria-labelledby="settings-heading"><h2 id="settings-heading">Settings${recorded ? ` <code>${html(short(recorded.fingerprint))}</code>` : ''}</h2>${summary}
    <details><summary>All ${plural(settings.length, 'setting')}</summary><div class="table-scroll"><table class="settings-table"><thead><tr><th scope="col">Setting</th><th scope="col">Value</th><th scope="col">Set in</th></tr></thead>${table}</table></div></details></section>`;
}

const share = (count, total) => total ? `${count} of ${total}<span class="share" style="width:${(count / total * 100).toFixed(1)}%"></span>` : '–';

// The station most runs name, and how many others there are.
function topStation(stations, total, html) {
  if (!stations.length) return '–';
  const [first, ...others] = stations;
  return `${html(first.label)}<small>${first.runs} of ${plural(total, 'run')}${others.length ? `, ${plural(others.length, 'other station')}` : ''}</small>`;
}

function perPatch({ verified, spent }) {
  const label = (value, missing, text) => atLeast(text(verified ? value / verified : value), missing, value);
  const none = verified ? '' : '<small>spent, no patch yet</small>';
  return {
    time: label(spent.workingMs, spent.untimed, durationLabel) + none,
    cost: label(spent.costUsd, spent.unreported + spent.unpriced, value => `${value.toFixed(2)} USD`) + none,
  };
}

// comparison: from compareRuns. current: the fingerprint of the run on this page.
export function renderComparison(comparison, { html, runsPrefix, current }) {
  if (!comparison?.groups.length) return '';
  const { groups, unrecorded } = comparison;
  const rows = groups.slice(0, shownGroups).map(group => {
    const { time, cost } = perPatch(group);
    const notes = [group.interrupted && `${group.interrupted} interrupted`, group.open && `${group.open} open`, group.resumed && `${group.resumed} resumed`].filter(Boolean).join(', ');
    const first = group.unknownRounds ? 'unknown' : share(group.firstRound, group.ended);
    const changes = group.changes === null ? '<p class="knob-note">The first recorded settings.</p>' : renderChanges(group.changes, group.definition?.stations, html);
    return `<tbody><tr data-current="${group.fingerprint === current}"><th scope="row"><code>${html(short(group.fingerprint))}</code><small>${reportLink(group.lastRun, runsPrefix, `last run ${html(String(group.lastAt).slice(0, 10))}`, html)}</small></th>
      <td>${group.runs}<small>${plural(group.tasks, 'task')}${notes ? `, ${notes}` : ''}</small></td><td>${share(group.verified, group.ended)}</td><td>${first}</td><td>${group.rounds ?? '–'}${group.rounds === null ? '' : `<small>median of ${plural(group.verified - group.unknownRounds, 'patch', 'patches')}</small>`}</td>
      <td>${time}</td><td>${cost}</td><td>${topStation(group.stopped, group.ended, html)}</td><td>${topStation(group.sentBack, group.ended, html)}</td></tr>
      <tr class="group-changes" data-current="${group.fingerprint === current}"><td colspan="9">${changes}</td></tr></tbody>`;
  }).join('');
  const hidden = groups.length - shownGroups;
  const notes = [
    'Tasks differ and a few runs prove little, so compare similar tasks before you keep a change.',
    'Time and cost per patch include the runs that failed or were interrupted.',
    hidden > 0 && `${plural(hidden, 'older version')} not shown.`,
    unrecorded && `${plural(unrecorded, 'run')} without recorded settings not compared.`,
  ].filter(Boolean).join(' ');
  const columns = ['Settings', 'Runs', 'Verified', 'In the first round', 'Rounds', 'Time per patch', 'Cost per patch', 'Stopped most at', 'Sent back most by'];
  return `<section class="tuning" aria-labelledby="comparison-heading"><h2 id="comparison-heading">Compare settings</h2><p class="knob-note">${notes}</p>
    <div class="table-scroll"><table><thead><tr>${columns.map(column => `<th scope="col">${column}</th>`).join('')}</tr></thead>${rows}</table></div></section>`;
}
