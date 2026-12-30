# Verticale : architecture

A realistic 3D alpine ski game for iPhone/iPad, set on three **real** mountains (real elevation, real winter satellite
imagery). UI language: French. The game is plain ES modules + three.js r186 (WebGL2), **no build step, no bundler**: the
same `www/` folder runs in a browser, in a claude.ai artifact and inside the iOS app (`ios/`, WKWebView + native haptics,
motion, etc.).
`www/vendor/three/{three.core,three.module}.js` and `GLTFLoader.js` are the files of the npm package `three@0.186.0`, minified (`esbuild --minify --format=esm`), otherwise untouched:
read or debug with the originals of that package.

Target look: an ultra-realistic broadcast of a World Cup race / a freeride film. Not cartoon, not low-poly.
Target device: iPhone 13 or newer at 60 fps, landscape **and** portrait, touch first. Budget per frame at tier `high`:
< 250 draw calls, < 900 k triangles, < 300 MB GPU memory, fragment work reasonable at ~1.7 dpr.

## Layout and ownership

| Path | Role |
|---|---|
| `www/src/main.js`, `game.js`, `core/{bus,storage,math,map,mapdecode,mountain,pool,textures,warmup,materials,quality}.js` | core. Changes allowed but keep contracts; make small, surgical edits because others rely on them |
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
  `update(dt, state)`, `dispose()`. All `init()` run **at the same time** (see "Loading"): create materials first, hand them to `ctx.warm(objects)`, then await
  what you need from `ctx.load`. `ctx.map` is null until `ctx.load.map` has resolved. `dispose` must free GPU memory: players switch mountains.
* `ctx.beforeRender`: array of `(renderer, camera)` called just before the scene is drawn, for whatever camera (do not set `scene.onBeforeRender`).

## Map (`ctx.map`, `core/map.js`)

`height(x,z)` skiable surface incl. jumps, `ground(x,z)` without jumps, `normal(x,z,out,e)`, `surface(x,z,out)` →
`{piste, mogul, rock}` 0..1, `nearWeight(x,z)`, `farHeight`, `bounds`, `features`, `tree(i,out)` / `trees.count`, `json`.
Grids: `near` = 1 m Float32 heights (`data,w,h,res,x0,z0,normals(Uint8 xz),masks(ImageData)`), `far` ≈ 32 m ±16 km,
`outer` 240 m ±61 km. The GPU must use the same data so that skis touch the snow that is drawn.

### Files in `assets/maps/<id>/`
* `map.json`: `id name peak region country lat lon`, `near{x0,z0,res:2,w,h,min,q,file,masks,maskSize,sky}`, `far{…,color,masks}`,
  `outer{…}`, `trees{file,count}`, `pistes[{id,name,level:'verte'|'bleue'|'rouge'|'noire',points:[[x,z,width]]}]`,
  `courses[{id,name,discipline:'sl'|'gs'|'dh'|'park'|'free',piste,start:[x,z,heading°],finish:[x,z,heading°],gates:[{x,z,heading,width,color:'rouge'|'bleu',turn:1|-1}],medals:{gold,silver,bronze},pace:[share of the race time at each gate, 1/10000]}]`
  (gate `x,z` = centre of the passage, `width` = opening, line of poles ⟂ heading; `turn` +1 = the racer turns right
  there, around the *turning pole*, which stands at the right-hand end of the opening; -1 mirrored),
  `features[{type:'kicker',x,z,heading,length,height,width}]`, `lifts[{type:'chair'|'gondola',from:[x,z],to:[x,z]}]`,
  `buildings[{type:'chalet'|'restaurant'|'station'|'hut',x,z,heading}]`, `pois[{name,elev,x,z}]`, `attribution[]`.
