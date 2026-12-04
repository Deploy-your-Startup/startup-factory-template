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
.hall-nav { min-height: 34px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.hall-nav > div { display: flex; gap: 8px; }
.hall-nav a, .hall-nav button { background: transparent; border-color: transparent; color: var(--muted); min-height: 30px; }
.hall-nav a:hover, .hall-nav button:hover { color: var(--text); border-color: var(--line); }
.hall { background: radial-gradient(ellipse at 50% 49%, #1b2028, #121417 74%); border-radius: 12px; }
.scene-heading { position: relative; z-index: 1; text-align: center; padding: 21px 14px 0; }
.scene-heading h1 { margin-top: 9px; color: #f2f4f6; font-size: clamp(2.35rem, 5.2vw, 4.65rem); font-weight: 780; letter-spacing: -.062em; line-height: .98; overflow-wrap: anywhere; }
.scene-meta { color: #9daaba; font: .67rem/1.5 var(--mono); letter-spacing: .14em; text-transform: uppercase; }
.scene-state { margin: 8px auto 0; color: #a7c7ed; font-size: clamp(1.7rem, 4.1vw, 3.45rem); font-weight: 740; line-height: 1.07; letter-spacing: -.046em; }
.scene-state[data-state='passed'] { color: var(--green); }
.scene-state:is([data-state='waiting'], [data-state='setup'], [data-state='findings']) { color: var(--yellow); }
.scene-state[data-state='running'] { color: var(--blue); }
.scene-state:is([data-state='failed'], [data-state='interrupted']) { color: var(--red); }
.scene-output { margin: 8px auto 0; color: #aab4c2; font-size: .79rem; max-width: 62ch; }
.scene-output:empty { display: none; }
.hall-viewport { max-width: 1100px; margin: 0 auto; overflow: hidden; }
.hall-canvas { position: relative; isolation: isolate; aspect-ratio: var(--scene-ratio); container-type: inline-size; overflow: hidden; }
.hall-camera {
  position: absolute; inset: 0; transform-origin: 0 0;
  transform: translate(var(--camera-x, 0),var(--camera-y, 0)) scale(var(--camera-scale, 1));
  transition: transform 620ms cubic-bezier(.22,.74,.24,1);
}
.floorplan { position: absolute; inset: 0; pointer-events: none; }
.floorboard, .floor-shadow, .floor-edge, .wall, .wall-cap { position: absolute; inset: 0; }
.floor-shadow { background: #07090c; opacity: .7; filter: drop-shadow(0 10px 24px #040508); }
.floor-edge { background: linear-gradient(128deg,#1d2027,#15181f 62%,#242c37 80%,#171c24); }
.floorboard { background: radial-gradient(ellipse at 55% 61%,#343941,#282c33 49%,#1e222a 78%); }
.floorboard::after { content: ''; position: absolute; inset: 0; opacity: .15; background: repeating-linear-gradient(30deg,transparent 0 50px,#717783 51px 52px,transparent 53px 77px); }
.wall { background: linear-gradient(140deg,#343a43,#282d35 64%,#20242c); }
.wall-cap { background: linear-gradient(90deg,#6a7480,#3b4654 74%,#272c34); }
.plant-window { position: absolute; left: var(--x); top: var(--y); width: 3.4%; height: 4.2%; transform: skewY(30deg); border: 1px solid #536173; background: linear-gradient(120deg,#455466,#262e3b 54%,#354353); box-shadow: inset 0 1px 5px #0f141f; }
.plant-window::before { content: ''; position: absolute; left: 47%; width: 1px; height: 100%; background: #181e28; }
.plant-window:nth-child(3n) { background: linear-gradient(135deg,#795e48,#38333c); }
.plant-stack { position: absolute; left: var(--x); top: var(--y); width: 3%; height: 12%; background: linear-gradient(90deg,#4c5562 48%,#26303b 49%); clip-path: polygon(50% 0,100% 11%,100% 91%,51% 100%,0 89%,0 11%); }
.plant-stack::before { content: ''; position: absolute; inset: 0; clip-path: polygon(50% 0,100% 11%,54% 22%,0 11%); background: #656f7a; }
.plant-vent { position: absolute; left: var(--x); top: var(--y); width: 4.1%; height: 6%; transform: translate(-12%,-79%); }
.plant-vent::before, .plant-vent::after { content: ''; position: absolute; inset: 1px; border-radius: 50%; background: radial-gradient(ellipse,#a6bbc8,#8faac055 50%,transparent 71%); opacity: 0; animation: vent 4.6s ease-out infinite; }
.plant-vent::after { animation-delay: 2.2s; }
@keyframes vent {
  0%, 96%, 100% { opacity: 0; transform: translate(0,35%) scale(.36); }
  26% { opacity: .45; }
  75% { opacity: .08; transform: translate(36%,-108%) scale(1.65); }
}
.plant-sign { position: absolute; left: var(--x); top: var(--y); padding: 1cqw 1.4cqw; transform: translate(-38%, -22%) rotate(-7deg); border: 1px solid #f8c08f; border-radius: 2px; color: #32211a; background: linear-gradient(135deg,#ffd8ab,#dcb184); box-shadow: 2px 3px 0 #755541, 0 0 20px #ec964f22; font: 800 clamp(.37rem,1.25cqw,.87rem)/1.15 var(--mono); letter-spacing: .17em; }
.plant-sign::before { content: ''; position: absolute; width: 45%; height: 60%; left: 28%; bottom: 100%; border: solid #8e765d; border-width: 1px 0 0 1px; transform: skewX(-42deg); transform-origin: bottom left; }
.tracks { position: absolute; inset: 0; pointer-events: none; }
.track { position: absolute; left: var(--x); top: var(--y); width: var(--length); height: clamp(5px,1.35cqw,16px); transform-origin: 0 50%; transform: translateY(-50%) rotate(var(--angle)); border-block: 3px solid #121820; background: repeating-linear-gradient(90deg,#252c34 0 10px,#455663 11px 12px); box-shadow: 0 3px 0 #111418; }
.track[data-taken='true'] { background: repeating-linear-gradient(90deg,#1c2630 0 10px,#8497a4 11px 12px); border-block-color: #11181e; }
.hall-camera[data-motion='moving'] .track:not(.track-branch)[data-taken='true'] { animation: conveyor .7s linear infinite; }
@keyframes conveyor { to { background-position: 12px 0; } }
.track-branch { height: 2px; border: 0; background: repeating-linear-gradient(90deg,#687381 0 5px,transparent 5px 10px); box-shadow: none; }
.track-branch[data-taken='true'] { background: repeating-linear-gradient(90deg,#e5af7e 0 5px,transparent 5px 10px); }
.station { --signal: #788493; position: absolute; left: var(--x); top: var(--y); z-index: 1; width: clamp(39px,10.6cqw,122px); height: clamp(34px,7cqw,81px); transform: translate(-39%, -104%); text-decoration: none; }
.hall-canvas[data-density='compact'] .station { width: clamp(31px,7.8cqw,95px); }
.station[data-selected='true'] { z-index: 3; }
.station[data-state='running'] { --signal: #6ed8fc; }
.station[data-state='passed'] { --signal: #8ae6bb; }
.station:is([data-state='waiting'], [data-state='findings'], [data-state='unavailable']) { --signal: #ffc96a; }
.station:is([data-state='failed'], [data-state='interrupted']) { --signal: #fd8f83; }
.station-shadow { position: absolute; inset: 52% 12% 0; background: #0e1016; filter: blur(7px); opacity: .78; }
.station[data-selected='true']::before { content: ''; position: absolute; inset: 15% -38% -73%; background: radial-gradient(ellipse,var(--signal),transparent 66%); mix-blend-mode: screen; opacity: .18; pointer-events: none; transform: scaleY(.66) skewX(-26deg); }
.machine { position: absolute; inset: 0; filter: drop-shadow(0 7px 4px #0c111c8c); transition: transform 220ms ease; }
.station:hover .machine, .station:focus-visible .machine { transform: translateY(-4px); }
.machine > span { position: absolute; }
.machine-top, .machine-front, .machine-side { inset: 5% 2% 5%; }
.machine-top { clip-path: polygon(0 30%,36% 0,100% 47%,64% 77%); background: linear-gradient(145deg,#e0e5eb,#aab8ca); }
.machine-front { clip-path: polygon(0 30%,64% 77%,64% 100%,0 52%); background: linear-gradient(130deg,#aeb9c8,#8493a7 70%,#748295); }
.machine-side { clip-path: polygon(64% 77%,100% 47%,100% 69%,64% 100%); background: linear-gradient(130deg,#7f90a6,#506078); }
.station[data-state='pending'] .machine { filter: brightness(.56) drop-shadow(0 5px 4px #0c111c8c); }
.station[data-selected='true'] .machine-top { background: linear-gradient(145deg,#f6f7fb,#b5c2d3); }
.station[data-selected='true']:is([data-state='waiting'],[data-state='findings']) .machine-top { background: linear-gradient(145deg,#ffe6bc,#aa886c); }
.machine-glyph { top: 28%; left: 40%; width: 19%; height: 24%; transform: rotate(30deg) skewX(-24deg); color: #3a4b60; }
.glyph-work { background: currentColor; clip-path: polygon(11% 22%,44% 22%,44% 0,63% 0,63% 22%,100% 22%,100% 45%,63% 45%,63% 65%,89% 65%,89% 100%,11% 100%); }
.glyph-intake { border: 1.6px solid currentColor; border-radius: 2px; }
.glyph-intake::after { content: ''; position: absolute; inset: 20% 14%; border-block: 1px solid currentColor; }
.glyph-approval { width: 16%; height: 17%; border: solid currentColor; border-width: 0 0 2px 3px; transform: rotate(-18deg) skewY(27deg); }
.glyph-handoff { background: currentColor; clip-path: polygon(0 30%,48% 30%,48% 0,100% 50%,48% 100%,48% 70%,0 70%); }
.glyph-stop { width: 14%; height: 20%; border-radius: 50%; border: 2px solid currentColor; }
.glyph-stop::after { content: ''; position: absolute; inset: 40% 13%; border-top: 1px solid currentColor; }
.station[data-role='work'] .machine-frame { width: 41%; height: 53%; top: -19%; left: 25%; border: clamp(1px,.42cqw,4px) solid #566477; border-bottom: 0; transform: skewY(30deg); box-shadow: 2px -1px 0 #a6b0bd; }
.station[data-role='work'] .machine-frame::after { content: ''; position: absolute; inset: -2px 2px auto; height: 2px; background: var(--signal); box-shadow: 0 1px 6px var(--signal); }
.stack-light { top: 22%; right: 9%; width: 4%; height: 30%; border-radius: 2px; background: #4a596c; }
.stack-light::before { content: ''; position: absolute; inset: -6% -42% auto; height: 31%; border-radius: 50%; background: var(--signal); box-shadow: 0 0 7px var(--signal); }
.station[data-selected='true'] .stack-light::before { box-shadow: 0 0 13px 2px var(--signal); }
.station-tag { position: absolute; left: 54%; top: 129%; width: max-content; max-width: clamp(40px,11cqw,126px); color: #aab8c9; font: 680 clamp(.39rem,.84cqw,.62rem)/1.22 var(--mono); letter-spacing: .035em; text-align: center; text-transform: uppercase; transform: translate(-50%,0) rotate(29deg); text-shadow: 0 1px 2px #15181b; }
.station:is([data-selected='true'],:hover,:focus-visible) .station-tag { color: #fff3e1; }
.pallet { position: absolute; z-index: 4; left: var(--x); top: var(--y); width: clamp(32px,6.8cqw,79px); aspect-ratio: .69; transform: translate(-54%,-93%); pointer-events: none; transition: left 620ms cubic-bezier(.22,.74,.24,1), top 620ms cubic-bezier(.22,.74,.24,1); }
.carriage { position: absolute; inset: 77% 2% 0; background: linear-gradient(156deg,#9facbc 57%,#536c84 58%); clip-path: polygon(0 28%,35% 0,100% 54%,73% 93%,70% 100%,0 54%); }
.blueprint { position: absolute; inset: 74% 8% 8%; transform: skewY(27deg) rotate(-17deg); border: 1px solid #cff2ff; background: repeating-linear-gradient(90deg,#6092ad 0 5px,#9fc8dd 6px 7px); box-shadow: 0 1px 9px #8cd5ff66; }
.blueprint::after { content: ''; position: absolute; inset: 20% 16%; border-block: 1px solid #e1f4ff; }
.rocket { position: absolute; inset: 0 0 12%; filter: drop-shadow(0 6px 5px #070d18ab); transition: opacity 240ms ease, transform 360ms ease; }
.rocket-body, .rocket-window, .rocket-tail, .rocket-fin { position: absolute; }
.rocket-body { inset: 0 16% 12%; clip-path: polygon(50% 0,71% 12%,91% 31%,85% 91%,73% 100%,27% 100%,15% 91%,9% 31%,29% 12%); background: linear-gradient(165deg,#fb8274 5%,#d94843 31%,#f5f0e9 32% 76%,#e46656 77% 84%,#d9dce1 85%); }
.rocket-window { inset: 28% 37% auto; aspect-ratio: 1; border: 2px solid #9faab7; border-radius: 50%; background: radial-gradient(circle at 34% 30%, #7795b1, #2a3c55 62%); }
.rocket-fin { inset: 35% 0 13%; clip-path: polygon(0 100%,7% 66%,32% 0,34% 72%,66% 72%,68% 0,93% 63%,100% 100%,69% 86%,32% 87%); background: linear-gradient(95deg,#da4e48,#fa9070 45%,#ca4945); }
.rocket-tail { visibility: hidden; inset: auto 29% -11%; height: 26%; clip-path: polygon(8% 0,92% 0,86% 34%,48% 100%,14% 34%); background: linear-gradient(#fff7ac,#ffa871 64%,#f4734211); }
.pallet[data-workpiece='plan'] .rocket { opacity: 0; transform: translateY(12%); }
.pallet:not([data-workpiece='plan']) .blueprint { opacity: 0; }
.pallet[data-workpiece='assembly'] .rocket { transform: translateY(11%) scale(.82); }
.pallet[data-workpiece='assembly'] .rocket-body { background: repeating-linear-gradient(145deg,#a7bcca 0 8px,#698291 9px 10px); }
.pallet[data-workpiece='assembly'] .rocket-fin { opacity: .2; }
.pallet[data-workpiece='concept'] .rocket { opacity: .83; filter: drop-shadow(0 0 8px #69c8ff90); }
.pallet[data-workpiece='concept'] .rocket-body { background: repeating-linear-gradient(0deg,#447b9d 0 4%,#7bc0eb 5% 9%); }
.pallet[data-workpiece='concept'] .rocket-fin { background: #659ec5; }
.pallet[data-workpiece='halt'] .rocket { transform: translateY(12%) rotate(23deg); filter: grayscale(.7); }
.pallet[data-flight='true'] .rocket-tail { visibility: visible; }
.pallet[data-flight='true'] .rocket { transform: translate(-5%, -28%) rotate(5deg); animation: lift 1.3s ease-out both; }
@keyframes lift { from { transform: translateY(0); } to { transform: translate(-5%,-28%) rotate(5deg); } }
.empty { padding: 10px 16px; color: var(--muted); font-size: .81rem; }
.inspector, .history { margin-top: 23px; }
.timeline { padding: 11px 22px 18px; border-top: 1px solid #31343c; }
.timeline h2 { color: #aab7ca; font: .68rem/1.2 var(--mono); text-transform: uppercase; letter-spacing: .13em; }
.section-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.replay { display: flex; justify-content: center; align-items: center; gap: 9px; padding: 0 8px 18px; }
.playback { display: flex; align-items: center; gap: 4px; }
.replay button { min-height: 30px; padding-inline: 8px; background: none; white-space: nowrap; }
.replay button[data-action='play'] { padding-inline: 15px; border-color: #e7d6c1; border-radius: 50px; background: #f3e8d9; color: #28262b; font: 750 .71rem/1 var(--mono); letter-spacing: .04em; }
.replay button[data-action='play']:hover { background: #ffd8b0; }
.replay button[data-action='play']::before { content: '▶'; margin-right: 7px; font-size: .64rem; }
.replay button[data-action='play'][aria-pressed='true']::before { content: 'Ⅱ'; }
.timeline ol { display: flex; flex-wrap: wrap; gap: 7px; list-style: none; margin: 8px 0 0; padding: 0; }
.timeline li { display: flex; align-items: center; }
.timeline li + li::before { content: ''; width: 11px; height: 5px; margin-right: 7px; clip-path: polygon(0 36%,65% 36%,65% 0,100% 50%,65% 100%,65% 66%,0 66%); background: #6d7886; }
.timeline a { display: grid; grid-template-columns: auto 1fr; gap: 1px 8px; align-items: baseline; padding: 4px 8px; border: 1px solid #383d46; border-radius: 6px; background: #1c2026; text-decoration: none; }
.timeline a[aria-current='step'], .timeline a:hover { border-color: #c28f69; background: #29262a; }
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
.io div { padding: 8px 10px; border-left: 2px solid #566e7f; background: #1b2630; border-radius: 3px; }
.io dt { color: var(--muted); font: .7rem/1.5 var(--mono); text-transform: uppercase; }
.io dd { margin: 1px 0 0; font-size: .82rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.io small { display: block; color: var(--muted); }
.visit-detail { margin-top: 12px; font-size: .85rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.checks, .artifacts { margin-top: 12px; }
.checks ul, .artifacts ul { list-style: none; margin: 0; padding: 0; }
.checks li { display: flex; align-items: center; flex-wrap: wrap; gap: 3px 8px; padding-block: 5px; border-top: 1px solid #32414e; font-size: .78rem; }
.checks li > span:last-of-type { color: var(--muted); }
.checks li p { width: 100%; padding-left: 15px; white-space: pre-wrap; overflow-wrap: anywhere; }
.artifacts a { display: inline-block; padding-block: 4px; color: #b9ddf9; font-size: .83rem; overflow-wrap: anywhere; }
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
