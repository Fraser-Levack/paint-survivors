// Level 2: an indoor water park on two floors (the user's blueprint), all
// curves: a round-cornered glass hall under a glass dome.
//
// The building is 32 x 32 m (x and z -16..16) with 7 m corners, roof at 9.6.
//
//  Ground floor (y = 0):
//   - Pool hall: round the east and south sides, open right up to the dome.
//     The pool is an L of sweeping curves: an arm running north (x 9..13.5)
//     and one running west (z 8.5..13.5). It's deep where the slide lands and
//     slopes up to a shallow west end with fan-shaped steps.
//   - Changing rooms: x -7..6.6, z -5..6.1, under floor 1. Doors east and
//     south onto the pool deck.
//  Floor 1 (y = 3.6), everywhere else:
//   - Lobby (north-west corner) behind a curved glass wall, entrance doors in
//     the corner.
//   - A balcony with glass balustrades round the pool hall.
//   - The slide tower: a round platform at 6.6 with a staircase that curls up
//     round it. Walk into the slide's mouth to ride it down into the pool.
//  Two staircases sweep down round the glass corners: north-east and south-west.
//
// Most of it is drawn as paths and outlines in plan view (see
// level/shapes.js). Faces you see (`ribbons` upright, `plates` flat) and the
// solids behind them (`walls`, `blocks`) are listed separately; the helpers
// below add both.

import { along, arc, circle, clip, inside, offset, pathLength, project, rounded, sector, slice } from '../level/shapes.js';

const boxes = [];
const ribbons = [];
const plates = [];
const walls = [];
const blocks = [];
const ramps = [];
const fittings = []; // groups of bars and tubes, each group one mesh

const F1 = 3.6; // floor 1
const SLAB = 3.2; // underside of floor 1 (the changing-room ceiling)
const ROOF = 9.6;
const DOME_H = 5;
const TOWER = 6.6; // slide platform
const WATER = -0.35;
const BOTTOM = -2.5;
const DEEP = -1.6;
const SHALLOW = -0.95;
const DOOR = 2.6; // doorway height
const RISE = 0.3; // one stair

const WHITE = '#F3F6F8';
const STEEL = '#C9D1D8';
const TEAL = '#1B86A8';
const SUN = '#FFB627';

const flip = (path) => [...path].reverse();
const at = (path, y) => path.map(([x, z]) => [x, y, z]);
const polar = ([cx, cz], r, deg) => [cx + Math.cos((deg * Math.PI) / 180) * r, cz + Math.sin((deg * Math.PI) / 180) * r];

// ------------------------------------------------------------------- helpers

/** A tiled wall along a path, seen from its face side, with something solid behind it. */
function tiled(path, y, face, { closed = false, t = 0.4 } = {}) {
  ribbons.push({ path, y, face, closed });
  walls.push({ path: offset(path, -t / 2, closed), t, y, closed });
}

/** A pane of glass along a path, paintable on both sides. */
function glass(path, y, closed = false) {
  ribbons.push({ path: offset(path, 0.02, closed), y, face: 'glass', closed });
  ribbons.push({ path: flip(offset(path, -0.02, closed)), y, face: 'glass', closed });
}

/** A glass balustrade with a steel handrail. Too solid for paintballs, low enough to vault. */
function balustrade(to, path, y) {
  glass(path, [y + 0.1, y + 0.98]);
  walls.push({ path, t: 0.26, y: [y, y + 1.06] });
  to.push({ path: at(path, y + 0.05), size: [0.12, 0.1], color: WHITE });
  to.push({ path: at(path, y + 1.03), r: 0.04, color: STEEL });
  const L = pathLength(path);
  const n = Math.max(1, Math.round(L / 1.6));
  for (let i = 0; i <= n; i++) {
    const [x, z] = along(path, Math.min(L - 0.02, (i / n) * L + 0.02)).p;
    to.push({ path: [[x, y + 0.05, z], [x, y + 1.03, z]], r: 0.025, color: STEEL });
  }
}

/**
 * An open railing of posts and bars on a [x, y, z] path along the floor or up
 * a stair: bodies stop at it, paintballs fly through.
 */
function railing(to, path, { height = 1.0, bars = [0.35, 0.65], color = STEEL, every = 1 } = {}) {
  const up = (h) => path.map(([x, y, z]) => [x, y + h, z]);
  to.push({ path: up(height), r: 0.035, color });
  for (const b of bars) to.push({ path: up(b), r: 0.016, color });
  path.forEach(([x, y, z], i) => {
    if (i % every && i !== path.length - 1) return;
    to.push({ path: [[x, y, z], [x, y + height, z]], r: 0.024, color });
  });
  for (let i = 0; i < path.length - 1; i++) {
    const [a, b] = [path[i], path[i + 1]];
    walls.push({ path: [[a[0], a[2]], [b[0], b[2]]], t: 0.08, y: [Math.min(a[1], b[1]), Math.max(a[1], b[1]) + height], soft: true });
  }
}

/** A round steel post. */
function post(to, [x, z], r, y0, y1, color = WHITE) {
  to.push({ path: [[x, y0, z], [x, y1, z]], r, color });
  to.push({ path: [[x, y0, z], [x, y0 + 0.05, z]], r: r + 0.07, color: STEEL });
  walls.push({ path: [[x, z]], t: Math.max(0.24, r * 2), y: [y0, y1] });
}

// ==================================================================== outlines

