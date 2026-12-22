# Signal placement

The signal placement logic was mostly erased, to be written again. Only the W5 signs, the entry signals, the repeater signals of the entry signals, the distant and ABS signals between them, the big and small shunting signals, the dwarf exit signals and the Z1 and D1 signs and the exit signals of spurs, posts and yard tracks are placed (`js/signalplacement.js`).

1. A W5 stands at the end of every shunting limit (the signs found by the [[Track categories|Track-categories]]), facing away from the station.
2. Every sign and signal stands 2.1 m to the right of the track, looking the way the sign faces (`sideOffset` and `offsetToRight` in the code). The W5 faces the way trains leave the station.
3. Entry signal candidates: one opposite to every W5 (at the same place along the track, facing the station), and one at every entry of a post: an end of a plain track (in no category, so not a spur or a station track, and not a switch) that touches a track of the post, at the end of the last plain circuit of that track at that end, facing the post. A track with both ends on the post gets one at each end. It is 2.1 m to the right as it faces and has no speed bars for now.
4. Every candidate is checked. The track before it is measured: from the signal away from the station or post, over the plain circuits and the plain tracks that join end to end, up to a switch, a crossing or what grew from them. If that stretch is at least the minimal block length, the signal stays where it is. A stretch that ends at a dead end stays too.
5. Otherwise the signal travels back behind the junction: to the start of the first plain circuit after the switch. A switch entered at its stem leads to all its legs, so there is a signal on each track that follows. A switch entered at the end of a leg leads to the stem only. Rule 4 is checked again at the new place, past up to 6 switches.
6. If a station or a post is reached on the way (any track of a category, a spur too), the signal in that direction is dropped. No signal stands on a spur.
7. A signal is dropped when another entry signal facing the same way stands within the minimal block length on the stretch before it (measured as in rule 4: over plain circuits, up to a junction or a circuit that is not plain). The signals that stay come first, then the moved ones, and only kept signals count.
8. Entry signals facing the same way are merged into one when they are within 5 m on the same track, or within 1 m on any tracks (two tracks that join end to end). Parallel tracks, like the legs of a switch, are never merged. The signals that stay are placed first, so a moved signal that lands on one is merged into it.

The exit signals (of spurs, posts and yard tracks) and the shunting signals that stand before a switch or a crossing stand 1 m back from the end of the circuit before it, so they are clear of the switch circuit and of the circuits of the tracks next to it.

## Repeater signals

1. Repeater 1 (state I) stands repeater signal distance meters before every entry signal, on the plain track before it. It is never placed past a junction: the walk back from the signal goes over plain tracks only and stops at a junction. A signal with a junction less than that distance before it gets none.
2. It is placed when the entry signal can not be seen: take the point visibility range meters before the signal on that plain track (the far end of the plain track when a junction comes sooner). The angle between the normal of the signal (the way it faces, against the way the trains go) and the straight line from the signal to that point must be greater than the visibility angle.
3. Repeater 2 (state II) is placed the same way relative to repeater 1, and repeater 3 (state III) relative to repeater 2. A repeater is only placed when the one before it was, and under the same rule (plain track, not past a junction). At most repeater signal count (0 to 3) are placed, 0 places none.
4. Each is 2.1 m to the right of the track as it faces, facing the way the trains go.

## Distant and ABS signals

They are placed after the entry signals, on the roads between them.
1. Candidates: plain tracks that are in no category (not a station, post, yard, spur, service or abandoned track) with an entry signal on them facing each way: one facing forward and one facing backward, the backward one before the forward one. The road is the stretch between these two signals. Only entry signals on the same track count.
2. The blocks of a road are its plain circuits between the two entry signals. Fewer than two blocks: nothing is placed.
3. Two blocks: a distant signal is placed both ways at the end of the first circuit, in the middle of the road, one facing each way.
4. Three or more blocks: an ABS signal is placed both ways at every circuit end between two circuits. The last one before the entry signal in each direction has the state Last (W18).
5. Every signal is 2.1 m to the right of the track as it faces, facing the way the trains go.

## Z1 (buffer stop) and D1 (track closed) signs

They are placed before the W5 signs.
1. A Z1 stands at every dead end (the free end of a plain track that has another end touching a track; not on the tracks that connect to a turntable), at the end of the track, facing the way the trains arrive, 2.1 m to the right of the track as it faces.
2. A D1 stands at every end of an abandoned track that touches a track that is not abandoned (turntables do not count), at the end of the track and in the middle of it, with no offset to the right. It faces the way trains would enter the abandoned track. Tracks of one abandoned switch that share the end give one sign.

## Exit signals on spurs

