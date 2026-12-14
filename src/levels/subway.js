// Level 1: an underground subway station.
//
//  x:  -15 wall | -14..-9.4 west side platform | -9.4..-5.6 west track | -5.6..5.6
//      island platform | 5.6..9.4 east track | 9.4..14 east side platform | 14..15 wall
//      (tracks are just wider than a train, so the platforms meet its doors)
//  z:  station runs -32..32, track tunnels continue to +-85 so trains can hide in them.
//  y:  platforms at 0, track bed at -1.1, ceiling at 6. A raised concourse
//      (y = 3) sits on the island's north end, reached by stairs.
//
// Boxes are solid level geometry; `faces` lists which sides are visible and
// paintable, and in what style (see level/textures.js):
//   px/nx = +x/-x side, py = top, ny = underside, pz/nz = +z/-z side.
// The walls' grime, graffiti and posters are in level/streetart.js.

const boxes = [];
const B = (min, max, faces = {}) => boxes.push({ min, max, faces });

const L = 32; // half length of the station
const T = 85; // tunnels end here
const BED = -1.1;
const CEIL = 6;
const MEZZ = 3; // concourse height
const TUNNEL_TOP = 3.4;
const TRACKS = [[-9.4, -5.6], [5.6, 9.4]];

// Track beds (run the full length, into the tunnels).
for (const [xa, xb] of TRACKS) B([xa, -1.6, -T], [xb, BED, T], { py: 'ballast' });

// Platforms.
B([-5.6, BED, -L], [5.6, 0, L], { py: ['platform', { edges: ['min', 'max'], dirt: 3 }], nx: 'edge', px: 'edge' });
B([-14, BED, -L], [-9.4, 0, L], { py: ['platform', { edges: ['max'], dirt: 4 }], px: 'edge' });
B([9.4, BED, -L], [14, 0, L], { py: ['platform', { edges: ['min'], dirt: 5 }], nx: 'edge' });

// Outer walls and ceiling.
// The long side walls are cut into six stretches, each its own picture. Art is
// placed by z (and height); u, how far along the wall it is as you face it, runs
// against z on the west wall.
const [TEAL, SKY, LIME, YELLOW, PINK, RED, WHITE] = ['#19b5a5', '#3aa5ee', '#8fd62f', '#ffd92e', '#f0568f', '#d92f3f', '#f4f2ea'];
const INK = '#15161a';
const ART = {
  west: [
    { art: 'tag', z: 29, y: 2.4, text: 'SKID', size: 0.5, color: TEAL },
    { art: 'piece', z: 14, y: 3.5, text: 'SQUEAK', size: 1.25, colors: [TEAL, '#b8f5e0', WHITE] },
    { art: 'tag', z: 6.2, y: 1.2, text: 'RATZ', size: 0.45 },
    { art: 'cheese', z: 5.6, y: 2.9, size: 1 },
    { art: 'tag', z: -3.6, y: 2.7, text: 'GNAW', size: 0.5, color: RED },
    { art: 'piece', z: -14, y: 3.55, text: 'DRIP', size: 1.5, colors: [PINK, YELLOW, SKY] },
    { art: 'spray', z: -20.8, y: 1.3, size: 0.45, color: LIME },
    { art: 'rat', z: -28.4, y: 2.4, size: 1.7, color: LIME },
  ],
  east: [
    { art: 'piece', z: -26, y: 2.9, text: 'CHEESE', size: 1.5, colors: ['#f2b50c', '#fff09a', RED] },
    { art: 'tag', z: -18.4, y: 1.3, text: 'SKID', size: 0.45, color: RED },
    { art: 'rat', z: -2.2, y: 3.4, size: 1.3, color: PINK },
    { art: 'tag', z: 1.2, y: 1.4, text: 'NO TRAINZ', size: 0.4 },
    { art: 'piece', z: 10, y: 3.6, text: 'MUNCH', size: 1.3, colors: [SKY, WHITE, LIME] },
    { art: 'spray', z: 18.4, y: 2.6, size: 0.5, color: TEAL },
    { art: 'cheese', z: 28.4, y: 2.2, size: 0.9, flip: -1 },
  ],
};
const WALL = 2 * (L + 1);
for (const side of ['west', 'east']) {
  const at = (z) => (side === 'west' ? L + 1 - z : z + L + 1); // z <-> u
  const art = ART[side].map((a) => ({ ...a, u: at(a.z) }));
  for (let k = 0; k < 6; k++) {
    const u0 = (WALL / 6) * k;
    const z0 = side === 'west' ? L + 1 - u0 - WALL / 6 : u0 - L - 1;
    const face = ['tile', { dirt: { seed: side === 'west' ? 21 : 34, u0, len: WALL, art } }];
    if (side === 'west') B([-15, 0, z0], [-14, CEIL, z0 + WALL / 6], { px: face });
    else B([14, 0, z0], [15, CEIL, z0 + WALL / 6], { nx: face });
  }
}
B([-15, CEIL, -L - 1], [15, CEIL + 0.6, L + 1], { ny: 'ceiling' });

