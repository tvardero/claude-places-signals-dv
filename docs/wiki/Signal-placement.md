# Signal placement

The signal placement logic was mostly erased, to be written again. Only the W5 signs and the entry signals are placed (`js/signalplacement.js`).

1. A W5 stands at the end of every shunting limit (the signs found by the [[Track categories|Track-categories]]), facing away from the station.
2. Every sign and signal stands 2.1 m to the right of the track, looking the way the sign faces (`sideOffset` and `offsetToRight` in the code). The W5 faces the way trains leave the station.
3. Entry signal candidates: one opposite to every W5 (at the same place along the track, facing the station), and one at every entry of a post: an end of a plain track (in no category, so not a spur or a station track, and not a switch) that touches a track of the post, at the end of the last plain circuit of that track at that end, facing the post. A track with both ends on the post gets one at each end. It is 2.1 m to the right as it faces and has no speed bars for now.
4. Every candidate is checked. The track before it is measured: from the signal away from the station or post, over the plain circuits and the plain tracks that join end to end, up to a switch, a crossing or what grew from them. If that stretch is at least the minimal block length, the signal stays where it is. A stretch that ends at a dead end stays too.
5. Otherwise the signal travels back behind the junction: to the start of the first plain circuit after the switch. A switch entered at its stem leads to all its legs, so there is a signal on each track that follows. A switch entered at the end of a leg leads to the stem only. Rule 4 is checked again at the new place, past up to 6 switches.
6. If a station or a post is reached on the way (any track of a category, a spur too), the signal in that direction is dropped. No signal stands on a spur.
7. Entry signals facing the same way are merged into one when they are within 5 m on the same track, or within 1 m on any tracks (two tracks that join end to end). Parallel tracks, like the legs of a switch, are never merged. The signals that stay are placed first, so a moved signal that lands on one is merged into it.

The icons stay in `js/signalicons.js`: entry and exit signals, repeaters, distant, big and small shunting signals, ABS (with S1a, last), the departure repeater, the wrong side signals, W5 and W11a.
