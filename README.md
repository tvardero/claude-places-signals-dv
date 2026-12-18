# DV Community Map: rules

This file lists the rules the code follows today. It was written from the code, and the code wins where they differ. Distances are in meters. "Block length" means the minimal and maximal block lengths from the settings.

## Settings that change the rules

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

## Signal logic, in order

1. Station map (`js/stationmap.js`): sorts every track into one category.
2. Circuits (`js/signalcircuits.js`): cuts the tracks into signal circuits.
3. Signal placement (`js/signalplacement.js`): places signs and signals on the circuits.

### 1. Track categories (station map)

Each track is in at most one category. They are claimed in this order: abandoned, service, yards, extra yard, station tracks, spurs, posts. A "switch" is the junction tracks that share a stem (the through and the diverging track). It is taken whole or not at all. Each group can be turned off for debugging (`enabledGroups`). Groups after it are then evaluated as if it did not exist.

**Abandoned tracks**
1. Tracks of yards named "Abandoned" are the seeds.
2. A switch is abandoned when the track at its stem is abandoned, or when the tracks at the far ends of both exits are abandoned.
3. A plain track with both ends on abandoned tracks is abandoned.
4. Rules 2 and 3 repeat until nothing changes. Nothing else is abandoned. Named yard tracks of other yards and turntables are never taken.

**Service tracks**
- Seeds: turntables and the tracks that connect to them (a track end within 0.1 m of the turntable circle), parking tracks (usage or designation starting with P), usage D tracks, M yard tracks, yards whose name starts with T, and the spur at Iron Mine East (the first track named "Road 3").
- Each end of a seed grows along plain track up to the next junction. A run longer than 600 m is not added at all.
- A switch joins when both of its exits touch the category.
- These two steps repeat until the switch step adds nothing.
- Turntables, named yard tracks and tracks that are already taken are never added.

**Extra yard tracks**: yard tracks named "A". They grow like service tracks.

**Yards** (grouped as station|yard name)
1. Seeds are the numbered tracks (A-01, B-02, ...) of each yard. A, M, T*, parking and abandoned yards are not yards, and neither are excluded tracks.
2. Each end grows along plain track up to the next junction. It never grows into another station's tracks, another yard's named tracks, turntables or excluded tracks. A run longer than 600 m is not added at all.
3. A switch becomes yard when any of these holds:
   - a) its entry and one exit touch the same yard;
   - b) the far ends of both exits touch the same yard;
   - c) one exit touches the yard and the other touches an unnamed ([Y] without a yard name) track of the same station;
   - d) its entry touches the yard and an exit touches an unnamed track of the same station;
   - e) an exit touches the yard and, from an unclaimed direction of the switch, another leg is the entry of a different switch with an exit on the same yard, or the same holds after at most 200 m of plain track and up to 3 switches deep.
