# [Unofficial Community Map for Derail Valley](https://pyronicampt.github.io/DV-Community-Map/) 
A map to let you see the valley in more detail than the in-game map, featuring speed signage, grade indication, curve radius, etc.

## Current Plans
- [ ] Generally improve the look and UX of the map

## Contribution Notes
Please avoid using AI to generate code for pull requests. It makes it much more difficult to maintain and slows maintainence of features to a crawl. This project was built by hand with a specific architecture, AI may make functional code, but not sensible code.

## Signal dump

The "Signal dump" tab draws a `SignalDump.json` of the
[US Signals mod](https://github.com/tvardero/tvardero.DerailValleyModsPublic) on the map: the signals, the places that got none and
the station, yard or post of every track. In the game press "Dump signal placement" in the mod's options, then choose the file in the
tab or drop it on the map. Pick the track layout in the settings that matches the save.

"Simulated placement" in the same tab runs a JavaScript copy of the mod's station map and signal placement (`js/sim/`, taken from
mod commit 066c2a5) on the map's track data, with DV Signals' move of signals near rail crossings. It is a throwaway to try out
placement rules and is not kept in step with the mod. The numbers are in `js/sim/variables.js`. Signs are not simulated.
