# The skier: skeleton, meshes, equipment

Built from the CC0 MakeHuman base mesh by the scripts of `tools/skier/` (see the end). Runtime code: `player/skier.js` (class `Skier`) and
`player/skier/{outfits,assets,materials,topsheet,ik,animator}.js` and `player/skier/anim/`.

## Runtime API

```js
new Skier(ctx, { outfit = 0, ski = 'allmountain', lod = 0 })   // lod 1: skier_lod.glb, 2 draw calls for the body, for everybody but the hero; within 12 m of the lens he gets the hero's meshes (two skiers at most)
await skier.init(); skier.update(dt, state); skier.setVisible(v); skier.setOutfit(i); skier.setSkis(id); skier.dispose();
skier.bones.hand_R      // THREE.Bone by name. The bones live in world space: root and pelvis.parent are identity, pelvis.position is a world position
skier.skis[0 | 1]       // left | right ski group, world space: position on the base of the ski under the boot centre, tip -Z, +Y out of the snow
skier.poles[0 | 1]      // child of hand_L | hand_R, origin in the palm, shaft along -Y
skier.grip[0 | 1]       // natural orientation of the pole in the fist (quaternion in the hand frame)
skier.bend[0 | 1].value // curvature of the ski (1/m), bends it in the vertex shader. Set by body.js: 0.05 to 0.13 in a hard carve, up to 0.3 across a hollow, -0.01 in the air
skier.mats.snow.value   // 0..1 powder stuck to boots, trousers, gloves and jacket
skier.mats.flutter.value // amplitude (m) of the ripples of jacket and trousers in the wind, 0 to 0.0025 (set from the speed)
skier.mats.sway.value   // Vector3, m, world: lag of hem, hood and backpack behind the chest (set from the animator)
skier.fold              // [0..1], how far he is folded up (`folded()` in ik.js): weight of the morph target `fold`, shared by every garment, his shadow and the backpack
skier.pose              // Animator (animator.js); anything with update(dt, state) will do. skier.pose.first = true forgets the past
skier.celebrate(kind)   // 'gold' | 'silver' | 'bronze' | 'record': arms in the air while he stops, then out of breath. Shown again in the replay
skier.cheer()           // a fist in the air without stopping (big trick)
skier.setFirstPerson(on) // head, hood, backpack and trunk not drawn (camera on the goggles), arms and legs are; the shadow stays whole
```
**Race day.** `setOutfit(i)` shows an outfit as it is. When a run starts (`run:start`) on a course of `sl gs dh`, duel included, the hero changes by himself into `raceKit(OUTFITS[i])`: the tight suit, a bib and racing
skis in the colours of his outfit, unless the player has chosen an outfit in the garage (storage key `outfit` set): that one is worn everywhere. `attract` and any other mode bring his own clothes back. An outfit may name its suit
(`race: { cloth, bib, ... }`), otherwise it is derived. The suit's program is compiled in the background while the menu is on, and only the atlas he wears stays in GPU memory. `skier.look` = what he has on, `skier.racing`.
`setSkis` takes the keys of `SKIS` (physics/skis.js); it follows `state.ski` by itself. `descente` also swaps in the bent poles.

## Bones

**Convention**: with every bone rotation at identity (`quaternion = 0,0,0,1`) the man stands upright, legs and arms hanging straight down along -Y,
palms against the thighs, thumbs forward. All axes are then parallel to the model: +X his right, +Y up, -Z where he looks. So for every bone:

* `rotation.x > 0` lifts a thigh, an arm or a forearm **forward** (flexion). A shin folds backwards with `rotation.x < 0`. The trunk bends forward with `rotation.x < 0`.
* `rotation.z > 0` moves a limb towards +X (right arm: abduction; left arm: use the opposite sign). The trunk leans to the left with `rotation.z > 0`.
* `rotation.y > 0` turns to the left. On a forearm or a hand it is pronation (left) or supination (right).
* Mirroring a pose: swap L and R, negate `quaternion.y` and `quaternion.z`.

