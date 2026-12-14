// Level 3: a spaceship hangar on two floors (the user's drawing).
//
// North is -z (the blast doors), west is -x.
//
//  Floor 1 (y = 0):
//   - Main hangar: x -21..21, z -14..14, open up to the roof at 11. The two
//     north corners are rounded. Two blast doors in the north wall slide down
//     into the ground; a landing channel runs in from each one (1.2 m deep)
//     and ramps back up to the deck at its south end.
//   - Stairwell (west), with the barracks south of it.
//   - Lift (east), with the armoury in the south-east corner.
//  Floor 2 (y = 4.2):
//   - A gantry round the west, south and east sides, with a lookout in the
//     middle of the south side. The stairs come out at its west end and the
//     lift at its east end. The control room is behind the lookout.
//
// The doors, saucers and lift are machinery: see src/hangar.js, which reads
// their positions from `hangar` at the bottom.
//
// Box faces and props work as in levels/subway.js. Curved walls are `panels`
// and slopes are `ramps` (see addPanel and addRamp in world.js). Boxes marked
// `soft` stop bodies but not paintballs (railings).

const boxes = [];
const panels = [];
const B = (min, max, faces = {}) => boxes.push({ min, max, faces });

const F2 = 4.2; // floor 2
const SLAB = 3.8; // its underside (the ceiling of the rooms below)
const CEIL = 11;
const PIT = -1.2; // landing channel floor
const DOOR = 2.6; // doorway height
const DOOR_TOP = 7.5; // blast door opening
const ROOM2 = 7.6; // ceiling of the floor 2 rooms
const BAYS = [[-13, -5], [5, 13]]; // the two channels (and blast doors), by x

const HULL = 'hull';
const STAIR = ['crewwall', { band: '#d9a81c' }];
const BARRACKS = ['crewwall', { band: '#3f7d46' }];
const ARMOURY = ['crewwall', { band: '#b5352a' }];
const CONTROL = ['crewwall', { band: '#1c7f8c', floor: F2 }];
const LID = ['crewceiling', { shadow: true }];

/**
 * A wall along X or Z from a0 to a1, b0..b1 thick and y0..y1 high, with
 * rectangular holes ([a from, a to, y from, y to]; sorted, and holes one above
 * the other share their a range). `neg`/`pos` style its two long sides, `jamb`
 * the insides of the holes and `sill` their bottoms.
 */
function wall(axis, a0, a1, b0, b1, y0, y1, holes, neg, pos, { jamb = 'gantryedge', sill = 'tread' } = {}) {
  const X = axis === 'x';
  const box = (lo, hi, lo2, hi2, f) => {
    if (hi - lo > 0.01 && hi2 - lo2 > 0.01) B(X ? [lo, lo2, b0] : [b0, lo2, lo], X ? [hi, hi2, b1] : [b1, hi2, hi], f);
  };
  const sides = {};
  if (neg) sides[X ? 'nz' : 'nx'] = neg;
  if (pos) sides[X ? 'pz' : 'px'] = pos;
  const [start, end] = X ? ['nx', 'px'] : ['nz', 'pz'];
  let a = a0;
  let after = false; // just past a hole
  for (let i = 0; i < holes.length; ) {
    const [h0, h1] = holes[i];
    box(a, h0, y0, y1, { ...sides, [end]: jamb, ...(after && { [start]: jamb }) });
    let y = y0;
    for (; i < holes.length && holes[i][0] === h0; i++) {
      box(h0, h1, y, holes[i][2], { ...sides, py: sill, ...(y > y0 && { ny: jamb }) });
      y = holes[i][3];
    }
    box(h0, h1, y, y1, { ...sides, ny: jamb });
    a = h1;
    after = true;
  }
  box(a, a1, y0, y1, { ...sides, ...(after && { [start]: jamb }) });
}

