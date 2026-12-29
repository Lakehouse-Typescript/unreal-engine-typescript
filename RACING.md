# Apex GP

Drive a single-seater through Monaco’s harbor or take the long straights at Monza. Both tracks support a ten-car Grand Prix and a solo flying lap.

![Apex GP on the Monaco start straight](examples/apex-gp.jpg)

## Play

In a checkout, run `npm ci` and `npm run race`. Open `build/racing.html` in a WebGL 2 browser. An installed package can create the same offline file with `unreal-ts race apex.html`. The document includes the circuit data, fonts, car models, audio synthesis and renderer.

Choose a track and livery, then select **Start race**. Hold the accelerator as the five red lights go out. The default three-lap race starts you sixth. Use **Race setup** to pick daylight or sunset, choose tyres and adjust the session, laps, opponent pace, gearbox and driving assistance.

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Accelerate and brake | W and S or ↑ and ↓ | Right and left triggers |
| Steer | A and D or ← and → | Left stick |
| Deploy extra electrical power | Space | A |
| Shift down and up with paddles | Q and E | Left and right shoulder |
| Cycle chase, T-cam and cockpit | C | Y |
| Toggle tyre telemetry and the map | T | D-pad down |
| Recover at the same distance | R | |
| Start or pause | Enter to start, Esc or P to pause and resume | Start |
| Open or close the radio | N | |
| Sunset FM, Mirror Park or My music | 1, 2 or 3 | |
| Play or pause music | B | D-pad up |
| Previous and next song | [ and ] | D-pad left and right |
| Toggle all sound | M | |

Touchscreens show steering, pedal and ERS controls. Choose **Paddles** to add gear buttons.

**Assisted** helps follow the road and brake for traffic and corners. Use the wheel to choose a passing line. **Manual** puts you in charge of steering and braking. Pick either gearbox with either driving setting. With paddles, shift up as the blue lights fill near 12,500 rpm. The transmission checks a downshift against the 13,000 rpm limit.

Close behind another car to reduce drag. Use ERS on exit when you have traction. Lift or brake to recover energy. Red arrows warn of nearby cars to either side. An amber arrow marks traffic directly behind. Personal bests are stored locally by circuit, session, control assistance, gearbox and tyre compound when the browser supports storage. This handling model starts a fresh record table and keeps earlier records separate.

## Tyres and suspension

Press **T** or tap the gauge to swap the map for the four tyre readings. Each corner shows tread temperature, percentage worn and a vertical load bar. Blue indicates a cold tyre, green marks its operating window and coral signals overheating. The lower row shows the combined acceleration in g and the share of available grip in use.

| Tyre | Sidewall | Operating window | Peak grip | Wear rate |
| --- | --- | --- | --- | --- |
| Soft | Red | 75–98 °C | 103.5% | 145% |
| Medium | Yellow | 82–105 °C | 100% | 100% |
| Hard | White | 88–112 °C | 97% | 70% |

These are game tuning values relative to the medium compound. The player starts on mediums by default and rivals use mediums. Try a soft tyre for a flying lap, or compare the lower wear of the hard tyre over a longer stint.