// The outside walls, facing in: clockwise on the plan, from the west end of
// the north-west corner.
const SHELL = rounded([[-16, -16, 7], [16, -16, 7], [16, 16, 7], [-16, 16, 7]]);
const onShell = (x, z) => project(SHELL, x, z, true);

// The two staircases turn about the middles of their corners.
const NE = [9, -9];
const SW = [-9, 9];
const STAIR_IN = 3.4;
const STAIR_OUT = 7.3; // to the glass
const TURN = 5; // degrees per step

// Where floor 1 ends and the pool hall begins, facing the hall: from the head
// of the south-west stairs round to the head of the north-east ones.
const EDGE = rounded(
  [
    ...arc(...SW, STAIR_IN, 150, 90),
    [-7, 12.4, 1.2],
    [-7, 6.5, 2.5],
    [7, 6.5, 3],
    [7, -5, 3],
    [12.4, -5, 1.2],
    ...arc(...NE, STAIR_IN, 0, -60),
  ],
  false,
);
const HEAD_SW = onShell(...polar(SW, 7, 150));
const HEAD_NE = onShell(...polar(NE, 7, -60));
const HIGH = slice(SHELL, HEAD_SW, HEAD_NE, true); // the part of the shell round floor 1
const TALL = slice(SHELL, HEAD_NE, HEAD_SW, true); // the part round the hall

const LAGOON = [
  ...arc(11.25, 1.75, 2.25, 180, 360),
  ...arc(9, 9, 4.5, 0, 90),
  ...arc(-1.5, 11, 2.5, 90, 270),
  ...arc(4, 3.5, 5, 90, 0),
];
const ROOM = rounded([[-7, -5, 1.2], [6.6, -5, 1.2], [6.6, 6.1, 2.6], [-7, 6.1, 1.2]]);

// ================================================================ ground floor

const DECK = [...flip(EDGE), ...flip(offset(TALL, -0.05))];
const COPING = offset(LAGOON, -0.32, true);
plates.push({ outline: DECK, holes: [LAGOON], y: 0, face: 'travertine' });
blocks.push({ outline: DECK, holes: [LAGOON], y: [BOTTOM, 0] });

// ---- The pool.
ribbons.push({ path: LAGOON, y: [DEEP - 0.02, 0], face: ['poolmosaic', { top: 0 }], closed: true });
const SLOPE = [1, 5]; // x where the floor slopes down from shallow to deep
boxes.push({ min: [-5, BOTTOM, 8], max: [SLOPE[0], SHALLOW, 14], faces: {} });
boxes.push({ min: [SLOPE[1], BOTTOM, -1], max: [14, DEEP, 14], faces: {} });
boxes.push({ min: [-5, BOTTOM - 0.5, -1], max: [14, BOTTOM, 14], faces: {} });
const shallow = clip(LAGOON, 0, -99, SLOPE[0]);
const deep = clip(LAGOON, 0, SLOPE[1], 99);
plates.push({ outline: shallow, y: SHALLOW, face: 'poolbed' });
plates.push({ outline: deep, y: DEEP, face: ['poolmural', { fit: true }] });
ramps.push({ min: [SLOPE[0], 8.5], max: [SLOPE[1], 13.5], y: [SHALLOW, DEEP], axis: 'x', face: 'poolbed' });
// Steps fan out into the shallow end.
[[2.1, -0.71], [1.55, -0.47], [1.0, -0.23]].forEach(([r, top]) => {
  const c = [-4, 11];
  const disc = circle(...c, r);
  // The part of the disc that's in the pool.
  const part = [...disc.filter(([x, z]) => inside(LAGOON, x, z)), ...LAGOON.filter(([x, z]) => Math.hypot(x - c[0], z - c[1]) < r)];
  const a = ([x, z]) => Math.atan2(z - c[1], x - c[0] - 0.4);
  part.sort((p, q) => a(p) - a(q));
  plates.push({ outline: part, y: top, face: 'wettread' });
  blocks.push({ outline: disc, y: [BOTTOM, top] });
  ribbons.push({ path: arc(...c, r, 100, -100), y: [top - 0.25, top], face: 'bluetile' });
});
// A white coping stone round the edge, and the overflow drain behind it.
const poolside = [{ path: at(offset(LAGOON, -0.14, true), 0.015), size: [0.32, 0.07], color: WHITE, closed: true, cell: 0.16 }];
fittings.push(poolside);
plates.push({ outline: offset(COPING, -0.22, true), holes: [COPING], y: 0.008, face: 'grating' });

// ---- The wall between the hall and what's under floor 1, with two doorways
// into the changing rooms.
const south = [project(EDGE, -3.4, 6.5), project(EDGE, -0.8, 6.5)];
const east = [project(EDGE, 7, 1.2), project(EDGE, 7, -1.4)];
const L_EDGE = pathLength(EDGE);
const HALL = ['wavetile', { wave: 1.3 }];
for (const [a, b] of [[0, south[0]], [south[1], east[0]], [east[1], L_EDGE]]) ribbons.push({ path: slice(EDGE, a, b), y: [0, F1], face: HALL });
for (const [a, b] of [south, east]) ribbons.push({ path: slice(EDGE, a, b), y: [DOOR, F1], face: ['wavetile', { wave: null, skirting: false }] });
const behind = offset(EDGE, -0.2);
const onBehind = (x, z) => project(behind, x, z);
const gapS = [onBehind(-3.4, 6.3) - 0.15, onBehind(-0.8, 6.3) + 0.15];
const gapE = [onBehind(6.8, 1.2) - 0.15, onBehind(6.8, -1.4) + 0.15];
for (const [a, b] of [[0, gapS[0]], [gapS[1], gapE[0]], [gapE[1], pathLength(behind)]]) walls.push({ path: slice(behind, a, b), t: 0.4, y: [0, SLAB] });
for (const [a, b] of [gapS, gapE]) walls.push({ path: slice(behind, a, b), t: 0.4, y: [DOOR, SLAB] });