/** A quarter-circle wall, clockwise seen from above: `from` in degrees, 0 = east, 90 = south. */
function corner(cx, cz, r, from, y) {
  const N = 6;
  const at = (k) => {
    const a = ((from + (k / N) * 90) * Math.PI) / 180;
    return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  };
  const tw = 2 * r * Math.sin(Math.PI / 4 / N); // one wall panel per segment
  for (let k = 0; k < N; k++) panels.push({ from: at(k), to: at(k + 1), y, face: [HULL, { tw }] });
}

// ================================================================ main hangar

// ---- Deck, round the two landing channels.
const deck = (min, max, edges, sides = {}) => B([min[0], PIT, min[1]], [max[0], 0, max[1]], { py: ['hangarfloor', { edges }], ...sides });
const CH = 'channelwall';
deck([-21, -14], [-13, -2.5], ['max'], { px: CH });
deck([-16, -2.5], [-13, 5.5], ['max'], { px: CH });
deck([-5, -14], [5, 5.5], ['min', 'max'], { nx: CH, px: CH });
deck([13, -14], [21, 5.5], ['min'], { nx: CH });
deck([-16, 5.5], [16, 14]);
deck([16, 5.5], [21, 9]);

// ---- The channels, their ramps, and the doorways they run out through.
const SLOT = [-14.82, -14.38]; // the slot in the floor each blast door drops into
const LAND_Z = -5.5; // where the saucers set down
const ramps = [];
BAYS.forEach(([x0, x1], i) => {
  B([x0, -2, SLOT[1]], [x1, PIT, 2], { py: ['bay', { n: i + 1, at: LAND_Z - SLOT[1] }] });
  B([x0, -2, -15.5], [x1, PIT, SLOT[0]], { py: 'tread' });
  ramps.push({ min: [x0, 2], max: [x1, 5.5], y: [PIT, 0], face: 'ramp' });
  // Striped jambs, and the wall over the opening.
  B([x0 - 0.3, PIT, -15.5], [x0, DOOR_TOP, -14], { px: 'hazard' });
  B([x1, PIT, -15.5], [x1 + 0.3, DOOR_TOP, -14], { nx: 'hazard' });
  B([x0, DOOR_TOP, -15.5], [x1, CEIL, -14], { pz: HULL, ny: 'hazard' });
  // The force field that keeps the air (and you) in. Saucers pass through it.
  B([x0, PIT, -15.5], [x1, DOOR_TOP, -15.25]);
});

// ---- Walls. (The rooms have their own inner walls.)
for (const [x0, x1] of [[-16, -13], [-5, 5], [13, 16]]) B([x0, 0, -15.5], [x1, CEIL, -14], { pz: HULL });
corner(-16, -9, 5, 180, [0, CEIL]); // north-west
corner(16, -9, 5, 270, [0, CEIL]); // north-east
corner(16, 9, 5, 0, [F2, CEIL]); // south-east, on the gantry
corner(-16, 9, 5, 90, [F2, CEIL]); // south-west

const STAIR_DOOR = [-5.1, -2.7]; // ground floor, by z
const STAIR_EXIT = [-8.05, -5.65]; // floor 2
const LIFT_DOOR = [-6.7, -4.3];
// West: down to the ground by the stairwell; over the barracks, only above the gantry.
wall('z', -9, -2.5, -21.5, -21, 0, CEIL, [[...STAIR_EXIT, F2, F2 + DOOR], [...STAIR_DOOR, 0, DOOR]], STAIR, HULL);
B([-21.5, F2, -2.5], [-21, CEIL, 9], { px: HULL });
// East, with the lift's two doorways.
wall('z', -9, 9, 21, 21.5, 0, CEIL, [[...LIFT_DOOR, 0, DOOR], [...LIFT_DOOR, F2, F2 + DOOR]], HULL, null);
B([21, -1, LIFT_DOOR[0]], [21.5, 0, LIFT_DOOR[1]], { py: 'tread' });
// South, with the control room's two doors and window.
const LOOK = [[-6.2, -3.8, F2, F2 + DOOR], [-3, 3, F2 + 1, F2 + 2.8], [3.8, 6.2, F2, F2 + DOOR]];
wall('x', -16, 16, 14, 14.5, 0, CEIL, LOOK, HULL, null);
B([-22, CEIL, -16], [22, CEIL + 0.5, 15], { ny: 'hullceiling' });