4. An unnamed track of the same station that touches the yard at any end becomes yard.
5. Rules 2 to 4 repeat until 3 and 4 add nothing.
6. Unclaim from loose ends: a yard end that touches no other yard track is a loose end. From it, the tracks without a yard name (plain, unnamed [Y], [#]) up to the first switch or the first numbered track are not yard. The switch and its branches stay.

**Station tracks**
1. Tracks with a special name (yard limits [#], unnamed [Y]) that nothing has claimed. Also tracks that yard rule 6 unclaimed (they keep their station), and balloon tracks. A balloon track is a plain road between the shunting limits of one station, found by probing.
2. An unclaimed switch that touches a yard, service, extra yard or station track.
3. Gap fill: a free track of 600 m or less with both ends on yard, service, extra yard or station tracks, when the stations at both ends are the same or unknown.
4. Rules 2 and 3 repeat until rule 2 adds nothing.
- A track without a station takes the station of the track it touches, repeatedly. Turntables and their connections do the same.

**Spurs**
1. Seeds are dead end tracks that nothing has claimed. A dead end track has one end that touches nothing.
2. A spur grows along plain track up to the next junction.
3. A switch is a spur when its entry touches a spur, or when both of its exits touch spurs.
4. A plain track with both ends on spurs is a spur, however long.
5. Rules 2 to 4 repeat. Claimed tracks and turntables are never added.

**Shunting limits** (the W5 sign at the end of each)
1. Seeds are unclaimed tracks that touch a station track of any category. The limits start there.
2. A limit grows over unclaimed tracks and junctions only. Station tracks, turntables, spurs and abandoned tracks stop it.
   - A junction entered from an exit is only passed toward its entry.
   - A junction entered from its entry is passed through all exits, separately.
   - It never steps to a point closer to the station.
3. The growth stops at the shunting limit length from the station track. It also stops in the middle between the station and the nearest end of another station, so limits of two stations never overlap. A track can be partly inside a limit.
4. From the end of every limit, the same plain track is followed 600 m further, up to the first junction. If the limit of another end of the same station is passed on the way, that plain track becomes a station track. Everything is then evaluated again, at most 20 times.
5. Tracks where the limits of two different stations meet are remembered as connections between the stations. A track reached by one limit near each end, with a gap between, is not a connection.

**Posts** (mainline junction areas outside stations, where a full block does not fit)
1. Seeds are switches outside stations that no category has claimed.
2. They grow in all directions over roads shorter than the minimal block length and the junctions between them. A road of a full block or longer is not part of a post.
3. Only unused mainline track counts. Nothing that a station category or a spur has.
4. A track with both ends on the same post is part of that post.
5. Sidings: when both exits of a post switch lead over a plain road of one block or more but less than two blocks to a switch of the same post, both roads are post. The posts at both ends become one post.
6. Ungrow: a post end that touches no other post track is a loose end. From it, the plain tracks up to the first switch are not post. The switch and its branches stay.

### 2. Signal circuits

Turntables are in no circuit. A circuit takes an area 2 m on each side of its track (4 m wide).

1. Every switch is one circuit.
2. Two plain tracks that cross without a switch, within 3 m of the same height, make a crossing. It reaches 1.5 m / sin(angle) in each direction from the crossing point on both tracks. The sine is never taken as less than 0.1. It is one circuit, and the tracks are cut there. Crossings that still overlap on a track are merged.
3. Clearance: switch and crossing circuits grow over the plain tracks next to them (along chains of plain tracks that join end to end). They grow until the edge where they end is 2 m or more from every other track at about the same height (3 m), up to 100 m. When two circuits grow toward each other and run out of room, they stop at the middle of the gap.
4. Every plain track is a circuit, made of what rules 1 to 3 leave of it.
5. Shunting limits cut circuits on plain tracks where a limit ends. This does not apply on spurs and dead end tracks. A limit that ends on a switch is cut where the switch circuit starts anyway. A limit inside what rule 3 grew is not cut. Block length does not matter for these cuts.
6. A plain track circuit longer than the maximal block length is split into as few equal parts as it takes to get each part at most that long. A part is never shorter than the minimal block length. A circuit under twice the minimal length stays whole, even above the maximal length. This is done for each part the earlier rules left.
7. Circuit length: for a plain track its own length, for a switch the shortest of its branches, for a crossing the shortest of its two track segments.
8. A plain track circuit shorter than 10 m is merged with its shorter neighbour (a switch circuit too), the shortest first. Neighbours follow each other on a track or have a track end at the same point. Lengths add up, and a merged circuit that is still plain and under 10 m goes on.
9. Align the ends on parallel tracks. Tracks run parallel when they are less than 10 m apart and within 15 degrees of each other's direction. An end may move toward an end on the parallel track. It may be the start of a switch circuit on a plain track, or a free cut between two parts of a split circuit. A cut of a shunting limit never moves.
   - The most it moves is 25 m, or 5 m when a yard track is involved.
   - a) A free cut and a switch circuit end move toward each other, each by up to the limit. A cut past the switch circuit end moves alone.
   - b) A switch circuit end grows over the plain track after it toward a switch circuit end that is further on, never the other way round.
   - c) Two free cuts meet half way.
   - At least 5 m of a circuit is always left.
   - Tracks of one yard line up along the whole yard, whatever the distance between the tracks.

### 3. Signal placement

**Where signals and signs stand**
- Meters from the middle of the track: 2.25.
- Side: left when the track runs parallel to others and is the leftmost of them (never in the gap between two tracks), otherwise right. Parallel means within 10 m sideways and ahead, within 5 degrees of the direction, and within 2.5 m of the height.
- Circuit end: where a circuit ends within 30 m of the wanted place, the sign or signal is moved to it.
- Collisions: signals and signs closer than 8 m collide. The signal moves along its track (never sideways) in 1 m steps, up to 200 m, in the direction given for the type. If there is no free place, it is dropped.
- Never on a junction. A sign that would stand on one goes to the plain track before it, on the station side. It is dropped when there is none that is not a station track.

**W5 shunting limit sign**
- One at the end of each shunting limit of a station, on the right of the track seen from the station.
- Never on spurs, dead end tracks, abandoned, service, extra yard, station or yard tracks, or turntables.
- It moves closer to the station when it collides, which keeps it inside the limit.

**Entry signals**
- One for each W5 sign, facing the station.
- One for every entrance of a post: the plain track that leads into a post, at the end of its circuit, facing the post. Another post track at the same point does not count, and neither does a loop.
- Entry rule, repeated until nothing changes. From an entry signal, one minimal block length is traveled back, away from where it looks:
  - a) A junction on the way: the signal moves behind it, onto the plain track on the other side, at a circuit end. It becomes one signal per track when the junction splits there. If a signal for the same direction is already there (within 8 m), they are the same signal.
  - b) Another entry signal for the same direction on a plain track on the way: this one is merged with it (removed).
  - A signal that would have to cross a junction with no plain track behind it stays where it is.
  - The track traveled over is a "no ABS zone".