// End walls, with tunnel mouths over the tracks.
for (const s of [-1, 1]) {
  const z0 = s < 0 ? -L - 1 : L;
  const z1 = s < 0 ? -L : L + 1;
  const face = s < 0 ? 'pz' : 'nz';
  for (const [xa, xb] of [[-15, -9.4], [-5.6, 5.6], [9.4, 15]]) {
    // A mural across the south end, crowned rat and all.
    const mural = s < 0 && xa === -5.6 ? [
      { art: 'piece', u: 5.6, y: 3, text: 'SPLAT', size: 2.1, colors: [TEAL, LIME, YELLOW] },
      { art: 'rat', u: 10, y: 4.7, size: 1.3, color: PINK },
      { art: 'tag', u: 9.6, y: 1.1, text: 'SKID', size: 0.4, color: RED },
    ] : s < 0 ? [{ art: 'tag', u: xa < 0 ? 3.4 : 2.2, y: 2.6, text: xa < 0 ? 'GNAW' : 'RATZ', size: 0.5, color: xa < 0 ? RED : INK }] : [];
    B([xa, 0, z0], [xb, CEIL, z1], { [face]: ['tile', { dirt: { seed: 50 + xa + s, art: mural } }] });
    B([xa, -1.6, z0], [xb, 0, z1]); // filler under the platforms
  }
  for (const [xa, xb] of TRACKS) {
    B([xa, TUNNEL_TOP, z0], [xb, CEIL, z1], { [face]: ['tile', { y0: TUNNEL_TOP, dirt: { seed: 70 + xa + s, dirt: 2 } }] });
    // The tunnel itself.
    const t0 = s < 0 ? -T : L;
    const t1 = s < 0 ? -L : T;
    B([xa - 1, -1.6, t0], [xa, TUNNEL_TOP, t1], { px: 'tunnel' });
    B([xb, -1.6, t0], [xb + 1, TUNNEL_TOP, t1], { nx: 'tunnel' });
    B([xa - 1, TUNNEL_TOP, t0], [xb + 1, TUNNEL_TOP + 1, t1], { ny: 'tunnel' });
    const c0 = s < 0 ? -T - 1 : T;
    B([xa - 1, -1.6, c0], [xb + 1, TUNNEL_TOP + 1, c0 + 1], { [s < 0 ? 'pz' : 'nz']: 'void' });
  }
}

// North concourse on the island: stairs between two raised side blocks.
const STEPS = 10;
const RUN = 0.4;
const STAIR_Z = 20;
for (let i = 0; i < STEPS; i++) {
  const top = (MEZZ / STEPS) * (i + 1);
  B([-3, 0, STAIR_Z + RUN * i], [3, top, STAIR_Z + RUN * (i + 1)], { py: 'step', nz: 'edge' });
}
const MZ0 = STAIR_Z + RUN * STEPS; // 24
B([-3, 0, MZ0], [3, MEZZ, L], { py: 'platform' });
// (Their fronts face you down the island: one's tagged, the other has the map on it.)
const grimy = (seed, art = []) => ['tile', { dirt: { seed, art } }];
B([-5.6, 0, STAIR_Z], [-3, MEZZ, L], { py: 'platform', nz: grimy(81, [{ art: 'rat', u: 1.3, y: 2.1, size: 1.1, color: TEAL }]), px: grimy(82), nx: grimy(83, [{ art: 'tag', u: 5, y: 1.4, text: 'RATZ', size: 0.5, color: SKY }]) });
B([3, 0, STAIR_Z], [5.6, MEZZ, L], { py: 'platform', nz: grimy(84), nx: grimy(85), px: grimy(86, [{ art: 'tag', u: 7, y: 1.4, text: 'SKID', size: 0.5, color: RED }]) });

// ---- Props (IronSmith models, in metres). rot is about Y. ----
// collide: 'box' | 'circle' | 'none'. Paintable unless paint: false.
const props = [];
const P = (model, x, y, z, rot = 0, extra = {}) => props.push({ model, pos: [x, y, z], rot, collide: 'box', ...extra });