// ---- Changing rooms.
boxes.push({ min: [-8, -1, -6], max: [7, 0, 6.5], faces: {} });
plates.push({ outline: ROOM, y: 0, face: 'hexfloor' });
plates.push({ outline: ROOM, y: SLAB, face: ['cedar', { flat: true }], down: true });
const inE = [project(ROOM, 6.6, -1.4, true), project(ROOM, 6.6, 1.2, true)];
const inS = [project(ROOM, -0.8, 6.1, true), project(ROOM, -3.4, 6.1, true)];
tiled(slice(ROOM, inE[1], inS[0], true), [0, SLAB], 'scales');
tiled(slice(ROOM, inS[1], inE[0], true), [0, SLAB], 'scales');
for (const [a, b] of [inE, inS]) ribbons.push({ path: slice(ROOM, a, b, true), y: [DOOR, SLAB], face: 'cladding' });
// The doorways themselves: sides, head and floor.
for (const path of [[[-3.4, 6.5], [-3.4, 6.1]], [[-0.8, 6.1], [-0.8, 6.5]], [[6.6, -1.4], [7, -1.4]], [[7, 1.2], [6.6, 1.2]]]) {
  ribbons.push({ path, y: [0, DOOR], face: 'bluetile' });
}
for (const [x0, z0, x1, z1] of [[-3.4, 6.1, -0.8, 6.5], [6.6, -1.4, 7, 1.2]]) {
  const outline = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  plates.push({ outline, y: 0, face: 'hexfloor' });
  plates.push({ outline, y: DOOR, face: 'cladding', down: true });
}

/** A free-standing tiled wall with rounded ends. */
function screen(path, t, y, face) {
  const rim = [...offset(path, t / 2)];
  const cap = (end, dir) => {
    const a = (Math.atan2(dir[1], dir[0]) * 180) / Math.PI;
    return arc(...end, t / 2, a + 90, a - 90, 30).slice(1, -1);
  };
  const last = along(path, pathLength(path));
  const first = along(path, 0);
  const outline = [...rim, ...cap(last.p, last.t), ...flip(offset(path, -t / 2)), ...cap(first.p, first.t.map((v) => -v))];
  ribbons.push({ path: outline, y, face, closed: true });
  plates.push({ outline, y: y[1], face: 'cladding' });
  walls.push({ path, t, y });
}
// Shower cubicles: curled screens along the north wall.
const SHOWERS = [-4.6, -2.0, 0.6, 3.2];
for (const x of SHOWERS) screen([[x - 1.1, -4.95], ...arc(x - 0.2, -4.0, 0.9, 180, 100)], 0.14, [0, 2.15], ['scales', { fade: 3 }]);
// A round tiled column in the middle, with the lockers and a bench round it.
const COLUMN = [0.2, 1.6];
ribbons.push({ path: circle(...COLUMN, 0.55, true, 12), y: [0, SLAB], face: 'scales', closed: true });
walls.push({ path: [COLUMN], t: 1.1, y: [0, SLAB] });

// ---- The two big staircases.
const stairs = [];
fittings.push(stairs);
for (const [c, foot, way] of [[NE, 0, -1], [SW, 90, 1]]) {
  const turn = (k) => foot + way * TURN * k;
  for (let i = 0; i < 12; i++) {
    const top = RISE * (i + 1);
    const outline = sector(...c, STAIR_IN, STAIR_OUT, turn(i), turn(i + 1));
    blocks.push({ outline, y: [-0.5, top] });
    plates.push({ outline, y: top, face: 'wettread' });
    const front = [polar(c, STAIR_IN, turn(i)), polar(c, STAIR_OUT, turn(i))];
    ribbons.push({ path: way < 0 ? front : flip(front), y: [top - RISE, top], face: 'bluetile' });
    stairs.push({ path: at(front.map((_, k) => polar(c, k ? STAIR_OUT - 0.05 : STAIR_IN + 0.03, turn(i + 0.06))), top), size: [0.07, 0.03], color: TEAL });
  }
  // Handrails on both sides, climbing with the steps.
  for (const [r, over] of [[STAIR_IN + 0.14, 0], [6.85, 0]]) {
    const rail = [];
    for (let k = -1.5; k <= 12; k += 0.5) {
      const [x, z] = polar(c, r, turn(k));
      rail.push([x, Math.max(0, k) * RISE + RISE + 0.75 + over, z]);
    }
    stairs.push({ path: rail, r: 0.035, color: STEEL });
    for (let k = 0; k < rail.length; k += 5) {
      const [x, y, z] = rail[k];
      if (r > 5) stairs.push({ path: [[x, y - 0.95, z], [x, y, z]], r: 0.022, color: STEEL });
    }
  }
}

// ===================================================================== floor 1

const FLOOR1 = [...EDGE, ...flip(offset(HIGH, -0.05))];
plates.push({ outline: FLOOR1, y: F1, face: ['terrazzo', { shadow: true }] });
blocks.push({ outline: FLOOR1, y: [SLAB, F1] });
const balcony = [];
fittings.push(balcony);
balcony.push({ path: at(offset(EDGE, 0.03), F1 - 0.16), size: [0.14, 0.34], color: WHITE }); // the floor's white edge
balustrade(balcony, offset(EDGE, -0.1), F1);