**Exit signals**
- Spur exit: where a spur ends and joins another track, on the plain spur track at a circuit end, facing out of the spur.
- Post exit: on a plain post track longer than the minimal block length (a siding between its switches), before the junction at each of its ends, at a circuit end, facing the junction.

**ABS (automatic block signals)**
- Both directions, where a circuit ends on the mainline. The mainline is plain tracks that are not posts, and the plain tracks joined to them end to end.
- None within 30 m of the ends of the mainline (where it meets a post, a station or a junction), and none within 30 m of a W5 sign.
- None in a no ABS zone.
- None when another signal looking the same way is closer than 8 m. It is not moved off the circuit end.
- The block after a signal runs to the next signal looking the same way, or to the end of the mainline. A signal with a block shorter than the minimal block length is removed. They are removed one at a time, starting with the one whose next signal is not short itself.
- The last ABS signal in its direction, with no signal looking the same way further along before the mainline ends, is "last" and carries the W18 board.

**Distant signals**
- One for each entry signal, on the mainline looking the same way, as far before it as the distant maximum. It is closer where the mainline is shorter, up to where the mainline ends.
- None when an ABS signal looking the same way stands on that stretch (it warns of the entry signal).
- None when less than the distant minimum of mainline is before the signal.

**Repeater signals (I, II, III)**
- A signal can not be seen from far when the track bends. A repeater stands where the track turns more than the repeater angle from the signal before it (the entry signal, or the repeater before).
- Back from the entry signal, a place is tried every increment, up to three increments. The first place that turns enough gets the first repeater. The next is looked for one increment after it. This goes on up to the repeater maximum.
- Only on the mainline, and never past a junction. A repeater is not moved to a circuit end.
- Signals looking the same way are the ones it avoids.

**Icons that exist but are not placed yet**: big and small shunting signals, ABS with S1a, the departure repeater, and the wrong side signals (the icons are in `js/signalicons.js`).

## Signal layers and icons

- Layers: Main Signals (entry, exit), ABS Signals, Distant and Repeater Signals, Shunting Signals. Signals and signs show from zoom 0.15.
- Signal types: Entry, Exit, Repeater (I, II, III), Distant, Big shunting, Small shunting, ABS, ABS with S1a, ABS last (W18), ABS with S1a last (W18), Departure repeater, Wrong side left, Wrong side right.
- Debug layers: Circuit areas (the 4 m wide area of each circuit piece) and No ABS zones (orange).

## Map rules

- Zoom: scroll steps are 1.25x and button steps 1.5x. Zoom goes from 0.01 to 60. The default map padding is 500.
- Anything more than 60 px outside the view is culled.
- Zones are at most 700 m long.
- Curve grade, length and curvature are sampled at 80 steps per Bezier curve.
- Grade colors, the speed gradient and the altitude gradient are in `config.js`. Siding usage codes: I Inbound, O Outbound, L Loading, P Locomotive Parking, S Car Storage, LP Passenger Transfer, SP Passenger Car Storage, D Service & Repair.

## Routing (directions)

- The route is the fastest one, found over a graph of the tracks. Start and end points snap to the network: the search takes 48 steps, up to 1200 m away.
- Speed on a stretch is the posted speed, with these limits:
  - a posted speed of 120 or more is treated as unposted and capped at 90 km/h;
  - a curve with a radius under 170 m is capped at 40 km/h;
  - the speed never goes above 120 km/h.
- A grade over 6% is impassable. Below that, speed is multiplied by max(0.35, 1 - 0.04 x grade in %).
- The time estimate accelerates at 0.35 and brakes at 0.5 between speed limits.
- The route line is sampled every 25 m.

## Contribution notes

Please avoid using AI to generate code for pull requests. It makes it much more difficult to maintain and slows maintenance of features to a crawl. This project was built by hand with a specific architecture. AI may make functional code, but not sensible code.