* `*_h.bin`: quantised (`h = min + q*n`), predicted from six neighbours, rANS (`core/heightcodec.js`, encoder `tools/geo/heights.mjs`; the gzip files of `tools/geo/common.py` are read too).
* `near_masks.bin`: piste, mogul, rock, 32 levels, same codec, three planes one above the other (`maskSize` = [w, h] of one). `near_sky.webp`: sky visibility (AO).
* `far_color.webp` sRGB ground albedo (de-lit). `far_masks.webp` RGB = snow, rock, forest (lossless).
* `python tools/geo/pack.py` turns the output of a bake into these files (`tools/geo/bake.py` calls it).
* `trees.bin`: per tree Int16 x*10, Int16 z*10, Uint8 height*10, Uint8 seed.
* Optional fields: `pistes[].length`, `pistes[].drop` (m), `pistes[].moguls` [from, to] (m from the top), `lifts[].name`. Height samples sit exactly at `x0 + i*res`; texel `i` of every mask, colour and aux image covers
  `[x0 + i*res, x0 + (i+1)*res)` (its own `res` when the image is smaller than the grid). `near_sky` already includes the shade of the real forest canopy.
* `tools/geo/bake.py [ids]` rebuilds the maps from open data (layout in `tools/geo/sites.py`), `tools/geo/check.py` validates them. A bake writes rough medal times: run `node tools/calibrate.mjs` after it, then
  `node tools/geo/ride.mjs "map=chamonix&course=dh1"` (autopilot in the real game, props included) and `node tools/ui/bake.mjs` (menu data).

`near` ≤ 2048 samples per side at 2 m (so ≤ 4096 at 1 m). Kickers are analytic (`world/features.js`).
`world/relief.js` adds metre-scale relief in the loading worker (pure functions, no DOM, no three.js).

### Sun visibility
`world/sunmap.glsl.js` exports `terrainSun(vec2 worldXZ)` (0 in the shadow of a mountain, 1 in the sun), compiled into every
patched material. The terrain owner fills it (textures added to `ctx.u`), the sky owner multiplies the directional light by it.
`ctx.u.uSunFade` (x, y metres) = camera distances over which the forest shadows of the map take over from the shadow cascades.

### Terrain and snow
* Near ground: quadtree of instanced 16x16 blocks (`world/terrain/lod.js`, 12.5 cm cells at the skis), displaced in the vertex shader from
  the same grids as `map.height` (16 bits above the base of each 32 m tile, equal within a millimetre). Beyond: one static error-driven mesh (`rtin.js`). Both are culled in
  `ctx.beforeRender` for whatever camera draws the scene. Levels of detail follow the size in the picture: `uZoom` < 1 with a long lens. Tiers: `world/terrain/tiers.js`, overridable with `ctx.quality.terrain`.
* For other shaders: `HEIGHT_PARS` (`world/terrain/height.glsl.js`, `terrainHeight(vec2 xz)`) + uniforms `ctx.terrain.heightUniforms`.
* `ctx.terrain.condition.value` (Vector4: corduroy, fresh snow, wear 0..1) can be changed at any time.
* `ctx.tracks.addSegment(a, b, width m, depth 0..1, side, {skid, powder, metres}?)`, `addMark(x, z, radius, metres)` (landing, fall, hole),
  `clear()`. The player's own marks are recorded from `state.skis`, `land`, `pole` and `crashed`; do not add them twice.
  Any other skier: `pens = ctx.tracks.pens()` once, then `ctx.tracks.follow(pens, state)` per frame and `lift(pens)` when he is too far to matter (both skis advance together, marks begin and end tapered).
  Marks cover each other, so a strip that enters a map is repainted in the order in which the marks were made and clipped to the strip. While a course is set, the tracks of earlier skiers near its line are left out and one worn line is drawn.
  Earlier skiers (`terrain/oldtracks.js`) steer: no turn under 9 m, never across the slope; each has a rank, and `CROWD` in `tracks.js` shows fewer of them in the morning, at night and in snowfall. The marks of the two skis of one skier never overlap: where they would, they become one band (`tests/tracks.test.mjs` looks for the bars of a ladder). The living holiday skiers (`Traffic`, `modes/companion.js`) steer by the same rules, 10 m at least, and hold to one side for somebody faster.