// ---- The lobby's curved glass wall, with a doorway south onto the balcony
// and a wide way out at the north end. Faces the balcony.
const LOBBY = rounded([[-16, -3], [-5.6, -3, 4], [-5.6, -11.2]], false);
const lobby = [];
fittings.push(lobby);
const lobbyDoor = [project(LOBBY, -14.4, -3), project(LOBBY, -11.8, -3)];
for (const [a, b] of [[0, lobbyDoor[0]], [lobbyDoor[1], pathLength(LOBBY)]]) {
  const path = slice(LOBBY, a, b);
  ribbons.push({ path: offset(path, 0.1), y: [F1, F1 + 0.6], face: 'cedar' });
  ribbons.push({ path: flip(offset(path, -0.1)), y: [F1, F1 + 0.6], face: 'cedar' });
  glass(path, [F1 + 0.62, F1 + 2.8]);
  walls.push({ path, t: 0.28, y: [F1, F1 + 3.1] });
  lobby.push({ path: at(path, F1 + 0.62), size: [0.3, 0.06], color: WHITE });
  const L = pathLength(path);
  const n = Math.max(1, Math.round(L / 1.7));
  for (let i = 0; i <= n; i++) {
    const [x, z] = along(path, Math.min(L - 0.01, (i / n) * L)).p;
    const end = i === 0 || i === n;
    lobby.push({ path: [[x, end ? F1 : F1 + 0.62, z], [x, F1 + 2.85, z]], r: end ? 0.09 : 0.04, color: WHITE });
  }
}
lobby.push({ path: at(LOBBY, F1 + 2.95), size: [0.28, 0.24], color: WHITE });
lobby.push({ path: at(LOBBY, F1 + 3.09), size: [0.36, 0.05], color: TEAL });
walls.push({ path: slice(LOBBY, ...lobbyDoor), t: 0.28, y: [F1 + 2.82, F1 + 3.1] });

// ---- The slide tower: a round platform, with a staircase curling up round it
// from the south-west to a landing on its north side.
const T = [1.3, -2.6];
const T_IN = 2.3;
const T_OUT = 4.5;
const FOOT = 180; // the stairs' first step, walking north
const LANDING = [280, 320];
const tower = [];
fittings.push(tower);
const DECK2 = [...arc(...T, T_IN, LANDING[1] - 360, LANDING[0]), ...arc(...T, T_OUT, LANDING[0], LANDING[1])];
plates.push({ outline: DECK2, y: TOWER, face: ['wettread', { shadow: true }] });
plates.push({ outline: DECK2, y: TOWER - 0.3, face: 'cladding', down: true });
blocks.push({ outline: DECK2, y: [TOWER - 0.3, TOWER] });
tower.push({ path: at(DECK2, TOWER - 0.15), size: [0.1, 0.34], color: SUN, closed: true });
const stairY = (deg) => F1 + (RISE * (deg - FOOT)) / 10; // the line through the steps' front feet
for (let i = 0; i < 10; i++) {
  const [a0, a1] = [FOOT + i * 10, FOOT + i * 10 + 10];
  const top = F1 + RISE * (i + 1);
  const outline = sector(...T, T_IN, T_OUT, a0, a1);
  plates.push({ outline, y: top, face: 'wettread' });
  if (i > 1) plates.push({ outline, y: top - 0.32, face: 'cladding', down: true });
  blocks.push({ outline, y: [Math.max(F1, top - 0.32), top] });
  ribbons.push({ path: [polar(T, T_OUT, a0), polar(T, T_IN, a0)], y: [top - RISE, top], face: 'bluetile' });
  tower.push({ path: at([polar(T, T_IN + 0.04, a0 + 0.4), polar(T, T_OUT - 0.04, a0 + 0.4)], top), size: [0.07, 0.03], color: SUN });
}
const curl = (r, a0, a1, lift, step = 5) => arc(...T, r, a0, a1, step).map(([x, z], i, all) => [x, stairY(a0 + ((a1 - a0) * i) / (all.length - 1)) + lift, z]);
for (const r of [T_IN, T_OUT]) tower.push({ path: curl(r, FOOT, LANDING[0], -0.01), size: [0.08, 0.72], color: WHITE });
railing(tower, curl(T_OUT - 0.02, FOOT, LANDING[0], 0.3, 10), { bars: [0.2, 0.4, 0.6, 0.8], height: 1.0 });
railing(tower, curl(T_IN + 0.02, FOOT, 250, 0.3, 10), { bars: [0.2, 0.4, 0.6, 0.8], height: 1.0 });
// Glass round the platform, with gaps for the stairs and the slide.
const MOUTH = [-24, 19];
balustrade(tower, [...arc(...T, T_IN - 0.1, MOUTH[0], LANDING[1] - 360), ...arc(...T, T_OUT - 0.1, LANDING[1] - 360, LANDING[0] - 360)], TOWER);
balustrade(tower, arc(...T, T_IN - 0.1, LANDING[0], MOUTH[1]), TOWER);
// It stands on a tiled drum and slim posts.
ribbons.push({ path: circle(...T, 0.7, true, 12), y: [F1, TOWER - 0.3], face: ['scales', { fade: 3.4 }], closed: true });
walls.push({ path: [T], t: 1.4, y: [F1, TOWER - 0.3] });
for (const a of [LANDING[0] + 3, LANDING[1] - 3]) post(tower, polar(T, T_OUT - 0.25, a), 0.08, F1, TOWER - 0.3);
for (const a of [20, 120]) post(tower, polar(T, T_IN - 0.25, a), 0.08, F1, TOWER - 0.3);
post(tower, polar(T, T_OUT - 0.2, 236), 0.07, F1, stairY(236) - 0.1);
// A curving lane leads you in to the first step.
const lane = (pts) => railing(tower, at(pts, F1), { bars: [0.45], height: 0.95, every: 3, color: STEEL });
lane(rounded([polar(T, T_OUT, FOOT), [T[0] - T_OUT, 1.4, 2.4], [T[0] - T_OUT - 2, 3.4]], false));
lane(rounded([polar(T, T_IN, FOOT), [T[0] - T_IN, 2.6, 4.2], [T[0] - T_IN - 3.2, 5.8]], false));

