# The skier: skeleton, meshes, equipment

Built from the CC0 MakeHuman base mesh by the scripts of `tools/skier/` (see the end). Runtime code: `player/skier.js` (class `Skier`) and
`player/skier/{outfits,assets,materials,topsheet,ik,pose}.js`.

## Runtime API

```js
new Skier(ctx, { outfit = 0, ski = 'allmountain', lod = 0 })   // lod 1: skier_lod.glb, 2 draw calls for the body, for everybody but the hero
await skier.init(); skier.update(dt, state); skier.setVisible(v); skier.setOutfit(i); skier.setSkis(id); skier.dispose();
skier.bones.hand_R      // THREE.Bone by name. The bones live in world space: root and pelvis.parent are identity, pelvis.position is a world position
skier.skis[0 | 1]       // left | right ski group, world space: position on the base of the ski under the boot centre, tip -Z, +Y out of the snow
skier.poles[0 | 1]      // child of hand_L | hand_R, origin in the palm, shaft along -Y
skier.grip[0 | 1]       // natural orientation of the pole in the fist (quaternion in the hand frame)
skier.bend[0 | 1].value // curvature of the ski (1/m), bends it in the vertex shader. 0.05 to 0.1 in a hard carve, about -0.01 in the air
skier.mats.snow.value   // 0..1 powder stuck to boots, trousers, gloves and jacket
skier.mats.flutter.value // amplitude (m) of the ripples of jacket and trousers in the wind, 0 to 0.0025 (set from the speed)
skier.pose              // Pose instance (pose.js); replace it to animate: anything with update(dt, state)
```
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
| wrist (`hand`) | x -40 .. 50, z ±25, y ±80 (shared with the twist bone) |

### Bind pose
Everything was modelled and draped in an **athletic stance** (the inverse bind matrices are those of this stance, not of the identity pose), so the usual skiing
positions deform the least and the folds of the clothes fall where they should. Joint angles, x unless noted: pelvis -22, spine1/2/chest -6 each, neck 6, head 24,
clavicle y ±6, upperarm 62 with z ±30, forearm 78 with z ∓8, hand -4, thigh 66 with z ±4, shin -66, foot 22 with z ∓4.
Pelvis height above the soles 0.881, 0.216 behind the boot centres; ankles 0.31 apart.

## Files (`www/assets/skier/`)

* `skier.glb`: one skinned mesh per material: `jacket hood pants racesuit skin helmet goggles_frame goggles_lens gloves boots backpack`. The race suit replaces jacket,
  hood and trousers; the backpack shows when the outfit has one. The fingers are modelled closed on the grip.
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
python sim.py            # drapes trousers, jacket, race suit, hood (cloth.c, XPBD) on the body in his stance
python skin.py           # head mesh, painted skin
python assemble.py cloth race gear   # low poly meshes, UV atlases, baked normals and masks
python export.py         # the three GLB files
node studio.mjs out.png '{"poses":[{"flex":0.4}],"views":[[-1.2,1.3,-3.2,30]],"outfit":0}'   # contact sheets under the game's own light
python cycles_check.py out_folder    # the exported GLB in extreme poses, loaded and rendered by Blender
```
Clothing details (seams, zips, pockets, colour zones) are functions of the A-pose position in `assemble.py`; rigid gear is signed distance fields in `gear.py` and
`equipment.py`, evaluated exactly at every texel while baking. Colours and ski graphics are not in the textures: `outfits.js`, `topsheet.js`.
