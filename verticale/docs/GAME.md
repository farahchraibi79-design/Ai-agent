# Verticale : game design and UI contract

## Fantasy
You are a skier (a man, third person by default) on real Alpine mountains. The pleasure is the carve: weight, speed, snow.
Everything else (races, tricks, progression) is a reason to do one more run. A first-time player must be linking turns
within 20 seconds, with one thumb.

## Modes (`www/src/modes/`)
| id | Name in the UI | Rules |
|---|---|---|
| `free` | Descente libre | any piste or off-piste, no clock; score for speed, carving, jumps, close passes, linked turns; other skiers on the slope |
| `sl` `gs` `dh` | Slalom, Géant, Descente | start hut, countdown beeps, gates, splits against record/gold, missed gate = +2 s penalty (five misses in a row = disqualified, three when the help is under 0.5; restart offered), finish area, medal |
| `park` | Freestyle | snowpark: spins, flips, grabs, combo multiplier, landing quality, score and medals |
| `avalanche` | Avalanche | start above a breaking slab, outrun a roaring powder front to the valley, distance and survival time |
| `duel` | Duel | parallel race against a rival (autopilot skill) or against your own ghost |
| `school` | École de ski | interactive 5-step lesson: glide, turn, carve, brake, jump |

## Catalog and career
`modes/catalog.js`: static data: `MOUNTAINS` (id, name, peak, tagline, drop, unlock), `DISCIPLINES`, `SKI_SETS` (id, French name,
physics ski id from `SKIS`, stats 0..10, unlock), outfits come from `player/skier/outfits.js`.
`modes/career.js`: persistent profile through `storage`: `{ xp, level, medals:{[map/course]:'gold'|'silver'|'bronze'}, records:{[key]:{time|score, date, ghostKey}},
totals:{runs,distance,drop,topSpeed,airTime,crashes,tricks}, unlocked:[ids], challenges:[{id,text,progress,goal,done}] }`, with
`career.finish(results)` returning `{ xp, levelUp, unlocked[], newRecord, medal, challengesDone[] }`. Save format is versioned.

## Game API used by the UI
* `await game.loadWorld(mapId, {time, weather}, onProgress)`; `game.world` = `{id,time,weather}` or null.
* `game.startRun({mode, map?, course?, piste?, skis, rival?, autopilot?})`, `game.restart()`, `game.quitToMenu()`,
  `game.pause()`, `game.resume()`, `game.paused`, `game.phase`: `'menu'|'countdown'|'run'|'finished'|'replay'|'photo'`.
* `game.attract(mapId?)`: menu backdrop: the live 3D world with the skier free-skiing on autopilot, filmed by TV cameras.
* `game.startReplay()` / `game.stopReplay()`: last run seen by TV cameras, with slow motion on jumps.
* `game.mode.hud()` is polled every frame and returns a reused object:
  `{ time, countdown, speed (km/h), altitude, progress 0..1, gate, gates, missed, penalty, split:{delta, label, t}|null, position:{delta}|null,
     score, combo, trick:{name, points, t}|null, message:{text, kind:'info'|'good'|'bad', t}|null, danger 0..1, distance }` (absent = not shown).
* `run:end` payload = results: `{ mode, map, course, name, time, penalty, total, splits, record, medal, medals, score, tricks[], topSpeed, avgSpeed,
  distance, drop, maxG, airTime, missed, crashed, dnf, reward }` where `reward` is what `career.finish` returned.
* Settings (storage key `settings`, defaults in `ui/settings.js`): `{ control:'thumb'|'buttons'|'tilt', invert, assist 0..1, haptics, sound 0..1, music 0..1,
  camera:'chase'|'low'|'fpv', units:'kmh', quality:'auto'|…, motion (reduced), leftHanded }`; bus event `settings {key, value, all}` on change.

