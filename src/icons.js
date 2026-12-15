import { WEAPONS } from './weapons.js';

// Every pictogram in the interface. One icon means one thing everywhere: the
// icon on a power-up's card is the one in your build strip, on the pause
// screen, and next to the stat it raises.
//
// Drawn on a 64 x 64 grid in two flat colours:
//   the object    currentColor (black on cards, white on the HUD)
//   the paint     --paint (white on cards, set by whatever it sits on)
// Classes: f/s fill/stroke in the object colour, pf/ps the same in paint,
// and t for thin strokes. Motifs that repeat on purpose:
//   puddle        it works while you stand on your own paint
//   crossed eyes  it happens when you splat something

const PUDDLE = '<path class="pf" d="M8 53c0-5 7-4 10-7 4-4 9-1 14-1s9-4 14-1c4 2 10 3 10 9 0 6-9 7-24 7S8 59 8 53z"/>';
const HEART = (x, y, k, cls = 'f') =>
  `<path class="${cls}" transform="translate(${x} ${y}) scale(${k})" d="M0 9C-14-1-11-11-5-11c3 0 5 3 5 5 0-2 2-5 5-5 6 0 9 10-5 20z"/>`;
const GEM = (x, y, k, cls = 'f') =>
  `<path class="${cls}" transform="translate(${x} ${y}) scale(${k})" d="M0-14 10 0 0 14-10 0z"/>`;
const SPLATTED = (x, y, k) =>
  `<g transform="translate(${x} ${y}) scale(${k})"><path class="f" d="M-15-17c5-5 9-2 10 1h10c1-3 5-6 10-1 4 5 1 10-1 11 4 14-4 23-14 23S-18 8-14-6c-2-1-5-6-1-11z"/>` +
  '<path class="ps t" d="M-9-5l6 6m0-6l-6 6M3-5l6 6m0-6l-6 6"/></g>';
const BURST = (x, y, k, cls = 'f') =>
  `<path class="${cls}" transform="translate(${x} ${y}) scale(${k})" d="M0-18 4-8 14-13 10-3 19 1 9 5 12 15 3 10-2 19-5 9-15 13-10 3-19-1-9-5-13-14-4-9z"/>`;
const SPLAT = (x, y, k, cls = 'f') =>
  `<path class="${cls}" transform="translate(${x} ${y}) scale(${k})" d="M-4-20c4-5 8 0 7 6 2 3 5 2 8-1 5-5 11 0 7 5-3 4-5 5-4 8 1 4 11 2 11 8s-9 4-12 6 1 9-3 12-7-3-9-6-5 0-8 4-9 3-8-3 2-7-1-9-10 0-10-6 7-4 10-6-2-7 0-11 7-1 9-1 2-2 3-6z"/>`;