* Relief is added by `applyRelief()` (`world/relief.js`) while loading; moguls follow the frame of the pistes (`world/terrain/pisteframe.js`), corduroy the smoothed line of each run (`centreline()`, `lateral()` in `terrain/build.js`, read by `groomed()` in the shader: marks along the run take its `frame`, never the turned world position, which shears in a bend).
* Detail textures: `tools/snow/gen_textures.py` -> `assets/snow/`. `forest` is a wood seen from across the valley, put together from the impostors of `assets/nature` (run it again after a change of the trees); `cliff` holds a tone where the others hold a height. Far ground: texture array, layer 0 colour + snow, then slope, rock, forest (`farGround()` in the shader hides the ASTC layout).
  Far woods stand upright and face the camera (steps of ten degrees around, seven up and down, so that a tree seen from above is shorter and not a streak); every tree of the picture has its own number (`t.a`): the ones in front wear the snow; clearings, avalanche corridors, roads and towns come from the colour map.
  Past a kilometre (true metres, whatever the lens) the wood is told by its stands, not by its trees: tones per stand, light by the slope itself, snow where a dozen trees are missing; only noises of 300 to 900 m may be used there, a 61 m tile shows.
  `houses()` stands chalets and single spruces on the valley floor: one lot every 30 m, a ray from the ground to the eye through the lots it crosses, a second one to the sun for their shadows. What decides that a house is there is read at the centre of its lot (`settled()`), never at the pixel: that is what used to tear them. It reads textures only where the ray meets a house or a tree.
* Rock: one plane of the projection wins nearly everywhere (blended pictures look like paste); the edge of the snow is a lip a hand thick whose direction and distance come from the screen derivatives of `edge1`, which leaves out the grain. `scatterRocks` adds small stones along the
  edges of the outcrops (under half a metre, no obstacles, drawn up to about 100 m). `srf.wood` (woods and bare rock) takes part of the blue out of the light of the shade and adds the answer of the snowfields.
* Jumps (`kickerarrays.js`): rounded lip, wall in courses, attribute `cut` = metres along the wall, metres above its foot, share of the way down. The wall gets the light of the snow in front of it (`WALL_BOUNCE`), looked up in the shadow maps at two places. The mesh carries no paint: the lines on a jump are sprayed by `dressKickers()`.
* Two texture reads that no ground pixel makes: the slowest noise (`big`, 420 m) comes from the vertices of the near ground (`BIG_VERTEX`), the light of the sky and of the snow around from nine numbers per colour (`uShade`, `shadeLight()`), which `Terrain.#shade()` fits to `scene.environment` each time the sky changes.
* Shadow casters: each near cascade has its own coarse grid; the widest cascade holds no ground (the sun map does that) and no skier who is already in a nearer one (`world/sky/casters.js`; it also gives them one depth material without a picture: the shared one of three.js would keep the painted skis of a skier who has left in GPU memory).
* `LOWQ` (tier low) in the terrain shader: one shadow comparison instead of four, two reads for the slope of a track instead of four, one layer of wind instead of two, chopped snow up to 110 m instead of 160, no second picture in the woods, one size of rock less where two would be mixed.

### Forest and rocks
`world/nature/scatter.js`: instances live in one float texture; every view (camera, each shadow cascade) owns an index texture filled in
`onBeforeRender` / `onBeforeShadow`, so any camera works, also while the game is paused. Trees: close mesh (within a dozen metres of the lens, side
shoots at their natural size), near mesh, mid mesh, impostor (8 azimuths x 2 elevations); the levels change bough by bough, never by dither without MSAA; undergrowth (saplings, bushes, stumps, logs) and rocks have their own sets. `ctx.vegetation.shake(x, z, strength 0..1)` swings the
nearest tree and drops its snow (called by itself on a `crash` with cause `tree` and when the skier brushes the boughs). Assets are baked by
`tools/nature/{branches,trees,rocks}.py` (bpy + Cycles; needs `pip install OpenEXR`), see the usage line of each script.