// ==================================================================== shell
// Tiled up to the sills, then glass to the roof, with white frames that carry
// on from the dome's ribs. The sills are knee-high round the hall, and at the
// same height above floor 1.
const SILL0 = 0.7;
const SILL1 = F1 + 0.5;
const HEAD = 9.1; // top of the glass
const GLASS = -0.3; // how far the glass is set back
const DOORS = [4.0, 7.0]; // the entrance: where along the shell it is
const entrance = slice(SHELL, ...DOORS, true);

const highParts = [slice(SHELL, HEAD_SW, DOORS[0], true), slice(SHELL, DOORS[1], HEAD_NE, true)];
const ledge = (path, y) => plates.push({ outline: [...path, ...flip(offset(path, GLASS))], y, face: 'cladding' });
for (const path of highParts) {
  tiled(path, [F1, SILL1], ['wavetile', { wave: null }], { t: 1 });
  ledge(path, SILL1);
}
tiled(TALL, [BOTTOM, SILL0], ['wavetile', { wave: null, y0: 0 }], { t: 1 });
ledge(TALL, SILL0);
ribbons.push({ path: SHELL, y: [HEAD, ROOF], face: 'cladding', closed: true });
plates.push({ outline: offset(SHELL, GLASS, true), holes: [SHELL], y: HEAD, face: 'cladding', down: true });
const PANE = ['glass', { opacity: 0.2, color: '#5fb2ea', order: 0.4, ppm: 16 }];
const setBack = offset(SHELL, GLASS, true);
const back = (s0, s1) => slice(setBack, project(setBack, ...along(SHELL, s0, true).p, true), project(setBack, ...along(SHELL, s1, true).p, true), true);
ribbons.push({ path: back(HEAD_SW, HEAD_NE), y: [F1, HEAD], face: PANE });
ribbons.push({ path: back(HEAD_NE, HEAD_SW), y: [SILL0, HEAD], face: PANE });
walls.push({ path: offset(SHELL, -0.75, true), t: 1, y: [BOTTOM, ROOF + DOME_H + 0.6], closed: true });
// Where the tall windows stop beside the stair heads.
for (const s of [HEAD_NE, HEAD_SW]) {
  const a = along(SHELL, s, true).p;
  const b = along(setBack, project(setBack, ...a, true), true).p;
  ribbons.push({ path: s === HEAD_NE ? [a, b] : [b, a], y: [SILL0, SILL1], face: 'cladding' });
}

// ---- Window frames. The thick ones line up with the dome's sixteen ribs.
const framesHigh = [];
const framesTall = [];
fittings.push(framesHigh, framesTall);
const L_SHELL = pathLength(SHELL, true);
const ribs = [];
for (let k = 0; k < 16; k++) {
  const a = ((k * 22.5 + 11.25 - 11.25) * Math.PI) / 180;
  const [dx, dz] = [Math.cos(a), Math.sin(a)];
  // Along the rib's direction until it meets the wall.
  let r = 15;
  while (inside(SHELL, dx * r, dz * r)) r += 0.01;
  ribs.push({ s: onShell(dx * r, dz * r), r, dx, dz });
}
ribs.sort((p, q) => p.s - q.s);
const tallAt = (s) => s > HEAD_NE && s < HEAD_SW;
const doorAt = (s) => s > DOORS[0] && s < DOORS[1];
const frameAt = (s, d) => {
  const { p, t } = along(SHELL, ((s % L_SHELL) + L_SHELL) % L_SHELL, true);
  return [p[0] - t[1] * d, p[1] + t[0] * d];
};
ribs.forEach((rib, i) => {
  const to = tallAt(rib.s) ? framesTall : framesHigh;
  const foot = tallAt(rib.s) ? SILL0 : SILL1;
  const [x, z] = frameAt(rib.s, -0.13);
  if (!doorAt(rib.s)) to.push({ path: [[x, foot, z], [x, ROOF, z]], r: 0.11, color: WHITE, cell: 0.16 });
  // Across the flat roof to the dome's rim.
  if (rib.r > 16.4) to.push({ path: [[rib.dx * 15.5, ROOF - 0.05, rib.dz * 15.5], [rib.dx * rib.r, ROOF - 0.05, rib.dz * rib.r]], r: 0.11, color: WHITE, cell: 0.16 });
  const next = ribs[(i + 1) % 16].s + (i === 15 ? L_SHELL : 0);
  const n = Math.round((next - rib.s) / 2.2);
  for (let k = 1; k < n; k++) {
    const s = (rib.s + ((next - rib.s) * k) / n) % L_SHELL;
    if (doorAt(s)) continue;
    const [mx, mz] = frameAt(s, -0.2);
    (tallAt(s) ? framesTall : framesHigh).push({ path: [[mx, tallAt(s) ? SILL0 : SILL1, mz], [mx, HEAD, mz]], r: 0.045, color: WHITE, cell: 0.16 });
  }
});
const across = (to, path, y, size = [0.12, 0.09]) => to.push({ path: at(offset(path, -0.21), y), size, color: WHITE, cell: 0.2 });
for (const y of [6.3, HEAD - 0.04]) {
  across(framesHigh, HIGH, y);
  across(framesTall, TALL, y);
}
for (const path of highParts) across(framesHigh, path, SILL1 + 0.04);
for (const y of [SILL0 + 0.04, 3.4]) across(framesTall, TALL, y);