// ================================================================ stairwell
// Up from the ground door going west, round a landing, and back east to the
// door onto the gantry.

B([-28.5, -1, -8.2], [-21, 0, -2], { py: 'crewfloor' });
B([-29, 0, -8.7], [-28.5, ROOM2, -2], { px: STAIR });
B([-28.5, 0, -8.7], [-21.5, ROOM2, -8.2], { pz: STAIR });
B([-29, ROOM2, -8.7], [-21.5, ROOM2 + 0.4, -2], { ny: LID });
wall('x', -28.5, -21.5, -2.5, -2, 0, SLAB, [[-24.2, -22, 0, DOOR]], STAIR, BARRACKS); // the barracks door
B([-28.5, SLAB, -2.5], [-21.5, ROOM2, -2], { nz: STAIR });
const RISE = 0.3;
const RUN = 0.35;
const FOOT = -24.4; // x of the bottom step (and the top one)
const TURN = FOOT - RUN * 7; // x of the landing
for (let i = 0; i < 7; i++) {
  const up = RISE * (i + 1);
  B([FOOT - RUN * (i + 1), 0, -5.4], [FOOT - RUN * i, up, -2.5], { py: ['tread', { nose: 'max' }], px: 'gantryedge' });
  B([TURN + RUN * i, 0, -8.2], [TURN + RUN * (i + 1), 2.1 + up, -5.6], { py: ['tread', { nose: 'min' }], nx: 'gantryedge' });
}
B([-28.5, 0, -8.2], [TURN, 2.1, -2.5], { py: 'crewfloor' });
B([FOOT, 0, -8.2], [-21.5, F2, -5.6], { py: 'crewfloor' });
// (The wall between the flights runs through the middle of the nav grid's cells, so enemies see it.)
B([TURN, 0, -5.6], [-21.5, F2 + 1, -5.4], { pz: STAIR, nz: STAIR, nx: STAIR, py: 'gantry' });

// ================================================================= barracks

const bedroom = ['crewfloor', { tint: [78, 104, 88] }];
B([-27, -1, -2], [-16, 0, 17.5], { py: bedroom });
B([-21.5, 0, -2.5], [-16, SLAB, -2], { nz: HULL, pz: BARRACKS, px: HULL }); // north, beside the stairwell
wall('z', -2, 14, -16.5, -16, 0, SLAB, [[10, 12.4, 0, DOOR]], BARRACKS, HULL); // east, into the hangar
B([-16.5, 0, 14], [-16, SLAB, 17.5], { nx: BARRACKS });
B([-27, 0, -2], [-26.5, SLAB, 17.5], { px: BARRACKS });
B([-27, 0, 17.5], [-16, SLAB, 18], { nz: BARRACKS });
B([-27, SLAB, -2], [-21, F2, 18], { ny: LID }); // (the gantry covers the rest)
B([-21, SLAB, 14], [-16, F2, 18], { ny: LID });

// ================================================================== armoury

B([16, -1, 9], [26.5, 0, 18], { py: ['crewfloor', { tint: [104, 84, 80] }] });
B([16, 0, 9], [26.5, SLAB, 9.5], { nz: HULL, pz: ARMOURY, nx: HULL });
wall('z', 9.5, 14, 16, 16.5, 0, SLAB, [[10, 12.4, 0, DOOR]], HULL, ARMOURY);
B([16, 0, 14], [16.5, SLAB, 18], { px: ARMOURY });
B([26.5, 0, 9], [27, SLAB, 18.5], { nx: ARMOURY });
B([16, 0, 18], [26.5, SLAB, 18.5], { nz: ARMOURY });
B([21, SLAB, 9], [27, F2, 18.5], { ny: LID });
B([16, SLAB, 14], [21, F2, 18.5], { ny: LID });