## Loading
Nothing waits for something it does not need. `core/early.js` (first module of the page) guesses the mountain and starts `openMountain(id, quality)` while the rest
of the code arrives; `index.html` lists every module (`node tools/preload.mjs` after adding or renaming a file, checked by `tests/boot.test.mjs`).
* `core/pool.js`: up to 4 workers, `run(task, data, {transfer, lane, last, urgent, on, group})`; the jobs are pure functions in `core/jobs/*`. Heavy work belongs there.
  Every job ends: a worker that does not start is replaced, one that dies rejects its job, `cancel(group)` ends the jobs of a group.
* The decoding of the heights, the relief and the far mesh run in WebAssembly (`core/jobs/ground.js`, source `tools/wasm/ground.c`), bit for bit like the JavaScript they stand
  for, which Node uses and which takes over where WebAssembly cannot start: change both together (`tests/ground.test.mjs` compares them).
* `core/mountain.js`: everything a mountain gives, as promises: `json meta map shape mesh lateral nature shade layers(astc)`; `ctx.load` = these + `lit` (the sky is
  ready), `sunDir`. The near grid stays in its worker until the forest, the rocks, the old tracks and the jumps are placed on it. One mountain at a time: opening
  another one, or `giveUp(m)`, ends its downloads and jobs. After the load `ctx.load` only keeps `map json nature sunDir`: do not look for the arrays later.
* `core/bytes.js`: every binary file (.bin, .glb) and every picture read by a worker is fetched by `bytes()` / `unpacked()` (gzip is recognised by its first bytes, whatever the name), JSON of the mountains by `json()`. A download that fails or receives nothing for 20 s is tried twice more; then a `LoadError`. `core/gltf.js` sends three's own `GLTFLoader.load()` there too.
* `core/textures.js`: `shared()` / `packed()` / `drawn()` return the THREE texture at once (materials can compile) and fill it from a worker. With `encode: 'rgb' | 'rgba'`
  it is packed in ASTC 4x4 there (`core/jobs/astc.js`, SIMD version `astc.wasm` built by `tools/wasm/build.sh`): a quarter of the memory. `?tex=plain` switches it off.
* `core/warmup.js`: `ctx.warm(objects)` requests the programs of new materials, shadow pass included, as soon as they exist; the loading screen goes away once all are
  ready and everything has been drawn once. Programs stay for the session. A mode that brings its own materials should call it too.
* The same mountain at another time or in another weather only rebuilds sky, props and particles (`Terrain.relight()` recomputes the shadows of the mountains).
* **When it fails.** `game.loadWorld()` rejects with a `LoadError` (`core/errors.js`) whose `kind` is `network` (a file did not arrive), `stalled` (nothing has moved for a
  minute), `worker`, `internal`, or `aborted` after `game.cancelLoad()` (say nothing then). `startRun()` and `attract()` reject the same way when they had a mountain to load.
  The same call can simply be made again. The world on the screen stays until every file of the new one has arrived: up to there a failure or a cancel leaves
  `game.world` as it was; after that it is null and a world must be loaded before anything else. `onProgress` goes from 0 to 1 and never back.
* `await game.relight(time)`: another hour over the frozen picture (photo mode); sky, lights, mountain shadows and windows change, the run stays. Same errors; a file that does
  not arrive changes nothing. The loop draws nothing meanwhile.
* Lost graphics memory (`webglcontextlost`): the page starts again one tier lower (`strain` in `core/quality.js`); after three losses in two minutes it shows the splash with its
  button instead. A memory warning of iOS (`native:memory`) drops decoded music, photo targets and one level of the governor, and counts as strain too.
* Measures: `?perf=1` prints one line `[verticale] load ...` (name start+duration, `(w)` = in a worker). `node tools/download.mjs` (weight of a first visit, 25 MB at most),
  `node tools/gpumem.mjs [query] [--all] [--switch]` (GPU memory by system), `node tools/frame.mjs [query] [--objects]` (calls and triangles by pass),
  `node tools/reads.mjs [query]` (fragments and texture reads per pixel, by system), `node tools/glcheck.mjs` (samplers left unset, GL errors: run it after any shader change, WebKit is stricter than Chrome).

