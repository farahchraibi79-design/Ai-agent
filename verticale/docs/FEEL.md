# Feel: how the game answers a thumb, measured

Nobody has played this with a real thumb yet. `tools/feel/` plays it with simulated ones: the real modes, physics, `Input`, `Touch` and `Coach` in Node, fed only
with pointer events, 60 a second. The people see the game late (150 / 120 / 90 / 80 ms after the picture), decide 4 to 20 times a second, and move a thumb with
inertia, a top speed, tremor and an arc (`human.mjs`). `beginner` pushes in proportion to what he sees and over-corrects, `casual` half knows what the thumb does,
`good` and `expert` play the course from memory. All figures: help at its default (0.7), three seeds, iPhone in landscape.

```
node tools/feel/report.mjs [first stop free race park avalanche school latency] [--seeds=3] [--who=...] [--assist=0.7] [--maps=...]   # the tables below
node tools/feel/risk.mjs       # speed against falls and points
node tools/feel/browser.mjs    # real touch events in Chromium: every gesture must be obeyed
node tools/calibrate.mjs       # medals and gold pace of every gate, from the same people. After any change of physics, controls or courses; then tools/ui/bake.mjs
node --test tests/feel.test.mjs tests/physics.test.mjs
```

## Before and after

| | before | after |
|---|---|---|
| first run, beginner: three linked turns | never (0.3 turn in 60 s) | 3.7 s (23 turns in 60 s) |
| first run, beginner: speed after 20 s, distance in 30 s, time standing still in 60 s | 5 km/h, 57 m, 20 s | 16 km/h, 135 m, 1.4 s |
| first run, casual: distance in 30 s | 84 m | 188 m |
| blue / red / black pistes, beginner, average km/h | 6 / 8 / 14 | 20 / 22 / 35 |
| the same, casual | 12 / 25 / 34 | 27 / 36 / 42 |
| ski school, beginner | 0 of 5 steps | 5 of 5, in 30 to 52 s of exercises |
| fall to skiing again | 3 to 7 s | 1 to 3 s (upright in 1.4 s with a tap, 2.4 s at most without) |
| stopped, then moving again (3 m/s) | 1.6 to 4.2 s | 0.2 to 2.6 s |
| GS, first try, beginner | 8 gates missed, 7 of 9 runs disqualified | 193 s, 3 gates missed, none out |
| SL Chamonix, good player | disqualified 6 times out of 6 (first two tries) | 77 s, silver |
| thumb to visible lean at 45 km/h (20, 80 km/h) | 117 ms (150, 100) | 67 ms (83, 67) |
| thumb to skis turned 1 degree at 45 km/h | 133 ms | 50 ms |
| full reversal of a turn, body upright, 45 km/h | 333 ms | 250 ms |
| avalanche, casual, first try | survives 9 of 18 | 18 of 18, front 5 to 13 m away; a fall during a surge is fatal, with a lead it is not |
| elite pace (autopilot, standing start) GS Chamonix, Kitzbühel, Zermatt | 56, 56, 52 km/h | 57, 58, 54 (60 to 71 where the slope is over 30 %) |
| largest turn of the contact normal in one step (1/120 s) | 87 degrees | 5 |
| cost of a physics step | 4.8 us | 6.0 us |

Real touches in Chromium: lean 18 degrees four pictures after a push, stop, restart, two thumbs, jump in a turn, up after a fall in 2.4 s, one-tap restart: all obeyed.

## What was wrong, and what was done

| Found by the simulated people | Now |
|---|---|
| A full push at low speed turned the skis up the hill: speed 0 to 9 km/h for ever. The worst fault of the game. | Runs start at 23 km/h. With help a held turn ends in a slow traverse, a flat ski seeks the fall line, skidding is nearly free under 30 km/h, he pushes on his poles on the flat |
| Braking to a stop ended facing **up** the hill (a sign error) | Stops across the slope |
| Braking lightly inside a turn threw the skis out: 5 to 13 m off the line, three gates lost | Linked turns keep their edges, the brake only costs speed. A hard pull still stops him |
| The round leash of the joystick forbade a full turn with the brake on | One leash per axis; the direction of the thumb tells a pull from the arc of a hard turn |
| 100 ms of filters between thumb and body | Read right before the physics; quick moves pass, tremor is smoothed |
| A jump asked in a hard turn did nothing; one released after the lip was lost | Always hops; released 0.4 s early it waits for the lip, late it still springs (88 % of the flight). Best: 80 to 130 ms before the lip |
| Tricks landed whatever the thumb did | Let go 0.2 s before the snow and he comes down square; hold on and he over-rotates. Hold, flick, release winds up a 360 or a flip in one gesture |
| A finger whose end is never reported kept the stick for the rest of the run | Dropped at the next touch |
| 5 s on the snow after a fall | Slides less, gets up while sliding, points at the next gate or down the piste |
| Three missed gates in a row, 16 s into a first race: out | Five while the help is on |
| `Lucas`, the easy rival, was faster than a good player | Slower, and he waits when 0.8 s ahead |
| Holiday skiers were the first cause of falls on easy pistes | They give way; a shoulder bump no longer throws him |