// =================================================================== gantry

const EDGE = 'gantryedge';
const WALK = ['gantry', { shadow: true }];
const slab = (min, max, faces, under = 'underdeck') => B([min[0], SLAB, min[1]], [max[0], F2, max[1]], { py: WALK, ny: under, ...faces });
slab([-21, -9], [-16, -2.5], { px: EDGE, nz: EDGE });
slab([-21, -2.5], [-16, 14], { px: EDGE }, 'crewceiling'); // over the barracks
slab([-16, 9], [16, 14], { nz: EDGE });
slab([-4, 5], [4, 9], { nz: EDGE, nx: EDGE, px: EDGE }); // the lookout
slab([16, -9], [21, 9], { nx: EDGE, nz: EDGE });
slab([16, 9], [21, 14], {}, 'crewceiling'); // over the armoury

// ============================================================= control room

B([-8, SLAB, 14.5], [8, F2, 20.5], { py: ['crewfloor', { tint: [66, 88, 104] }] });
wall('x', -8, 8, 14.5, 14.8, F2, ROOM2, LOOK, null, CONTROL);
B([-8.5, F2, 14.5], [-8, ROOM2, 21], { px: CONTROL });
B([8, F2, 14.5], [8.5, ROOM2, 21], { nx: CONTROL });
B([-8, F2, 20.5], [8, ROOM2, 21], { nz: CONTROL });
B([-8.5, ROOM2, 14.5], [8.5, ROOM2 + 0.4, 21], { ny: LID });

// =============================================================== lift shaft
// Nothing here is ever seen: the car (see src/hangar.js) has its own walls.
B([21.5, -1, -7.5], [25, -0.2, -3.5]);
B([21.5, -1, -7.5], [25, CEIL, -7.1]);
B([21.5, -1, -3.9], [25, CEIL, -3.5]);
B([24.7, -1, -7.5], [25, CEIL, -3.5]);

// ==================================================================== props
// rot is about Y: 0 faces +X, PI faces -X, PI/2 faces -Z, -PI/2 faces +Z.
const props = [];
const P = (model, x, y, z, rot = 0, extra = {}) => props.push({ model, pos: [x, y, z], rot, collide: 'box', ...extra });
const none = { collide: 'none', shadow: false }; // things on walls
const [E, W, N, S] = [0, Math.PI, Math.PI / 2, -Math.PI / 2];

/** A railing along X or Z, centred on (x, z). Bodies bump into it; paintballs fly through the gaps. */
function rail(x, z, len, axis) {
  P(`rail_${len}`, x, F2, z, axis === 'x' ? N : E, { collide: 'none' });
  const [hx, hz] = axis === 'x' ? [len / 2, 0.06] : [0.06, len / 2];
  const part = (y0, y1, soft) => boxes.push({ min: [x - hx, F2 + y0, z - hz], max: [x + hx, F2 + y1, z + hz], faces: {}, soft, rail: soft, prop: true });
  part(0, 1.08, true);
  part(0, 0.24);
  part(1.0, 1.08);
}
for (const s of [-1, 1]) {
  for (const z of [-7, -3, 1, 5]) rail(s * 16.06, z, 4, 'z');
  rail(s * 16.06, 8, 2, 'z');
  for (const x of [14, 10, 6]) rail(s * x, 9.06, 4, 'x');
  rail(s * 3.94, 7, 4, 'z');
  // The lookout's front, with a gap in the middle to fall (or jump) through.
  rail(s * 3, 5.06, 2, 'x');
  rail(s * 1.5, 5.06, 1, 'x');
  rail(s * 18.95, -8.94, 4, 'x');
  rail(s * 16.5, -8.94, 1, 'x');
  for (const [x, z] of [[16.5, -8.5], [15, 9.5], [8, 9.5], [3.4, 5.6]]) P('gantry_post', s * x, 0, z, s < 0 ? E : W);
}
for (const z of [-0.5, 5.2]) P('gantry_post', 16.5, 0, z, W);

