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

"Compare the two" shows the simulation with the loaded dump, uploaded signals in magenta and simulated ones in yellow, and
counts those in both (within 30 m and facing the same way). Distants and intermediate signals pair with their own kind; the
mod's dump does not say which way they face.

"Simulated placement" in the same tab runs a JavaScript copy of the mod's station map (`js/sim/`, taken from mod commit 066c2a5
and changed since) on the map's track data. It is a throwaway to try out rules and is not kept in step with the mod. Signals
(`js/sim/signals.js`) outside stations are placed before every post entry, at both ends of post roads that hold
a train, and at every station entry; spurs have none. A signal is then dropped if the track before it is shorter than a
minimal block (entry signals) or a train (inside posts). Inside stations, every segment of at least 130 m of the mainline yard and passthrough tracks, mainline
switches, exits onto the mainline and all rail crossings are signalled; off the mainline the signals are dwarfs. Red circles mark where these rules cannot be met or work against
each other. Distants and intermediate (ABS) signals of the open line
(`js/sim/blocks.js`) are a copy of the mod's `BlockPlanner.cs`, with 3 or 4 state block signalling chosen in the tab. A line with signals for both
directions is split at the same places for both. The mod's older placement is archived on
`archive/us-signal-placement`, and its mainline detection is archived on `archive/us-mainline`; for now the mainline is the open line, the posts and the passenger and
passthrough tracks, and every way between station entries. The numbers are set in the
tab and their defaults are in `js/sim/variables.js`.