Animator's list: snowplough tips no longer cross; heading continuous at take-off from a side slope (it is the compass heading that is kept); the normal is a fit through
twelve points under both skis, limited to 13 rad/s, blind to points that hang over a lip (ramps lag by less than 2.5 degrees); a ski over a lip stays beside the other.

**Help** (`physics/help.js`): up to 0.24 g towards the opening of the next gate, 0.26 g back to the piste, 0.65 g round a trunk; it gives way when the thumb insists on the
other side. It takes about two missed gates off a beginner's giant slalom and changes nothing for a good player.

## Speed, risk, reward

| black pistes, good player | km/h | falls per minute | points per minute |
|---|---|---|---|
| careful | 34 to 40 | 0 to 0.2 | 900 to 2000 |
| normal | 45 to 58 | 0.4 to 0.9 | 2300 to 3600 |
| never brakes | 49 to 64 | 0.4 to 2.2 | 2600 to 3800 |

Same rhythm of turns on a 30 % slope: rounded, 67 km/h; full lock thrown from side to side, 27 km/h. A tuck slows the roll by 30 % and opens by itself in a hard turn.
Skis thrown across the hill above 110 km/h shake him (help 0.7); without help they throw him from 120. Ice patches take a quarter of the grip.

## Medals (gold: a good player who knows the course; silver: his first runs; bronze: a casual player's second try)

| | gold | silver | bronze | casual 2nd | good 1st | good 5th | expert |
|---|---|---|---|---|---|---|---|
| Chamonix GS | 97.7 | 102.2 | 163.5 | 161 | 100.6 | 97.3 | 90.8 |
| Chamonix SL | 73.0 | 78.1 | 126.6 | 130 | 77.3 | 72.7 | 66.3 |
| Chamonix DH | 91.9 | 95.1 | 124.0 | 123 | 92.8 | 91.4 | 90.7 |
| Zermatt GS | 104.0 | 108.5 | 175.8 | 172 | 106.9 | 103.4 | 98.0 |
| Zermatt SL | 77.9 | 82.0 | 132.9 | 138 | 80.7 | 77.5 | 71.1 |
| Zermatt DH | 146.6 | 151.7 | 193.6 | 192 | 147.6 | 145.8 | 143.7 |
| Kitzbühel GS | 99.1 | 106.1 | 171.8 | 171 | 104.6 | 98.7 | 92.6 |
| Kitzbühel SL | 89.9 | 93.1 | 150.8 | 151 | 90.9 | 89.5 | 85.7 |
| Kitzbühel DH | 106.5 | 110.2 | 145.2 | 142 | 106.9 | 105.9 | 105.3 |

Parks have their own marks now (5400 to 5900 points for gold; before, one table for three very different parks): take-offs at 43 to 65 km/h and flights of 1.3 to 1.9 s for those who use the jump button. Someone who never
presses jump gets about 600 points and no medal.

## To check with real people

* The people above are models. Reaction times and thumb noise come from the usual figures for manual tracking, not from recordings of this game: trust the comparisons, not the third digit.
* Is 86 to 42 points of travel to full lock (setting « sensibilité ») right for small hands in portrait? Does the thumb cover the skier?
* Does the help feel like skill or like rails? Try a good player at 0.7, then 0.35. Do people notice that he brakes a little by himself before a gate he cannot make?
* The downhill separates players little (a good first run is 2 % behind an expert): the tuck does most of the work. The three giants stay under 60 km/h on average because large parts of them (and most of the Zermatt one) are flatter than 20 %: more grip will not help, a steeper course would.
* No simulated player ever fell in a race. Real ones will find ways; watch for it.
* A beginner is buried in the avalanche of Zermatt and Kitzbühel every time (after 50 to 85 s). Tense, or discouraging?
* Buttons and tilt go through the same physics but were not played by the simulated people.
