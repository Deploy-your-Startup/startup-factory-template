// The staging of a hall in the browser: blocks rise when a run is first opened,
// the rocket drives along the line, stations work on it and a verified patch is
// counted down and lifts off. The report puts this function into its script, so
// it must not use anything from outside.
//
// show(index, phase) draws one moment of a visit. Phases are open (the hall
// is being built), travel (on the way to it), work, countdown, launch (the rocket
// leaves, the camera stays) and done. Nothing here knows a station by its ID: the
// way comes from the drawn edges, the work from the station's data attributes.

export function createStage({ root, sites, edges, visits, blocks, pallet, show, finish, still }) {
  const scene = root.querySelector('.hall-stage');
  const svg = root.querySelector('.hall-svg');
  const count = root.querySelector('[data-count]');
  const launches = root.dataset.launch === 'true' && pallet?.dataset.finale !== 'none';
  const last = visits.length - 1;
  let stop = null;

  // A cancelled performance never gets its next turn.
  function begin() {
    cancel();
    let live = true;
    stop = () => { live = false; };
    pallet.dataset.staged = 'true';
    return time => new Promise(resolve => window.setTimeout(() => { if (live) resolve(); }, time));
  }

  function cancel() {
    stop?.();
    stop = null;
    if (!pallet) return;
    for (const animation of pallet.getAnimations()) if (!(animation instanceof CSSAnimation)) animation.cancel();
    for (const name of ['staged', 'jolt', 'ignition', 'countdown']) delete pallet.dataset[name];
    if (scene) delete scene.dataset.opening;
  }

  const siteOf = index => sites.find(site => site.dataset.site === visits[index]?.dataset.siteIndex);

  // Drives the sled along the drawn way between two stations and returns the time
  // it takes. Without such a way, as after a resume, it goes straight.
  function drive(index, source, from) {
    const box = svg.viewBox.baseVal;
    const key = visits[source]?.dataset.siteIndex + ':' + visits[index].dataset.siteIndex;
    const way = [...(edges.find(edge => edge.dataset.edge === key)?.points ?? [])]
      .map(({ x, y }) => [(x - box.x) / box.width * 100, (y - box.y) / box.height * 100]);
    const stops = [from, ...way, place(siteOf(index))];
    const reached = [0];
    for (let step = 1; step < stops.length; step += 1) {
      const [a, b] = [stops[step - 1], stops[step]];
      reached.push(reached.at(-1) + Math.hypot((b[0] - a[0]) * box.width, (b[1] - a[1]) * box.height) / 100);
    }
    const length = reached.at(-1);
    if (!length) return 0;
    const duration = Math.min(1700, 380 + length * 2.2);
    pallet.animate(stops.map(([x, y], step) => ({ left: x + '%', top: y + '%', offset: reached[step] / length })), { duration, easing: 'cubic-bezier(.45,.05,.4,1)' });
    return duration;
  }

  const place = element => ['--x', '--y'].map(name => parseFloat(element.style.getPropertyValue(name)));

  async function perform(index, wait, source) {
    const { status } = visits[index].dataset;
    const site = siteOf(index);
    if (source >= 0 && site) {
      const from = place(pallet);
      show(index, 'travel');
      await wait(drive(index, source, from));
    }
    if (index === last && launches) {
      const seconds = Number(root.dataset.countdown);
      for (let left = seconds; left > 0; left -= 1) {
        show(index, 'countdown');
        pallet.dataset.countdown = 'true';
        pallet.dataset.ignition = String(left <= 2);
        count.textContent = 'T−' + left;
        count.animate([{ transform: 'scale(1.4)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
        await wait(1000);
      }
      for (const name of ['ignition', 'countdown']) delete pallet.dataset[name];
      count.textContent = 'GO';
      show(index, 'launch');
      await wait(1700);
      show(index, 'done');
      await wait(pallet.dataset.finale === 'fireworks' ? 5200 : 3900);
      return;
    }
    const lasts = index === last && (status === 'running' || status === 'waiting');
    if (!lasts && site && site.dataset.work !== 'none') {
      show(index, 'work');
      await wait(1050);
    }
    show(index, 'done');
    if (lasts) settle();
    if (status === 'failed' || status === 'findings') pallet.dataset.jolt = 'true';
    await wait(420);
    delete pallet.dataset.jolt;
  }

  async function rise(wait) {
    if (root.dataset.opening !== 'rise') return;
    const gap = Math.min(170, 1500 / sites.length);
    for (const block of blocks) {
      const site = sites.find(item => item.dataset.site === block.dataset.yamlStation);
      block.style.setProperty('--n', site?.style.getPropertyValue('--n') ?? 0);
    }
    scene.style.setProperty('--gap', gap + 'ms');
    scene.style.setProperty('--count', sites.length);
    scene.dataset.opening = 'rise';
    await wait(gap * sites.length + 1000);
    delete scene.dataset.opening;
  }

  // Plays the visits from first to the latest one. source is the visit the rocket
  // comes from, if it does not start at the first one.
  async function play(first, { opens = false, source = -1 } = {}) {
    const wait = begin();
    if (opens) {
      if (first <= last) show(first, 'open');
      await rise(wait);
    }
    if (source >= 0) show(source, 'done');
    for (let index = first; index <= last; index += 1) await perform(index, wait, index > first ? index - 1 : source);
    cancel();
    finish();
    settle();
  }

  // The page of a running line loads again every few seconds. Loops follow the
  // clock, so they go on where they were, and nothing that ended starts again.
  function settle() {
    for (const animation of document.getAnimations()) {
      const { duration, delay, iterations } = animation.effect.getTiming();
      if (iterations === Infinity) {
        const cycle = duration * 2;
        animation.startTime = -(performance.timeOrigin % cycle) - cycle * Math.ceil(Math.max(0, delay) / cycle);
      } else if (!stop && animation instanceof CSSAnimation) animation.finish();
    }
  }

  // Which visits this browser has already shown, by run. Without a memory the
  // page shows the end state: it could not know whether it is a reload.
  function recall(key, shown) {
    try {
      const seen = JSON.parse(window.localStorage.getItem('factory-stage') ?? '{}');
      const before = seen[key];
      if (before !== shown) {
        delete seen[key];
        const kept = [...Object.entries(seen).slice(-79), [key, shown]];
        window.localStorage.setItem('factory-stage', JSON.stringify(Object.fromEntries(kept)));
      }
      return before ?? -1;
    } catch {
      return Infinity;
    }
  }

  // Shows what is new since this browser last drew the run: the whole hall, the
  // visits since then, or the lift-off.
  function open() {
    settle();
    if (!pallet || still() || window.location.hash) return;
    if (document.visibilityState !== 'visible') {
      document.addEventListener('visibilitychange', open, { once: true });
      return;
    }
    const shown = visits.length + (launches ? 1 : 0);
    const before = recall(root.dataset.runId || window.location.pathname, shown);
    if (before < 0) play(launches ? last : visits.length, { opens: true });
    else if (before < shown) play(Math.max(0, last - 2, Math.min(before, last)), { source: before <= last ? before - 1 : -1 });
  }

  return { open, play, cancel, busy: () => stop !== null };
}