## Look of the interface
Reference: broadcast graphics of a World Cup race + the calm of a premium iOS app. The mountain is always the picture; UI is thin,
precise, high-contrast, uses real race vocabulary. One accent colour (race red #e4002b family, ice white, deep navy #0d1b2a).
No purple gradients, no neon glows, no glass everywhere, no emoji, no tracked uppercase eyebrows. SVG icons drawn for the game.
One variable sans typeface with athletic numerals, bundled locally (OFL, woff2). Portrait and landscape, safe areas, 44 px targets,
Dynamic-Island aware, works from 320 px wide to iPad. All text in natural French.

## Game rules: precise payloads (owner: modes)
* `game.startRun(opts)` returns a promise when it has to load another mountain (`opts.map`, `opts.time`, `opts.weather`); otherwise it starts at once.
  Extra options: `rival:'facile'|'confirme'|'expert'|'ghost'` (duel), `discipline:'sl'|'gs'|'dh'` (duel), `skipCountdown`, `camera`.
* `game.phase` changes are announced on the bus: `phase {phase, prev}`. Pause: `pause {on, auto}` (`auto` = the app went to the background: show the pause menu).
* `game.canReplay`, `game.replay` = `null | {t, duration, playing, speed, seek(t), toggle()}`; `game.startPhoto()` / `game.stopPhoto()` / `await game.capturePhoto()` → Blob.
* `game.finishNow()` ends an endless run (Descente libre, École) and shows its results.
* `hud()` extra fields: `phase`, `title` (course or piste name), `medalNext:{medal, target}|null`, `total` (time + penalties), `gap` (m, avalanche distance), `rival:{name}|null`,
  `piste:{name, level, on}` (free), `turns` (linked turns), `air:{height, time}|null` while airborne, `lesson:{step, steps, title, hint, progress, done}|null` (school), `wrongWay` bool.
  `split.delta` in seconds, negative = ahead (green), `split.label` = « record » | « or » | « rival ». Every `t` in `split`, `trick`, `message` is the age in seconds of the item; the mode removes it when it expires.
* Bus events added by the rules: `run:finish {time, medal, newRecord}` at the exact moment the line is crossed (crowd, whistle; `run:end` with the results follows ~2.5 s later),
  `split {index, delta, label, time}`, `combo {value}`, `combo:end {points}`, `turn {side, carve 0..1, g, linked}` one completed turn, `near {kind, distance, speed}` a close pass, `message {text, kind}`,
  `avalanche:start`, `avalanche:danger {level 0..1}` (10 Hz), `avalanche:buried`, `lesson {step, done}`, `rival {ahead, delta}` when the lead changes, `replay {on}`, `attract {on}`.
  Events re-emitted during a replay carry `replay: true` in their payload (play the sound, do not vibrate, do not count).
* Results, precise meaning: `time` s without penalties, `penalty` s, `total` = time + penalty, `record` = best **before** this run (s or points) or null, `newRecord` bool, `medal` or null, `medals {gold,silver,bronze}` (seconds, or points when `scored` is true),
  `score`, `parts [{label, points}]` (score breakdown), `tricks [{name, points}]` best first, `topSpeed`/`avgSpeed` km/h, `distance` m, `drop` m, `maxG` g, `airTime` s total, `bestAir` s, `splits [{label, time, delta}]`, `dnf` null or a French reason,
  `won` bool|null and `gapToRival` s (duel), `survived` bool (avalanche), `lesson {done, steps}` (school), `turns`, `bestCombo`.
  `reward` = `{ xp, xpParts:[{label, xp}], level, levelUp, progress 0..1, unlocked:[{type:'map'|'skis'|'outfit'|'mode', id, name}], newRecord, medal, medalUp, challengesDone:[{text, xp}] }`.
* `career.js` exports a ready `career` singleton: `career.profile`, `career.level`, `career.progress` (0..1 to the next level), `career.isUnlocked(type, id)`, `career.unlockText(item)` (« Niveau 4 »), `career.record(mapId, courseId)`, `career.medal(mapId, courseId)`,
  `career.medalCount()`, `career.challenges` (3 active: `{id, text, progress, goal, done, xp}`), `career.reset()`.
* Free skiing is marked per kilometre (`freeMedals(metres)`); a piste that joins another one carries on without a break; the record belongs to the piste where the descent began.
* `game.replay` also has `progress` 0..1 and a writable `paused`; `game.setReplaySpeed(v)`. `game.drive({skill})` hands the current run to the autopilot. `game.transition(fn)` dips to black around fn. `game.setQuality(name)`.
* Races and park show a restart arrow under the pause button (one tap; the second try has a two-beat countdown). `RIVALS[].patience` = seconds of lead after which an amateur rival waits.
* The frame-time governor (`modes/governor.js`) scales the 3D picture (`post.setSize`), never the canvas, and slows down what costs bandwidth (`THRIFT`: light rays, painting of the tracks, widest shadow cascade), only when the quality setting is `auto`. Never let it change something that needs new shader pipelines (MSAA).
* The tier of `auto` comes from `core/quality.js`: model, memory and crashes told by the app (`tierOf`), or in a browser the number of cores and whether the page was killed during a game.
* `catalog.js` exports `MODES`, `MOUNTAINS`, `DISCIPLINES`, `SKI_SETS`, `RIVALS`, `MEDALS`, `TIMES`, `WEATHERS`, all plain data with French names.

## Interface: notes for the other owners (owner: ui)
* `ui/ui.js` boots, owns the screens (`ui/screens/*`, factories `(ui, params) -> {root, enter, leave, update, back, key}`), and runs the flows: `ui.play(patch)` selects, loads if needed and starts;
  `ui.pause()`, `ui.resume()`, `ui.restart()`, `ui.quit()`, `ui.go(name)`, `ui.back()`, `ui.toast(text)`. `ui.update(dt)` comes after the simulation and before the picture, so a screen may place the camera
  (`ui/stage.js`: garage and photo orbit; `ui/panorama.js`: home belvedere, alternating with the TV cameras).
* Controls: `core/input.js` merges keyboard, gamepad, touch (`ui/touch.js`) and tilt. `Input.update()` calls `reader.sample(dt)` (the touch layer) right before the physics; `Touch.update()` only draws. How the thumb is read and why: `docs/FEEL.md`. In the air the same thumbs do tricks: `input.airborne` is set by the UI every frame. `flip` + = nose up = pull back.
  Grab names sent: `safety mute japan nose tail`. `input.source` = last device used (`touch|keyboard|gamepad`), it drives hints and the visible focus.
* Baked menu data, from the maps only: `node tools/ui/bake.mjs` (relief pictures, elevation profiles, home viewpoint; run it after any change of `assets/maps`, `tests/ui.test.mjs` fails when it is stale),
  then `node tools/ui/stills.mjs` (splash and mountain pictures, taken in the game; run it when the look changes). Splash and first home shot are the same viewpoint.
* Capture any screen: `node tools/shot.mjs out.png "ui=1&screen=course&attract=1"` (`home mountain course garage career settings credits`).