// Door frames.
P('bulkhead', -21.25, 0, -3.9, E, none);
P('bulkhead', -21.25, F2, -6.85, E, none);
P('bulkhead', -23.1, 0, -2.25, N, none);
P('bulkhead', -16.25, 0, 11.2, E, none);
P('bulkhead', 16.25, 0, 11.2, E, none);
for (const x of [-5, 5]) P('bulkhead', x, F2, 14.4, N, none);
for (const y of [0, F2]) P('lift_frame', 21, y, -5.5, W, none);

// ---- Main hangar.
BAYS.forEach(([x0, x1], i) => {
  P(`bay_sign_${i + 1}`, (x0 + x1) / 2, 9, -13.95, S, none);
  for (const x of [x0 - 0.75, x1 + 0.75]) P('beacon', x, 6.6, -14, S, none);
});
// West corner: stacked cargo.
P('cargo_crate', -17.6, 0, -10.4, 0.2);
P('cargo_crate', -16.2, 0, -11.6, -0.1);
P('cargo_crate', -16.9, 1.2, -11, 0.5);
P('fuel_drum', -14.8, 0, -13.2, 0.4, { collide: 'circle' });
P('fuel_drum', -15.2, 0, -12.2, 1.4, { collide: 'circle' });
P('tool_cart', -15.2, 0, -1.2, 0.3);
// The strip between the bays.
P('loader', -0.4, 0, -9.6, -1.1);
P('fuel_rig', 0, 0, -13.2, S);
P('fuel_drum', 2.4, 0, -13.2, 0, { collide: 'circle' });
P('cargo_long', 2.6, 0, -4.6, 0.12);
P('cargo_crate', -2.8, 0, -3.2, 0.3);
P('cargo_crate', -2.9, 0, 2.4, -0.15);
P('cargo_crate', -2.7, 1.2, 2.5, 0.3);
// East side.
P('fuel_drum', 17.9, 0, -11.1, 0.2, { collide: 'circle' });
P('fuel_drum', 17, 0, -11.9, 1.2, { collide: 'circle' });
P('fuel_drum', 16.1, 0, -12.5, 2.2, { collide: 'circle' });
P('tool_cart', 20.5, 0, -1.6, W);
P('cargo_long', 20.38, 0, 2.6, E);
P('cargo_crate', 15, 0, 0.8, 0.1);
// Under the gantry.
// (Flush with the wall, so nobody gets stuck behind them.)
P('cargo_long', -10.8, 0, 13.38, N);
P('cargo_crate', -8.8, 0, 13.3, 0.1);
P('cargo_long', 9.4, 0, 13.38, N);
P('cargo_long', 9.4, 1.2, 13.38, N);
P('cargo_crate', 11.6, 0, 13.25, -0.2);
P('tool_cart', 1.8, 0, 13.55, N);
P('fuel_drum', -1.2, 0, 13.4, 0, { collide: 'circle' });
for (const x of [-13, 5.5]) P('wall_pipes', x, 2.9, 14, N, none);
P('vent', -4.5, 2.6, 14, N, none);
P('poster_fleet', -0.2, 1.9, 13.98, N, none);
P('poster_alien', -16, 1.8, 7.4, E, none);
P('poster_fleet', -16, 1.8, 2, E, none);
P('wall_pipes', -18.6, 3.1, -2.5, N, none);
P('vent', 21, 2.8, 1, W, none);
P('poster_alien', 21, 1.8, 6.6, W, none);
// Lights on the walls.
for (const x of [-4, 4]) P('wall_lamp', x, 3.2, -14, S, none);
for (const z of [-1, 3, 7]) for (const s of [-1, 1]) P('wall_lamp', s * 21, F2 + 2.2, z, s < 0 ? E : W, none);
for (const x of [-13, -9.5, 9.5, 13]) P('wall_lamp', x, F2 + 2.2, 14, N, none);
P('vent', -21, 8.4, 5, E, none);
P('vent', 21, 8.4, 5, W, none);
P('crane_hook', 0, CEIL - 0.2, -5, 0, none);

