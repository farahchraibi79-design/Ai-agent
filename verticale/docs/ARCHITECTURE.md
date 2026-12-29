# Verticale : architecture

A realistic 3D alpine ski game for iPhone/iPad, set on three **real** mountains (real elevation, real winter satellite
imagery). UI language: French. The game is plain ES modules + three.js r186 (WebGL2), **no build step, no bundler**: the
same `www/` folder runs in a browser, in a claude.ai artifact and inside the iOS app (`ios/`, WKWebView + native haptics,
motion, etc.).

Target look: an ultra-realistic broadcast of a World Cup race / a freeride film. Not cartoon, not low-poly.
Target device: iPhone 13 or newer at 60 fps, landscape **and** portrait, touch first. Budget per frame at tier `high`:
< 250 draw calls, < 900 k triangles, < 300 MB GPU memory, fragment work reasonable at ~1.7 dpr.

## Layout and ownership

| Path | Role |
|---|---|
| `www/src/main.js`, `game.js`, `core/{bus,storage,math,map,map.worker,materials,quality}.js` | core. Changes allowed but keep contracts; make small, surgical edits because others rely on them |
| `www/src/world/{terrain,tracks,relief,features}.js` + snow GLSL | terrain + snow |
| `www/src/world/{sky,atmosphere.glsl}.js`, `core/post.js` | light, sky, weather, shadows, post |
| `www/src/world/{vegetation,rocks}.js`, `assets/nature/` | trees, rocks |
| `www/src/world/props.js`, `world/props/*` | man-made things |
| `www/src/player/{physics,autopilot}.js`, `tests/` | dynamics |
| `www/src/player/{skier,cameraRig}.js`, `assets/skier/` | character, animation, cameras |
| `www/src/modes/*`, `www/src/ui/*`, `www/css/*`, `core/input.js` | game rules, interface, controls |
| `www/src/fx/*`, `core/audio.js` | particles, sound |
| `www/assets/maps/<id>/`, `tools/geo/` | baked mountains and the Python pipeline |
| `ios/`, `core/native.js`, `.github/workflows/` | native app |

Rules: only edit files you own. If you need something from another area, use the contract; if a contract must change, make
the smallest backwards-compatible addition and mention it in your final report. No new runtime dependencies, no CDN, no
remote fetch at runtime. Nothing in the code or assets may contain third-party trademarks (brands on skis, race names).

## World frame

Metres. `+x` east, `+z` south, `+y` up (real elevation, e.g. y = 2400). Heading ψ is a compass angle (0 = north = -Z,
90° = east = +X): forward = `(sin ψ, 0, -cos ψ)`, right = `(cos ψ, 0, sin ψ)`, and `object.rotation.y = -ψ` turns a model
that faces **-Z**. Every model faces -Z, +X is its right-hand side. Radians in code, degrees in JSON.

## Context (`ctx`)

`{ game, params, renderer, scene, camera, u, storage, native, bus, quality, materials, env, focus, input, map, obstacles,
audio, post, sky, terrain, tracks, vegetation, rocks, props, particles, player }`

* `ctx.u`: uniforms shared **by reference** by all materials: `uTime uSunDir uSunColor uFogColor uFogDensity uFocus uWind`. The
  sky owner may add more (they must be created in `game.js` or before the first material compiles).
* `ctx.materials.patch(material, {uniforms, vertexPars, vertex, fragmentPars, fragment, key})`: **every** lit/fogged material
  must go through it (`patchTree(root)` for loaded models). Gives shared uniforms + aerial perspective + shadow cascades.
* `ctx.env`: `{ time:'morning'|'noon'|'afternoon'|'sunset'|'night', weather:'clear'|'snow'|'fog', sunDir }`.
* `ctx.focus`: position of the action (skier).
* `ctx.quality`: a tier object from `core/quality.js`.
* World systems (`sky terrain tracks vegetation rocks props particles`): `constructor(ctx)`, `async init()`,
  `update(dt, state)`, `dispose()`. `init` order: sky, terrain, tracks, vegetation, rocks, props, particles.
  `dispose` must free GPU memory: players switch mountains.

## Map (`ctx.map`, `core/map.js`)

`height(x,z)` skiable surface incl. jumps, `ground(x,z)` without jumps, `normal(x,z,out,e)`, `surface(x,z,out)` →
`{piste, mogul, rock}` 0..1, `nearWeight(x,z)`, `farHeight`, `bounds`, `features`, `tree(i,out)` / `trees.count`, `json`.
Grids: `near` = 1 m Float32 heights (`data,w,h,res,x0,z0,normals(Uint8 xz),masks(ImageData)`), `far` ≈ 32 m ±16 km,
`outer` 240 m ±61 km. The GPU must use the same data so that skis touch the snow that is drawn.