## Player state (`game.physics.state` = `ctx.player`)

Fields as created by `createSkierState()` in `player/physics.js`:
`pos` (snow contact point between the feet), `vel`, `quat` (ski frame: -Z ski tip, +Y snow normal), `normal`, `heading`
(ski direction), `speed` m/s, `edge` signed rad (+ = turning right), `lean` signed rad (+ = body inclined right), `skid` rad
(velocity vs skis), `flex` 0 extended..1 fully compressed, `tuck` 0..1, `brake` 0..1, `load` g on the legs, `airborne`,
`airTime` s, `air{yaw,pitch,roll}` accumulated trick rotation (rad), `grab` null|name, `spray` 0..1, `spraySide` -1|1,
`surface{piste,mogul,rock,powder}`, `crashed`, `crashTime`, `pole{side -1|0|1, phase 0..1}`, `distance`, `time`,
`skis[2]{pos,quat,edge,load,contact}` (0 = left, 1 = right).
`physics.reset(x,z,headingDeg,speed)`, `physics.step(dt,input)` at a fixed 120 Hz. Pure JS + three math only: it must run in Node.

Physics API: `physics.configure({ski, assist, snow})` at any time: `ski` = key of `SKIS` (`player/physics/skis.js`: `slalom geant descente
allmountain freeride freestyle`; `skiForDiscipline(discipline)` maps a course to its ski), `assist` 0 simulation..1 forgiving (default 1),
`snow` `{ice, slush, fresh}` 0..1 each. `physics.recover(x?,z?,headingDeg?,speed?)` puts a crashed skier back on his skis (by itself ~1 s after he
comes to rest unless `configure({autoRecover:false})`).
Extra state fields: `com` Vector3 centre of mass (rotations in the air turn around it, so aim cameras at it), `velCom`, `wobble` 0..1 loss of
balance, `push` 0..1 poling/skating effort and `pushPhase` 0..1 of its cycle, `wedge` rad half-angle of a snowplough, `crouch` 0..1 jump
being loaded, `carve` 0..1 how clean the turn is, `curve` 1/m signed
curvature of the path (+ = right), `surface.ice`, `landIn` s until touchdown, `turnCap` 1/m tightest turn available now, `ski` = the SKIS entry, `crashKind`.
Per ski: `quat` is the real attitude of the ski, edge roll and snowplough angle included; `edge` repeats the roll; `load` is its share of `state.load`.
`rise` 0..1 getting up after a fall (`riseTo` = the heading he will take): he does it while still sliding, 1.7 to 2.4 s after the fall, sooner on a tap.
`physics.way = { path, gates, next(), keep }` tells the help (`player/physics/help.js`) what the run is: it leans the skier a little into the next gate, back to the piste, round a trunk. Modes set it in
`Mode.way()`; null = no help (rivals, tests). Everything the help does fades with `assist` and is absent at 0. `physics.check` 0..1 = he is checking his speed by himself.
Autopilot: `createAutopilot(getState, course, piste, {skill 0..1, style:'race'|'free'|'park', seed})` returns `pilot(dt, input)`, to call once per physics
step; `pilot.path`, `pilot.progress`, `pilot.finished`. Medals come from simulated people (`tools/feel/`, see `docs/FEEL.md`): run `node tools/calibrate.mjs` after any change of a course or of the
physics. `tools/headless-map.mjs` loads the real mountains in Node (tests, tools).
Signs: `skid` + = skis pointing right of the velocity, `air.yaw`/`spin` + = clockwise seen from above (to the right), `air.pitch`/`flip` + = nose up (backflip), `air.roll` + = leaning right.
Obstacle fields: `r` radius m, `top` = height above the ground in m (absent = infinitely tall), `kind`.