// Columns.
for (const z of [-28, -20, -12, -4, 4, 12]) P('pillar', 0, 0, z);
for (const z of [-28, -20, -12, -4, 4, 12, 20, 28]) {
  P('pillar', -12, 0, z);
  P('pillar', 12, 0, z);
}

// Island furniture.
for (const z of [-24, -16, 0, 8]) {
  P('bench', 1.3, 0, z, 0);
  P('bench', -1.3, 0, z, Math.PI);
}
P('bin', 0, 0, -8, 0, { collide: 'circle' });
P('bin', 0, 0, 16, 0, { collide: 'circle' });

// Side platforms: benches and vending machines against the walls, bins.
for (const z of [-16, 0, 16]) {
  P('bench', -13.4, 0, z, 0);
  P('bench', 13.4, 0, z, Math.PI);
}
P('vending', -13.55, 0, -24, 0);
P('vending', -13.55, 0, 24, 0);
P('vending', 13.55, 0, -8, Math.PI);
P('vending', 13.55, 0, 24, Math.PI);
P('bin', -13.6, 0, -8, 0, { collide: 'circle' });
P('bin', 13.6, 0, 8, 0, { collide: 'circle' });

// Framed posters on the tiled walls...
const flat = { collide: 'none' };
P('poster_a', -13.96, 1.9, 2, 0, flat);
P('poster_b', -13.96, 1.9, -18, 0, flat);
P('poster_b', 13.96, 1.9, 14.2, Math.PI, flat);
P('poster_a', 13.96, 1.9, -14, Math.PI, flat);
// ...and paper ones pasted up between them: thin boxes, so they take paint like the wall.
let pasted = 0;
/** side: which way it faces. c: its middle along the wall; y: its middle height. */
const paste = (side, c, y, design, extra = {}, w = 1.1, h = 1.6) => {
  const spec = { [side]: ['poster', { design, age: 0.45 + ((pasted * 37) % 10) / 18, seed: ++pasted, bottom: 0, ...extra }] };
  const T0 = 0.015 + (pasted % 2) * 0.006; // (neighbours overlap)
  if (side === 'px') B([-14, y - h / 2, c - w / 2], [-14 + T0, y + h / 2, c + w / 2], spec);
  else if (side === 'nx') B([14 - T0, y - h / 2, c - w / 2], [14, y + h / 2, c + w / 2], spec);
  else B([c - w / 2, y - h / 2, STAIR_Z - T0], [c + w / 2, y + h / 2, STAIR_Z], spec);
};
paste('px', 22, 1.75, 'wanted');
paste('px', 20.8, 1.7, 'splash');
paste('px', 9.2, 1.75, 'gig');
paste('px', 8, 1.8, 'gig', { age: 0.9 });
paste('px', -6, 1.75, 'hangar');
paste('px', -9.7, 1.8, 'wanted', { doodle: true });
paste('px', -10.9, 1.7, 'cola');
paste('nx', -20.6, 1.75, 'splash');
paste('nx', -10.6, 1.75, 'gap');
paste('nx', -5.4, 1.8, 'gig');
paste('nx', -4.2, 1.7, 'wanted');
paste('nx', 5, 1.75, 'hangar');
paste('nx', 6.2, 1.75, 'cola', { age: 0.9 });
paste('nx', 20.4, 1.75, 'wanted', { age: 0.9 });
paste('nx', 21.6, 1.8, 'gap');
paste('nz', 4.3, 1.75, 'map', { age: 0.3 }, 2.1, 1.35);

// Signs of life: a news kiosk, a busker's pitch, payphones, rubbish, old electrics.
P('newsstand', -13.4, 0, 28.6, 0);
P('busker', -4.3, 0, 19.3, Math.PI / 2 - 0.2);
P('payphone', -14, 1.35, -12.6, 0, flat);
P('payphone', 14, 1.35, 2.9, Math.PI, flat);
P('payphone', 14, 1.35, 3.8, Math.PI, flat);
for (const [x, z, rot] of [[-13.4, -6.9, 0], [13.4, 9.4, Math.PI], [-4.6, -31.2, 0.6], [13.3, -30.9, 2]]) P('trash_bags', x, 0, z, rot, { collide: 'circle', r: 0.6 });
for (const [x, z, rot] of [[2.6, 13.5, 0], [-3, -10, 2], [1.8, -20.5, 4], [-11.2, 4.5, 1], [11, -11.5, 5], [12.6, 18.5, 3], [-12.8, -28, 2.5], [-1.5, 26, 1.2]]) P('litter', x, z === 26 ? MEZZ : 0, z, rot, flat);
P('spray_cans', 2.4, 0, -31.2, 0.4, flat);
P('spray_cans', 13.3, 0, -23, 2.6, flat);
P('wall_junction', -14, 2, 25.6, 0, flat);
P('wall_junction', 14, 2, -16.6, Math.PI, flat);
P('wall_junction', 14, 2, 26, Math.PI, flat);
for (const z of [-30, -26, -22]) P('wall_pipes', -14, 5.2, z, 0, flat);
for (const z of [18, 22, 26, 30]) P('wall_pipes', 14, 5.2, z, Math.PI, flat);

