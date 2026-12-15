# Paint Survivors

A first-person paintball survivors game in three.js, set in a subway station, a water park and a space hangar.
Armed tunnel rats pour out of the tunnels to paint you. Paint the station,
splat the rats, collect XP and stack power-ups.

## Run

```bash
npm install
npm run dev
```

Controls: **WASD** move, **mouse** aim, **click** fire, **R** reload, **right-click** aim down sights / scope, **Space** jump (and climb
ledges), **M** mute, **Esc** pause.

**Dev console:** press **`** (backquote) during a run. It pauses the game and
shows every gun and fusion as a button (click to equip), your gun rank, toggles
for god mode, infinite ammo and enemy spawns, and a command line (`help` lists
the commands: `give long drip 3`, `pickup bubble`, `upgrade pierce 2`,
`fusions`, `synergies`, `reset`, `spawn 10`, `spawn 3 sniper`, `time 300`, `level 3`...). Close it with **`** or **Esc**. Code:
`src/devconsole.js`.

## Interface

The look is a wall taped off for painting: flat colour against flat colour, hard
edges, no outlines, gradients or shadows. Colours mean the same thing on every
screen (they're variables at the top of `src/style.css`):

| Colour | Means |
|---|---|
| Blue (painter's tape) | The bare ground of every menu |
| Your paint (orange, or the colour you pick) | You: your paint, your health, your share of the arena, stats your build has raised |
| Purple | Them: enemy paint, health you've lost, the game-over screen |
| Yellow | What to press next, or what needs attention |
| Cyan | XP, like the gems |
| A card's colour | Its rarity (`RARITIES` in `src/upgrades.js`) |

- **Type** is one family, Anybody, using its width axis. Its plus sign is tiny, so
  `+ × →` come from Archivo (a three-glyph subset, see `index.html`).
- **Icons** are in `src/icons.js`, one per power-up, keyed by its id. The same icon
  is used on the card, in the HUD's build tray, on the pause screen and beside the
  stat it raises. A new power-up needs an entry there (it gets a star until then).
- **Gun icons** are photographed from the real models the first time they're shown
  (`src/gunIcons.js`), so new guns and fusions get one for free.
- **Stats** on the pause and game-over screens come from `src/stats.js`.
- **Click lock:** the level-up cards ignore input for 0.9 s and the game-over buttons
  for 1.3 s, while they fill with paint, so the clicks you were firing with don't
  count (`CARD_LOCK` and `END_LOCK` in `src/hud.js`).

## Models (IronSmith)

Every 3D model is an IronSmith script in `models/*.irsm`, exported to
`public/models/*.glb`:

```bash
npm run models            # re-export everything (needs `ironsmith` on PATH)
npm run models -- rat     # just one
RES=96 npm run models     # override mesh detail for this run
```

Each script's first line sets its export detail, e.g. `// export-res: 120`
(default 64). Raise it for models with thin parts (pillar flanges, the train),
and lower it for big flat ones to keep the GLB small.

The game merges each GLB into one mesh with its colours baked into the
vertices (`src/assets.js`), plus a per-vertex `paint` attribute for the fluid.

After exporting, `npm run models` compacts each GLB (`scripts/compact-glb.mjs`,
KHR_mesh_quantization): 16-bit positions, 8-bit normals and 16-bit indices,
about half the size with no visible difference. Run
`node scripts/compact-glb.mjs` on its own to compact GLBs exported by hand.

## Levels

The game opens on a splash screen (`src/splash.js`), then map select: a lane for
each map (click one or press its number). The last map you played is already
built, so its lane is a window onto the real thing; picking it goes straight to
the start screen, picking another reloads the page into that map. Play again and
Quit to maps never reload: `Game.newRun` puts everything back through each part's
`reset()`, so anything new that lasts beyond a frame needs clearing there.
Map card screenshots live in `public/maps/<id>.jpg` (captured in-game, 1600 px
square, with the subject in the middle as the lanes crop the sides).

You pick your paint colour on the start screen. The choices are in
`src/paintColor.js`; each must stand out from the enemies' purple.

Three maps:

- **Subway Station** (`src/levels/subway.js`): island platform, two tracks,
  trains, and plenty of grime. Enemies: tunnel rats.
- **Water Park** (`src/levels/pool.js`): a compact (32 x 32 m) indoor water
  park on two floors, in a round-cornered glass building with gardens outside.
  - Ground floor: a pool hall, open up to the roof, with a curving L-shaped
    pool (deep under the slide, sloping up to a shallow end with fan-shaped
    steps), wrapped round the changing rooms (showers, lockers, vanity; doors
    east and south onto the deck).
  - Floor 1: the lobby (entrance, reception desk, aquarium), behind a curved
    glass wall that looks out over the main area, and a balcony with a juice
    bar and cafe tables. Two curving staircases go down to the deck.
  - The slide: walk under the wave arch and up the stairs that curl round the
    tower to its platform, then into the slide's mouth. It carries you out over
    the balcony, round above the deep end and drops you in the pool (about
    3-4 s; you can look round and shoot on the way down).
  - The walls are glass from the sills to the roof, with white frames that run
    on into the ribs of the blue glass dome (the level's `dome`). All of it
    takes paint except the dome.
  - Enemies: rabid fish, from the deep end, the changing rooms, the entrance
    and the north balcony. Water slows you (x0.72 wading, x0.55 deep) but
    speeds the fish up; paintballs splash through it and paint the pool floor.
- **Space Hangar** (`src/levels/hangar.js`): a landing bay on two floors, with
  the stars outside.
  - Floor 1: the main hangar, with two landing channels that run in from the
    blast doors and ramp back up to the deck. The stairwell and barracks are on
    the west side, the elevator and armoury on the east.
  - Floor 2: a gantry round three sides with a lookout in the middle, and the
    control room behind it.
  - The blast doors, saucers and elevator are in `src/hangar.js` (see below).
  - Enemies: aliens. They teleport in, and come by saucer and by elevator.
    They climb over cargo, but railings stop them: from the gantry they
    shoot down at you, take the stairs or the lift, or drop through the gap in
    the middle of the lookout's railing.

To add a map, write a level file and add it to `LEVELS` in `src/main.js`.
In dev, `?map=pool` skips map select, and `&demo&cam=x,y,z,yaw,pitch` starts
playing straight away from a given spot (for screenshots).

A level (`src/levels/*.js`) is plain data:

- **boxes**: solid axis-aligned boxes, with a list of which faces are visible and
  their style (`platform`, `tile`, `ballast`, ...; see `src/level/textures.js`).
  Each visible face becomes a paintable surface. Top faces puddle, side faces
  drip, undersides just stain.
- **props**: IronSmith models with a position, rotation and a collider (`box`,
  `circle` or `none`). Props are paintable. Optional: `r` and `top` override the
  collider's radius and height, and `float: true` makes it bob.
- **instanced**: repeated decoration that isn't paintable (track, light fixtures).
- **ribbons** (optional): walls that bend along a path, with a face `style` like a
  box's. The visible side is on your right as you walk the path. Style `glass`
  is see-through and shows paint from both sides.
- **plates** (optional): flat floors and ceilings of any outline, with holes.
- **walls** and **blocks** (optional): the collision for those. Walls are a path
  with a thickness (or one point, for a round post; `soft` ones stop bodies but
  not paintballs); blocks are an outline with a bottom and a top.
- **fittings** (optional): frames, rails and trim, swept along paths
  (`src/level/sweep.js`). Paintable. The helpers for making and measuring paths
  (arcs, rounded corners, offsets, slices) are in `src/level/shapes.js`.
- **water** (optional): wadeable water at a given height, a rectangle or any
  outline.
- **falls** (optional): round curtains of falling water (just for show).
- **outside** (optional): the ground beyond the windows.
- **nav** (optional): build a navigation grid (`src/nav.js`) so enemies route
  through doorways and up and down stairs when something's between them and
  you. It handles floors stacked above each other (1 m cells, up to four
  floors each). Needed for maps with rooms or floors; the subway doesn't use
  it.
- **slides** (optional): water slides, each a list of points the rider's seat
  follows (a smooth curve through them). See `src/slide.js`.
- **panels** (optional): upright walls at any angle. A run of them makes a curved wall.
- **ramps** (optional): smooth slopes along z (or x, with `axis: 'x'`).
- **sky**: `'space'` (stars and a planet) or `'park'` (blue, with clouds) instead
  of a plain background (optional).
- **glow** (optional): how brightly the models' neon parts light up.
- **hangar** (optional): where the space hangar's machinery goes.
- **spawnYaw** (optional): which way you face at the spawn, in degrees.
- **enemy**: which species to spawn (`rat`, `fish` or `alien`, see `SPECIES`
  in `src/enemies.js`), and **ambience** (`subway`, `pool` or `hangar`).
- **lights**, fog, the player spawn and enemy spawn points.

`src/world.js` builds it and handles collision. Ground height is the highest box
top you can step onto: the player steps 0.65 m, and climbs ledges up to 1.6 m
with a jump. Rats scramble up anything up to 1.3 m, so they climb out of the tracks.

**Level 1, Subway Station**:

- An island platform and two side platforms, with track beds 1.1 m below.
- Four long tunnels that the rats (and trains) come out of.
- Trains on both tracks (see below).
- A raised ticket concourse at the north end, reached by stairs.

## The hangar's machinery

`src/hangar.js` takes the two landing bays in turn, about a minute apart:

1. The alarm sounds and the blast door slides down into the ground.
2. A saucer flies in, hovers, and beams its aliens down (more as the game goes on).
3. It lands for 16 s, then flies out, and the door closes behind it.

The run starts with a saucer already parked in bay 2. You can stand on a saucer
and paint it (each one arrives clean; the doors keep their paint). A force field
stops you and your paintballs going out into space.

The elevator is automatic. Walk up and it comes to you, step in and it goes to
the other floor. Every minute or so it brings a few aliens to the floor you're on.

Timings and sizes are constants at the top of the file.

## Trains

`src/trains.js` runs one line per track, in opposite directions. About every
40–70 s a two-car train goes through this cycle:

1. It rolls in from the tunnel, headlight on, braking to a stop in the middle of the station.
2. It opens its doors (with a chime and a hiss), waits 15 s, gives the closing chime and leaves.
3. It disappears into the far tunnel.

Every train carries rats, and more as the game goes on. They ride in
(visible through the windows) and pour out when the doors open.

- **It's solid and walkable.** Each car is built from modular IronSmith pieces:
  `train_window` (2.5 m bay with seats), `train_door` (1.6 m bay), `train_leaf`
  (sliding door), `train_end`, `train_cab` and `train_bogie`. Each piece has
  matching collision boxes, so you can walk the aisle, jump on the seats and
  shoot through the open windows.
- **Everything can be painted.** Each piece is a paintable mesh that moves with the train.
- **Rats use the doors.** When you and a rat are on opposite sides of a
  train's walls, the rat heads for the nearest open door.
- **You can ride it.** Standing on a train carries you with it. It's too tight
  to get off in the tunnel, so a train you ride out backs up to the platform again.
- **Stay off the tracks.** A moving train sounds its horn, then hits you for
  30 damage and throws you onto a platform. Rats on the tracks just get splatted.
- **Moving collision.** `World` supports these moving colliders (`addDynamic`),
  sets of boxes that are only tested when something is inside their bounding box.

## Guns, reloading and power-ups

Every gun has a hopper. Press **R** to reload; an empty gun reloads by itself.
The ammo counter is bottom-left and turns yellow when you're low. Right-click
looks through the scope on any scoped gun. Scopes are modelled: the gun comes
up to your eye, and the world shows through the lens at the scope's
magnification (rendered separately, `src/scope.js`) while the room and the gun
stay visible around it. Mouse speed scales with the magnification.

| Gun | Scope | Reticle |
|---|---|---|
| Sightliner | 1.6× carry scope | Illuminated red chevron with drop marks |
| Splatabiner 98 | 2.5× brass | Thick post with side bars |
| Drip Feeder | 4×, tinted green | Cyan ring and dot, paint-drop ticks |
| Long Drip | 6× | Duplex with mil-dots |

Every other gun aims down its own sights on right-click (`sight` in
`src/weapons.js`): the gun comes up to your eye, the crosshair hides, the view
zooms a little, spread drops by about half (a quarter for the Bucket
Blaster's pellets) and you move at 75% speed. Reloading or swapping guns drops
the aim.

| Gun | Sight |
|---|---|
| Splat Marker | Notch rear sight and hooded front post on the top rail |
| Hand Cannon | 3-dot irons, held at arm's length |
| Squirt Pistol | Toy ring sight with a pink dot |
| Spritzer | Red-dot tube on a riser |
| Bucket Blaster | Raised ghost ring and bead over the bucket |
| Drencher | AK irons: open notch and a hooded post |
| Soaker Carbine | Peep aperture and hooded front post |
| Triple Tap | Open ring with a green dot |
| Firehose | Irons on the carry handle |

| Gun | Role | Fire | Fires | Notes |
|---|---|---|---|---|
| Splat Marker | All-rounder (starter) | Semi | Paintballs | 30-ball mag |
| Hand Cannon | Heavy pistol | Semi | Wobbling globs that burst over an area | 4.6 dmg, pierces a rat, drips, headshots ×2.5 |
| Spritzer | SMG | Auto | A mist of droplets (short range) | ~15 shots/s, small splats |
| Bucket Blaster | Pump shotgun | Semi | 10 paint shards | ×1.6 point-blank (~6 m); loads shell by shell |
| Drencher | Assault rifle | Auto | Paint bolts | Fast, accurate, 1.9 dmg |
| Long Drip | Rail gun (Legendary) | Semi | An instant, very wide paint beam | 24 dmg to every rat in its line, rains paint below it, headshots ×3, 6× scope; kicks harder than anything |
| Firehose | LMG | Auto | A paint stream | Spins up to ~22 shots/s, 120-ball drum, slows you a little |
| Squirt Pistol | Cheap pistol (Common) | Semi | A water-pistol jet | Fast, quick reload, you move faster |
| Soaker Carbine | Cheap rifle (Common) | Auto | Paint balloons (small splash) | 10 shots/s, a bit sloppy |
| Triple Tap | Burst rifle (Common) | Semi | Spinning bolas (wider hits) | 3-round burst per click |
| Splatabiner 98 | Bolt-action rifle (Uncommon) | Semi | Fast, flat shots | 13 dmg, headshots ×4, pierces 2; you work the bolt after every shot and load 5 rounds one by one, 2.5× scope |
| Sightliner | Scoped rifle (Rare) | Auto | Thin paint bolts | 1.6× scope that cuts spread to 30% |
| Drip Feeder | Dart rifle (Epic) | Semi | Syringes of paint | 4 dmg, then 16 more over 4 s; doses add up, hardly any kick, 4× scope |
| Bubble Wand | Joke gun (Common) | Auto | Slow soap bubbles that float up and drift | Weak and short-ranged, but fills a doorway |
| Quackzooka | Rocket launcher (Uncommon) | Semi | Rocket ducks that fly dead straight, start slow and keep speeding up | 13 dmg in a big blast, bounces off walls 4 times; offset peep sight |
| Comeback Kid | Boomerang launcher (Uncommon) | Semi | A boomerang that curves out and flies back | Hits every rat both ways; catch it to get the shot back (3 in the launcher) |
| The Decorator | Roller launcher (Rare) | Semi | Giant paint rollers that roll along the floor | Flattens every rat in its lane and paints a wide stripe; can't hit anything up a ledge |
| Piñata Popper | Party blunderbuss (Epic) | Semi | A piñata that bursts into 42 candy shards and 4 baby piñatas, each with 14 more | Bursts after a moment or on a rat; paints far too much |
| The Hive | Swarm gun (Legendary) | Auto | Paint bees that home in on the nearest rat | Barely needs aiming; probably too strong |
| Buzzbox | Machine pistol (Common) | Auto | Small paintballs, 20 a second | Sprays wide, but barely loses accuracy on the move |
| Wet Edge | Katana (Uncommon) | Hold | Slashes | Hits every rat in a 2.8 m arc for 9, knocks them back, cuts rat paintballs out of the air; never reloads, you run faster |
| Six Shooter | Revolver (Uncommon) | Semi | Glowing slugs | 5.8 dmg, pierces a rat; the cylinder turns and the hammer falls, and it swings out to load round by round |
| Hush | Suppressed pistol (Uncommon) | Semi | Dark, quiet pellets | Headshots ×4; the first shot after a quiet moment is always a crit (the ring turns gold) |
| Stink Mist | Pump sprayer (Uncommon) | Auto | Gas puffs that pass through rats and settle into clouds | Rats in a cloud take damage over time and slow to half speed |
| Smooth Operator | Saxophone (Rare) | Auto | Weaving music notes that pierce 2 rats | Plays a riff as you fire; every 8th note is a 3-note chord |
| Javelin | Throwing spear (Rare) | Hold and release | A spear that skewers every rat in its path | 21 at a full wind-up, bursts where it lands; one at a time |

**Accuracy and crosshairs.** Every gun has its own hip-fire crosshair
(`src/crosshair.js`), sized to the spread of the next shot. Each shot adds
recoil *bloom* that settles over a moment, moving and jumping open the spread
up, aiming down sights tightens it, and a scope makes it pinpoint as long as
you stand still. Per-gun tuning is `bloom`, `bloomMax`, `recover` and
`moveSpread` in `src/weapons.js`; `shot` picks what the gun fires
(`src/projectiles.js`, and `src/beams.js` for the Long Drip). The weird guns' behaviours
(bouncing, rolling, floating, bursting, returning, homing) are options on
`shot`, documented at the top of `src/weapons.js`.

Semi-auto guns fire once per click (a click during the cooldown is queued
briefly); auto guns fire while held. **Headshots** (the top third of a rat)
deal double damage, or the gun's own multiplier, with a red hit marker and a
"tonk". **Spurt** guns shed blobs of paint along the shot's flight, painting
a streak on the floor rather than one big splat at the end.

Guns are defined in `src/weapons.js` (models `models/gun_*.irsm`, muzzle
positions and viewmodel offsets). Models come out opaque, so see-through parts (a
gumball dome, a syringe) are listed in `glass` and drawn by the game, and moving
parts (cylinders, hammers, rifle bolts, spinning drums) are separate models in `parts`. Upgrades multiply the gun's stats, so they
carry over when you swap guns.

### Rarity and rank

Two words, two meanings, for guns and power-ups alike:

- **Rarity** is how hard something is to find, and it never changes: Penetrator
  is always Rare, the Firehose is always Epic. It's the colour of the card.
  Cards roll Common / Uncommon / Rare / Epic / Legendary at 50 / 28 / 14 / 6 / 2,
  shifted up by luck.
- **Rank** is how strong your copy is. Everything starts at rank I, and picking
  it again takes it up one. It's the strip of numerals, and the card shows exactly
  what changes ("+20% → +40% fire rate").

Your **gun rank** (I to V: +0 / 20 / 45 / 75 / 110% damage) belongs to you, not
the gun, so swapping or fusing keeps it. New-gun cards never offer a gun less
rare than yours or one you've already had, unless it fuses with yours.

The whole build is worked out from scratch whenever it changes
(`computeBuild` in `src/upgrades.js`), so each power-up just says what it's
worth in total at rank n.

### Fusions (gun + gun)

Picking up a gun that fuses with the one you're holding doesn't swap it: the two
become a new gun, with a model of its own (`models/gun_<fusion id>.irsm`). The chance of being offered
one grows as you take more cards. Fused guns don't fuse again.

| Fusion | Made from | What it does |
|---|---|---|
| Gumball Machine | Splat Marker + Bubble Wand | Full-auto gumballs (5 a second) that bounce 5 times |
| Trick Shot | Splat Marker + Six Shooter | Slugs ricochet from rat to rat |
| Double Dribble | Squirt Pistol + Buzzbox | One in each hand, 22 jets a second |
| Loud Whisper | Buzzbox + Hush | Silent full-auto, 1 in 3 shots crits |
| Tidal Edge | Squirt Pistol + Wet Edge | Every slash throws a wave |
| Swamp Breath | Bubble Wand + Stink Mist | Bubbles that burst into stink clouds |
| Bath Time | Bubble Wand + Quackzooka | Rocket ducks let off bubbles on every bounce |
| Pressure Washer | Spritzer + Bucket Blaster | A wall of spray that shoves rats back |
| Party Popper | Soaker Carbine + Piñata Popper | Full-auto balloons full of candy shards |
| Steamroller | Soaker Carbine + The Decorator | A roller that fires out of both sides |
| Triple Threat | Triple Tap + Comeback Kid | 3 boomerangs a click |
| Prism | Triple Tap + Long Drip | Three beams that reflect off walls |
| Flight of the Bumblebee | Smooth Operator + The Hive | Homing music |
| Party Foul | Drencher + Piñata Popper | An assault rifle; the first shot after each reload is a piñata grenade |
| Subwoofer | Hush + Sightliner | Subsonic auto rifle: slow, fat rounds that hit hard and shove |
| Stick-Up | Javelin + Six Shooter | Rotary crossbow: 6 piercing javelins in a row, slow reload |
| Duck Hunt | Splatabiner 98 + Quackzooka | Scoped anti-tank rifle: one shell over a metre wide, slow reload |
| Silent Whisper | Smooth Operator + Hush | Machine pistol, 36 shots a second. Not silent |
| The B.F.G. | Long Drip + The Hive | One huge beam that locks on and bends through up to 8 rats |
| Trench Warfare | Drencher + Splatabiner 98 | Scoped, pan-fed automatic; near-instant rounds, light damage, headshots ×3 |
| Dessert Eagle | Hand Cannon + Sightliner | 5 pinpoint rounds that blow up over 3.5 m, but only on hitting a rat |

### Synergies (gun + power-up)

Every gun has one power-up that brings out something special in it (Splat Marker +
Rapid Fire goes full-auto at two thirds of the speed, Javelin + Extended Hopper carries 3 more). They switch on
by themselves at any rank, and cards tell you when a pick would turn one on or
off. A fused gun counts as both its parents, so it can have both their synergies.
The pause screen lists what's on and what's one pick away. `synergies` in the
dev console lists them all.

Fusions and synergies are plain data in `src/synergies.js`.

### Power-ups

- **Common**: Rapid Fire, Heavy Balls, Big Splats, Swift Feet, Thick Coat,
  Extended Hopper, Speed Loader, High Pressure, Magnet Hopper, Fat Rats, Soak It
  Up, Leaky Boots, Lucky Charm, Steady Hands.
- **Uncommon**: Sure Shot, Scatter Shot, The Big One (every 6th shot is enormous), Wet
  Cement (hits slow rats), Belly Flop (landing a jump slams out paint), Spring
  Soles (air jumps), Scavenger, Thirsty Coat, Acid Paint, Home Turf, Slipstream,
  Paint Armour, Paint Siphon.
- **Rare**: Penetrator, Bank Shot (shots bounce, even beams), Split Ends (hits
  break into shards), Paint Satellites (orbiting paint that also blocks shots),
  Feeding Frenzy (kills stack fire rate), Adrenaline, Last Drop, Landlord,
  Territorial, Wild Ride, Still Life (stand still to hit harder), Hang Time (hit harder
  in mid-air), Personal Space (hit harder up close), The Long Game (hit harder far
  away), Paint by Numbers (every 6th hit on a rat bursts), Splash Back (shards fly out
  of you when you're hit).
- **Epic**: Rocket Recoil, Chain Reaction (splatted rats explode), Static Paint (hits zap nearby
  rats), Smart Paint (shots bend towards rats), Old Faithful (your paint erupts
  under rats), Spill Reload, Glass Cannon (much more damage, much less health),
  Overspray (leftover damage jumps to the next rat), Bubble Wrap (a bubble takes a hit
  for you and grows back), Gold Leaf (more and bigger crits, and extra gems from them).
- **Legendary**: Echo Chamber (every shot fires again), Second Coat (one extra
  life), Second Helping (two more cards), Duck Squad (armed ducks that fight beside you),
  Plughole (kills open a drain that drags rats in, then blows).

Standing on your own paint always heals you and speeds you up; Home Turf,
Slipstream, Paint Armour and Paint Siphon add to it, and Landlord and
Territorial pay out for the share of the level you've painted. The hint under
the crosshair lists what's active.

**Luck** (Lucky Charm) shifts rarity odds up, raises the crit chance (3% + 3% per
luck; crits deal double damage, glow gold and make bigger splats), makes health
jugs drop more often, and from 3 luck gives you a 4th card.

### Recoil

Every shot pushes your aim up and sways it side to side (`recoil: [climb, sway]`
in degrees per shot, in `src/weapons.js`; `kickView` and `updateRecoil` in
`src/gun.js`). The sway follows the same pattern every burst, so it can be learnt,
and the first 10 shots climb hardest. Pull down to hold your aim, or let go and
the view settles back to where you were pointing. It's per shot, so anything that
makes you fire faster also makes the gun harder to hold. Aiming down sights cuts
it by 30% (more through a scope).

Guns are meant to feel very different here. The easy ones barely move (Squirt Pistol,
Splat Marker, Hush, Spritzer: well under 1° a shot); the Drencher and Buzzbox climb about 15°
in a second of holding the trigger; and the big single shots throw the view up 8–16°
(Hand Cannon, Six Shooter, Splatabiner 98, Bucket Blaster, Long Drip).

Recoil power-ups: Steady Hands (less of it), Sure Shot (a bonus for letting the gun
settle before firing), Wild Ride (more recoil, but more damage the longer the gun
bucks) and Rocket Recoil (shots launch you backwards, up to 70 m/s from the biggest guns;
fire down to fly; `shoveOf` in `src/gun.js`). Above 12 m/s the air drags at you, so a
launch is a hard shove of several metres rather than a trip across the map.

### Difficulty

Packs arrive more often, toughen and speed up with time, and grow with time *and*
your level (one more enemy per pack every 7 levels), so levelling fast draws a
bigger crowd. At most 45 are alive at once to begin with, rising to 100 as the
threat (see [Variants](#variants)) goes from 150 to 645 (`CROWD` in
`src/enemies.js`); any over that wait and come in as soon as there's room. The
limit is there for the frame rate (see [Detail levels](#detail-levels)). Levels cost `3 + 2.3 × level + 0.08 × level²` XP: the squared
part stops the extra enemies' XP from feeding back into ever faster levels.

Variants are the other half of it: tougher enemies that start turning up after a
minute or so and take a growing share of every pack (see [Variants](#variants)).

Card and menu text is written about rats; `Hud.say` swaps in the current map's
species ("Fat Rats" is "Fat Fish" in the water park).

## Enemies

Each map has its own species. They share one rig and one set of behaviours;
`SPECIES` in `src/enemies.js` sets each one's models, headshot height, how high
it can climb, its speed in water and its voice.

- **Rabid fish** (`models/fish*.irsm`): a big blunt head with a tall fin, purple
  goggles, a wavy grin, webbed feet and a forked tail trailing behind. They
  can leap 1.85 m out of the water, swim faster than they
  walk, glub when hit, and gnash their teeth.

### Tunnel rats

Upright rats with paintball guns (`models/rat.irsm`, plus `rat_leg` and
`rat_tail`, so the legs and tail can animate). Each rat is a small rig of four
paintable meshes, so your paint coats their fur, legs and tail.

- They arrive in packs from the tunnels. Packs get bigger, tougher and faster over time, and bigger as you level up.
- Each rat has a preferred range (5–11 m). It closes in or backs off to stay
  there, strafing sideways.
- It plants its feet to fire bursts of 2–3 shots, with recoil.
- It scrambles up platform edges, flinches and squeaks when hit, and topples
  over when splatted.

### Variants

Each species has two, defined in `src/variants.js`. A banner introduces each one
the first time it turns up in a run.

| Map | Variant | What it does | How to beat it |
|---|---|---|---|
| Subway | **Bin Lid Rat** (`rat_heavy`) | Nine times the health, slow, with a double-barrelled blunderbuss: a wide scatter of small pellets that do little each and only carry about 13 m. Its dustbin lid stops 96% of damage from the front, feet included (three quarters of a katana slash) | Keep your distance and shoot its head, or get round behind it: it turns slowly. Explosions ignore the lid |
| Subway | **Sniper Rat** (`rat_sniper`) | Hangs back 20-30 m and can hit you from 55. A laser sight follows you, then stops dead and brightens, and a fast 25-damage shot comes down it | Move when it brightens, or hit it before then to spoil its aim. Once it has locked on, it will fire |
| Water park | **Piranha** (`fish_piranha`) | A minigun: spins up for half a second, then fires 22-34 balls, from up to 32 m. Being hit doesn't stop it | Cover, when you hear the barrels |
| Water park | **Pufferfish** (`fish_puffer`) | Shrieks when it sees you and sprints at you, much faster than you can run, spitting spines. Then it swells up and bursts: up to 45 damage within 4.2 m, a ring of paintballs and a big purple puddle. No gem if it does | Listen for the shriek and splat it on the way in. Running as it swells only softens the blast |
| Hangar | **Laser Alien** (`alien_laser`) | Charges up, then holds a beam on you for 2.2 s that paints whatever it crosses. Reaches 40 m | Keep running: the beam follows a little more slowly than you move. Hitting it early in its charge stops it |
| Hangar | **Warden** (`alien_warden`) | Keeps force fields on the nearest 10 aliens (two and a half times their health again) and on itself, refilling after 1.6 s without a hit, and lobs globs three at a time | Splat it first: its tethers show you where it is, and its fields fade when it goes |

How many come depends on the *threat*: seconds into the run, plus 3 for each of
your levels, so a strong build meets them sooner. The first variant starts at 80
and the second at 170-180. From then on each one's share of new enemies doubles
over 5 minutes, the number allowed at once creeps up (`most`), and their health
grows faster than the ordinary enemies' does (`TOUGHEN`). They drop bigger gems.

To add one, give it an entry in `VARIANTS`. An ordinary gun is only numbers
(`gun`); anything stranger is a small object in `ATTACKS`. `spawn 3 <id>` in the
dev console sends you some.

### Detail levels

An enemy is about 100,000 triangles, so that paint can run down it. Drawing them
is what limits how many there can be, not their AI. So `src/lod.js` works out two
simpler versions of every enemy model as it loads (about a sixth and a twentieth
of the triangles). Each is only a shorter list of triangles over the same
vertices, so paint shows on all of them and costs nothing extra. Size on screen
picks the version, so an enemy in a scope is drawn in full. Shadows always use
the simplest, and enemies over 22 m away don't cast one. 100 enemies now take
about as long to draw as 45 did before.

## Sound

All sound is synthesised at runtime with WebAudio (`src/audio.js`), so there
are no audio files. Rat shots, squeaks, chatter and splats are positioned in
3D. There's a subway room tone with a fluorescent hum, and a train rumbles past
in the distance now and then. Trains rumble, clack, whine, squeal their brakes,
chime, hiss and sound their horn, and their sound comes from the nearest point
along the train. **M** mutes, and the setting is remembered.

## How the paint works

Paint is a simple fluid. Everywhere it lives, it is stored as
`[wet volume, dried thickness, wet team, dried team]`:

- **Floor and walls** (`src/paint/surface.js`) store this in a half-float
  render target. One GPU pass per frame (only while there's wet paint) handles
  four things. New splats are injected, stretched along the ball's direction on
  glancing hits. Wet paint above a "stickiness" threshold runs down walls (the
  threshold varies smoothly by column, so drips form) and spreads into puddles on
  the floor. Then it slowly dries. The paint has its own UVs, so the base texture
  can tile. Paint reaching the foot of a wall is approximated
  as a delayed puddle on the floor.
- **Props, enemies and pickups** (`src/paint/meshPaint.js`) run the same fluid
  per vertex on the CPU. IronSmith meshes are evenly tessellated, so welded
  vertices form a good grid. Wet paint flows to lower neighbours (plus some
  sideways spread), coats as it runs, and drips that reach the ground pool on
  the floor. Only flowing vertices are stepped (24 Hz, with a global budget),
  thin films only dry (~4 Hz), and only changed 512-vertex blocks of the
  4-byte-per-vertex attribute are uploaded.
- **Shading** (`src/paint/materials.js`) turns the total thickness into a crisp
  edge, so overlapping splats merge like liquid. Wet paint is glossy, and the paint
  height bumps the normals (floors and walls), or noise ripples them (meshes).
- Splash droplets that hit the floor leave speckles.
- A coarse CPU grid per surface tracks which team owns each 0.5 m cell. This drives
  the "arena painted" bar and the under-foot effects (your paint heals and
  speeds you up, and rat paint slows you down).

## Layout

| File | What it does |
|---|---|
| `src/main.js` | Game loop, firing, spawning, hit callbacks, levelling |
| `src/world.js` | Builds a level; collision, ground height, `splat()`, turf |
| `src/levels/subway.js` | Level 1 layout: boxes, props, lights, spawns |
| `src/level/streetart.js` | The subway's graffiti, grime and posters |
| `src/level/textures.js` | Procedural base textures (tiles, terrazzo, ballast...) |
| `src/player.js` | FPS movement (pointer lock), health |
| `src/enemies.js` | Tunnel rats: rig, animation, AI (range, strafe, bursts) |
| `src/variants.js` | Each species' two variants, their special attacks, laser beams and force fields |
| `src/lod.js` | Simpler versions of the enemy models, for distance and shadows |
| `src/audio.js` | Procedural WebAudio sound effects and ambience |
| `src/trains.js` | Train lines: schedule, modular cars, doors, colliders, riders |
| `src/projectiles.js` | Everything guns fire that flies (balls, globs, bolts, needles, bolas...): gravity, drag, sub-stepped collision |
| `src/beams.js` | Instant paint beams (Long Drip), and the B.F.G.'s lock-on |
| `src/melee.js` | Sword slashes (Wet Edge): arc hits, paint, parrying rat paintballs |
| `src/clouds.js` | Lingering stink clouds (Stink Mist) |
| `src/crosshair.js` | Per-gun hip-fire crosshairs sized to the current spread, hit markers |
| `src/scope.js` | Scope lens views and reticles |
| `src/devconsole.js` | Dev console (`` ` ``) |
| `src/pickups.js` | XP gems and health jugs |
| `src/upgrades.js` | Rarity, ranks, power-ups, working out the build, level-up hands |
| `src/synergies.js` | Gun fusions and gun + power-up synergies |
| `src/effects.js` | What the stranger power-ups do (explosions, zaps, satellites, geysers, ducks, plugholes...) |
| `src/weapons.js` | Gun definitions |
| `src/gun.js` | Hopper, reloading, firing, crits, scope, reload power-ups |
| `src/weapon.js` | First-person gun model: swap, recoil, reload animation |
| `src/hud.js` | HUD, menus, level-up cards |
| `src/splash.js` | The splash and loading screen |
| `src/icons.js`, `src/gunIcons.js` | Power-up and interface pictograms; gun icons made from the models |
| `src/stats.js` | The "Your stats" list |

## Ideas for next steps

- A boss for each map
- Paint coverage milestones that trigger rewards