// ---- Gantry.
P('cargo_crate', -20.35, F2, 1, 0);
P('fuel_drum', 20.4, F2, 5, 0, { collide: 'circle' });
P('tool_cart', 20.6, F2, 1.5, W);
P('cargo_long', 12, F2, 13.38, N);
P('crew_locker', -10.5, F2, 13.7, N);

// ---- Stairwell.
P('wall_lamp', -28.5, 4.2, -5.35, E, none);
P('poster_fleet', -24, F2 + 1.7, -8.2, S, none);
P('vent', -27.4, 6.2, -2.5, N, none);

// ---- Barracks: bunks down the west wall, lockers on the east, mess tables between.
for (const z of [3.6, 6.4, 9.2, 12, 14.8]) {
  P('bunk', -25.9, 0, z, E);
  P('footlocker', -24.85, 0, z, E);
}
for (const z of [0.2, 1.75, 3.3]) P('crew_locker', -16.82, 0, z, W);
P('mess_table', -20.6, 0, 3.6, E);
P('mess_table', -20.6, 0, 7, E);
P('bunk', -20.4, 0, 16.9, N);
P('footlocker', -18.4, 0, 17.1, N);
P('poster_alien', -23, 1.9, 17.48, N, none);
P('poster_fleet', -16.52, 1.9, 6.4, W, none);
P('poster_alien', -18.6, 1.9, -1.98, S, none);
P('vent', -16.5, 3, 8.4, W, none);
P('wall_pipes', -26.5, 3.2, 8, E, none);

// ---- Armoury.
for (const x of [19, 21.6, 24.2]) P('weapon_rack', x, 0, 18, N);
P('ammo_shelf', 26.2, 0, 12, W);
P('ammo_shelf', 26.2, 0, 14.3, W);
P('workbench', 23, 0, 9.95, S);
P('target_dummy', 19.2, 0, 10.3, S);
P('target_dummy', 20.3, 0, 10.5, S);
P('cargo_crate', 21.4, 0, 13.9, 0.2);
P('footlocker', 17.1, 0, 15.2, E);
P('poster_alien', 26.5, 1.9, 16.5, W, none);
P('vent', 16.5, 3, 14, E, none);

// ---- Control room.
for (const x of [-2.1, 0, 2.1]) P('console', x, F2, 15.3, S);
P('captain_chair', 0, F2, 17.4, N);
P('captain_chair', 2.4, F2, 16.7, 1.2);
P('wall_screen', 0, F2 + 1.9, 20.38, N, none);
P('holo_table', 5, F2, 18.2, 0, { collide: 'circle' });
P('console', -7.5, F2, 17.2, E);
P('crew_locker', -5.4, F2, 20.2, N);
P('poster_fleet', 8, F2 + 1.8, 16, W, none);
P('poster_alien', 8, F2 + 1.8, 18.2, W, none);
P('vent', -8, F2 + 2.6, 19.3, E, none);

// The big light is overhead in the main hangar: nothing in the rooms, or under
// the gantry, is ever lit by it, so don't spend time drawing their shadows.
for (const p of props) {
  const [x, y, z] = p.pos;
  if (z > 14.2 || (y < SLAB && (z > 9.2 || Math.abs(x) > 21 || (x < -16 && z > -2.5)))) p.shadow = false;
}