Brake hard while the car has speed and downforce, then release pressure as you turn. Braking and cornering draw on the same grip. Watch the front load bars rise under braking and the outside tyres take more load in a bend. The sprung chassis dips, rolls and responds to raised kerbs independently of the wheels. For background, see Mercedes-AMG’s guides to [braking at Monza](https://www.mercedesamgf1.com/news/insight-hitting-the-brakes-in-monza) and [suspension](https://www.mercedesamgf1.com/news/the-suspension-of-a-formula-one-car).

## Choose music while driving

Open **Radio** with **N** in the menu or mid-lap. Browsing leaves the race clock running. Select a title to play it. **B** pauses or resumes the song, **[** and **]** change tracks and **Esc** closes the panel.

- **1** plays **Sunset FM**, a built-in station with three original indie-electronic instrumentals.
- **2** tunes to **Mirror Park**. Choose **Add music files** to load your own Radio Mirror Park tracks. The first file starts playing immediately. Select **Save in this browser** to keep a local copy with this game. Uncheck it to remove the saved copy while keeping the current session, or use **Clear playlist** to remove both. The original files stay on your device.
- **3** switches to **My music**, a separate playlist for this session.

The number keys return to the last track selected on each station during a session. Empty stations open the file selection panel. Add tracks before the race to keep both hands on the controls. Each playlist loops.

Use the **Music** and **Engine** sliders to balance the radio against the synthesized V6, gear shifts, nearby cars and tunnel reflections. The browser remembers both levels when local storage is available. Pausing the race holds your place in the song, and a manually paused song stays paused when you resume. Run `npm run test:radio` for the offline playback and controls check.

## Save an animated drive

Choose **Save replay** while paused or after finishing. The JSON records increasing timestamps, livery color and each car's distance, lateral position and heading relative to the road. Optional `heave`, `pitch` and `roll` values record suspension motion in meters and radians. Earlier recordings use zero for these fields. For a ten-car grid, the first car is the player.

Build the adjacent `blender-typescript` checkout with `npm run build` or install a version that supports pitch and roll in `bakeMotion`. From this project's checkout, try the sample race or supply your own recording.

```sh
npm run replay
npm run replay -- ~/Downloads/apex-monaco.json --scenery
```

Open `build/replay.glb` in a glTF viewer or import it into Blender. Each wheel assembly follows the slope and bank of the road. The chassis moves separately on its suspension. The chase camera follows the player. The default export includes a compact backdrop. The optional scenery adds buildings, boats or woodland. Individual wheel spin, steering, instruments and livery text are live browser effects. The script validates the GLB before writing it.

## Simulate in TypeScript

```ts
import { Circuit, Race } from "unreal-engine-typescript/racing"

const circuit = new Circuit("monza")
const race = new Race(circuit, { mode: "time", laps: 1, assist: true, compound: "soft" })
race.input.throttle = 1
while (!race.finished && race.time < 180) race.step(8)
console.log(race.player.lapTimes, race.player.sectorTimes, race.player.tyres)
```

The simulation runs at 120 Hz. Use `step(count)` for whole ticks or `advance(seconds)` for a display clock. Throttle and brake range from 0 to 1. Steering ranges from −1 for left to 1 for right. Set `input.boost` to deploy extra energy and `gearbox: "manual"` to enable `shift(1)` and `shift(-1)`. Each car has a runtime actor in centimeters and degrees. Circuit samples and race telemetry use meters, seconds and radians, with clockwise heading from −Z and positive offsets to the right.

The driving model combines speed-dependent downforce, shared braking and cornering grip, aerodynamic drag, slipstream and a 4 MJ electrical store. The car follows the circuit in road coordinates, with gravity along the grade, lateral forces from banking and separate contacts for all four tyres. The three sectors use equal distances. The [shared runtime](RUNTIME.md#vehicle-dynamics-and-suspension) also supports custom vehicles and road profiles.

`race.interval(car, reference)` compares crossing times at the trailing car’s distance. Positive values indicate seconds behind the reference, which defaults to the player. The engine interpolates between timing points every five meters. Before both cars cross the start line the method returns `null`, and the leaderboard shows distance instead. At the flag, the results show elapsed times for finishers and remaining distance for cars still running.

The browser build uses `PhysicsWorld.castRay` from the optional `rapier-typescript` peer for proximity warnings. The local build also recognizes a built sibling checkout. A geometric proximity check supports standalone builds. Run `npm test` for simulation checks and `npm run test:race` for offline Chromium gameplay, keyboard and touch checks.

## Circuit sources

The [Monaco](https://github.com/bacinger/f1-circuits/blob/master/circuits/mc-1929.geojson) and [Monza](https://github.com/bacinger/f1-circuits/blob/master/circuits/it-1922.geojson) centerlines are adapted from Tomislav Bacinger’s [MIT-licensed circuit data](CIRCUITS-LICENSE.md). The game projects the coordinates into local meters, aligns each start straight, smooths the line and scales it to the published lap length of [3.337 km at Monaco](https://www.formula1.com/en/racing/2026/monaco) and [5.793 km at Monza](https://www.formula1.com/en/racing/2026/italy). Apex GP uses original teams, liveries and scenery.

The hand-fitted profiles use [Formula 1’s published elevation ranges](https://www.formula1.com/en/latest/article/highs-and-lows-which-f1-track-has-the-most-elevation-changes-.7I9JEcBw3R2AqXbnJ6hyvc) of 42 m for Monaco and 12.8 m for Monza. Slopes between landmarks, banking, kerbs and surrounding terrain are artistic approximations.