// ---- The entrance: glass double doors in the north-west corner.
for (const s of [DOORS[0], (DOORS[0] + DOORS[1]) / 2 - 0.05, (DOORS[0] + DOORS[1]) / 2 + 0.05, DOORS[1]]) {
  const outer = s === DOORS[0] || s === DOORS[1];
  const [x, z] = frameAt(s, -0.16);
  framesHigh.push({ path: [[x, F1, z], [x, outer ? 6.3 : F1 + 2.5, z]], r: outer ? 0.12 : 0.045, color: outer ? WHITE : STEEL });
}
for (const [s0, s1] of [[DOORS[0], 5.4], [5.6, DOORS[1]]]) {
  const p = offset(slice(SHELL, s0, s1, true), -0.16);
  for (const [y, h] of [[F1 + 0.07, 0.14], [F1 + 2.5, 0.1]]) framesHigh.push({ path: at(p, y), size: [0.08, h], color: STEEL });
}
for (const s of [5.2, 5.8]) {
  const [x, z] = frameAt(s, 0.0);
  framesHigh.push({ path: [[x, F1 + 0.8, z], [x, F1 + 1.5, z]], r: 0.03, color: TEAL });
}
ribbons.push({ path: [along(SHELL, DOORS[1], true).p, frameAt(DOORS[1], GLASS)], y: [F1, SILL1], face: 'cladding' });
ribbons.push({ path: [frameAt(DOORS[0], GLASS), along(SHELL, DOORS[0], true).p], y: [F1, SILL1], face: 'cladding' });
plates.push({ outline: [...entrance, ...flip(offset(entrance, GLASS))], y: F1 + 0.002, face: 'grating' });

// The roof (a flat ring round a glass dome) is built by World from `dome`
// below. Paintballs that go up through the glass stop up here.
boxes.push({ min: [-17, ROOF + DOME_H, -17], max: [17, ROOF + DOME_H + 0.6, 17], faces: {} });

// =================================================================== the slide

// The rider's path, from the platform's east side, out over the balcony, round
// above the north arm of the pool and down into the deep end.
const SLIDE = [
  [3.15, TOWER, -2.7],
  [5.8, 6.35, -2.8],
  [8.7, 5.8, -2.6],
  [11.6, 5.0, -1.2],
  [13.0, 4.2, 1.6],
  [12.8, 3.3, 4.5],
  [11.5, 2.4, 7.2],
  [9.3, 1.4, 9.3],
  [6.8, 0.5, 10.6],
  [4.6, 0.05, 11.0],
];
const slideposts = [];
fittings.push(slideposts);
const floorUnder = (x, z) => {
  if (inside(FLOOR1, x, z)) return F1;
  if (inside(LAGOON, x, z)) return x > SLOPE[1] ? DEEP : SHALLOW;
  return 0;
};
for (const [x, y, z] of SLIDE.slice(2, 8)) {
  post(slideposts, [x, z], 0.1, floorUnder(x, z), y - 0.08);
  slideposts.push({ path: [[x - 0.01, y - 0.2, z], [x, y - 0.06, z]], r: 0.2, color: SUN });
}

// ===================================================================== props
// rot is about Y: 0 faces +X, PI faces -X, PI/2 faces -Z, -PI/2 faces +Z.
const props = [];
const P = (model, x, y, z, rot = 0, extra = {}) => props.push({ model, pos: [x, y, z], rot, collide: 'box', ...extra });
const NORTH = Math.PI / 2;
const SOUTH = -Math.PI / 2;
const WEST = Math.PI;
const toward = (x, z, tx, tz) => Math.atan2(z - tz, tx - x);
const show = { collide: 'none' };
// Round things stand on their own middles, however wide their tops are.
const round = (r, extra = {}) => ({ collide: 'circle', r, ...extra });
const palm = (x, y, z, rot = 0) => P('palm', x, y, z, rot, round(0.56));
const leafy = (x, y, z, rot = 0) => P('leafy', x, y, z, rot, round(0.5, { top: 0.9 }));

// ---- Changing rooms.
for (const x of SHOWERS) P('rain_shower', x + 0.15, 0, -5, SOUTH, show);
for (const z of [-2.1, 0.0, 2.1]) P('locker', -6.5, 0, z, 0);
P('locker', 6.1, 0, 2.35, WEST);
P('locker', 6.1, 0, -2.75, WEST);
P('ring_bench', ...[COLUMN[0], 0, COLUMN[1]], 0.6, round(1.3, { top: 0.46 }));
P('vanity', 1.9, 0, 6.1, NORTH);
P('towel_shelf', -7, 0, 4.1, 0);