Input state: `{steer -1..1, tuck 0..1, brake 0..1, jump bool (hold to load, release to pop; spin/flip given while loading wind the trick up), spin -1..1, flip -1..1, grab, hand bool (a thumb rests on the screen)}`.

## Props (`ctx.props`)
`setCourse(course|null)`, `hitGate(i, side -1|1, speed m/s)`, `startWand(open)` (also follows `run:countdown` / `run:go`; `openGate()` = `startWand(true)`), `setLabels(bool)` peak
names (`?labels=1` in captures). The crowd reacts to the distance of the skier and to `run:finish`; the timing board shows `game.mode.hud().time`. Everything solid is one
`BatchedMesh`, the people another; poles, cloth, nets, dye, ropes, halos and smoke are one draw each. Models are written in Python: `tools/props/build.py` (textures: `textures.py`).
Whatever stands in the snow gets a disc of `world/nature/settle.js` (`yard.settled.add(x, y, z, { r, core, heap, lumps, prints, shade })`, trees by themselves): it multiplies the terrain already drawn by the light
of the shaped snow, so its colour always agrees. The dye of the course crew (`DyeBuilder` in `props/ribbons.js`: `line`, `bar`, `spot`) multiplies too: grooves, shadows and lamps show through it, it fades at both ends, stops at the lip of a jump, never hides the snow (it saturates at 0.7, a quarter less close to the lens), and is wiped where `ctx.tracks` holds the mark of a ski; `brows()` says where marks cross the race line before jumps and rolls. Cloth (`Kit.cloth`) reads the right way round from both sides. Snow on the boughs (`cushion()` in `tools/nature/trees.py`) only lies where a bough is flatter than about 45 degrees and has random numbers of its own: changing it never changes the shape of a tree, which the impostors must match. `trees.glb` and `models.bin` are stored as `planes()` (undone by `world/nature/planes.js`), a third lighter once packed. After any bake of models (props, nature, skier): `python tools/squeeze.py`, a lossless recompression that keeps the first visit under its budget.
While the camera is behind the racer in the start hut only its low walls are drawn. Obstacles of gates carry `gate` (index) and `side`; nets and boards are `net`, pylons, masts and signs `post`.

## Events (`ctx.bus`)

`takeoff {speed}` · `land {impact m/s, airTime, clean 0..1, rotation:{yaw,pitch}}` · `crash {speed, cause}` · `recover` ·
`gate {index, ok, split, missed}` · `gatehit {index, side, speed}` · `pole {side}` · `trick {name, points}` ·
`run:start {mode, course}` · `run:countdown {n}` · `run:go` · `run:end {…results}` · `ui:tap`.

## Debug URL and captures

`node tools/shot.mjs out.png "<query>" [w h dpr timeout]` runs the real game headless (software GPU) and saves a frame.
Query: `map course mode piste time weather q`, `t` seconds skied by the autopilot before the picture, `at=x,z,heading,speed`
start override, `cam=x,yAboveGround,z,tx,tyAboveGround,tz[,fov]` fixed camera, or `rel=right,up,forward[,fov]` camera
relative to the skier looking at them, `camera=chase|fpv|…`, `ui=1` to include the interface, `frames`.
Runs: `skis rival skill=0..1 from=metres step=n auto=0` (no pilot), `countdown=1` keeps the start sequence (skipped otherwise), `end=1` finishes the run,
`replay=s` films the run again and stops after s seconds, `attract=1` shows the menu backdrop.
Always **look** at your captures (Read tool on the PNG) and iterate: visual quality is judged from them.
`npm test` runs `tests/*.test.mjs` (node --test, no browser).

