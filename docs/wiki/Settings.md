# Settings that change the rules

The code wins where this page and the code differ. Distances are in meters.

| Setting | Default | Effect |
|---|---|---|
| Shunting limit length (train length) | 300 | Meters from the end of a station to its shunting limit (W5 sign) |
| Minimal block length (braking distance) | 600 | A road shorter than this has no room for a block |
| Maximal block length | 1500 | Longer plain track circuits are split. It must not be shorter than the minimal length |

- All numbers must be whole numbers. A value that is not accepted is reset to the old one.
- Changing a value that affects the signal logic loads the signals again.
- The result is kept in local storage and reused while the tracks, the settings and the logic version are the same. "Recompile signals" throws it away. When the signal logic changes, bump the version constant in `js/mapdata.js`.
- Settings are saved in the browser. "Reset All" restores the defaults.

