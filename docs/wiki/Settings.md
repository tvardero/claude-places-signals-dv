# Settings that change the rules

The code wins where this page and the code differ. Distances are in meters.

| Setting | Default | Effect |
|---|---|---|
| Place exit signals on storage tracks | off | Checked: the storage (S) and passenger car storage (SP) named yard tracks get exit signals. Unchecked: they get big shunting signals |
| Train width (m) | 3.8 | Meters wide a train is. A signal circuit takes an area of this width around its track, and where it ends it must be half of it from every other track. From 1 to 10, one decimal |
| Shunting limit length (train length) | 300 | Meters from the end of a station to its shunting limit (W5 sign) |
| Shunting block length (locomotive length) | 25 | Meters of track a shunting block has. The default is the longest locomotive of the game (the S282 with its tender, about 22 m) rounded up to a multiple of 5 (25 m). Not used by the logic yet |
| Minimal block length (braking distance) | 600 | A road shorter than this has no room for a block |
| Maximal block length | 1500 | Longer plain track circuits are split. It must not be shorter than the minimal length |
| Visibility range (m) | 300 | Meters from which a driver sees a signal (used by the repeater signals) |
| Visibility angle (deg) | 15 | Degrees of the cone around the way the train goes in which a driver sees a signal, 1 to 180. A signal is not seen from a point when the line from the signal to it is at a bigger angle than this from the normal of the signal (the way it faces) (used by the repeater signals) |
| Repeater signal distance (m) | 100 | Meters from a signal to its repeater signal (used by the repeater signals) |
| Repeater signal count | 3 | How many repeater signals a signal has, 0 to 3. 0 places no repeater signals (used by the repeater signals) |

- All numbers must be whole numbers (the angle from 1 to 180, the repeater count from 0 to 3), except the train width, which has one decimal. A value that is not accepted is reset to the old one.
- Changing a value that affects the signal logic loads the signals again.
- The result is kept in local storage and reused while the tracks, the settings and the logic version are the same. "Recompile signals" throws it away. When the signal logic changes, bump the version constant in `js/mapdata.js`.
- Settings are saved in the browser. "Reset All" restores the defaults.