| bone | parent | offset at identity (m, right side; negate x for the left) |
|---|---|---|
| `root` |  | 0, 0, 0 |
| `pelvis` | root | 0, 0.995, 0.003 (middle of the hip joints) |
| `spine1` | pelvis | 0, 0.092, 0.021 |
| `spine2` | spine1 | 0, 0.067, -0.010 |
| `chest` | spine2 | 0, 0.066, 0.008 |
| `neck` | chest | 0, 0.349, -0.037 |
| `head` | neck | 0, 0.097, -0.029 (eyes: 0, 0.038, -0.086 further; top of the helmet +0.175) |
| `clavicle_R` | chest | 0.023, 0.274, -0.052 |
| `upperarm_R` | clavicle_R | 0.179, -0.028, 0.008 |
| `forearm_R` | upperarm_R | 0, -0.273, 0 |
| `forearm_twist_R` | forearm_R | 0, -0.134, 0 (carries the end of the sleeve; give it half of the hand's roll: `twistForearms()` in ik.js) |
| `hand_R` | forearm_R | 0, -0.269, 0 (wrist; palm centre at -0.030, -0.078, -0.004) |
| `thigh_R` | pelvis | 0.109, 0, 0 |
| `shin_R` | thigh_R | 0, -0.461, 0 |
| `foot_R` | shin_R | 0, -0.464, 0 (ankle) |

**Feet**: the foot bone carries the rigid lower shell of the boot. The origin of the boot (on the sole, under the boot centre) is at `(0, -0.12, -0.07)` in the
frame of `foot_*`; the sole stands `STAND = 0.046` m above the base of the ski. With the foot at identity the sole is flat.
**Shins**: the cuff of the boot is skinned to the shin. A boot is rigid sideways, so the shin has to stay in the ski's fore-aft plane: use
`solveLeg(bones, 'L' | 'R', solePosition, skiQuaternion)` of `ik.js`, which places thigh, shin and foot from the pelvis and the skis and returns the gap left
if the pelvis is out of reach. `solveArm(bones, side, wrist, elbowDirection)` does the arms.

### Limits (degrees) that keep the clothes and the anatomy believable
| joint | range |
|---|---|
| hip (`thigh`) | x -10 .. 120, z ±35 (away from the other leg), y ±30 |
| knee (`shin`) | x -135 .. 0 |
| ankle (`foot`, forward lean of the shin) | 2 .. 40 (rest of the plastic cuff: 14) |
| spine1, spine2, chest, each | x -22 .. 8, y ±14, z ±12 |
| neck / head, each | x -20 .. 35, y ±35, z ±20 |
| clavicle | y -15 .. 25, z -5 .. 30 |
| shoulder (`upperarm`) | x -50 .. 165, z -20 .. 110 |
| elbow (`forearm`) | x 0 .. 140 |
| wrist (`hand`) | x -48 .. 48 (the ends only in a tuck and with a planted pole), z ±25, y ±80 (shared with the twist bone) |

### Bind pose
Everything was modelled and draped in an **athletic stance** (the inverse bind matrices are those of this stance, not of the identity pose), so the usual skiing
positions deform the least and the folds of the clothes fall where they should. Joint angles, x unless noted: pelvis -22, spine1/2/chest -6 each, neck 6, head 24,
clavicle y ±6, upperarm 62 with z ±30, forearm 78 with z ∓8, hand -4, thigh 66 with z ±4, shin -66, foot 22 with z ∓4.
Pelvis height above the soles 0.881, 0.216 behind the boot centres; ankles 0.31 apart.

### The fold
Skinned from that stance alone, the back of the jacket stays a straight tube and stands 13 cm off a man in a tuck. So the jacket is draped a second time in the tuck (`Body.tuck()`, `python sim.py tuck`) and the difference is shipped as one morph target, `fold`,
of `jacket hood pants backpack lod_cloth lod_pack` (`export.py`: `folded()`, `pack_down()`, `morph()`). Its weight follows hips and spine: 0 below 80 degrees between chest and thighs, 1 from 145. Sleeves have none, the arms are elsewhere every time.
`lod_gear` has an empty one because it shares its material with `lod_pack`: a material that is used with and without morph targets needs two programs. For the same reason `limbs()` keeps the target. `over_boots()` keeps the top of the boots inside the trousers at every bend of the knee.
Checked by `tests/skier-clothes.test.mjs` (under 6 cm between back and jacket in the tuck and in every folded grab).

## Animation (`player/skier/animator.js`, `player/skier/anim/`)

No clip, no key frame: everything follows from the player state, once per picture, about 0.04 ms on a desktop, without creating objects.

| file | role |
|---|---|
| `sense.js` | reads the state once and makes smooth signals of it: lean and its rate, leg length, slow snow normal, where he goes, the direction his chest is loyal to, turn phase, speed of the tricks, landing shock. Teleports are cuts (`cut`), attitudes and heights that jump melt away |
| `gestures.js` | clocks: start hut, double poling, gate about to be touched, finish. Reads `game.mode.course`, `ctx.obstacles` (kind `gate`) and `game.replay` when they exist |
| `channels.js` | the body as 43 numbers (centre of mass offset, pelvis, chest, arms, poles, offsets of the skis) and `pose({...})`, how a stance is written |
| `ground.js`, `air.js` | layers: they move the targets of the channels. Stance per ski, tuck, turn, plough, hockey stop, crouch, pole plant, windmilling, standing, hut, poling and skating, gates, finish; pop, flight, spin, flip, landing, grabs (`GRABS`) |
| `springs.js` | critically damped springs integrated exactly: same curve at 20 or 240 pictures a second |
| `body.js` | skis, then the pelvis: it goes where the centre of mass of the whole body (masses of the segments) falls where the physics has it, as far as the legs allow |
| `hands.js`, `poles.js` | loose arms with inertia, reaching for real things (ski edge, gate, goggles, a hole in the snow at a pole's length), poles as rods with inertia, kept out of the snow and of the legs |
| `rig.js` | joints: spine and neck within their range, two-bone arms, the hand turns to hold the pole and lets the rest slip, legs closed on the boots |
| `fall.js` | light ragdoll (17 points at 120 Hz on the real snow) dragged into the tumble of the physics; a ski may come off and wait near him; sits up, squats, then the living pose takes over after `recover` |

Rules worth knowing before changing anything:
* **The drawn skis lie on the snow** (`Body.#lay`). The physics only knows the middle of a ski, at the height of the snow, so an edged ski would be half buried. Seven points of its lower edge are measured against the real ground: the ski bends until
  that edge touches all along, nods with the bump under it, and rises by what was buried. The edge bites 4 mm, a flat ski shows 5 mm of its side, tips may push a little deeper into moguls. Checked by `tests/skier-animation.test.mjs`. `state.skis` stays as it is.
* **The skis are the truth.** On the snow `skier.skis[i]` equals `state.skis[i]` except for that height and what a body cannot follow (more than 17 degrees of edge beyond the lean, more than 17 cm between the feet), feet closer in the bumps, and the tips
  kept apart in a snowplough. The boot is always exactly on its ski: whatever is missing (1 to 3 cm at the end of a leg) goes into the length of the shin.
* **Balance is solved, not posed.** Give the chest more forward bend and the hips go back by themselves; keep it upright in a turn and they go inside. Do not add hip offsets, use `com: [right, up, back]`.
* The chest keeps facing `S.facing`: the direction of travel, low-passed (`HOLD` per ski). Short turns therefore separate the upper body, long ones do not, and a hockey stop leaves the chest facing down the hill.
* Pole plant: the hand of the next turn leaves when `S.next` (seconds before the edges change) falls under 0.36 s, so the tip is on the snow when the physics emits `pole`; the hole is where the particles and the track mark are.
* A ghost only has pos, vel, quat, heading, lean, flex, tuck, air, skis; everything else is optional. `lod: 1` drops gates, sway and contacts, and beyond 90 m poses 24 times a second.
* New grab: add it to `GRABS` with the joint angles of both legs; the skis follow the legs, the hand follows the ski. Aim for 0.55 m from the shoulder to the grabbed point.

Looking and measuring (real mountains, physics, autopilot and modes in Node; pictures in headless Chromium):
```
node tools/skier/sequence.mjs out.png gs '{"n":16,"t0":11,"t1":13.4,"views":["side","front"],"outfit":2}'   # contact sheet of a run; names in tools/skier/scenes.mjs
node tools/skier/studio.mjs out.png '{"poses":[{"airborne":true,"airTime":0.6,"landIn":1,"flex":0.73,"up":2,"grab":"mute"}],"views":[[2.2,2.8,2.8,34,0,2.65]]}'
node tools/skier/scan.mjs 'zermatt-' 60       # every mode and piste: boots, joint ranges (LIMITS=1), angular accelerations, hands and tips in the snow or the body, cost; TRACE=12.1,12.4 prints the solution
node --test tests/skier-animation.test.mjs
```

### First person
The lens (`camera/helmet.js`) sits a hand behind the eyes and looks lower than he does; the horizon always stays in the picture. `Hands.lens` tells the arms where it is: the wrists stay in the lower corners, one on each side of the
skis, elbows bent and below the picture (the sleeve comes up from the bottom edge), the poles point outwards (`VIEW.out/down/back` in hands.js, in the frame of the lens): under the sleeve nobody would see that the fists hold something. The head of the grip stands 3 cm out of the fist, its cap in the second colour of the pole,
and no glove is darker than `GLOVE` (skier.js). The skis run 28 cm further forward than they really are so that their tips show (`FORWARD`, animator.js). Pole plants, gates and grabs still win. `limbs()` in skier.js cuts the sleeves
and trouser legs out of the garments (another index, same vertices). No ground streaks in this view: an action camera in the sun is sharp (`ctx.motionBlur`).

## Cameras (`player/camera/`)
`television.js` (replay, menu) imagines two dozen shots and keeps the best. A shot must show him 20 % of the height of the picture on average (never under 14 %); then the sun on him, the light from the side, a far view behind him, something
at the edge of the frame and no net across it decide (`#beauty`); `#bare` looks along nine lines beside and above him and throws out shots that show nothing but near, empty snow. Tripods and helicopter film without ground streaks (`sharp`). `ground.js`: `sunny()` (shadow of the mountains, from the height data and `env.keyDir`), `vista()`, `foreground()`, and `sunnyStart()`, which `Game.attract` uses to begin the
menu film on a stretch of piste in the sun. Lenses go down to 4.6 degrees for the long shots. Near a jump the camera stands low beside the landing.

## Files (`www/assets/skier/`)

* `skier.glb`: one skinned mesh per material: `jacket hood pants racesuit skin helmet goggles_frame goggles_lens gloves boots backpack`. The race suit replaces jacket,
  hood and trousers; the backpack shows when the outfit has one. The gloves are closed fists modelled round the grip (`glove()` in `gear.py`: four fingers wrapped round the shaft, thumb closed on top of the index, strap of the pole round the wrist),
  so the pole may only lean 11 degrees in them (20 when its tip is planted, `SLIP` in `rig.js`): the wrist turns, or the pole gives way.
* `skier_lod.glb`: `lod_cloth lod_gear lod_pack lod_race`, same skeleton. Vertex colour red x 16 = palette entry (see `materials.js`). The hero also loads it: these
  meshes cast his shadow (`skier.casters`, invisible in the picture), his own meshes do not cast.
* `gear.glb`: `ski_L ski_R pole_L pole_R` plus a `library` of ski bodies per discipline, bent poles and simplified versions. Vertex colours = masks.
* `cloth_*`, `race_*`, `gear_*`, `skin_*`: `_n` tangent space normals made for tangents derived in the shader (`flipY = false`, `normalScale` 1,1), `_m` masks: R occlusion,
  G and B zone, at half size. Normals are uploaded as two channels (`RGFormat`, z rebuilt in the shader). `race_*` loads only when a race suit is worn. `skin_c` is an ordinary sRGB albedo.

## Rebuilding

`MH_DATA` = MakeHuman `data` folder, `SKIER_BUILD` = scratch folder for intermediate results, `SKIER_OUT` = output folder (default `www/assets/skier`; the atlases and the
GLB files of one build belong together, so bake elsewhere and copy everything at the end). Python with numpy, scipy, pillow and `bpy`, plus a C compiler.
```
cd tools/skier
python sim.py            # drapes trousers, jacket, race suit, hood (cloth.c, XPBD) on the body in his stance, then the jacket again in the tuck
python skin.py           # head mesh, painted skin
python assemble.py cloth race gear   # low poly meshes, UV atlases, baked normals and masks
python export.py         # the three GLB files
node studio.mjs out.png '{"poses":[{"flex":0.4}],"views":[[-1.2,1.3,-3.2,30]],"outfit":0}'   # contact sheets under the game's own light
python cycles_check.py out_folder    # the exported GLB in extreme poses, loaded and rendered by Blender
```
Ski tops are drawn by `topsheet.js`: a dark rim and a dark plate under the boot on every design, so that a ski never melts into the snow; `bricks()` (assets.js) adds plate, toe and heel piece to the light ski.

Clothing details (seams, zips, pockets, colour zones, `sleeve_folds()`) are functions of the A-pose position in `assemble.py`, and their hollows darken the occlusion mask; rigid gear is signed distance fields in `gear.py` and
`equipment.py`, evaluated exactly at every texel while baking. Colours and ski graphics are not in the textures: `outfits.js`, `topsheet.js`.
