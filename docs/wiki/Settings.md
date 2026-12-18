# Settings that change the rules

The code wins where this page and the code differ. Distances are in meters.

| Setting | Default | Effect |
|---|---|---|
| Shunting limit length | 300 | Meters from the end of a station to its shunting limit (W5 sign) |
| Minimal block length | 800 | A road shorter than this has no room for a block |
| Maximal block length | 2000 | Longer plain track circuits are split. It must not be shorter than the minimal length |
| Distant signal minimum | 200 | The least mainline before an entry signal that a distant signal needs |
| Distant signal maximum | 800 | Where a distant signal stands before its entry signal |
| Repeater signal increment | 100 | Meters between the places where a repeater is looked for |
| Repeater signal angle | 45 | Degrees the track must turn to need a repeater |
| Maximum repeater signals | 3 | The most repeaters per entry signal, 0 to 3 |
| Allow placing signal on wrong side | off | Declared, but no placement code reads it yet |

- All numbers must be whole numbers. A value that is not accepted is reset to the old one.
- Changing a value that affects the signal logic loads the signals again.
- The result is kept in local storage and reused while the tracks, the settings and the logic version are the same. "Recompile signals" throws it away. When the signal logic changes, bump the version constant in `js/mapdata.js`.
- Settings are saved in the browser. "Reset All" restores the defaults.