// ---- Pool hall.
P('water_mushroom', 11.25, DEEP, 1.9, 0, round(0.28));
P('lifeguard_chair', 14.75, 0, -2.3, toward(14.75, -2.3, 10.5, 5));
P('pool_ladder', 13.5, 0, 5.2, WEST, show);
P('pool_ladder', 11.25, 0, -0.5, SOUTH, show);
P('pool_ladder', 2.6, 0, 13.5, NORTH, show);
P('rescue_board', 7, 1.5, 2.35, 0, show);
P('rescue_board', 1.4, 1.5, 6.5, SOUTH, show);
P('pool_clock', 3.1, 2.35, 6.5, SOUTH, show);
[-3.2, -0.7, 1.8, 4.3, 6.8].forEach((x, i) => P(i % 2 ? 'lounger_towel' : 'lounger', x, 0, 15.42, 0));
[3.2, 7.6].forEach((z, i) => P(i ? 'lounger' : 'lounger_towel', 15.42, 0, z, NORTH));
P('towel_shelf', -7, 0, 10.3, 0);
P('noodle_bin', -4.9, 0, 7.3, 0, round(0.36));
P('noodle_bin', 10.4, 0, -4.5, 0, round(0.36));
P('wet_sign', -5.2, 0, 13.4, 0.5, show);
palm(-5.9, 0, 14.6, 2);
palm(11.5, 0, -3.6, 1);
leafy(...polar([9, 9], 6.35, 45).flatMap((v, i) => (i ? [0, v] : [v])));
leafy(15.4, 0, -0.1);
P('swim_ring', -0.6, WATER + 0.05, 12.2, 0, { ...show, float: true });
P('swim_ring', 12.4, WATER + 0.05, 7.4, 1, { ...show, float: true });
P('flamingo', 10.4, WATER + 0.06, 11.9, 2.4, { ...show, float: true });
P('beach_ball', 1.8, WATER - 0.12, 9.6, 0.4, { ...show, float: true });
P('beach_ball', -5.4, 0, 12.4, 1.2, show);

// ---- The lobby: entrance in the corner, desk facing it across a mosaic.
const MAT = [-11.7, -11.7];
plates.push({ outline: circle(...MAT, 1.9), y: F1 + 0.008, face: ['medallion', { fit: true }] });
P('reception_desk', -9.3, F1, -8.4, (Math.PI * 3) / 4);
P('price_board', -7.5, F1, -6.2, (Math.PI * 3) / 4);
P('curved_sofa', -13.5, F1, -6.4, 0);
P('coffee_table', -13.5, F1, -6.4, 0.5, round(0.5));
const TANK = [-8.3, -14.2];
P('aquarium', TANK[0], F1, TANK[1], 0.4, round(0.86));
ribbons.push({ path: circle(...TANK, 0.76, true, 10), y: [F1 + 0.66, F1 + 2.4], face: ['glass', { opacity: 0.22, color: '#59c4ec' }], closed: true });
P('entry_gate', -5.5, F1, -13.5, 0);
palm(-10.4, F1, -4.6, 1.5);
palm(-14.5, F1, -9.2, 4);
// Signs back to back on the lobby's beam, so they read from both sides.
for (const [x, z, rot] of [[-5.6, -9.15, 0], [-11.55, -3, SOUTH]]) {
  for (const side of [0, 1]) P('splash_sign', x + (rot ? 0 : 0.05 - side * 0.1), F1 + 3.2, z + (rot ? 0.05 - side * 0.1 : 0), rot + side * Math.PI, show);
}

// ---- West balcony: the juice bar, and tables by the windows.
const BAR = [-12.5, 2.4];
P('tiki_bar', BAR[0], F1, BAR[1], 0.3, round(1.42));
for (const a of [-40, 15, 75, 130]) P('bar_stool', polar(BAR, 1.85, a)[0], F1, polar(BAR, 1.85, a)[1], 0, round(0.2));
/** A table under a parasol, with chairs pulled up at the given angles. */
const table = (x, z, angles) => {
  P('parasol_table', x, F1, z, x, round(0.5));
  for (const a of angles) {
    const [cx, cz] = polar([x, z], 0.95, a);
    P('tub_chair', cx, F1, cz, toward(cx, cz, x, z), round(0.34));
  }
};
table(-13.7, 7.2, [10, 130, 250]);
P('round_bin', -15.3, F1, -1.9, 0, round(0.25));
leafy(-15.2, F1, 9.6);
leafy(-6.6, F1, 1.2);

// ---- North balcony.
table(-0.2, -12.4, [60, 180, 300]);
table(4.6, -13.1, [0, 120, 240]);
P('surf_rack', -3.1, F1, -15.65, SOUTH);
palm(2.2, F1, -14.6, 3);
palm(9.1, F1, -10.4, 5);
leafy(-4.6, F1, -15.2);
P('lounger', 8.3, F1, -6.9, SOUTH);
P('lounger_towel', 9.7, F1, -6.9, SOUTH);
P('round_bin', 6.6, F1, -15.4, SOUTH, round(0.25));

// ---- The slide: an arch over the first step, spare rings, and the launch gate.
P('slide_arch', T[0] - (T_IN + T_OUT) / 2, F1, T[1] + 0.3, SOUTH, show);
for (const k of [0, 1, 2]) P('swim_ring', 0.1, F1 + 0.14 + k * 0.25, 3.3, k * 1.3, k ? show : round(0.59, { top: 0.64 }));
P('slide_gate', T[0] + 2.2, TOWER, SLIDE[0][2], 0, show);
P('wet_sign', 1.6, F1, 4.6, 2.2, show);

