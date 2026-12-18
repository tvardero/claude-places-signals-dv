# DV Community Map: rules

Unofficial community map for Derail Valley, with signal logic built from the track geometry and names. This wiki lists the rules the code follows today. It was written from the code, and the code wins where they differ. Distances are in meters.

## Pages

- [[Settings]]: the settings that change the rules, and how results are cached.
- Signal logic, in order. Each stage only reads the output of the one before it.
  1. [[Track categories|Track-categories]] (`js/stationmap.js`): sorts every track into one category, and finds shunting limits and posts.
  2. [[Signal circuits|Signal-circuits]] (`js/signalcircuits.js`): cuts the tracks into signal circuits.
  3. [[Signal placement|Signal-placement]] (`js/signalplacement.js`): places signs and signals on the circuits.
- [[Signal layers and icons|Signal-layers-and-icons]]
- [[Map rules|Map-rules]]: zoom, culling, zones, grades and colors.
- [[Routing|Routing]]: the directions panel.

## Keeping it current

When a rule changes in the code, update the matching page here, and bump the version constant in `js/mapdata.js` when the signal logic changes.
