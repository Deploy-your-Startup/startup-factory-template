// Shows the factory.yaml a hall was drawn from, with each workflow and station
// block marked so the hall and its source can point at each other.

const keyLine = /^( *)([A-Za-z0-9_.-]+):(?=\s|$)/;

function meaningful(line) {
  const text = line.trim();
  return text !== '' && !text.startsWith('#');
}

// The mapping keys directly below lines[from - 1], each with its last line.
function children(lines, from, to) {
  let indent;
  let stop = to;
  const found = [];
  for (let index = from; index < to; index += 1) {
    if (!meaningful(lines[index])) continue;
    const width = lines[index].search(/\S/);
    indent ??= width;
    if (width < indent) {
      stop = index;
      break;
    }
    const match = width === indent && keyLine.exec(lines[index]);
    if (match) found.push({ key: match[2], start: index });
  }
  return found.map((child, position) => {
    let end = (found[position + 1]?.start ?? stop) - 1;
    while (end > child.start && !meaningful(lines[end])) end -= 1;
    return { ...child, end };
  });
}

export function playbookOutline(source) {
  const lines = source.split('\n');
  const workflows = children(lines, 0, lines.length).find(entry => entry.key === 'workflows');
  if (!workflows) return {};
  return Object.fromEntries(children(lines, workflows.start + 1, workflows.end + 1).map(workflow => {
    const stations = children(lines, workflow.start + 1, workflow.end + 1).find(entry => entry.key === 'stations');
    return [workflow.key, { ...workflow, stations: stations ? children(lines, stations.start + 1, stations.end + 1) : [] }];
  }));
}

function highlight(line, html) {
  const escaped = html(line);
  const comment = escaped.search(/(^|\s)#/);
  const code = comment < 0 ? escaped : escaped.slice(0, comment);
  const note = comment < 0 ? '' : `<span class="yc">${escaped.slice(comment)}</span>`;
  const keyed = code.replace(/^( *(?:- )?)([A-Za-z0-9_.-]+):/, '$1<span class="yk">$2</span>:')
    .replace(/([{,] *)([A-Za-z0-9_.-]+):/g, '$1<span class="yk">$2</span>:');
  return keyed + note;
}

// playbook: { path, source, revision?, current? }. workflow: the workflow this
// hall draws, or null to keep every workflow equal. stationLink maps a station
// ID to its hall link and site index.
export function renderPlaybook(playbook, { html, workflow = null, stationLink = () => null, label = 'factory.yaml' } = {}) {
  if (!playbook?.source) {
    return `<aside class="playbook" aria-label="${html(label)}"><div class="playbook-head"><h2>${html(label)}</h2></div>
      <p class="playbook-note">This run did not record its playbook.</p></aside>`;
  }
  const lines = playbook.source.replace(/\n$/, '').split('\n');
  const outline = playbookOutline(playbook.source);
  const open = new Map();
  const close = new Map();
  const wrap = (start, end, tag, attributes) => {
    open.set(start, [...(open.get(start) ?? []), `<${tag} ${attributes}>`]);
    close.set(end, [`</${tag}>`, ...(close.get(end) ?? [])]);
  };
  for (const [id, block] of Object.entries(outline)) {
    const focus = workflow === null || workflow === id;
    wrap(block.start, block.end, 'span', `class="yaml-workflow" data-yaml-workflow="${html(id)}" data-focus="${focus}"`);
    if (workflow !== id) continue;
    for (const station of block.stations) {
      const link = stationLink(station.key);
      if (link) wrap(station.start, station.end, 'a', `class="yaml-station" href="${html(link.href)}" data-yaml-station="${link.index}"`);
    }
  }
  const body = lines.map((line, index) => (open.get(index) ?? []).join('') +
    `<span class="yaml-line" data-n="${index + 1}">${highlight(line, html) || ' '}</span>` +
    (close.get(index) ?? []).join('')).join('');
  const meta = [playbook.path !== label && playbook.path, playbook.revision && `@ ${playbook.revision.slice(0, 12)}`, workflow && `workflow ${workflow}`].filter(Boolean).join(' · ');
  const note = playbook.current ? '<p class="playbook-note">This run predates recorded playbooks. The panel shows the current file.</p>' : '';
  return `<aside class="playbook" aria-label="${html(label)}"><div class="playbook-head"><h2>${html(label)}</h2><p class="playbook-meta">${html(meta)}</p></div>
    <pre class="playbook-code" tabindex="0" data-playbook><code>${body}</code></pre>${note}</aside>`;
}
