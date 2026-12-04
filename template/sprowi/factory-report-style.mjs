export const factoryReportStyle = `
:root {
  color-scheme: dark;
  --page: #1b1e22;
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
.summary { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 35px; }
.summary-meta { color: var(--muted); font: .75rem/1.5 var(--mono); overflow-wrap: anywhere; }
.run-id { color: #b6c3cf; }
.summary h1 { margin-block: 5px 1px; font-size: clamp(2rem, 3.4vw, 3.35rem); line-height: 1.05; font-weight: 740; letter-spacing: -.045em; overflow-wrap: anywhere; }
.summary p { margin-top: 8px; font-size: .85rem; color: var(--muted); }
.summary-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex-shrink: 0; }
.status-pill { display: inline-flex; align-items: center; gap: 7px; padding: 4px 9px; border: 1px solid var(--line); border-radius: 4px; background: #19222a; color: var(--muted); font-size: .76rem; font-weight: 690; white-space: nowrap; }
.status-pill[data-state='passed'] { color: var(--green); border-color: #3a6155; }
.status-pill[data-state='running'] { color: var(--blue); border-color: #3a5d75; }
.status-pill:is([data-state='waiting'], [data-state='setup'], [data-state='findings'], [data-state='unavailable']) { color: var(--yellow); border-color: #695b3d; }
.status-pill[data-state='failed'], .status-pill[data-state='interrupted'] { color: var(--red); border-color: #75504e; }
.hall-panel { overflow: hidden; border-radius: 8px; background: #111317; box-shadow: 0 1px 0 #ffffff17; }
.hall-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 9px; }
.hall-toolbar h2 { font-size: 1.45rem; color: #b7c8dd; }
.hall-toolbar button { min-height: 30px; background: none; }
.scene-heading { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px; min-height: 98px; padding: 18px 22px 0; background: linear-gradient(160deg,#17191d,#111317); }
.scene-copy { flex: 1 1 235px; min-width: 0; }
.scene-meta { color: var(--muted); font: .66rem/1.5 var(--mono); letter-spacing: .12em; text-transform: uppercase; }
.scene-state { font-size: clamp(1.65rem, 3.2vw, 2.85rem); font-weight: 760; line-height: 1.07; letter-spacing: -.05em; }
.scene-state[data-state='passed'] { color: var(--green); }
.scene-state[data-state='waiting'], .scene-state[data-state='setup'] { color: var(--yellow); }
.scene-state[data-state='running'] { color: var(--blue); }
.scene-state[data-state='failed'], .scene-state[data-state='interrupted'] { color: var(--red); }
.scene-output { margin-top: 5px; max-width: 75ch; color: #c1c8d1; font-size: .78rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hall-viewport { overflow: auto hidden; background: #111317; }
.hall-viewport:focus-visible { outline-offset: -3px; }
.hall-canvas { position: relative; isolation: isolate; min-width: var(--hall-min, 710px); aspect-ratio: var(--scene-ratio); overflow: hidden; background: radial-gradient(ellipse at 52% 47%, #21252c, #111317 71%); }
.floorplan { position: absolute; inset: 0; pointer-events: none; }
.floorboard { position: absolute; inset: 0; clip-path: polygon(12% 49%, 25% 24%, 87% 66%, 74% 94%, 12% 52%); background: linear-gradient(125deg,#2c3037,#24282e 60%,#272a30); }
.floorboard::before { content: ''; position: absolute; inset: 0; clip-path: polygon(12% 49%,74% 90%,87% 66%,87% 70%,74% 94%,12% 52%); background: linear-gradient(105deg,#171a1f,#191c21 74%,#20242a 75%); }
.floorboard::after { content: ''; position: absolute; inset: 0; clip-path: polygon(12% 49%,74% 90%,87% 66%,74% 91%,12% 49.5%); background: #40464f; }
.wall { position: absolute; inset: 0; clip-path: polygon(25% 11%,87% 53%,87% 67%,25% 25%); background: linear-gradient(127deg,#353a42,#252a32); }
.wall::before { content: ''; position: absolute; inset: 0; clip-path: polygon(25% 11%,87% 53%,87% 54.5%,25% 12.5%); background: #4a515b; }
.wall-windows span { position: absolute; left: calc(27% + var(--window) * 5.85%); top: calc(15% + var(--window) * 3.96%); width: 3.2%; height: 4.1%; transform: skewY(19deg); border-top: 1px solid #343943; background: #20242c; }
.plant-stack { position: absolute; width: 3%; height: 10%; background: linear-gradient(90deg,#2e343c 48%,#23282f 49%); clip-path: polygon(50% 0,100% 9%,100% 91%,53% 100%,0 86%,0 9%); }
.plant-stack::before { content: ''; position: absolute; inset: 0; clip-path: polygon(50% 0,100% 9%,54% 17%,0 9%); background: #48505a; }
.plant-stack-left { left: 36.5%; top: 11.6%; }
.plant-stack-right { left: 69.5%; top: 34%; }
.plant-sign { position: absolute; left: 18.6%; top: 8.3%; padding: 5px 9px; transform: rotate(4deg); border: 1px solid #dec8ab; border-radius: 2px; color: #2b2630; background: #ffe2bd; box-shadow: 2px 3px 0 #9c8065; font: 750 .63rem/1.15 var(--mono); letter-spacing: .14em; }
.plant-sign::before { content: ''; position: absolute; width: 46%; height: 12px; left: 28%; bottom: 100%; border: solid #807263; border-width: 1px 0 0 1px; transform: skewX(-38deg); transform-origin: bottom left; }
.tracks { position: absolute; inset: 0; pointer-events: none; }
.track { position: absolute; left: var(--x); top: var(--y); width: var(--length); height: 13px; transform-origin: 0 50%; transform: translateY(-50%) rotate(var(--angle)); border-block: 5px solid #101217; background: repeating-linear-gradient(90deg,#14171c 0 10px,#505966 10px 12px); }
.track[data-taken='true'] { background: repeating-linear-gradient(90deg,#182028 0 10px,#9bb0ba 10px 12px); }
.track-branch { height: 2px; border: 0; background: repeating-linear-gradient(90deg,#717985 0 6px,transparent 6px 12px); opacity: .8; }
.track-branch[data-taken='true'] { background: repeating-linear-gradient(90deg,#e4a77b 0 6px,transparent 6px 12px); }
.station { --signal: #a4afbd; position: absolute; left: var(--x); top: var(--y); z-index: 1; width: 134px; height: 88px; transform: translate(-50%, -77%); text-decoration: none; }
.station[data-selected='true'] { z-index: 3; }
.station[data-state='running'] { --signal: #6ed8fc; }
.station[data-state='passed'] { --signal: #8ae6bb; }
.station:is([data-state='waiting'], [data-state='findings'], [data-state='unavailable']) { --signal: #ffc96a; }
.station[data-state='failed'], .station[data-state='interrupted'] { --signal: #fd8f83; }
.station-shadow { position: absolute; inset: 45px 19px 15px; background: #0a1118; filter: blur(5px); opacity: .7; }
.machine { position: absolute; width: 110px; height: 77px; top: 0; left: 12px; filter: drop-shadow(0 6px 4px #0e171c8c); transition: transform 180ms ease; }
.station:hover .machine, .station:focus-visible .machine { transform: translateY(-4px); }
.machine > span { position: absolute; }
.machine-top { inset: 2px 3px 14px; clip-path: polygon(0 31%,37% 0,100% 46%,63% 78%); background: linear-gradient(140deg,#e1e4eb,#bac3cc); }
.machine-front { inset: 2px 3px 14px; clip-path: polygon(0 31%,63% 78%,63% 100%,0 53%); background: linear-gradient(145deg,#aeb8c4,#929da9); }
.machine-side { inset: 2px 3px 14px; clip-path: polygon(63% 78%,100% 46%,100% 68%,63% 100%); background: linear-gradient(120deg,#7c8997,#6f7a88); }
.station[data-state='pending'] .machine { opacity: .79; }
.station[data-selected='true'] .machine-top { background: linear-gradient(140deg,#fff1d9,#e2dbce); }
.machine-glyph { top: 18px; left: 47px; width: 20px; height: 17px; transform: rotate(20deg) skewX(-26deg); color: #303943; }
.glyph-work { background: currentColor; clip-path: polygon(11% 22%,44% 22%,44% 0,63% 0,63% 22%,100% 22%,100% 45%,63% 45%,63% 65%,89% 65%,89% 100%,11% 100%); }
.glyph-intake { border: 2px solid currentColor; border-radius: 2px; }
.glyph-intake::after { content: ''; position: absolute; inset: 3px 2px; border-block: 1px solid currentColor; }
.glyph-approval { width: 17px; height: 13px; left: 46px; border: solid currentColor; border-width: 0 0 3px 3px; transform: rotate(-18deg) skewY(27deg); }
.glyph-handoff { background: currentColor; clip-path: polygon(0 30%,48% 30%,48% 0,100% 50%,48% 100%,48% 70%,0 70%); }
.glyph-stop { width: 13px; height: 13px; border-radius: 50%; border: 2px solid currentColor; }
.glyph-stop::after { content: ''; position: absolute; inset: 3px 2px; border-top: 2px solid currentColor; }
.stack-light { top: 18px; right: 11px; width: 4px; height: 25px; border-radius: 2px; background: #5e6874; }
.stack-light::before { content: ''; position: absolute; inset: -3px -2px auto; height: 9px; border-radius: 4px; border: 1px solid #333a44; background: var(--signal); }
.station[data-selected='true'] .stack-light::before { box-shadow: 0 0 13px var(--signal); }
.station-tag { position: absolute; left: 50%; bottom: -11px; max-width: 142px; width: max-content; transform: translateX(-50%); padding: 2px 5px; color: #e0e5ec; font: 690 .7rem/1.2 system-ui,sans-serif; text-shadow: 1px 1px #15181b, -1px -1px #15181b; text-align: center; overflow-wrap: anywhere; }
.station[data-selected='true'] .station-tag, .station:hover .station-tag { color: #fff0da; text-decoration: underline; text-underline-offset: 3px; }
.tag-state { display: block; margin-top: 4px; color: var(--signal); font: .6rem/1 var(--mono); }
.pallet { position: absolute; z-index: 4; left: var(--x); top: var(--y); width: 58px; height: 86px; transform: translate(-67%,-104%); pointer-events: none; transition: left 450ms ease, top 450ms ease; }
.pallet[data-phase='queued'] { opacity: .46; }
.rocket { position: absolute; inset: 0; filter: drop-shadow(0 5px 5px #090a0d99); }
.rocket-body, .rocket-window, .rocket-tail, .rocket-fin { position: absolute; }
.rocket-body { inset: 0 10px 12px; clip-path: polygon(50% 0,71% 12%,91% 31%,85% 91%,73% 100%,27% 100%,15% 91%,9% 31%,29% 12%); background: linear-gradient(165deg,#fb8274 5%,#d94843 31%,#f5f0e9 32% 76%,#e46656 77% 84%,#d9dce1 85%); }
.rocket-window { inset: 28% 37% auto; aspect-ratio: 1; border: 2px solid #9faab7; border-radius: 50%; background: radial-gradient(circle at 34% 30%, #7795b1, #2a3c55 62%); }
.rocket-fin { inset: 35% 0 13%; clip-path: polygon(0 100%,7% 66%,32% 0,34% 72%,66% 72%,68% 0,93% 63%,100% 100%,69% 86%,32% 87%); background: linear-gradient(95deg,#da4e48,#fa9070 45%,#ca4945); }
.rocket-tail { visibility: hidden; inset: auto 29% -11%; height: 26%; clip-path: polygon(8% 0,92% 0,86% 34%,48% 100%,14% 34%); background: linear-gradient(#fff7ac,#ffa871 64%,#f4734211); }
.pallet[data-flight='true'] .rocket-tail { visibility: visible; }
.pallet[data-flight='true'] .rocket { transform: translate(-9px, -21px) rotate(5deg); animation: lift 1.25s ease-out both; }
@keyframes lift { from { transform: translateY(0); } to { transform: translate(-9px, -21px) rotate(5deg); } }
.hall-notice, .empty { color: var(--muted); padding: 10px 16px; font-size: .81rem; }
.inspector, .history { margin-top: 23px; }
.timeline { padding: 11px 22px 18px; border-top: 1px solid #31343c; }
.timeline h2 { color: #aab7ca; font: .68rem/1.2 var(--mono); text-transform: uppercase; letter-spacing: .13em; }
.section-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.replay { display: flex; flex-wrap: wrap; gap: 4px; padding-top: 4px; }
.replay button { min-height: 30px; padding-inline: 8px; background: none; }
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
  .summary { align-items: flex-start; flex-direction: column; }
  .scene-heading { padding-inline: 12px; }
  .timeline { padding-inline: 12px; }
  .history a { grid-template-columns: minmax(0, 1fr) auto; gap: 3px 10px; }
  .history a time { grid-row: 2; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
`;
