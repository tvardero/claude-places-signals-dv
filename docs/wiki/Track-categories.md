# Track categories

Stage 1 of the [signal logic](Home#the-signal-pipeline), in `js/stationmap.js`. It sorts the tracks into categories, finds the shunting limits and, after the [circuits](Signal-circuits), the posts. Distances are in meters.

## Terms

- **Plain track:** a track that is not part of a switch.
- **Switch:** the junction tracks that share one end, the **toe**: a **through** track and a **diverging** track. Their far ends are the **heels**. A switch is taken whole or not at all.
- **Named yard track:** a yard track with a yard name, like `B`. **Unnamed** ones are `[Y]` tracks without a yard name, `[#]` marks yard limits.

Each track is in at most one category. They are claimed in this order:

| Order | Category | In short |
|---|---|---|
| 1 | Abandoned | Yards named `Abandoned` and what hangs on them |
| 2 | Service | Turntables, parking, repair, `M` and `T*` yards |
| 3 | Yards | Numbered yard tracks and what connects them |
| 4 | Extra yard | `A` yard tracks |
| 5 | Station | Everything else inside station limits |
| 6 | Spur | Dead ends outside stations |
| 7 | Post | Junction areas on the mainline too small for a block |

What is left is **mainline**.

## Abandoned

1. Seeds: tracks of the yards named `Abandoned`.
2. A switch joins when the track at its toe is abandoned, or the tracks at both heels are.
3. A plain track joins when both its ends touch abandoned tracks.
4. Rules 2 and 3 repeat until nothing changes.

Turntables and named tracks of other yards are never taken.

## Service

1. Seeds:
   - turntables, and the tracks that end on a turntable's circle (within 0.1 m), except `A` yard tracks,
   - parking tracks (usage or designation starting with `P`),
   - usage `D` tracks,
   - `M` yard tracks and yards whose name starts with `T`,
   - the spur at Iron Mine East (hardcoded: the first track named `Road 3`).
2. Each end of a track of the category grows along plain track up to the next junction. A run longer than 600 m is not added at all.
3. A switch joins when both its heels touch the category.
4. Rules 2 and 3 repeat until 3 adds nothing.

Turntables, named yard tracks and claimed tracks are never added by growth.

## Yards

Yards are grouped by station and yard name.

1. Seeds: tracks with a yard name, except the yards `A`, `M`, `T*`, `Abandoned`, parking tracks, and tracks already claimed.
2. Each end grows along plain track up to the next junction, never into another station's tracks or named tracks. A run longer than 600 m is not added at all.
3. A switch becomes part of a yard when one of these holds:
   - **a)** its toe and one heel touch the same yard,
   - **b)** both heels touch the same yard,
   - **c)** one heel touches the yard and the other touches an unnamed track of the same station,
   - **d)** its toe touches the yard and a heel touches an unnamed track of the same station,
   - **e)** a heel touches the yard, and from another free end of the switch a second switch is reached at its toe, with a heel on the same yard. The search goes over at most 200 m of plain track in total and at most 3 switches deep.
4. An unnamed track of the same station that touches the yard becomes part of it.
5. Rules 2 to 4 repeat until 3 and 4 add nothing.
6. **Loose ends are given up.** A yard end that touches no other yard track is loose. From it, tracks without a yard name up to the first switch or named track leave the yard. The switch stays, with both its tracks.

## Extra yard

Seeds are the `A` yard tracks. They grow like service tracks (rules 2 to 4). Then loose ends are given up: from them, plain tracks that are not seeds leave, up to the first switch or `A` track.

## Station tracks

1. Unclaimed unnamed and yard limit tracks, the tracks that yard rule 6 gave up (they keep their station), and balloon tracks (see [shunting limits](#shunting-limits)).
2. An unclaimed switch that touches a yard, service, extra yard or station track.
3. A free track of 600 m or less with both ends on such tracks, when the stations at both ends are the same or unknown.
4. Rules 2 and 3 repeat until 2 adds nothing.

A track without a station name takes the name of a track it touches.

## Spurs

1. Seeds: unclaimed dead end tracks (one end touches nothing, the other touches a track).
2. A spur grows along plain track up to the next junction.
3. A switch joins when its toe touches a spur, or both its heels do.
4. A plain track with both ends on spurs joins, however long.
5. Rules 2 to 4 repeat. Claimed tracks and turntables are never added.

## Shunting limits

A shunting limit is the stretch from a station out to its **W5** sign.

1. It starts at the first switch into the station: the outermost station switch, on the side away from the station. Every switch next to a station track is part of the station (station tracks rule 2), so no other switch lies between.
2. It grows over mainline tracks and switches. Station tracks, turntables, spurs and abandoned tracks stop it.
   - A switch entered at a heel is passed only toward its toe.
   - A switch entered at its toe is passed to each heel separately.
   - It never turns back toward the station.
3. It ends at the shunting limit length (300 m by default) from that switch, or halfway to the nearest end of another station, so two stations' limits never overlap. A limit can end in the middle of a track.
4. **Balloon tracks:** from the end of every limit, the same plain track is followed 600 m further, up to the first junction. If it runs into the limit of another end of the same station, it becomes a station track, and the station tracks and limits are worked out again (at most 20 times).

## Posts

Posts are found after the [circuits](Signal-circuits), because a road is measured by its circuits, not its track length. A post is a mainline junction area where a full block does not fit.

1. Seeds: switches that no category has claimed.
2. A post grows in all directions, over switches and over short roads. A road is **short** when its longest plain circuit is under the minimal block length (600 m by default). A track with no plain circuit counts as 0 m.
3. Only mainline tracks are used.
4. A track with both ends on the same post is part of it.
5. Loose ends are given up: from a post end that touches no other post track, plain tracks up to the first switch are not post.