const ART = {
  // ------------------------------------------------------------- power-ups
  // Common
  rapid: '<path class="ps" d="M6 16h18M6 32h28M6 48h18"/><circle class="f" cx="38" cy="16" r="9"/><circle class="f" cx="49" cy="32" r="9"/><circle class="f" cx="38" cy="48" r="9"/>',
  heavy: '<path class="f" fill-rule="evenodd" d="M32 4c8 0 14 6 14 13 0 2-.500 4-1.500 6H50l8 35H6l8-35h5.500c-1-2-1.500-4-1.500-6C18 10 24 4 32 4zm0 7c-4 0-7 3-7 6s3 6 7 6 7-3 7-6-3-6-7-6z"/><circle class="pf" cx="32" cy="41" r="10"/>',
  splat: `${SPLAT(32, 32, 1.05, 'pf')}<path class="f" d="M4 4h17L4 21zM60 4v17L43 4zM4 60V43l17 17zM60 60H43l17-17z"/>`,
  feet: '<path class="f" d="M24 14h14l2 12c2 6 18 6 20 16v8H24z"/><path class="pf" d="M24 52h36v6H24z"/><path class="ps" d="M4 20h14M8 32h10M4 44h14"/><path class="ps t" d="M41 24l-7 3M43 30l-7 4"/>',
  coat: '<path class="f" d="M22 6h20l14 9 4 24H50v19H14V39H4l4-24z"/><path class="pf" d="M22 6h20L32 18z"/><path class="pf" d="M28 26h8v7h7v8h-7v7h-8v-7h-7v-8h7z"/>',
  hopper: '<path class="f" d="M8 22h48v12c0 8-8 12-16 14v12H24V48C16 46 8 42 8 34z"/><circle class="pf" cx="18" cy="13" r="7"/><circle class="pf" cx="46" cy="13" r="7"/><circle class="pf" cx="32" cy="9" r="7"/><path class="pf" d="M29 26h6v5h5v6h-5v5h-6v-5h-5v-6h5z"/>',
  loader: '<path class="s" d="M52 22A23 23 0 1 0 55 35"/><path class="f" d="M58 6v22H36z"/><circle class="pf" cx="32" cy="33" r="10"/>',
  pressure: '<circle class="f" cx="32" cy="30" r="26"/><path class="ps t" d="M15 35a18 18 0 1 1 34 0"/><path class="pf" d="M28 34 46 16 37 38c-2 5-11 3-9-4z"/><path class="f" d="M25 52h14v10H25z"/>',
  magnet: '<path class="f" d="M6 34V8h16v26a10 10 0 0 0 20 0V8h16v26a26 26 0 0 1-52 0z"/><path class="pf" d="M6 8h16v10H6zM42 8h16v10H42z"/>' + GEM(32, 18, 0.85, 'pf'),
  bounty: `${GEM(18, 42, 1.25)}${GEM(46, 42, 1.25)}${GEM(32, 22, 1.4, 'pf')}`,
  soak: `${PUDDLE}<path class="f" d="M32 3c9 12 15 18 15 27a15 15 0 0 1-30 0c0-9 6-15 15-27z"/><path class="pf" d="M28.500 20h7v6.500H42v7h-6.500V40h-7v-6.500H22v-7h6.500z"/>`,
  trail: '<path class="f" d="M26 4h20v24c4 4 14 4 14 12v6H26z"/><path class="pf" d="M4 50h56v5c0 3-5 4-6 0-1 3-2 7-5 7s-4-4-5-7H27c0 4-5 5-6 0-1 4-2 5-4 5s-3-3-4-5H4z"/><path class="ps t" d="M26 13h20"/>',
  luck: '<path class="ps" d="M33 34c0 10 4 18 12 25"/><path class="f" d="M30 30C14 30 8 24 10 16c2-7 10-7 12-3 0-6 7-9 11-4 4 6 1 14-3 21z"/><path class="f" d="M35 28c0-16 6-22 14-20 7 2 7 10 3 12 6 0 9 7 4 11-6 4-14 1-21-3z"/><path class="f" d="M34 35c16 0 22 6 20 14-2 7-10 7-12 3 0 6-7 9-11 4-4-6-1-14 3-21z"/><path class="f" d="M29 35c0 16-6 22-14 20-7-2-7-10-3-12-6 0-9-7-4-11 6-4 14-1 21 3z"/>',
  steady: '<path class="f" d="M3 20h58v24H3z"/><path class="pf" d="M15 26h34v12H15z"/><circle class="f" cx="32" cy="32" r="5"/><path class="s t" d="M24 25v14M40 25v14"/><path class="pf" d="M32 48l7 10H25zM32 16l7-10H25z"/>',

  // Uncommon
  sureshot: '<circle class="f" cx="32" cy="32" r="27"/><circle class="pf" cx="32" cy="32" r="19"/><circle class="f" cx="32" cy="32" r="11"/><circle class="pf" cx="32" cy="32" r="4"/>',
  scatter: '<path class="s" d="M10 32h20M12 27l18-11M12 37l18 11"/><circle class="f" cx="8" cy="32" r="7"/><circle class="pf" cx="42" cy="9" r="8"/><circle class="pf" cx="52" cy="32" r="8"/><circle class="pf" cx="42" cy="55" r="8"/>',
  bigone: '<circle class="f" cx="40" cy="34" r="22"/><path class="ps" d="M28 30c1-6 5-10 11-11"/><circle class="pf" cx="8" cy="10" r="5"/><circle class="pf" cx="8" cy="22" r="5"/><circle class="pf" cx="8" cy="34" r="5"/><circle class="pf" cx="8" cy="46" r="5"/><circle class="pf" cx="8" cy="58" r="5"/>',
  cement: '<path class="f" d="M3 57c0-7 6-9 12-9h28c5 0 5-4 5-9V26c0-5 4-8 8-8 5 0 7 4 5 8v19c0 8-5 12-12 12z"/><path class="s t" d="M52 20l-4-12M58 20l3-12"/><circle class="pf" cx="25" cy="30" r="20"/><path class="s t" d="M25 30c0-4 6-4 6 1 0 7-12 7-13-1-1-10 15-14 20-2"/>',
  bellyflop: `${PUDDLE}<path class="f" d="M23 2h18v18h12L32 44 11 20h12z"/><path class="ps" d="M14 40 4 30M50 40l10-10"/>`,
  springs: '<path class="f" d="M10 3h44v10H10zM10 51h44v10H10z"/><path class="ps" stroke-linejoin="round" d="M16 18l32 7-32 7 32 7-32 7"/>',
  scavenger: `${SPLATTED(22, 24, 1.05)}<circle class="pf" cx="17" cy="54" r="7"/><circle class="pf" cx="34" cy="54" r="7"/><path class="f" d="M47 60V36H38l13-16 13 16h-9v24z"/>`,
  thirst: '<path class="s" d="M36 30 46 5h12"/>' + HEART(30, 38, 2.15) + '<path class="pf" d="M14 36c5-4 9 3 15 0s10-3 18 0c-2 6-8 13-17 20-8-6-14-13-16-20z"/>',
  acid: '<path class="f" d="M23 3h18v7h-3v12l19 30c3 6-1 10-6 10H13c-5 0-9-4-6-10l19-30V10h-3z"/><path class="pf" d="M20 41h24l7 12c1 2 0 3-2 3H15c-2 0-3-1-2-3z"/><circle class="f" cx="28" cy="49" r="3.500"/><circle class="f" cx="38" cy="47" r="2.500"/><circle class="pf" cx="32" cy="32" r="3.500"/>',
  turfdmg: `${PUDDLE}<path class="f" d="M32 3l25 21h-7v25H14V24H7z"/><path class="pf" d="M26 49V33h12v16z"/>`,
  turfspeed: `${PUDDLE}<path class="f" d="M6 6h14l14 18-14 18H6l14-18zM30 6h14l14 18-14 18H30l14-18z"/>`,
  turfarmor: `${PUDDLE}<path class="f" d="M32 2l22 7v15c0 13-9 22-22 28C19 46 10 37 10 24V9z"/><path class="pf" d="M32 10l14 5v9c0 9-5 15-14 19z"/>`,
  siphon: `${PUDDLE}<path class="f" d="M8 2h48v17H8z"/><path class="pf" d="M14 8h24v6H14z"/><path class="f" d="M32 22l15 14H37v15H27V36H17z"/>`,

  // Rare
  pierce: '<circle class="pf" cx="17" cy="32" r="15"/><circle class="pf" cx="38" cy="32" r="15"/><path class="f" d="M0 28.500h46V18l18 14-18 14V35.500H0z"/>',
  bank: '<path class="f" d="M52 2h10v60H52z"/><path class="ps" d="M8 8l40 24-28 17"/><circle class="f" cx="14" cy="52" r="9"/>',
  split: '<path class="ps" d="M16 32h14l16-18M30 32h18M30 32l16 18"/><circle class="f" cx="13" cy="32" r="11"/><path class="f" d="M62 2 58 22 42 8zM64 32 48 42V22zM62 62 42 56l16-14z"/>',
  satellites: '<ellipse class="ps t" cx="32" cy="32" rx="30" ry="13" transform="rotate(-28 32 32)"/><circle class="f" cx="32" cy="32" r="14"/><circle class="pf" cx="7" cy="46" r="7"/><circle class="pf" cx="57" cy="18" r="7"/><circle class="f" cx="7" cy="46" r="3.5"/><circle class="f" cx="57" cy="18" r="3.5"/>',
  frenzy: '<path class="f" d="M4 30C4 12 16 4 32 4s28 8 28 26l-8-9-7 11-7-11-6 11-6-11-7 11-7-11z"/><path class="pf" d="M4 36l8 8 7-10 7 10 6-10 6 10 7-10 7 10 8-8c0 16-12 24-28 24S4 52 4 36z"/>',
  adrenaline: HEART(32, 34, 2.45) + '<path class="ps" d="M4 32h16l6-12 9 24 6-12h19"/>',
  lastdrop: '<path class="f" d="M14 2h36v24L39 37v7H25v-7L14 26z"/><path class="pf" d="M20 8h24v12H20z"/><path class="f" d="M24 8h3v12h-3zM31 8h3v12h-3zM38 8h3v12h-3z"/><path class="pf" d="M32 45c4 6 6 8 6 11a6 6 0 0 1-12 0c0-3 2-5 6-11z"/>',
  landlord: '<circle class="f" cx="20" cy="22" r="18"/><circle class="pf" cx="20" cy="22" r="8"/><path class="f" d="M28 36l8-8 26 26v8H50v-8h-7v-7h-4z"/>',
  territory: '<path class="f" d="M10 2h8v54h-8z"/><path class="pf" d="M18 6c12-6 20 6 40 0v28c-20 6-28-6-40 0z"/><path class="f" d="M2 54h24v7H2z"/>',
  wildride: '<path class="pf" d="M4 6c-3 16 6 22 16 22l4-8C16 20 10 16 4 6zM60 6c3 16-6 22-16 22l-4-8c8 0 14-4 20-14z"/><path class="f" d="M18 18h28l-3 22c5 4 4 20-11 20S16 44 21 40z"/><path class="ps t" d="M24 50c0 8 16 8 16 0"/><circle class="pf" cx="26" cy="31" r="3"/><circle class="pf" cx="38" cy="31" r="3"/>',
  still: '<path class="s" d="M12 60 24 12M52 60 40 12M32 12V4M18 60l0 0"/><path class="f" d="M6 10h52v36H6z"/><path class="pf" d="M12 16h40v24H12z"/><circle class="f" cx="26" cy="31" r="7"/><circle class="f" cx="39" cy="32" r="5.500"/><path class="s t" d="M26 24l3-5"/>',
  hangtime: '<path class="f" d="M16 4h16l2 12c2 5 16 5 18 14v7H16z"/><path class="pf" d="M16 37h36v6H16z"/><path class="ps" d="M20 50v8M34 50v12M48 50v8"/>',
  personal: '<circle class="s" cx="32" cy="32" r="27"/><circle class="pf" cx="32" cy="32" r="9"/><path class="f" d="M32 9l7 9H25zM32 55l-7-9h14zM9 32l9-7v14zM55 32l-9 7V25z"/>',
  longgame: '<path class="f" d="M4 44h8v16H4zM18 34h8v26h-8zM32 24h8v36h-8zM46 12h8v48h-8z"/><path class="ps" d="M6 28 46 4"/><circle class="pf" cx="50" cy="5" r="5"/>',
  numbers: '<path class="f" d="M4 4h26v26H4zM34 34h26v26H34z"/><path class="pf" d="M34 4h26v26H34zM4 34h26v26H4z"/><path class="ps t" d="M14 12l5-3v16M41 42h11v5H42v6h12"/><path class="s t" d="M41 10h11l-5 6c6 0 6 9-5 8M13 40v8h10M20 40v15"/>',
  splashback: `${SPLAT(32, 32, 1.35, 'pf')}<circle class="f" cx="32" cy="32" r="11"/><path class="ps t" d="M27 29l3 3m0-3l-3 3M35 29l3 3m0-3l-3 3"/>`,

  // Epic
  rocket: '<path class="f" d="M60 4C40 4 28 12 20 26L8 28l-4 12 12-1 9 9-1 12 12-4 2-12C52 36 60 24 60 4z"/><circle class="pf" cx="42" cy="22" r="6.500"/><path class="pf" d="M13 43c-7 3-9 10-9 17 7 0 14-2 17-9z"/>',
  popcorn: `${BURST(20, 42, 1.05)}${BURST(46, 18, 0.9, 'pf')}${BURST(52, 50, 0.6, 'pf')}`,
  static: '<path class="f" d="M36 2 10 36h16l-6 26 30-38H33z"/><path class="ps" d="M6 10l7 6M58 46l-8-5M6 54l7-5M58 10l-7 5"/>',
  smart: '<path class="ps" d="M8 60c0-28 12-36 28-34"/><circle class="s" cx="42" cy="24" r="15"/><path class="s" d="M42 2v12M42 34v12M20 24h12M52 24h12"/><circle class="f" cx="9" cy="56" r="8"/>',
  geyser: `${PUDDLE}<path class="s" d="M32 51V16M32 24C31 6 14 6 13 24M32 24C33 6 50 6 51 24"/><circle class="f" cx="32" cy="7" r="5"/><circle class="f" cx="13" cy="34" r="4.5"/><circle class="f" cx="51" cy="34" r="4.5"/>`,
  spill: '<path class="f" d="M22 4 58 22 42 54 6 36z"/><path class="pf" d="M6 36l36 18c-6 4-10 0-12 6-3 4-7 3-7-2 0-4-4-2-6 2-3 5-10 3-9-3 1-5-6-12-2-21z"/><path class="s t" d="M30 8c10-8 28 0 24 14"/>',
  glass: '<path class="f" d="M6 28 50 8l10 20-44 20c-6 2-10-1-12-6-2-6-1-11 2-14z"/><circle class="pf" cx="22" cy="48" r="13"/><circle class="f" cx="22" cy="48" r="5"/><path class="ps t" d="M42 11l-5 8 8 3-5 9"/>',
  overspray: `${SPLATTED(17, 22, 0.9)}${SPLATTED(48, 46, 0.8)}<path class="ps" d="M28 10c14-6 24 2 24 16"/><path class="pf" d="M43 22h18l-9 11z"/>`,
  bubblewrap: '<circle class="f" cx="32" cy="32" r="29"/><circle class="pf" cx="32" cy="32" r="22"/><circle class="f" cx="32" cy="24" r="7"/><path class="f" d="M20 47c0-18 24-18 24 0z"/><path class="ps" d="M11 26c2-7 6-11 12-14"/>',
  goldleaf: '<path class="f" d="M58 6C30 4 8 18 10 46l-6 12 6 2 6-10C42 54 58 34 58 6z"/><path class="ps" d="M14 48 46 18M24 38V26M33 30V19M28 35h12"/>',

  // Legendary
  ducks: '<path class="f" d="M20 14a13 13 0 0 1 25 5c0 5-2 8-4 11 8 0 14-4 19-8 2 18-8 34-28 34S4 48 6 34c2 4 8 2 14-3-3-4-3-11 0-17z"/><path class="pf" d="M20 16 4 21l15 7z"/><circle class="pf" cx="30" cy="17" r="3.500"/><path class="ps" d="M26 42c6 6 16 4 20-2"/>',
  plughole: '<ellipse class="f" cx="32" cy="34" rx="30" ry="24"/><path class="ps" d="M32 34c4-4 10 1 7 7-4 8-20 6-22-5C15 23 32 15 44 22c9 5 11 15 8 22"/><circle class="pf" cx="31" cy="35" r="4"/>',
  echo: '<circle class="f" cx="14" cy="32" r="12"/><path class="ps" d="M32 16c8 9 8 23 0 32"/><path class="s" d="M43 9c12 13 12 33 0 46"/><path class="ps" d="M54 3c15 17 15 41 0 58"/>',
  secondcoat: '<ellipse class="ps" cx="32" cy="9" rx="16" ry="5"/>' + HEART(32, 42, 2.1) + '<path class="pf" d="M28.500 29h7v6.500H42v7h-6.500V49h-7v-6.500H22v-7h6.500z"/>',
  encore: '<path class="pf" d="M4 14 30 6l12 42-26 8z"/><path class="f" d="M28 12h30v46H28z"/><path class="pf" d="M39.500 24h7v7.500H54v7h-7.500V46h-7v-7.500H32v-7h7.500z"/>',

  // ------------------------------------------------------------- interface
  heart: HEART(32, 35, 2.5),
  clock: '<circle class="f" cx="32" cy="32" r="28"/><path class="ps" d="M32 14v19l12 8"/>',
  // Whatever you're splatting, splatted
  rat: SPLATTED(32, 32, 1.65),
  fish: '<path class="f" d="M2 34c4-14 14-20 25-19l8-12 6 17c4 2 8 6 10 9l11-11v32L51 39c-5 10-14 15-24 15C15 54 5 46 2 34z"/><path class="ps t" d="M14 25l10 10m0-10L14 35"/><path class="ps t" d="M8 44c5 2 10 2 14-1"/>',
  alien: '<path class="f" d="M32 3c17 0 27 11 27 24 0 15-13 34-27 34S5 42 5 27C5 14 15 3 32 3z"/><path class="ps t" d="M14 24l12 12m0-12L14 36M38 24l12 12m0-12L38 36"/><path class="ps t" d="M26 50h12"/>',
  level: GEM(32, 32, 2.05) + '<path class="pf" d="M32 14 44 32H20z"/>',
  roller: '<path class="f" d="M6 6h44v18H6z"/><path class="s" d="M50 15h9v18H32v10"/><path class="f" d="M26 42h12v20H26z"/><path class="pf" d="M6 18h44v6H6z"/>',
  crit: BURST(32, 32, 1.6) + BURST(32, 32, 0.7, 'pf'),
  range: '<path class="f" d="M2 32 16 18v9h32v-9l14 14-14 14v-9H16v9z"/>',
  star: '<path class="f" d="M32 2l9 20 21 2-16 14 5 22-19-12-19 12 5-22L2 24l21-2z"/>',
  fusion: '<circle class="f" cx="22" cy="32" r="19"/><circle class="pf" cx="42" cy="32" r="19"/><path class="f" d="M32 16a19 19 0 0 1 0 32 19 19 0 0 1 0-32z"/>',
  play: '<path class="f" d="M12 4l46 28-46 28z"/>',
  again: '<path class="s" d="M52 22A23 23 0 1 0 55 35"/><path class="f" d="M58 6v22H36z"/>',
  maps: '<path class="f" d="M4 10l17-6v50L4 60zM43 10l17-6v50l-17 6z"/><path class="pf" d="M24 4l16 6v50l-16-6z"/>',
  mouseLeft: '<path class="f" d="M34 4a20 20 0 0 1 18 20v16a20 20 0 0 1-40 0V30h22z"/><path class="pf" d="M30 4v22H12v-2A20 20 0 0 1 30 4z"/>',
  mouseRight: '<path class="f" d="M30 4a20 20 0 0 0-18 20v16a20 20 0 0 0 40 0V30H30z"/><path class="pf" d="M34 4v22h18v-2A20 20 0 0 0 34 4z"/>',
  mouseMove: '<path class="f" d="M32 14a11 11 0 0 1 11 11v14a11 11 0 0 1-22 0V25a11 11 0 0 1 11-11z"/><path class="pf" d="M32 0l8 9H24zM32 64l-8-9h16zM0 32l9-8v16zM64 32l-9 8V24z"/>',
  // The maps
  subway: '<path class="f" d="M14 4h36c5 0 8 3 8 8v32c0 5-3 8-8 8H14c-5 0-8-3-8-8V12c0-5 3-8 8-8z"/><path class="pf" d="M12 14h18v16H12zM34 14h18v16H34z"/><circle class="pf" cx="17" cy="41" r="4"/><circle class="pf" cx="47" cy="41" r="4"/><path class="s" d="M18 54l-6 8M46 54l6 8"/>',
  pool: '<path class="s" d="M18 42V15c0-11 14-11 14-1M42 42V15c0-11 14-11 14-1M18 22h24M18 33h24"/><path class="ps" d="M2 46c8-6 12 6 20 0s12 6 20 0 12 6 20 0"/><path class="s" d="M2 58c8-6 12 6 20 0s12 6 20 0 12 6 20 0"/>',
  hangar: '<path class="pf" d="M16 24a16 16 0 0 1 32 0z"/><path class="f" d="M2 30c0-5 13-9 30-9s30 4 30 9-13 9-30 9-30-4-30-9z"/><path class="ps" d="M20 44l-8 16M32 44v16M44 44l8 16"/>',
};

/** An icon as inline SVG. Decorative by default: the words next to it carry the meaning. */
export const icon = (id, cls = '') =>
  `<svg class="icon ${cls}" viewBox="0 0 64 64" aria-hidden="true">${ART[id] ?? ART.star}</svg>`;

/** The big splat the splash screen's paintball bursts into, for use inside another SVG. */
export const splatPath = SPLAT;

// ---------------------------------------------------------------- guns
//
// Guns are too detailed for pictograms, and you already know them by sight, so
// their icons are stickers cut from the real models (src/gunIcons.js). It's
// handed over once the models are loaded.

let photograph = null;
export const setGunPhotographer = (fn) => (photograph = fn);

/** A gun's sticker. Takes a gun or fusion definition, or a gun's id. */
export function gunIcon(def, cls = '') {
  const src = photograph?.(typeof def === 'string' ? WEAPONS[def] : def);
  return src ? `<img class="gun-icon ${cls}" src="${src}" alt="" draggable="false">` : icon('rapid', cls);
}
