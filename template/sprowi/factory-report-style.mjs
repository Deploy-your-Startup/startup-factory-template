export const factoryReportStyle = `
:root {
  color-scheme: dark;
  --page: #15181c;
  --panel: #22262b;
  --raised: #292e34;
  --line: #3a404a;
  --text: #f0f3f5;
  --muted: #a7b5c3;
  --accent: #ffad75;
  --green: #92e4ba;
  --blue: #88ceff;
  --red: #ffa096;
  --yellow: #ffd27b;
  --mono: ui-monospace, SFMono-Regular, Consolas, monospace;
  font: 16px/1.5 system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
  background: var(--page);
  color: var(--text);
}
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; }
[hidden] { display: none !important; }
.screen-reader { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
a { color: inherit; }
button { font: inherit; }
button, .text-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 5px 12px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: #19212a;
  color: var(--text);
  font-size: .79rem;
  font-weight: 650;
  text-decoration: none;
  cursor: pointer;
}
button:hover:enabled, .text-link:hover { border-color: var(--muted); background: #263440; }
button:disabled { opacity: .46; cursor: default; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.shell { width: min(1160px, calc(100% - 72px)); margin-inline: auto; }
.mast { display: flex; align-items: center; gap: 12px; min-height: 63px; border-bottom: 1px solid #3c4248; }
.brand { color: var(--text); font-size: .9rem; font-weight: 780; letter-spacing: .01em; }
.brand-mark { width: 23px; height: 23px; position: relative; }
.brand-mark::before, .brand-mark::after { content: ''; position: absolute; inset: 3px 4px; background: var(--accent); transform: skewY(-24deg); }
.brand-mark::before { clip-path: polygon(0 0, 100% 0, 100% 30%, 37% 30%, 37% 100%, 0 100%); }
.brand-mark::after { background: #d77852; clip-path: polygon(55% 49%, 100% 49%, 100% 78%, 55% 78%); }
main { padding-block: 28px 72px; }
h1, h2, h3, h4, p { margin: 0; }
h2 { font-size: 1rem; letter-spacing: -.012em; }
h3 { font-size: 1.28rem; line-height: 1.24; letter-spacing: -.022em; }
h4 { margin-bottom: 6px; font-size: .84rem; }
.status-pill { display: inline-flex; align-items: center; gap: 7px; padding: 4px 9px; border: 1px solid var(--line); border-radius: 4px; background: #19222a; color: var(--muted); font-size: .76rem; font-weight: 690; white-space: nowrap; }
.status-pill[data-state='passed'] { color: var(--green); border-color: #3a6155; }
.status-pill[data-state='running'] { color: var(--blue); border-color: #3a5d75; }
.status-pill:is([data-state='waiting'], [data-state='setup'], [data-state='findings'], [data-state='unavailable']) { color: var(--yellow); border-color: #695b3d; }
.status-pill[data-state='failed'], .status-pill[data-state='interrupted'] { color: var(--red); border-color: #75504e; }
body:has(.run) { background: #141516; }
body:has(.run) .mast { border-color: #292b2e; }
body:has(.run) .brand-mark::before { background: #e6e9ed; }
body:has(.run) .brand-mark::after { background: #9da2a9; }
.run {
  --panel: #202225;
  --raised: #282a2d;
  --line: #36383c;
  --muted: #a4a8ae;
  --accent: #c5d5e9;
  --green: #64dba0;
  --blue: #a9c5e8;
  --red: #f18683;
  --yellow: #f4c572;
}
.hall-nav { min-height: 34px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.hall-nav > div { display: flex; gap: 8px; }
.hall-nav a, .hall-nav button { background: transparent; border-color: transparent; color: var(--muted); min-height: 30px; }
.hall-nav a:hover, .hall-nav button:hover { color: var(--text); border-color: var(--line); }
.hall { background: #131415; border-radius: 8px; }
.scene-heading { position: relative; z-index: 1; text-align: center; padding: 21px 14px 0; }
.scene-heading h1 { margin-top: 9px; color: #f2f4f6; font-size: clamp(2.35rem, 5.2vw, 4.65rem); font-weight: 740; letter-spacing: -.045em; line-height: .98; overflow-wrap: anywhere; }
.scene-meta { color: #a1a5ac; font: .67rem/1.5 var(--mono); letter-spacing: .14em; text-transform: uppercase; }
.scene-state { margin: 8px auto 0; color: var(--blue); font-size: clamp(1.7rem, 4.1vw, 3.45rem); font-weight: 710; line-height: 1.07; letter-spacing: -.04em; }
.scene-state[data-state='passed'] { color: var(--green); }
.scene-state:is([data-state='waiting'], [data-state='setup'], [data-state='findings']) { color: var(--yellow); }
.scene-state[data-state='running'] { color: var(--blue); }
.scene-state:is([data-state='failed'], [data-state='interrupted']) { color: var(--red); }
.scene-output { margin: 8px auto 0; color: var(--muted); font-size: .79rem; max-width: 62ch; }
.scene-output:empty { display: none; }
.hall-viewport { max-width: 1100px; margin: 0 auto; overflow: hidden; }

.hall-canvas { position: relative; isolation: isolate; aspect-ratio: var(--scene-ratio); container-type: inline-size; overflow: hidden; }
.hall-camera {
  position: absolute; inset: 0; transform-origin: 0 0;
  transform: translate(var(--camera-x, 0),var(--camera-y, 0)) scale(var(--camera-scale, 1));
  transition: transform 620ms cubic-bezier(.22,.74,.24,1);
}
/* The hall takes the shape of the Gobbo factory hall in the Factory's matte industrial palette.
   Lit blocks have work behind them, green runs, sand calls a person, red stopped. */
.hall-viewport { --g: var(--green); --y: var(--yellow); --r: var(--red); --b: #aeb8b3; border-radius: 12px; background: #131415; }
.scene-heading + .hall-viewport { margin-top: 26px; }
.hall-viewport .hall-canvas { width: min(100%, calc(min(560px, 70vh) * var(--scene-aspect, 1.6))); margin-inline: auto; overflow: visible; }
.hall-svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.hall-svg a { cursor: pointer; outline: none; }
.hall-svg .star { fill: #b3b6bc; opacity: .3; }
.hall-svg .slab-t { fill: #212326; } .hall-svg .slab-s { fill: #18191c; } .hall-svg .slab-r { fill: #141517; }
.hall-svg .wall-f { fill: #282a2d; } .hall-svg .wall-t { fill: #34373a; } .hall-svg .wall-r { fill: #1f2023; }
.hall-svg .win { fill: #303236; stroke: #33363a; } .hall-svg.live .win { fill: #45484d; }
.hall-svg .chim-f { fill: #303236; } .hall-svg .chim-r { fill: #252629; } .hall-svg .chim-t { fill: #3c3e42; }
.hall-svg .steam circle { fill: #b3b6bc; opacity: 0; animation: hall-steam 3.6s ease-out infinite; }
.hall-svg .steam circle:nth-child(2) { animation-delay: 1.2s; } .hall-svg .steam circle:nth-child(3) { animation-delay: 2.4s; }
.hall-svg .belt-t { fill: #141517; } .hall-svg .belt-s { fill: #0e0f10; }
.hall-svg .belt-base, .hall-svg .belt-run { stroke: #34373c; stroke-width: 2; stroke-dasharray: 4 14; fill: none; }
.hall-svg .belt-run[data-taken='true'] { stroke: #696e76; }
.hall-camera[data-motion='moving'] .belt-run[data-taken='true'] { animation: hall-flow .6s linear infinite; }
.hall-svg .path { fill: none; stroke: #474a50; stroke-width: 1.4; stroke-dasharray: 3 6; stroke-linecap: round; }
.hall-svg .path[data-taken='true'] { stroke: #a4a9b0; stroke-dasharray: 6 5; }
.hall-svg .cell-t { fill: #414449; } .hall-svg .cell-l { fill: #33363a; } .hall-svg .cell-r { fill: #2b2e32; }
.hall-svg .paint { fill: none; stroke: #7d8187; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.hall-svg .glow { fill: var(--b); opacity: 0; }
.hall-svg .floor-txt { font: 650 11px var(--mono); letter-spacing: .12em; fill: #a4a8ae; }
.hall-svg .branch .floor-txt { font-size: 9.5px; }
.hall-svg .pole { stroke: #4a4e53; stroke-width: 1.5; fill: none; }
.hall-svg .lamp { fill: #52565b; }
.hall-svg .mark { fill: #7d8187; }
.hall-station:not([data-state='pending']) .cell-t { fill: #b7bdc5; }
.hall-station:not([data-state='pending']) .cell-l { fill: #949aa2; }
.hall-station:not([data-state='pending']) .cell-r { fill: #727780; }
.hall-station:is([data-state='running'], [data-state='retry']) .cell-t { fill: #e3e5e9; }
.hall-station:is([data-state='running'], [data-state='retry']) .cell-l { fill: #b7bdc5; }
.hall-station:is([data-state='running'], [data-state='retry']) .cell-r { fill: #949aa2; }
.hall-station:is([data-state='waiting'], [data-state='findings'], [data-state='unavailable'], [data-state='setup']) .cell-t { fill: #d7c7aa; }
.hall-station:is([data-state='waiting'], [data-state='findings'], [data-state='unavailable'], [data-state='setup']) .cell-l { fill: #b3a58b; }
.hall-station:is([data-state='waiting'], [data-state='findings'], [data-state='unavailable'], [data-state='setup']) .cell-r { fill: #8f846f; }
.hall-station:not([data-state='pending']) .paint { stroke: #3b3e43; }
.hall-station:is([data-state='passed'], [data-state='skipped']) .floor-txt { fill: #a4a8ae; }
.hall-station:not([data-state='pending']):not([data-state='passed']):not([data-state='skipped']) .floor-txt,
.hall-station:is([data-state='running'], [data-state='retry']) .mark,
.hall-station[data-selected='true'] .floor-txt { fill: #edf0f3; }
.hall-station:is([data-state='passed'], [data-state='skipped']) .lamp { fill: #aeb8b3; }
.hall-station:is([data-state='running'], [data-state='retry']) .lamp { fill: var(--g); animation: hall-blink 1.6s ease-in-out infinite; }
.hall-station:is([data-state='waiting'], [data-state='findings'], [data-state='unavailable'], [data-state='setup']) .lamp { fill: var(--y); animation: hall-blink .8s steps(2) infinite; }
.hall-station:is([data-state='failed'], [data-state='interrupted']) .lamp { fill: var(--r); }
.hall-station:is([data-state='running'], [data-state='retry']) .glow { opacity: .24; }
.hall-station:is([data-state='waiting'], [data-state='findings'], [data-state='unavailable'], [data-state='setup']) .glow { fill: var(--y); opacity: .3; animation: hall-breathe 1.4s ease-in-out infinite; }
.hall-station:is(:hover, :focus-visible) .floor-txt { fill: #edf0f3; }
.hall-station:is(:hover, :focus-visible) .cell-t { fill: #4b4f55; }
.hall-station:not([data-state='pending']):is(:hover, :focus-visible) .cell-t { fill: #e3e5e9; }
.hall-svg .plate { fill: #aeb8b30f; stroke: var(--b); stroke-width: 1.2; stroke-linejoin: round; opacity: 0; transition: opacity .2s; }
.hall-station:is(:hover, :focus-visible, [data-selected='true']) .plate { opacity: 1; }
.hall-svg .swing { animation: hall-sway 6s ease-in-out infinite; }
.hall-svg .sign rect { fill: #eceef0; stroke: #b1b5b9; filter: drop-shadow(2px 3px 0 #919499); }
.hall-svg .sign .big { font: 800 15px var(--mono); letter-spacing: .16em; fill: #202124; }
.hall-svg .sign .small { font: 500 8.5px var(--mono); letter-spacing: .1em; fill: #5b6068; }
.hall-svg .chain { stroke: #65676b; stroke-width: 1; }
.pallet { position: absolute; z-index: 4; left: var(--x); top: var(--y); width: var(--w); aspect-ratio: 92 / 168; transform: translate(-50%, -89.3%); pointer-events: none; transition: left 620ms cubic-bezier(.22,.74,.24,1), top 620ms cubic-bezier(.22,.74,.24,1); }
.pallet-svg { display: block; width: 100%; height: 100%; overflow: visible; }
.pallet .sled-t { fill: #a3aab3; } .pallet .sled-s { fill: #696f78; }
.pallet .holo { fill: #7c98b955; stroke: #c0d7ef; stroke-width: 1.1; stroke-dasharray: 2.5 2; }
.pallet .white { fill: #f5f0e9; } .pallet .red { fill: #d94843; } .pallet .darkp { fill: #2a2d31; } .pallet .glass { fill: #2a3c55; stroke: #9faab7; stroke-width: 1.4; }
.pallet .flame { fill: #ffa871; transform-box: fill-box; transform-origin: 50% 0; animation: hall-flicker .09s steps(2) infinite; }
.pallet .trail { stroke: #dfe4ea; stroke-width: 10; stroke-linecap: round; stroke-dasharray: 2 16; opacity: 0; }
.pallet .rocket { transition: transform 360ms ease, filter 240ms ease; }
.pallet:not([data-flight='true']) :is(.flame, .trail) { display: none; }
.pallet[data-workpiece='plan'] :is(.hull, .fins) { display: none; }
.pallet[data-workpiece='assembly'] .fins { display: none; }
.pallet[data-workpiece='assembly'] .holo, .pallet[data-workpiece='ready'] .holo, .pallet[data-workpiece='halt'] .holo { opacity: .25; }
.pallet[data-workpiece='concept'] :is(.white, .red) { fill: #9fbddb; } .pallet[data-workpiece='concept'] :is(.hull, .fins) { opacity: .78; }
.pallet[data-workpiece='halt'] .rocket { filter: grayscale(1) brightness(.7); transform: rotate(9deg); transform-box: fill-box; transform-origin: 50% 100%; }
.pallet[data-flight='true'] .rocket { transform: translateY(-210px); animation: hall-lift 2.8s cubic-bezier(.55,0,.8,.4) both; }
.pallet[data-flight='true'] .trail { opacity: .35; animation: hall-trail 2.8s cubic-bezier(.55,0,.8,.4) both; }
@keyframes hall-steam { 0% { transform: translate(0,0) scale(.4); opacity: 0; } 12% { opacity: .4; } 100% { transform: translate(18px,-64px) scale(2.5); opacity: 0; } }
@keyframes hall-flow { to { stroke-dashoffset: -18; } }
@keyframes hall-blink { 50% { opacity: .35; } }
@keyframes hall-breathe { 50% { opacity: .12; } }
@keyframes hall-sway { 0%,100% { transform: rotate(-1.4deg); } 50% { transform: rotate(1.4deg); } }
@keyframes hall-flicker { 50% { transform: scaleY(.65); } }
@keyframes hall-lift { 0%,18% { transform: translateY(0); } 100% { transform: translateY(-210px); } }
@keyframes hall-trail { 0%,18% { opacity: 0; } 100% { opacity: .35; } }
.empty { padding: 10px 16px; color: var(--muted); font-size: .81rem; }
.inspector, .history { margin-top: 23px; }
.timeline { padding: 11px 22px 18px; border-top: 1px solid #2b2d30; }
.timeline h2 { color: var(--muted); font: .68rem/1.2 var(--mono); text-transform: uppercase; letter-spacing: .13em; }
.section-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.replay { display: flex; justify-content: center; align-items: center; gap: 9px; padding: 0 8px 18px; }
.playback { display: flex; align-items: center; gap: 4px; }
.replay button { min-height: 30px; padding-inline: 8px; background: none; white-space: nowrap; }
.replay button[data-action='play'] { padding-inline: 15px; border-color: #dfe1e4; border-radius: 50px; background: #eff0f2; color: #202124; font: 750 .71rem/1 var(--mono); letter-spacing: .04em; }
.replay button[data-action='play']:hover { background: #dce5ef; }
.replay button[data-action='play']::before { content: '▶'; margin-right: 7px; font-size: .64rem; }
.replay button[data-action='play'][aria-pressed='true']::before { content: 'Ⅱ'; }
.timeline ol { display: flex; flex-wrap: wrap; gap: 7px; list-style: none; margin: 8px 0 0; padding: 0; }
.timeline li { display: flex; align-items: center; }
.timeline li + li::before { content: ''; width: 11px; height: 5px; margin-right: 7px; clip-path: polygon(0 36%,65% 36%,65% 0,100% 50%,65% 100%,65% 66%,0 66%); background: #6d7886; }
.timeline a { display: grid; grid-template-columns: auto 1fr; gap: 1px 8px; align-items: baseline; padding: 4px 8px; border: 1px solid #34363a; border-radius: 6px; background: #1c1e20; text-decoration: none; }
.timeline a[aria-current='step'], .timeline a:hover { border-color: #78808a; background: #282b30; }
.visit-dot { display: inline-block; width: 7px; height: 7px; flex: 0 0 7px; border-radius: 50%; background: #8998a5; }
.visit-dot[data-state='passed'] { background: var(--green); }
.visit-dot[data-state='failed'], .visit-dot[data-state='interrupted'] { background: var(--red); }
.visit-dot[data-state='running'] { background: var(--blue); }
.visit-dot:is([data-state='waiting'], [data-state='setup'], [data-state='findings'], [data-state='unavailable'], [data-state='retry']) { background: var(--yellow); }
.visit-name { font-size: .78rem; font-weight: 650; }
.visit-meta { grid-column: 2; color: var(--muted); font: .66rem/1.5 var(--mono); }
.visit-output { grid-column: 2; max-width: 28ch; overflow: hidden; color: #c0c9d4; font-size: .7rem; text-overflow: ellipsis; white-space: nowrap; }
.visit-output:empty { display: none; }
.inspector > h2, .history > h2 { margin-bottom: 8px; }
.inspector-card { display: none; padding: 16px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); }
.inspector-card[data-default], .inspector-card:target { display: block; }
.inspector:has(.inspector-card:target) .inspector-card[data-default]:not(:target) { display: none; }
.inspector .inspector-card[data-shown='true'] { display: block !important; }
.inspector .inspector-card[data-shown='false'] { display: none !important; }
.inspector-card:target { scroll-margin-block: 12px; }
.inspector-meta { margin-top: 5px; color: var(--muted); font: .71rem/1.6 var(--mono); overflow-wrap: anywhere; }
.io { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(224px,100%),1fr)); gap: 5px; margin: 13px 0 0; }
.io div { padding: 8px 10px; border-left: 2px solid #626970; background: #26282b; border-radius: 3px; }
.io dt { color: var(--muted); font: .7rem/1.5 var(--mono); text-transform: uppercase; }
.io dd { margin: 1px 0 0; font-size: .82rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.io small { display: block; color: var(--muted); }
.visit-detail { margin-top: 12px; font-size: .85rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.checks, .artifacts { margin-top: 12px; }
.checks ul, .artifacts ul { list-style: none; margin: 0; padding: 0; }
.checks li { display: flex; align-items: center; flex-wrap: wrap; gap: 3px 8px; padding-block: 5px; border-top: 1px solid #32414e; font-size: .78rem; }
.checks li > span:last-of-type { color: var(--muted); }
.checks li p { width: 100%; padding-left: 15px; white-space: pre-wrap; overflow-wrap: anywhere; }
.artifacts a { display: inline-block; padding-block: 4px; color: #bfd1e8; font-size: .83rem; overflow-wrap: anywhere; }
.history ul { margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); }
.history li + li { border-top: 1px solid var(--line); }
.history a { display: grid; grid-template-columns: minmax(0, 1fr) 100px 150px 105px; align-items: center; gap: 12px; padding: 9px 12px; color: var(--muted); text-decoration: none; font-size: .78rem; }
.history a:hover { background: var(--raised); }
.history a .status-pill { justify-self: end; }
.history-name { color: var(--text); font-weight: 680; overflow-wrap: anywhere; }
.portfolio h1 { font-size: clamp(2.2rem,4vw,3.8rem); line-height: 1.05; letter-spacing: -.05em; }
.portfolio h2 { margin-top: 21px; color: #b7c8dd; font-size: 1.2rem; }
.portfolio ul { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,300px),1fr)); gap: 12px; margin: 11px 0 0; padding: 0; list-style: none; }
.workshop { position: relative; display: flex; flex-direction: column; min-height: 250px; height: 100%; gap: 8px; overflow: hidden; border: 1px solid #383e48; border-radius: 8px; background: radial-gradient(ellipse at 42% 34%,#282d34,#15171b 74%); text-decoration: none; }
.workshop:hover { border-color: #b78e6a; }
.workshop .status-pill { position: absolute; top: 10px; right: 10px; }
.workshop-model { position: relative; display: block; width: min(100%,240px); height: 116px; margin: 13px auto 0; }
.workshop-model > span:not(.visit-dot) { position: absolute; inset: 0; }
.workshop-floor { clip-path: polygon(8% 61%,46% 31%,91% 57%,56% 94%,8% 68%); background: linear-gradient(155deg,#414854 65%,#252a33 66%); }
.workshop-wall { clip-path: polygon(25% 35%,59% 59%,81% 37%,81% 63%,59% 85%,25% 60%); background: linear-gradient(90deg,#bcc5cf 58%,#7d8999 59%); }
.workshop-roof { clip-path: polygon(25% 35%,42% 14%,66% 13%,81% 37%,59% 59%); background: linear-gradient(116deg,#f0e5d6 45%,#c6b7a5 46%); }
.workshop-gate { clip-path: polygon(37% 49%,49% 58%,49% 76%,37% 68%); background: #394451; }
.workshop-model .visit-dot { position: absolute; top: 48%; left: 47%; box-shadow: 0 0 7px 1px #98a9ba66; }
.workshop-info { padding: 0 15px 15px; }
.workshop-type { color: var(--muted); font: .67rem/1.65 var(--mono); text-transform: uppercase; letter-spacing: .09em; }
.workshop-info p { margin-top: 5px; color: var(--muted); font-size: .79rem; }
.workshop-link { display: inline-flex; gap: 5px; margin-top: 9px; color: var(--accent); font-size: .78rem; font-weight: 680; }
.workshop:hover .workshop-link { text-decoration: underline; text-underline-offset: 3px; }
@media (max-width: 740px) {
  .shell { width: calc(100% - 30px); }
  .mast { min-height: 54px; }
  main { padding-top: 23px; }
  .scene-heading { padding-top: 20px; }
  .hall { margin-inline: -7px; }
  .replay { gap: 4px; }
  .replay button { padding-inline: 5px; font-size: .66rem; }
  .replay button[data-action='play'] { padding-inline: 9px; }
  .timeline { padding-inline: 12px; }
  .history a { grid-template-columns: minmax(0, 1fr) auto; gap: 3px 10px; }
  .history a time { grid-row: 2; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
`;