1. An open end of a spur is where a plain track of the spur ends at a track that is not a spur. A dead end gets none.
2. The exit signal stands at the end of the last plain circuit of the track at that end, facing out of the spur. None stands inside a shunting limit or looks at a dead end (every way ahead, through switches too, ends at an end that touches nothing; a loop or more than 40 tracks is not a dead end). It is 2.1 m to the right as it faces and has no speed bars for now.

## Exit signals inside posts

1. Candidates on the plain tracks of a post: one before every switch (at the end of the last plain circuit at that end, facing the switch), and one before every shunting limit (at the end of the limit, where its W5 stands, facing the station). A track between two switches has a candidate at each end.
2. A candidate inside a shunting limit is dropped (the ones before a limit stand at its edge on purpose), and so is one that looks at a dead end.
3. One train length (the shunting limit length) must fit: the plain run behind the signal, over plain circuits and plain tracks that join end to end up to a junction or a circuit that is not plain, is at least that long.
4. There is no other exit signal inside that length: a candidate is dropped when an exit signal of the post facing the same way stands within the plain run behind it. The ones before switches are decided first, then the ones before shunting limits, and only kept signals count.
5. The signal is 2.1 m to the right as it faces and has no speed bars for now.

## Exit signals on yard tracks

1. Yard tracks and extra yard (A) tracks with the usage inbound (I), outbound (O) or passenger loading (LP) get exit signals, and so do the storage (S) and passenger car storage (SP) ones when the setting "Place exit signals on storage tracks" is on. Of the passthrough yard tracks (unnamed, designation "--") only the longest one of each yard gets them (the longest one that has a plain circuit; the ones in extra yards and station tracks count by their station).
2. The seed of a track is its longest stretch of plain circuits.
3. From the seed the track is followed both ways over plain circuits (and plain tracks that join it end to end) up to the first junction or crossing. A dead end gets none.
4. The exit signal stands before that junction or crossing, at the end of the last plain circuit, facing away from the seed. One in each direction. None stands inside a shunting limit or looks at a dead end (every way ahead, through switches too, ends at an end that touches nothing). It is 2.1 m to the right as it faces and has no speed bars for now.

## Big shunting signals

1. Named yard tracks and named extra yard (A) tracks (a yard name and a siding number, like A-01-S), but not the ones with the usage inbound, outbound or passenger loading (they get exit signals, and so do the storage ones when the setting "Place exit signals on storage tracks" is on), get a big shunting signal the way the exit signals of yard tracks are placed: the seed is the longest stretch of plain circuits, the track is followed both ways up to the first junction or crossing, and the signal stands before it, at the end of the last plain circuit, facing away from the seed. None stands inside a shunting limit or looks at a dead end (every way ahead, through switches too, ends at an end that touches nothing). The small shunting signals take those places. On the extra yard (A) tracks only, where a whole train fits behind the signal (the plain run behind it is at least the shunting limit length, the train length), it is an exit signal instead.
2. Service tracks (turntables and their connections, parking, usage D, M and T yard tracks, and what grows from them) get one at each exit: an end of a plain service track that touches a track that is not a service track (a turntable does not count). It stands at the end of the last plain circuit at that end, facing out of the service tracks. An exit that looks at a dead end gets none.
3. Each is 2.1 m to the right of the track as it faces.

## Small shunting signals and dwarf exit signals

They are placed last.
1. Before every switch in a station (and only there: tracks of the yards, extra yards, service tracks and station tracks, and the switch is one of them too; none is placed on spurs): on each plain track that ends at the switch, at the end of the last plain circuit at that end, facing the switch. And before every crossing on those tracks, in each direction: at the end of the plain circuit that ends at the circuit of the crossing, facing the crossing.
2. It is only placed where the switch or the crossing does not have a signal yet: it is dropped when an entry, exit or shunting signal facing the same way already stands on that track within the shunting block length behind it, or within 5 m before it.
3. It is dropped when a locomotive does not fit before it: the plain run behind it, over plain circuits and plain tracks that join end to end up to a junction or a circuit that is not plain, is shorter than the shunting block length.
4. Outside of the yards (on service tracks and station tracks; yard and extra yard tracks keep the small shunting signal): where a whole train fits behind the signal (the plain run behind it is at least the shunting limit length, the train length), it is a dwarf exit signal instead of a small shunting signal.
5. The entry of a station: before the first switch of a station (a switch of the yards, extra yards, service tracks or station tracks), on the track outside the station (not a spur) that ends at it, at the end of its last plain circuit, facing the switch. The same checks apply (no signal yet, a locomotive fits behind it). It is always a small shunting signal.
6. It is 2.1 m to the right of the track as it faces.

The icons stay in `js/signalicons.js`: entry and exit signals, repeaters, distant, big and small shunting signals, ABS (with S1a, last), the departure repeater, the wrong side signals, W5 and W11a.