// =============================================================== decoration
const instanced = [];
const add = (model, at) => instanced.push({ model, material: 'model', at });
const grid = (xs, zs, y, rot) => xs.flatMap((x) => zs.map((z) => [x, y, z, rot]));
add('roof_truss', grid([-14, -7, 0, 7, 14], [-10.5, -3.5, 3.5, 10.5], CEIL, 0));
add('bay_light', grid([-17.5, -10.5, 3.5, 10.5, 17.5, -3.5], [-7, 0, 7], CEIL, 0));
add('room_light', [
  ...grid([-23.5, -19], [1, 6, 11, 15.5], SLAB, 0),
  ...grid([19.5, 23.5], [11.5, 15.5], SLAB, 0),
  ...grid([-4.5, 0, 4.5], [17.6], ROOM2, N),
  [-25, ROOM2, -5.4, N],
  ...grid([-11, 0, 11], [11.5], SLAB, N),
  ...grid([-18.5], [-5.7], SLAB, 0),
  ...grid([18.5], [-5.5, 0, 5.5], SLAB, 0),
]);
// Landing lights down both sides of each channel.
add('floor_light', BAYS.flatMap(([x0, x1]) => grid([x0 - 0.8, x1 + 0.8], [-12.5, -10, -7.5, -5, -2.5, 0, 2.5, 5], 0, 0)));

// =================================================================== lights
const lights = [];
const L = (x, y, z, color, intensity, distance) => lights.push({ pos: [x, y, z], color, intensity, distance });
for (const x of [-11, 11]) L(x, 8.6, -1, '#e6f2ff', 130, 28);
for (const x of [-9, 9]) L(x, 3.1, 11.5, '#cfe6ff', 24, 15); // under the gantry
L(18.5, 3.1, -1, '#cfe6ff', 20, 12);
L(-21.5, 3.1, 4, '#ffe8c4', 18, 12); // barracks
L(-21.5, 3.1, 13, '#ffe8c4', 16, 11);
L(21.5, 3.1, 13.6, '#ffd9c8', 20, 12); // armoury
L(0, F2 + 2.6, 17.8, '#9fdcff', 18, 12); // control room
L(-25, 6, -5.3, '#fff0d0', 14, 10); // stairwell

export const HANGAR = {
  id: 'hangar',
  name: 'Space Hangar',
  blurb: 'Two landing bays with blast doors, a gantry and control room above, and an elevator. Mind the saucers.',
  tagline: 'The aliens have landed. Paint the hangar. Survive.',
  foe: 'Alien raiders',
  enemy: 'alien',
  ambience: 'hangar',
  sky: 'space',
  glow: 1.6, // how brightly models' neon parts shine
  background: '#04050c',
  fog: { color: '#05070f', near: 34, far: 66 },
  ambient: { sky: '#cfdcee', ground: '#566070', intensity: 1.7 },
  sun: { pos: [4, 34, 5], color: '#eaf3ff', intensity: 1.7, extent: [30, 24] },
  lights,
  boxes,
  panels,
  ramps,
  props,
  instanced,
  // A warning stripe on the lookout's edge, where its railing has a gap.
  plates: [{ outline: [[-1, 5.02], [1, 5.02], [1, 5.32], [-1, 5.32]], y: F2 + 0.008, face: 'hazard' }],
  bounds: { min: [-30, -3, -16], max: [28, 12, 22] },
  nav: true,
  noNav: [[21.6, -7.5, 25, -3.5]], // the lift's shaft: the hangar sees enemies on and off it
  // You start on the lookout, facing the blast doors.
  playerSpawn: [0, F2, 6.4],
  spawnYaw: 0,
  enemySpawns: [
    [-18.5, 0, -6],
    [18, 0, 3],
    [0, 0, 8],
    [-21.5, 0, 10],
    [22, 0, 15.5],
    [-4.5, F2, 17.8],
    [-18.5, F2, 4],
    [18.5, F2, 6],
  ],
  trains: [],
  // The machinery (see src/hangar.js).
  hangar: {
    bays: BAYS.map(([x0, x1], i) => ({ n: i + 1, x: (x0 + x1) / 2, x0, x1, z: LAND_Z })),
    door: { z: -14.66, bottom: PIT, top: DOOR_TOP, sill: -15.25 },
    pit: PIT,
    lift: { x: 23.03, z: -5.5, floors: [0, F2], doorX: 21.3 },
  },
};
