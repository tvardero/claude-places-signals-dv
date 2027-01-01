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

"Simulated placement" in the same tab runs a JavaScript copy of the mod's station map (`js/sim/`, taken from mod commit 066c2a5
and changed since) on the map's track data. It is a throwaway to try out rules and is not kept in step with the mod. The simulated
signal placement is archived on the branch `archive/us-signal-placement`, so no signals are simulated. The mod's
mainline detection is archived on `archive/us-mainline`; for now the mainline is the open line, the posts and the outbound, passenger,
passthrough and (optionally) storage tracks, and every way between station entries. The numbers are set in the
tab and their defaults are in `js/sim/variables.js`.
