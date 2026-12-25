# Signal placement

Stage 3 of the [signal logic](Home#the-signal-pipeline), in `js/signalplacement.js`. Distances are in meters. The values named here are [settings](Settings).

The rules are grouped by [track category](Track-categories): first inside stations, then outside. Moving and merging signals comes after that.

## Common rules

- Every signal is **for trains going one way**. It stands 2.1 m to the right of the track, as those trains see it (the D1 sign is the exception).
- **Plain run:** the unbroken stretch of plain circuits, over plain tracks joined end to end, up to a switch, a crossing or what grew from them.
- **Looks at a dead end:** every way ahead of the signal, through switches too, ends at a track end that touches nothing. A way that loops or runs over more than 40 tracks does not count.
- **Back-off:** exit and shunting signals placed at the end of a circuit stand 1 m back from it, so they are clear of the switch.
- Entry and exit signals get speed bars from their [speed indication](#speed-indication).
- **Run order:** the code places Z1, S1 at dead ends of yard exit tracks and D1, W5, entry and repeater, distant and ABS, exit (spurs, posts, yards), the big shunting signals of yard tracks, then service tracks, station track exit signals, and last the small shunting signals. This matters where a rule checks for signals already there.

### Exit and shunting signals on yard tracks

1. Take the longest stretch of plain circuits on the track. Where crossings split the track, the shorter segments are not used by these rules.
2. Follow the way from it in both directions to the first junction or crossing.
3. The signal stands there, for trains leaving.
4. There is none inside a shunting limit.
5. Where the signal would look at a dead end, a different signal stands there, given per category below.
6. A yard track that ends at a dead end with no switch or crossing before it gets nothing from these rules: an [S1 signal](#signal-placement-on-yard-tracks) or a `Z1` sign stands at that end.

### Small shunting signals before switches and crossings

This applies inside stations, on tracks of every station category: yard, extra yard, service and station tracks.

1. A **small shunting signal** stands before every switch and crossing, facing it.
2. It is dropped when there is a signal for the same way already: within 5 m on the same track, or on the plain run behind it within the shunting block length.
3. It is dropped when a locomotive does not fit behind it: a switch or a crossing stops the plain run before the shunting block length. A run that ends at a dead end keeps it.

# Inside station

## Signal placement on yard tracks

This covers extra yard (`A`) tracks too.

1. An **exit signal** is placed on both ends of every track with usage `I`, `O` or `LP` (also `S` and `SP` if "Place exit signals on storage tracks" is on), and of every passthrough track (designation `--`) longer than 100 m. See [yard track signals](#exit-and-shunting-signals-on-yard-tracks).
2. Where the exit signal would be on a dead end, an **S1 signal** is placed instead.
3. Where the exit signal points into a dead end, a **terminus signal** is placed instead.
4. Where no exit signal is placed, on the other tracks with a yard name and siding number, a **big shunting signal** is placed instead.
5. Where the big shunting signal would be on a dead end, a **`Z1` sign** is placed instead.
6. Where the big shunting signal would point into a dead end, a **small shunting signal** is placed instead.

**Small shunting signals** also go before switches and crossings that have no signal yet. See [station candidates](#small-shunting-signals-before-switches-and-crossings).

## Signal placement on service tracks

1. A **big shunting signal** is placed at each end of the track, the same way as on [yard tracks](#exit-and-shunting-signals-on-yard-tracks).
2. Where that signal would stand before a turntable, it is dropped.
3. Where it would be on a dead end, a **`Z1` sign** is placed instead.
4. Where a locomotive does not fit behind the signal (the shunting block length), it is moved back behind that switch or crossing. This repeats until it fits, past at most 6 of them. A switch entered at its toe leads to both heels. A run that ends at a dead end keeps the signal.
5. [Small shunting signals](#small-shunting-signals-before-switches-and-crossings) go before switches and crossings.

## Signal placement on shunting limits

1. A **W5 sign** stands at the end of every [shunting limit](Track-categories#shunting-limits), for trains leaving the station.
2. An **entry signal** candidate stands opposite every W5, for trains heading into the station.
3. No exit signal of a spur or yard track, and no shunting signal at the end of a yard track, stands inside a shunting limit.

## Signal placement on other station tracks

1. An **exit signal** is placed on every plain segment longer than the train length (the shunting limit length), before the switch or crossing at each of its ends.
2. [Small shunting signals](#small-shunting-signals-before-switches-and-crossings) go before every switch and crossing where there is no signal yet.
3. A small shunting signal is dropped where a locomotive does not fit behind it.

# Outside station

## Signal placement on posts

1. An **entry signal** candidate stands at every entry of a post: where a mainline plain track meets the post, at the end of its last plain circuit, for trains heading into the post.
2. **Exit signal** candidates on the plain tracks of the post stand before every switch.
3. More candidates stand before every shunting limit, for trains about to enter it.
4. An exit candidate is dropped when it is inside a shunting limit (those before a limit are on its edge on purpose) or looks at a dead end.
5. It is dropped when a whole train does not fit on the plain run behind it.
6. It is dropped when another post exit signal for the same way stands on that run. Candidates before switches are decided first.

## Signal placement on mainline

1. **Distant and ABS signals** go on a track that carries **both** its entry signals, one for each way of travel. The **road** is the stretch between them, and its **blocks** are its plain circuits.

   | Blocks | Placed |
   |---|---|
   | 0 or 1 | Nothing |
   | 2 | A distant signal for each way, at the border between the blocks |
   | 3 or more | An ABS signal for each way at every border between blocks. The last one before the entry signal has the state "Last (W18)" |

2. **Forewarnings (W11a)** are placed ahead of every distant and ABS signal the same way as [repeater signals](#repeater-signals) ahead of entry signals: the same distance, visibility check and count. The one nearest the signal has 1 stripe, the next ones 2 and 3.
3. **Station entries:** a **small shunting signal** stands before the first station switch, on a track outside the station that ends at it. This covers any such track except spurs and abandoned tracks. The two drop checks of [small shunting signals](#small-shunting-signals-before-switches-and-crossings) apply.

## Signal placement on spurs

1. An **exit signal** stands where a spur's plain track meets a track that is not a spur: at the end of its last plain circuit there, for trains leaving the spur.
2. None stands inside a shunting limit or looking at a dead end.
3. A **Z1 sign** (buffer stop) stands at every dead end of a plain track, for trains arriving there. This applies to dead ends of every category, not only spurs, except dead ends of yard tracks with exit signals (they get an `S1`) and tracks that connect to a turntable.

## Signal placement on abandoned

1. A **D1 sign** (track closed) stands at every end of an abandoned track that touches a track which is not abandoned, for trains about to enter it.
2. It stands in the middle of the track.
3. The through and diverging tracks of one switch sharing the end get one sign.

# Signal movement and merging

## Moving entry signals

1. The plain run before an entry signal candidate is measured. If it is at least the minimal block length, or ends at a dead end, the signal stays.
2. Otherwise the signal moves back behind the junction, to the start of the first plain circuit there.
3. A switch entered at its toe leads to both heels, so each gets a signal. A switch entered at a heel leads to its toe only.
4. This repeats, past at most 6 switches.
5. If the way reaches a station, post or spur (any category), no signal is placed that way.

## Merging and dropping entry signals

Signals that did not move are placed first. A later signal for the same way of travel is dropped when another one:

1. is within 5 m on the same track, or within 1 m on any track, or
2. stands on the plain run before it, within the minimal block length.

## Repeater signals

These are placed once the entry signals are in their final places.

1. Repeater I goes the repeater distance (100 m) before the entry signal, only if there is that much plain track with no switch.
2. It is placed only when the signal **can not be seen** from the visibility range (300 m) before it, or from the far end of the plain track if a switch comes sooner: the angle between the signal's normal and the line to that point is more than the visibility angle (15°).
3. Repeater II is placed the same way before repeater I, and III before II, up to the repeater count.

# Speed indication

This sets the speed bars of entry and exit signals, after all signals are placed. Speeds are the posted speeds of the map (the "Speed" color mode).

| Speed | Bar | Driver prepares to reduce to |
|---|---|---|
| 60 km/h or more | Green | 60 |
| 40 to 59 km/h | Yellow | 40 |
| Under 40 km/h | None | 20 or 30 |

What the speed is taken from depends on the "Show speed indication" setting.

## Diverging by map data

1. Only the **first switch ahead** of the signal counts. Later switches and the rest of a post or station are ignored.
2. A switch entered at its toe offers both branches. A switch entered at a heel counts only when the train is on the diverging branch.
3. The branch speed is the lower of the switch track and the first track curve after its heel.
4. A signal **never has both bars**.

## Lowest speed of the branches

The same, but the diverging branch of a switch is the one with the lower speed. With equal speeds, it is the one with the slower curve after the heel. If those are equal too, it is the diverging one by the map data.

## Lower speed than inbound

1. A **route** runs through posts and stations, from the signal to the next signal for the same way (entry, exit, ABS, terminus or S1), or to where it leaves a post. Ways longer than 5000 m with neither are ignored.
2. A route's speed is the lowest posted speed on the way.
3. Every route that is slower than the track at the signal asks for its bar, so a signal **can have both**.