### Files in `assets/maps/<id>/`
* `map.json`: `id name peak region country lat lon`, `near{x0,z0,res:2,w,h,min,q,file,masks,aux}`, `far{…,color,masks}`,
  `outer{…}`, `trees{file,count}`, `pistes[{id,name,level:'verte'|'bleue'|'rouge'|'noire',points:[[x,z,width]]}]`,
  `courses[{id,name,discipline:'sl'|'gs'|'dh'|'park'|'free',piste,start:[x,z,heading°],finish:[x,z,heading°],gates:[{x,z,heading,width,color:'rouge'|'bleu',turn:1|-1}],medals:{gold,silver,bronze}}]`
  (gate `x,z` = centre of the passage, `width` = opening, line of poles ⟂ heading; `turn` +1 = the racer turns right
  there, around the *turning pole*, which stands at the right-hand end of the opening; -1 mirrored),
  `features[{type:'kicker',x,z,heading,length,height,width}]`, `lifts[{type:'chair'|'gondola',from:[x,z],to:[x,z]}]`,
  `buildings[{type:'chalet'|'restaurant'|'station'|'hut',x,z,heading}]`, `pois[{name,elev,x,z}]`, `attribution[]`.
* `*_h.bin`: quantised (`h = min + q*n`), plane-predicted, zigzag varint, gzip. See `tools/geo/common.py: write_heights`.
* `near_masks.png` RGB = piste, mogul, rock. `near_aux.png` RGB = piste direction x,z (0..255 ↔ -1..1), sky visibility (AO).
* `far_color.jpg` sRGB ground albedo (de-lit). `far_masks.png` RGB = snow, rock, forest.
* `trees.bin`: per tree Int16 x*10, Int16 z*10, Uint8 height*10, Uint8 seed.

`near` ≤ 2048 samples per side at 2 m (so ≤ 4096 at 1 m). Kickers are analytic (`world/features.js`).
`world/relief.js` adds metre-scale relief in the loading worker (pure function, no imports beyond `core/math.js`).

### Sun visibility
`world/sunmap.glsl.js` exports `terrainSun(vec2 worldXZ)` (0 in the shadow of a mountain, 1 in the sun), compiled into every
patched material. The terrain owner fills it (textures added to `ctx.u`), the sky owner multiplies the directional light by it.

## Player state (`game.physics.state` = `ctx.player`)

Fields as created by `createSkierState()` in `player/physics.js`:
`pos` (snow contact point between the feet), `vel`, `quat` (ski frame: -Z ski tip, +Y snow normal), `normal`, `heading`
(ski direction), `speed` m/s, `edge` signed rad (+ = turning right), `lean` signed rad (+ = body inclined right), `skid` rad
(velocity vs skis), `flex` 0 extended..1 fully compressed, `tuck` 0..1, `brake` 0..1, `load` g on the legs, `airborne`,
`airTime` s, `air{yaw,pitch,roll}` accumulated trick rotation (rad), `grab` null|name, `spray` 0..1, `spraySide` -1|1,
`surface{piste,mogul,rock,powder}`, `crashed`, `crashTime`, `pole{side -1|0|1, phase 0..1}`, `distance`, `time`,
`skis[2]{pos,quat,edge,load,contact}` (0 = left, 1 = right).
`physics.reset(x,z,headingDeg,speed)`, `physics.step(dt,input)` at a fixed 120 Hz. Pure JS + three math only: it must run in Node.

Input state: `{steer -1..1, tuck 0..1, brake 0..1, jump bool (hold to load, release to pop), spin -1..1, flip -1..1, grab}`.

## Events (`ctx.bus`)

`takeoff {speed}` · `land {impact m/s, airTime, clean 0..1, rotation:{yaw,pitch}}` · `crash {speed, cause}` · `recover` ·
`gate {index, ok, split}` · `gatehit {index, side, speed}` · `pole {side}` · `trick {name, points}` ·
`run:start {mode, course}` · `run:countdown {n}` · `run:go` · `run:end {…results}` · `ui:tap`.

## Debug URL and captures

`node tools/shot.mjs out.png "<query>" [w h dpr timeout]` runs the real game headless (software GPU) and saves a frame.
Query: `map course mode piste time weather q`, `t` seconds skied by the autopilot before the picture, `at=x,z,heading,speed`
start override, `cam=x,yAboveGround,z,tx,tyAboveGround,tz[,fov]` fixed camera, or `rel=right,up,forward[,fov]` camera
relative to the skier looking at them, `camera=chase|fpv|…`, `ui=1` to include the interface, `frames`.
Always **look** at your captures (Read tool on the PNG) and iterate: visual quality is judged from them.
`npm test` runs `tests/*.test.mjs` (node --test, no browser).