## Light, air and units (`world/sky*`, `core/post*`)
**Unit**: 1.0 = radiance of a white matte surface facing the clear noon sun, so that sun has an irradiance of about pi. All times of day stay in this scale
(night is lifted to fit); the exposure and the filmic table of `core/post/grade.js` do the rest. **These units have not changed**, the exposure has: the camera meters the snow
(`METER`: 48 places on the snow within 25 m of the skier for 70 to 90 %, the whole picture for the rest) and makes up for part of its distance to `look.key` (60 % of the stops, 45 % in deep shade) on top of `look.exposure`, within `look.adapt`. So a run in the sun gets about 1.0, a run in
the shade up to 2.9 even in front of a sunlit bowl, which is held back with the bloom pyramid; its white balance takes `look.balance` of the blue out of the snow it meters; it drifts in about a second and jumps after a cut (`ctx.post.snap = true` forces it). In the picture, 8-bit luma: snow facing the clear sun 225..235 in the middle with its relief between 195 and 248, snow in the
shade 130..155 with a saturation under 0.18, glints and lamps burn out; `RE_Direct_Terrain` deepens the relief of snow that the sun hits from the front; keep the radiance of sunlit snow between 0.5 and 1.0 and do not brighten a material to make it look white. `look.clarity` deepens local relief with the bloom pyramid (absent on tier low). Everything is drawn in linear HDR to a half-float target: never tone map or encode in a material.

* Lit materials (`MeshStandard/Physical/Lambert/Phong`) patched by `ctx.materials` get, with no other work: the key light (`directionalLights[0]`, sun or
  floodlights) times `keyVisibility()`, the moon at night (`directionalLights[1]`), sky + snow bounce through `scene.environment` (no ambient or hemisphere
  light exists; do not add any), and `applyAerial()`. Shadows apply whatever `receiveShadow` says; `material.defines.NO_KEY_SHADOW = 1` opts out. `castShadow` works as usual.
* Custom shaders with `fog: true` or the chunk text can call: `applyAerial(rgb, cameraToPoint)`, `keyVisibility(cameraToPoint, worldNormal)` (0..1: cascades x mountains, or x
  floodlight pools at night), `keyShadow(...)` (cascades only), `skyVeil(dir)`.
* Uniforms in `ctx.u`: `uSunDir` direction to the **key light**, `uSunColor` its irradiance (radiance of lit white = `uSunColor / pi`), `uSkyColor` radiance of a white
  horizontal surface in the shade, `uFogColor` colour of the distance, `uFogDensity` 1/m, `uWind` m/s, `uAir*` air, `uVeil*` weather veil, `uShadow*` cascades.
* `ctx.env`: `sunDir` (sun or moon in the sky), `keyDir`, `keyColor`, `skyColor`, `night`, `visibility` (m), `wind` (Vector3 m/s), `snowfall` 0..1, `azimuth`, `elevation`.
* The **alpha** of the scene picture is what the motion streaks leave alone: opaque things write 1, the ground writes `1 - groundStreak()` (`world/sky/shadow.glsl.js`: snow of the plane under him, not within reach of his ski tips, little on
  rock, nothing on banks). Anything see-through that should streak with the ground behind it keeps that alpha (`blendSrcAlpha: Zero, blendDstAlpha: One`, like the spray). There are no streaks while he is down after a fall.
* `fx` given to `post.render`: `speed` 0..1 ground streaks (skier stays sharp), `impact` 0..1 colour split + darkening, `fade` 0..1 (1 = black), `focus` metres (depth of field) or null.
* Where the sun stands is chosen per mountain and hour in `SUNS` (`world/sky/presets.js`: azimuth, elevation, and the elevation that gives the light its colour): every run has direct,
  raking sun on about half of its length or more. `node tools/sky/suns.mjs` prints the shares, `node tools/sky/suns.mjs <map> az0,az1 el0,el1` looks for better places, `tests/light.test.mjs` checks them after a change of a run.