// Hanging signs and clocks.
for (const [x, z] of [[0, -16], [-12, -8], [12, 4]]) P('station_clock', x + 1.2, CEIL, z + 2, Math.PI / 2, flat);
for (const [x, z] of [[0, -8], [0, 8], [-12, -24], [-12, 8], [12, -16], [12, 16]]) P('sign', x, CEIL, z);

// Concourse: ticket gates, shutters, railings.
for (const x of [-4.1, -2.4, -0.7, 1.0, 2.7, 4.4]) P('gate', x, MEZZ, 28, Math.PI / 2);
P('shutter', 0, MEZZ, L - 0.15, Math.PI / 2);
P('shutter', -12, 0, L - 0.15, Math.PI / 2);
P('shutter', 12, 0, L - 0.15, Math.PI / 2);
for (const z of [22, 26, 30]) {
  P('railing', -5.5, MEZZ, z, 0);
  P('railing', 5.5, MEZZ, z, 0);
}

// ---- Instanced decoration (not paintable, no collision). ----
const instanced = [];
const track = [];
for (const [xa, xb] of TRACKS) for (let z = -T + 1; z < T; z += 2) track.push([(xa + xb) / 2, BED, z, 0]);
instanced.push({ model: 'track', material: 'standard', at: track });

const fixtures = [];
for (let z = -29; z <= 17; z += 6) {
  fixtures.push([-2.2, CEIL, z, 0], [2.2, CEIL, z, 0]);
}
for (let z = -28; z <= 28; z += 7) fixtures.push([-11, CEIL, z, 0], [11, CEIL, z, 0]);
fixtures.push([0, CEIL, 26, 0], [0, CEIL, 30, 0]);
instanced.push({ model: 'light', material: 'glow', at: fixtures });

// ---- Lighting. ----
const lights = [];
for (const z of [-26, -14, -2, 10]) lights.push({ pos: [0, 5.2, z], color: '#e4efff', intensity: 38, distance: 20 });
for (const z of [-20, 0, 20]) {
  lights.push({ pos: [-11.5, 5.2, z], color: '#e4efff', intensity: 30, distance: 18 });
  lights.push({ pos: [11.5, 5.2, z], color: '#e4efff', intensity: 30, distance: 18 });
}
lights.push({ pos: [0, 5.5, 27], color: '#fff2d8', intensity: 30, distance: 14 });
// Red signal glow just inside the south tunnels.
lights.push({ pos: [-7.5, 2.5, -38], color: '#ff3020', intensity: 14, distance: 12 });
lights.push({ pos: [7.5, 2.5, -38], color: '#ff3020', intensity: 14, distance: 12 });

export const SUBWAY = {
  id: 'subway',
  name: 'Subway Station',
  blurb: 'An island platform between two tracks, with a raised concourse. Trains roll in full of rats.',
  tagline: 'The tunnel rats are armed. Paint the station. Survive.',
  foe: 'Tunnel rats',
  enemy: 'rat',
  ambience: 'subway',
  background: '#07080b',
  fog: { color: '#07080b', near: 22, far: 62 },
  ambient: { sky: '#aeb8c8', ground: '#2a2622', intensity: 0.55 },
  // Shadow-casting light from straight above, covering the whole station.
  sun: { pos: [2, 30, 4], color: '#dfe8f5', intensity: 0.9, extent: [20, 44] },
  lights,
  boxes,
  props,
  instanced,
  bounds: { min: [-15, -3, -T - 1], max: [15, CEIL + 1, T + 1] },
  playerSpawn: [2.5, 0, 9],
  // Rats scurry out of the four tunnels.
  enemySpawns: TRACKS.flatMap(([xa, xb]) => [
    [(xa + xb) / 2, BED, -L - 9],
    [(xa + xb) / 2, BED, L + 9],
  ]),
  // Train lines: one per track, each running one way, stopping at the station's centre.
  // `first` is the delay before the first train arrives.
  trains: [
    { x: -7.5, dir: 1, stopZ: 0, first: 25 },
    { x: 7.5, dir: -1, stopZ: 0, first: 55 },
  ],
};
