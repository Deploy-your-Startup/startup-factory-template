// The factory hall of a Factory run: one isometric SVG in the look of the
// Gobbo factory hall. Stations are blocks with a painted symbol, a crew mark,
// an andon lamp and their short name painted on the floor. The main line runs
// along the belt; stations off the main line (stop, rework) stand in front of
// it on floor paths. The run report's script moves the rocket pallet and
// recolours stations through the same data attributes it always used:
// [data-site] with --x/--y, [data-edge] with data-taken and [data-pallet].

const C = 0.866;
const iso = (X, Y, Z = 0) => [(X - Y) * C, (X + Y) * 0.5 - Z];
const n = value => Number(value.toFixed(1));
const P = points => points.map(point => iso(...point).map(n).join(',')).join(' ');
const box = (x0, x1, y0, y1, z0, z1, [top, left, right]) =>
  `<polygon class="${left}" points="${P([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]])}"/>` +
  `<polygon class="${right}" points="${P([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]])}"/>` +
  `<polygon class="${top}" points="${P([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]])}"/>`;
const floor = (X, Y, Z = 0, s = 1) => {
  const [x, y] = iso(X, Y, Z);
  return `matrix(${n(C * s)} ${n(0.5 * s)} ${n(-C * s)} ${n(0.5 * s)} ${n(x)} ${n(y)})`;
};
const XI = index => 40 + index * 112;
const BRANCH_Y = 112;

const icons = {
  draft: 'M6 3.5h8l4 4v13H6z M14 3.5V8h4 M9 12h6 M9 15.5h5',
  scan: 'M5 4h12v5 M5 4v16h7 M8 8h5 M8 12h2 M18 17l3 3 M18.5 14a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
  stamp: 'M3 19v-1a6 6 0 0 1 10-4 M13 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M14 17l2 2 5-6',
  build: 'm8 7-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16',
  launch: 'M12 3c3 2.5 4 6 3.5 10h-7C8 9 9 5.5 12 3z M8.5 13 6 17h3 M15.5 13 18 17h-3 M10 19h4',
  stop: 'm8 3 8 0 5 5v8l-5 5H8l-5-5V8z M8 12h8',
  package: 'm3 8 9-5 9 5-9 5z M3 8v9l9 5 9-5V8 M12 13v9',
};
const iconFor = {
  'discovery.research': 'scan', 'sprowi.discovery': 'draft', 'factory.await-selection': 'stamp',
  'feature.prepare': 'draft', 'factory.approval': 'stamp', 'sprowi.feature': 'build',
  'factory.handoff': 'launch', 'factory.stop': 'stop',
};

const crewMarks = {
  human: (x, y) => `<g class="mark" transform="translate(${n(x)} ${n(y)})"><circle cy="-19" r="3.6"/><rect x="-4" y="-14" width="8" height="14" rx="4"/></g>`,
  ai: (x, y) => `<path class="mark" transform="translate(${n(x)} ${n(y - 12)})" d="M0 -7l1.8 5.2 5.2 1.8-5.2 1.8L0 7l-1.8-5.2L-7 0l5.2-1.8z"/>`,
  machine: (x, y) => `<path class="mark" fill-rule="evenodd" transform="translate(${n(x - 7)} ${n(y - 19)}) scale(.9)" d="M8 1.5l1.3 1.8 2.2-.4.4 2.2 1.8 1.3-1 2 1 2-1.8 1.3-.4 2.2-2.2-.4L8 15.3l-1.3-1.8-2.2.4-.4-2.2-1.8-1.3 1-2-1-2 1.8-1.3.4-2.2 2.2.4z M8 5.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z"/>`,
};
crewMarks.pair = (x, y) => crewMarks.human(x - 4, y) + crewMarks.ai(x + 11, y - 14);

