# DV Community Map: how it works

An unofficial community map for Derail Valley. It is a static web page that draws the tracks, speed signs, grades, signals and points of interest on a canvas. The signals are not in the game data: they are worked out from the track geometry and the track names.

This wiki lists the rules the code follows. It is kept in `docs/wiki/` in the repository and copied here on every push to `main`, so do not edit it in the wiki web UI. Where a page and the code disagree, the code wins. All distances are in meters.

## Pages

| Page | What it covers |
|---|---|
| [Settings](Settings) | Every setting that changes the rules, their defaults, and how results are cached |
| [Map rules](Map-rules) | Zoom, culling, grade and speed zones, color modes, siding usage codes |
| [Routing](Routing) | The directions panel: how a route is found and timed |
| [Track categories](Track-categories) | Stage 1 of the signal logic: sorting every track into a category, finding shunting limits and posts |
| [Signal circuits](Signal-circuits) | Stage 2: cutting the tracks into signal circuits |
| [Signal placement](Signal-placement) | Stage 3: placing signs and signals on the circuits |
| [Signal layers and icons](Signal-layers-and-icons) | Which signal shows in which layer, the icon types and their states |

## The signal pipeline

```
station map (no posts)  ->  circuits  ->  posts  ->  placement
   stationmap.js         signalcircuits.js  stationmap.js  signalplacement.js
```

Each stage only reads what the stage before it produced, and none of them changes the tracks. Posts come after the circuits because a post is a stretch of mainline too short for a full block, and the circuits decide how long a road really is.

The result is worked out once and kept in the browser's local storage (see [[Settings]]).

## Where to look in the code

| File | Role |
|---|---|
| `js/stationmap.js` | Track categories, shunting limits, posts |
| `js/signalcircuits.js` | Circuits |
| `js/signalplacement.js` | Signs and signals |
| `js/signalicons.js` | Signal icons, drawn with canvas paths |
| `js/options.js` | The values the settings change |
| `js/mapdata.js` | Loading, layers, color modes, the compiled-signal cache |
| `js/pathfinder.js`, `js/directions.js` | Routing |
| `config.js` | Constants, colors, routing numbers |

## Keeping the wiki current

When a rule changes, update the matching page in `docs/wiki/` in the same change. When the signal logic changes, also bump `compiledVersion` in `js/mapdata.js`, or browsers keep using old stored results.
