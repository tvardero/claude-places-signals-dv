# CLAUDE.md

Unofficial community map for Derail Valley: a static web app that draws the tracks, speed signs, grades, signals and points of interest on a canvas.

## Where things are documented

- The GitHub wiki (https://github.com/tvardero/claude-places-signals-dv/wiki, git repo `claude-places-signals-dv.wiki.git`) lists every rule the logic follows: Settings, Track-categories, Signal-circuits, Signal-placement, Signal-layers-and-icons, Map-rules, Routing. The pages are kept in `docs/wiki/` and the `Sync wiki` workflow copies them to the wiki on every push to main, so edit them there, never in the wiki web UI. Pictures for the pages are in `docs/wiki/images/` and are synced with them. Read the relevant page before changing logic. When you change a rule, update the page in `docs/wiki/` in the same change.
- Doc comments in the code describe the same rules in more detail. When the wiki or the comments disagree with the code, the code wins.

## Stack and running

- Plain browser JavaScript as ES modules. No build step, no package manager, no tests.
- Serve the folder statically and open `index.html`. ES modules do not load from `file://`, so use any static server, for example `python3 -m http.server`.
- Data files are JSON in the repo root (`trackdata_*.json`, `poi_dv.json`, `shop_items.json`). Do not edit the large `trackdata_*.json` files by hand.

## Layout

- `index.html`, `style.css`: page and styles.
- `index.js`: canvas drawing, marker rendering and the main loop.
- `legend.js`: draws the settings panel and the legend, and saves the settings.
- `js/settings.js`: the setting entries (options of the panel). Settings are defined there, with `saveState` for the ones kept in local storage.
- `config.js`: constants, colors, sprite bounds and routing numbers.
- `js/mapdata.js`: loads the map data, holds the layers and the view, and keeps the compiled signal data in local storage.
- `js/options.js`: the options of the signal logic (block lengths, train width, shunting limit length, shunting block length, visibility range and angle, repeater signal distance and count), set from the settings through `js/mapdata.js`.
- `js/stationmap.js`: sorts tracks into categories (yards, spurs, ...) and finds shunting limits, and the posts afterwards (`evaluatePostTracks`, from the circuits).
- `js/signalcircuits.js`: cuts tracks into signal circuits.
- `js/signalplacement.js`: places Z1 signs at dead ends and D1 signs at the entries of abandoned tracks (both before the W5 signs), the W5 signs of the shunting limits, entry signals with their repeater signals, distant and ABS signals between entry signals (opposite to them and at the entries of posts, moved back behind a junction when the track before is shorter than the minimal block) and exit signals at the open ends of spurs, before the switches and shunting limits inside posts and on inbound, outbound, passenger loading and passthrough yard tracks, and big shunting signals on service tracks, small shunting signals before the switches and crossings of stations (not spurs) and at the entries of stations, as dwarf exit signals outside of yards where a train fits (last) and the other named yard tracks, 2.1 m to the right of the track (the rest of the logic is to be written again).
- `js/signalicons.js`: signal icons, drawn with canvas paths.
- `js/signalblocks.js`: empty on purpose, the logic is to be written again.
- `js/pathfinder.js`, `js/directions.js`: routing and the directions panel.
- `js/bezierlib.js`, `js/vectorlib.js`, `js/colorlib.js`, `js/utillib.js`, `js/spritelib.js`: helpers.
- `CommunityMapTool`, `CommunityMapLocation`, `terrains`: the tool, the location mod and the terrain images.

## Signal logic pipeline

Station map (without posts), then circuits, then posts (measured by the circuits, `evaluateStationMapAndCircuits` in `js/mapdata.js`), then placement. Each stage only reads the output of the one before it and never changes the tracks.

- Block lengths and the shunting limit length are `export let` values in `js/options.js`, set through their setter functions. Other modules see the new values, but the logic must then be evaluated again.
- Signal results are cached in local storage. **When you change the signal logic, bump the version constant in `js/mapdata.js`**, or old stored results will be used.
- The debug layer (circuit areas) exists to check the logic on the map. Use it when changing the logic.

## Code style

Match the existing code:

- 4 spaces, single quotes, semicolons, `'use strict';` at the top of each file.
- No space between a keyword and its parenthesis, and the brace on the same line: `if(x){`, `for(let a of b){`, `function name(a){`.
- Arrow functions without parentheses for one argument: `track => track.curves.length`.
- Positions are `{x, z}` (`y` is height). Distances are in meters. Directions are unit vectors.
- Write doc comments (`/** ... */`) for functions, constants and rules, and keep the numbered rules in them in step with the code.
- Prefer small named constants for every tolerance and distance, with a comment that says the unit.

## Working rules

- This fork is the user's. Remotes: `origin` is the upstream project (PyroNicampt), `claude-places-signals` is the user's own repo. Do not push to `origin`.
- The upstream project asks contributors not to use AI-generated code in pull requests. Do not open pull requests against upstream.
- Do not commit unless asked. The user commits in checkpoints.
- Do not change the track data files, and do not rename exported functions without checking the other modules and `index.js` and `legend.js`.