function block(station, X, Y, small, { html, label, short, state, selected, href, position }) {
  const pad = station.role === 'handoff';
  const w = small ? 54 : 68, d = small ? 40 : 50, h = pad ? 6 : small ? 18 : 26;
  const [px, py] = iso(X + w / 2 - 5, Y - d / 2 + 5, h);
  const [mx, my] = iso(X + w / 2 + 12, Y - 4, 0);
  const [gx, gy] = iso(X, Y, 0);
  const tower = pad ? (() => {
    const [a, b] = iso(X - 26, Y - 20, h);
    return `<path class="pole" d="M${n(a)} ${n(b)}v-74 M${n(a)} ${n(b - 66)}h16 M${n(a)} ${n(b - 42)}h12 M${n(a)} ${n(b - 18)}h12"/>`;
  })() : '';
  return `<a class="hall-station${small ? ' branch' : ''}" data-site="${station.index}" data-role="${station.role}" data-label="${html(label)}" data-state="${state}" data-selected="${selected}" href="${href}" aria-label="${html(label)}" style="${position}">
    <title>${html(label)}</title>
    <ellipse class="glow" cx="${n(gx)}" cy="${n(gy + 6)}" rx="${small ? 70 : 90}" ry="${small ? 36 : 46}"/>
    <polygon class="plate" points="${P([[X - w / 2 - 10, Y - d / 2 - 10], [X + w / 2 + 10, Y - d / 2 - 10], [X + w / 2 + 10, Y + d / 2 + 10], [X - w / 2 - 10, Y + d / 2 + 10]])}"/>
    ${box(X - w / 2, X + w / 2, Y - d / 2, Y + d / 2, 0, h, ['cell-t', 'cell-l', 'cell-r'])}
    <g transform="${floor(X, Y, h, small ? 1.05 : 1.35)} translate(-12 -12)"><path class="paint" d="${icons[iconFor[station.uses] ?? 'package']}"/></g>
    ${tower}<path class="pole" d="M${n(px)} ${n(py)}v-20"/><circle class="lamp" cx="${n(px)}" cy="${n(py - 22)}" r="3.6"/>
    ${(crewMarks[station.crew] ?? crewMarks.machine)(mx, my)}
    <g transform="${floor(X - (small ? 26 : 34), Y + (small ? 58 : 84))}"><text class="floor-txt">${html(short.toUpperCase())}</text></g></a>`;
}

// The rocket rides a sled above the hall. Its parts show the workpiece:
// a dashed outline while planning, a hull under construction, a blue concept
// after Discovery, the finished rocket when a patch is ready, grey after a
// stop, and a flame and trail when it lifts off.
const SIL = 'M0 -64C7 -56 10 -49 10 -44L10 -24L19 -6L10 -10L8 -4L-8 -4L-10 -10L-19 -6L-10 -24L-10 -44C-10 -49 -7 -56 0 -64Z';
const RS = 1.9;
const ROCKET_BOX = { x: -46, y: -150, w: 92, h: 168 };

function rocket() {
  const [o, q] = iso(0, 0, 0);
  const sled = points => points.map(point => { const [a, b] = iso(...point); return `${n(a - o)},${n(b - q)}`; }).join(' ');
  return `<svg class="pallet-svg" viewBox="${ROCKET_BOX.x} ${ROCKET_BOX.y} ${ROCKET_BOX.w} ${ROCKET_BOX.h}" aria-hidden="true" focusable="false">
    <polygon class="sled-s" points="${sled([[-20, 14, 0], [20, 14, 0], [20, 14, 5], [-20, 14, 5]])}"/>
    <polygon class="sled-s" points="${sled([[20, -14, 0], [20, 14, 0], [20, 14, 5], [20, -14, 5]])}"/>
    <polygon class="sled-t" points="${sled([[-20, -14, 5], [20, -14, 5], [20, 14, 5], [-20, 14, 5]])}"/>
    <path class="trail" d="M0 -6V-210"/>
    <g class="rocket"><g transform="translate(0 -4) scale(${RS})">
      <path class="flame" d="M-6 -4Q0 22 6 -4Z"/>
      <path class="holo" d="${SIL}"/>
      <g class="fins"><path class="red" d="M-10 -24L-19 -6L-10 -10Z"/><path class="red" d="M10 -24L19 -6L10 -10Z"/></g>
      <g class="hull"><path class="darkp" d="M-6 -10H6L8 -4H-8Z"/><rect class="white" x="-10" y="-45" width="20" height="35" rx="1.5"/><rect class="red" x="-10" y="-28" width="20" height="2.5"/>
      <path class="red" d="M0 -64C7 -56 10 -49 10 -44L-10 -44C-10 -49 -7 -56 0 -64Z"/><circle class="glass" cx="0" cy="-35" r="4"/></g>
    </g></g></svg>`;
}