// ---- A whale swims under the dome, on wires.
const WHALE = [8.4, 9.5, 8.0];
P('whale', ...WHALE, toward(WHALE[0], WHALE[2], -8, 5), show);
for (const d of [-0.9, 1.1]) slideposts.push({ path: [[WHALE[0] - d, WHALE[1] + 0.9, WHALE[2] - d * 0.2], [WHALE[0] - d, 12.2, WHALE[2] - d * 0.2]], r: 0.015, color: STEEL, cell: 0.5 });

// ================================================================ decoration
const instanced = [];
const lamps = [];
// Bubble lamps hang from the flat roof in the corners (not from the glass).
for (const a of [45, 135, 225, 315]) for (const [r, da] of [[16.6, -7], [17.3, 0], [16.6, 7]]) lamps.push([...polar([0, 0], r, a + da), a].flatMap((v, i) => (i === 1 ? [ROOF, v] : [v])));
instanced.push({ model: 'bubble_lamp', material: 'model', at: lamps });
instanced.push({ model: 'ring_light', material: 'model', at: [[-4, SLAB, -1], [0.2, SLAB, -2.6], [4, SLAB, -1], [-4, SLAB, 3.2], [4, SLAB, 3.4]].map((p) => [...p, 0]) });

// ==================================================================== outside

// The ground falls away from the entrance (at floor 1, in the north-west) to
// the pool hall's side.
const outsideHeight = (x, z) => {
  const t = Math.min(1, Math.max(0, ((-x - z) / Math.SQRT2 - 2) / 10));
  return -0.12 + (F1 + 0.06) * t * t * (3 - 2 * t);
};

// Palms and flowering shrubs in the gardens.
const garden = { palm_tree: [], bush: [] };
let seed = 11;
const chance = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
for (let i = 0; i < 64; i++) {
  const tree = i % 4 === 0;
  const s = ((i + chance() * 0.8) / 64) * pathLength(SHELL, true);
  if (tree && s > 2 && s < 9) continue; // not in front of the doors
  const [x, z] = frameAt(s, -(tree ? 5 + chance() * 13 : 3.8 + chance() * 8));
  garden[tree ? 'palm_tree' : 'bush'].push([x, outsideHeight(x, z) - 0.05, z, chance() * 6.3]);
}
for (const [model, at] of Object.entries(garden)) instanced.push({ model, material: 'model', at });

// ==================================================================== lights
const lights = [];
for (const [x, z] of [[11, -2], [11.5, 9], [3, 11.5], [-5, 11.5]]) lights.push({ pos: [x, 8.4, z], color: '#fff3df', intensity: 22, distance: 16 });
for (const [x, z] of [[11.2, 4], [8, 11]]) lights.push({ pos: [x, -1.1, z], color: '#4fd8ff', intensity: 9, distance: 8 });
for (const [x, z] of [[-3.8, 0], [3.8, 1.5]]) lights.push({ pos: [x, 2.8, z], color: '#ffe9c8', intensity: 14, distance: 10 });
for (const [x, z] of [[-10.5, -10], [-11.5, 4], [2, -12], [1.3, -2.6]]) lights.push({ pos: [x, 8.3, z], color: '#fff0d8', intensity: 22, distance: 16 });

export const POOL = {
  id: 'pool',
  name: 'Water Park',
  blurb: 'A glass hall under a dome: a lobby and balcony up top, changing rooms and a lagoon below, and a slide between them.',
  tagline: 'The fish have gone rabid. Paint the park. Survive.',
  foe: 'Rabid fish',
  enemy: 'fish',
  ambience: 'pool',
  sky: 'park',
  reflections: 0.35,
  glow: 1.2,
  fog: { color: '#cfe6ee', near: 45, far: 150 },
  ambient: { sky: '#dcefF8', ground: '#8c8676', intensity: 0.95 },
  sun: { pos: [13, 26, 17], color: '#fff0d2', intensity: 2.1, extent: [23, 23] },
  dome: { center: [0, 0], radius: 15.5, height: DOME_H, y: ROOF, roof: offset(SHELL, -0.9, true) },
  outside: { outline: offset(SHELL, -0.6, true), height: outsideHeight },
  lights,
  boxes,
  ribbons,
  plates,
  walls,
  blocks,
  ramps,
  fittings,
  props,
  instanced,
  water: [{ outline: offset(LAGOON, 0.005, true), y: WATER, floors: [{ outline: deep, y: DEEP + 0.03 }, { outline: shallow, y: SHALLOW + 0.03 }] }],
  falls: [{ center: [11.25, 1.9], r: 1.22, y: [WATER, DEEP + 3.36] }],
  slides: [{ path: SLIDE }],
  bounds: { min: [-18, -3, -18], max: [18, ROOF + DOME_H + 1, 18] },
  nav: true, // two floors and rooms: enemies path through doors and stairs
  // You start on the balcony, overlooking the pool and the slide.
  playerSpawn: [-7.85, F1, 8.2],
  spawnYaw: -103,
  // Fish come up out of the deep end, out of the showers, and in at the front doors.
  enemySpawns: [
    [11.2, DEEP, 5],
    [9.5, DEEP, 11.5],
    [-4.2, 0, -2.6],
    [3.6, 0, -2.6],
    [-12.6, F1, -12.6],
    [8.5, F1, -13.5],
  ],
  trains: [],
};
