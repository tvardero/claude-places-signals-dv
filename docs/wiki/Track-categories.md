# Track categories (station map)

The code wins where this page and the code differ. Distances are in meters. "Block length" means the minimal and maximal block lengths from the [[Settings]].

Each track is in at most one category. They are claimed in this order: abandoned, service, yards, extra yard, station tracks, spurs, posts. A "switch" is the junction tracks that share a stem (the through and the diverging track). It is taken whole or not at all.

## Abandoned tracks

1. Tracks of yards named "Abandoned" are the seeds.
2. A switch is abandoned when the track at its stem is abandoned, or when the tracks at the far ends of both exits are abandoned.
3. A plain track with both ends on abandoned tracks is abandoned.
4. Rules 2 and 3 repeat until nothing changes. Nothing else is abandoned. Named yard tracks of other yards and turntables are never taken.

## Service tracks

- Seeds: turntables and the tracks that connect to them (a track end within 0.1 m of the turntable circle), parking tracks (usage or designation starting with P), usage D tracks, M yard tracks, yards whose name starts with T, and the spur at Iron Mine East (the first track named "Road 3").
- Each end of a seed grows along plain track up to the next junction. A run longer than 600 m is not added at all.
- A switch joins when both of its exits touch the category.
- These two steps repeat until the switch step adds nothing.
- Turntables, named yard tracks and tracks that are already taken are never added.

## Extra yard tracks

Yard tracks named "A". They grow like service tracks, then shrink like yards (yard rule 6): a grown plain track at a loose end of the category (an end that touches no other extra yard track) is not extra yard, and neither are the plain tracks after it, up to the first switch or the first track named "A". The switch and its branches stay.

## Yards

Yards are grouped by station and yard name.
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

## Station tracks

1. Tracks with a special name (yard limits [#], unnamed [Y]) that nothing has claimed. Also tracks that yard rule 6 unclaimed (they keep their station), and balloon tracks. A balloon track is a plain road between the shunting limits of one station, found by probing.
2. An unclaimed switch that touches a yard, service, extra yard or station track.
3. Gap fill: a free track of 600 m or less with both ends on yard, service, extra yard or station tracks, when the stations at both ends are the same or unknown.
4. Rules 2 and 3 repeat until rule 2 adds nothing.
- A track without a station takes the station of the track it touches, repeatedly. Turntables and their connections do the same.

## Spurs

1. Seeds are dead end tracks that nothing has claimed. A dead end track has one end that touches nothing.
2. A spur grows along plain track up to the next junction.
3. A switch is a spur when its entry touches a spur, or when both of its exits touch spurs.
4. A plain track with both ends on spurs is a spur, however long.
5. Rules 2 to 4 repeat. Claimed tracks and turntables are never added.

## Shunting limits

A shunting limit is the stretch from a station out to its W5 sign.
1. Seeds are unclaimed tracks that touch a station track of any category. The limits start there.
2. A limit grows over unclaimed tracks and junctions only. Station tracks, turntables, spurs and abandoned tracks stop it.
   - A junction entered from an exit is only passed toward its entry.
   - A junction entered from its entry is passed through all exits, separately.
   - It never steps to a point closer to the station.
3. The growth stops at the shunting limit length from the station track. It also stops in the middle between the station and the nearest end of another station, so limits of two stations never overlap. A track can be partly inside a limit.
4. From the end of every limit, the same plain track is followed 600 m further, up to the first junction. If the limit of another end of the same station is passed on the way, that plain track becomes a station track. Everything is then evaluated again, at most 20 times.
5. Tracks where the limits of two different stations meet are remembered as connections between the stations. A track reached by one limit near each end, with a gap between, is not a connection.

## Posts

Posts are found last, after the [[circuits|Signal-circuits]], because the circuits decide the lengths. The other categories do not depend on them.

Posts are mainline junction areas outside stations, where a full block does not fit.
1. Seeds are switches outside stations that no category has claimed.
2. They grow in all directions over roads where a full block does not fit, and the junctions between them. A road is measured by its circuits, not by its track length: it is the longest plain [[circuit|Signal-circuits]] on it, what is left after the circuits of switches and crossings grew over the track (a track without a plain circuit is 0 m). A road with a plain circuit of the minimal block length or longer is not part of a post.
3. Only unused mainline track counts. Nothing that a station category or a spur has.
4. A track with both ends on the same post is part of that post.
5. Ungrow: a post end that touches no other post track is a loose end. From it, the plain tracks up to the first switch are not post. The switch and its branches stay.