* Snowfall and fog by day (`WEATHER`): the veil is as bright as the snow (5 to 10 %), the key light gives a third of the light from straight above and its shadow maps are coarse on purpose: a soft dark place under things, no shadow. `night` holds the values of the night.
* Night: `flood.js` bakes the pools of light under the masts (2 to 3 stops between a pool and the gap to the next), `beams.js` draws the shafts of the lamps in snow and fog, `veil()` lights the air above the lit runs.
* The post passes ignore values below 0 or above 64 and replace a pixel with a channel at zero by its neighbours: a broken sample cannot spread, but fix it at its source.
* Skies are cut from CC0 photographs by `tools/sky/bake_clouds.py`. The sun of a photograph never stands where ours does: nothing of it may be left, neither glow nor hole (`behind()`, `held()`); the script measures its own
  pictures into `tools/sky/clouds.json`, which `tests/light.test.mjs` reads, so bake again after any change. Behind a long lens `sky/dome.js` adds the detail that the photograph lacks (`vLens`, by the angle of view alone, never by the pixels of the screen); the home view must stay at 0. Stars by `tools/sky/bake_stars.py`.

## Particles and sound
`ctx.particles`: spray of the player, the duel rival and the holiday skiers comes by itself from their state (`skis[i].pos/quat/edge/load/contact`, `spray`,
`spraySide`, `skid`, `wedge`, `surface.powder`). `burst(pos, kind, strength = 1, dir?)` with kind `puff land crash hockey powder pole gate tree cloud
avalanche`; `addSkier(state)` / `removeSkier(state)`; `clear()` after a teleport. Weather comes from `ctx.env.snowfall` and `ctx.env.wind`.
The living particles are sent back to front just before each picture (`#arrange`), each with the share of sunlight left at its depth of the cloud. In the shade they take the colour of the
ground: `#probe` reads the environment map in four directions once the sky is ready. In its first half a puff is eaten into by a rising threshold on the *dissolve* channel of the atlas
(`tools/fx/bake_atlas.py`); then it spreads and dissolves as a whole towards the light of the piste, and `#arrange` puts out the ones that are left alone (`COMPANY`): no cotton wool behind the skis. Snow in the air is never darker than the piste:
the vertex shader works out the light of the ground below (`groundLight`) and what a cloud may send back in times that light (`vTone`; less by day, when the piste is nearly white already), the fragment shader keeps the relief around that mean. At night `#light` adds the moon. `particles.blast = { x, z, amount }` sweeps snow along the ground (the avalanche uses it). Falling flakes are single quads, never sheets with a border.
A ski that merely runs leaves a band of dust (`CLINGS`, laid down by the metre, lit like the ground under it) and single grains, never a puff: puffs come in with `full`, which follows the flow of snow slowly (a quarter of the full flow and
a few tenths of a second), thin and lit half by the ground at first (`THIN`), always in numbers that touch each other. `tests/fx.test.mjs` skis three runs and fails if a puff hangs behind a gliding skier.
`modes/avalancheFx.js` also lays the shadow of the cloud over the slope, ahead of the wall: a sheet that only the shadow maps see, with a clean edge (a dithered one turns into dashes on a small map), and a painted border a dozen metres
wide that multiplies the ground by (light left / light there was) and stops where the shadow maps take over. Its lumps of snow leave grooves with `ctx.tracks` and are shaded from `ctx.particles.u.uSnowAmb`.
The first time the front comes within 40 m the follow camera runs round to the front for a second and a half, in slow motion (`Chase.lookBack`); not with "mouvements réduits". The powder on the lens (`.danger` in `css/ui.css`) comes from `tools/ui/frost.py`.
Its shaders evaluate `applyAerial()` and `keyVisibility()` in the **vertex** stage: keep those two free of `gl_FragCoord` and `discard` (derivatives read as 0).

`ctx.audio`: `play(name, {gain, rate, pan, delay, at})`, `setScene('menu'|'run'|'results'|'silent')`, `setDanger(0..1)`, `setExternalMusic(on)`, `duck()`; names in
`core/audio.js`. Race events, pause, settings and phases are picked up from the bus. Loops and score are baked by `tools/audio/*.py` into `assets/audio` (budget 4 MB);
`tools/audio/check.py` measures them and `tools/audio/render.mjs` renders a whole simulated run through the real engine to a WAV file.
