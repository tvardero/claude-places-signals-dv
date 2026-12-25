# Settings

The settings panel is built from `js/settings.js`. Settings marked "saved" are kept in the browser's local storage and restored on the next visit. "Reset All" puts every setting back to its default.

## Signals

| Setting | Default | Saved | Effect |
|---|---|---|---|
| Signal pack | Polish | yes | Serbian, Polish, Russian or German. No effect yet: the icons are always the Polish ones |

## Signal placement rules

These change the signal logic. Changing one reloads the map and works the signals out again. Distances are in meters.

| Setting | Default | Accepted | Effect |
|---|---|---|---|
| Place exit signals on storage tracks | off | on / off | On: storage (`S`) and passenger car storage (`SP`) yard tracks get exit signals. Off: they get big shunting signals |
| Show speed indication | If diverging by map data | one of three | What entry and exit signals show a speed indication for: diverging tracks by map data, routes slower than the inbound track, or the slowest track of each switch. See [speed indication](Signal-placement#speed-indication) |
| Train width | 3.5 | 1 to 10, any decimal | A circuit takes an area of this width around its track. Where a circuit ends, the edge must be half of this from every other track |
| Shunting limit length (train length) | 300 | whole number, 1 or more | Distance from the end of a station to its shunting limit (W5). Also the length that counts as "a whole train fits" |
| Shunting block length (locomotive length) | 25 | whole number, 1 or more | Room a locomotive needs behind a small shunting signal. Default: the longest locomotive in the game (S282 with tender, about 22 m) rounded up to a multiple of 5 |
| Minimal block length (braking distance) | 600 | whole number, 1 or more | The shortest block. A road shorter than this has no room for a block |
| Maximal block length | 1500 | whole number, 1 or more | Longer plain track circuits are split. It should not be shorter than the minimal length |
| Visibility range | 300 | whole number, 1 or more | Distance from which a driver sees a signal (used by repeater signals) |
| Visibility angle (deg) | 15 | whole number, 1 to 180 | Half-angle of the cone around the way the train goes in which a driver sees a signal (used by repeater signals) |
| Repeater signal distance | 100 | whole number, 1 or more | Distance from a signal to its repeater signal |
| Repeater signal count | 3 | whole number, 0 to 3 | How many repeater signals an entry signal has. 0 places none |

A value that is not accepted is reset to the old one.

## Display settings

| Setting | Default | Saved | Effect |
|---|---|---|---|
| Color Mode | Grade | yes | How tracks are colored. See [Map rules](Map-rules) |
| Signage and its children | all on | yes | Layers: Speed Signage, Grade Arrows, Yard Signage, Main Signals, ABS and Distant Signals, Repeater Signals, Shunting Signals, Track End, Junctions. See [Signal layers and icons](Signal-layers-and-icons) |
| Points of Interest and its children | all on | yes | Stations, Services, Landmarks, Demonstrator Spawns (None, Hint or Exact) |
| Grade Arrow Direction | Uphill | yes | Whether grade arrows point uphill or downhill |
| Terrain | None | yes | None, Simple or DVRT background image |
| Track Layout | Vanilla | yes | Vanilla, Double Tracked Valley, or Double Tracked Valley (Hard). Loads that track data file and works the signals out again for it |

## Debug

| Setting | Effect |
|---|---|
| Circuit areas | Draws the area every circuit piece takes, as wide as a train. Use it to check changes to the circuit or placement logic. Not saved |

## Community Map Location mod

Location Host (default `localhost:9090`), Location Update Rate (default 0.2 s), and the Dynamic Objects layers (Player, Follow Player, Train Cars, Non-Player Trains). These only matter when the location mod is running.

## Caching of the signal results

Working out the signals takes time, so the result is stored in local storage (`dvmap_compiled`). It is reused while all of these are the same:

- the logic version (`compiledVersion` in `js/mapdata.js`),
- the number of tracks and their total length,
- every signal placement setting above.

"Recompile signals" throws the stored result away and works it out again. When the signal logic changes in the code, bump `compiledVersion`.