// Short names on the floor start right of the station and floor paths leave the
// belt right after them, as in the Gobbo hall.
export function renderHallScene(scene, { html, labelOf, shortOf, stateOf, selected, hrefOf, workpiece, flight, live, name }) {
  const route = scene.spine.length ? scene.spine : [scene.entry];
  const onRoute = new Set(route.map(station => station.id));
  const branches = [...scene.stations.values()].filter(station => !onRoute.has(station.id));
  const last = XI(route.length - 1);
  const positions = new Map(route.map((station, index) => [station.id, XI(index)]));
  const targets = station => Object.values(station.on ?? {}).map(edge => edge.to);
  const branchX = new Map();
  for (const station of branches) {
    const linked = route.filter(main => targets(main).includes(station.id) || targets(station).includes(main.id))
      .map(main => positions.get(main.id));
    let X = station.role === 'stop' || !linked.length ? last : linked.reduce((a, b) => a + b, 0) / linked.length;
    while ([...branchX.values()].some(other => Math.abs(other - X) < 96)) X += 104;
    branchX.set(station.id, X);
  }
  const L = -50, R = Math.max(last, ...branchX.values()) + 90, B = -120, Fr = branchX.size ? BRANCH_Y + 84 : 120;

  const exit = main => {
    const X = positions.get(main.id);
    const width = shortOf(main).length * 7.9;
    return Math.min(X + 70, Math.max(X + 8, X - 26 + width));
  };
  const edgeMarks = [...scene.edges.values()].map(({ key, source, target }) => {
    const taken = scene.travelled.has(key);
    const attributes = `data-edge="${key}" data-taken="${taken}"`;
    const from = positions.get(source.id), to = positions.get(target.id);
    if (from !== undefined && to !== undefined) {
      if (route.indexOf(target) === route.indexOf(source) + 1)
        return `<polyline class="belt-run" ${attributes} points="${P([[from, 12, 2], [to, 12, 2]])}"/>`;
      const a = exit(source), b = exit(target);
      return `<polyline class="path" ${attributes} points="${P([[a, 30], [a, 62], [b, 62], [b, 30]])}"/>`;
    }
    if (from !== undefined) {
      const X = exit(source), bx = branchX.get(target.id);
      return `<polyline class="path" ${attributes} points="${P([[X, 30], [X, BRANCH_Y - 40], [bx + 8, BRANCH_Y - 40], [bx + 8, BRANCH_Y - 22]])}"/>`;
    }
    if (to !== undefined) {
      const X = exit(target) + (targets(target).includes(source.id) ? 14 : 0), bx = branchX.get(source.id);
      return `<polyline class="path back" ${attributes} points="${P([[bx - 10, BRANCH_Y - 22], [bx - 10, BRANCH_Y - 52], [X, BRANCH_Y - 52], [X, 30]])}"/>`;
    }
    return `<polyline class="path" ${attributes} points="${P([[branchX.get(source.id) + 46, BRANCH_Y + 6], [branchX.get(target.id) - 34, BRANCH_Y + 6]])}"/>`;
  }).join('');

  const windows = Array.from({ length: Math.max(0, Math.floor((R - L - 60) / 80)) }, (_, index) => {
    const a = L + 50 + index * 80;
    return `<polygon class="win" points="${P([[a, -112, 64], [a + 44, -112, 64], [a + 44, -112, 40], [a, -112, 40]])}"/>`;
  }).join('');
  const chimney = X => `${box(X - 10, X + 10, -124, -106, 84, 136, ['chim-t', 'chim-f', 'chim-r'])}
    <g class="steam" transform="translate(${iso(X, -115, 136).map(n).join(' ')})"><circle r="8"/><circle r="8"/><circle r="8"/></g>`;
  const [hx, hy] = iso(-10, -54, 196), [ax, ay] = iso(-10, -118, 196), [bx, by] = iso(-10, -118, 84);
  const stars = Array.from({ length: 40 }, (_, index) =>
    `<circle class="star" cx="${(index * 223) % 1400 - 100}" cy="${-60 - ((index * 137) % 360)}" r="${index % 5 ? 0.9 : 1.5}"/>`).join('');

  const left = iso(L, Fr)[0] - 12, right = iso(R, B)[0] + 12;
  const top = hy - 12, bottom = iso(R, Fr, -14)[1] + 12;
  const width = right - left, height = bottom - top;
  const percent = ([x, y]) => `--x:${((x - left) / width * 100).toFixed(3)}%;--y:${((y - top) / height * 100).toFixed(3)}%`;
  const anchor = station => positions.has(station.id)
    ? iso(positions.get(station.id), 12, 2) : iso(branchX.get(station.id), BRANCH_Y - 15, 2);
  const stationMarks = [...route, ...branches].map(station => block(station,
    positions.get(station.id) ?? branchX.get(station.id), positions.has(station.id) ? -44 : BRANCH_Y, !positions.has(station.id), {
      html, label: labelOf(station), short: shortOf(station), state: stateOf(station), selected: station === selected,
      href: hrefOf(station), position: percent(anchor(station)),
    })).join('');
  const pallet = selected ?? route[0];

  const svg = `<svg class="hall-svg${live ? ' live' : ''}" viewBox="${[left, top, width, height].map(n).join(' ')}" focusable="false">
    <g aria-hidden="true">${stars}
    ${box(L, R, B, Fr, -14, 0, ['slab-t', 'slab-s', 'slab-r'])}
    ${box(L, R, B, -112, 0, 84, ['wall-t', 'wall-f', 'wall-r'])}${windows}
    ${chimney(170)}${chimney(Math.max(330, R - 220))}
    ${box(-30, last - 20, 0, 24, -2, 2, ['belt-t', 'belt-s', 'belt-s'])}
    <polyline class="belt-base" points="${P([[-30, 12, 2], [last - 20, 12, 2]])}"/>
    ${edgeMarks}</g>
    ${stationMarks}
    <g class="sign" aria-hidden="true"><path class="pole" d="M${n(bx)} ${n(by)}V${n(ay)} L${n(hx)} ${n(hy)}"/>
      <g class="swing" style="transform-origin:${n(hx)}px ${n(hy)}px"><path class="chain" d="M${n(hx)} ${n(hy)}L${n(hx - 80)} ${n(hy + 18)}M${n(hx)} ${n(hy)}L${n(hx + 80)} ${n(hy + 18)}"/>
      <rect x="${n(hx - 96)}" y="${n(hy + 18)}" width="192" height="48" rx="4"/>
      <text class="big" x="${n(hx)}" y="${n(hy + 41)}" text-anchor="middle">STARTUP WORKS</text>
      <text class="small" x="${n(hx)}" y="${n(hy + 56)}" text-anchor="middle">${html(String(name ?? '').toUpperCase().slice(0, 34))}</text></g></g>
  </svg>`;
  const palletMark = `<div class="pallet" aria-hidden="true" data-pallet data-flight="${flight}" data-workpiece="${workpiece}" style="${percent(anchor(pallet))};--w:${(ROCKET_BOX.w / width * 100).toFixed(3)}%">${rocket()}</div>`;
  return { markup: svg + palletMark, ratio: `${n(width)}/${n(height)}`, aspect: (width / height).toFixed(4) };
}
