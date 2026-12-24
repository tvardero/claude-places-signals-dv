# Signal placement

Stage 3 of the [signal logic](Home#the-signal-pipeline), in `js/signalplacement.js`. Distances are in meters. The values named here are [settings](Settings).

The rules are grouped by [track category](Track-categories): first inside stations, then outside. Moving and merging signals comes after that.

## Common rules

- Every signal is **for trains going one way**. It stands 2.1 m to the right of the track, as those trains see it (the D1 sign is the exception).
- **Plain run:** the unbroken stretch of plain circuits, over plain tracks joined end to end, up to a switch, a crossing or what grew from them.
- **Looks at a dead end:** every way ahead of the signal, through switches too, ends at a track end that touches nothing. A way that loops or runs over more than 40 tracks does not count.
- **Back-off:** exit and shunting signals placed at the end of a circuit stand 1 m back from it, so they are clear of the switch.
- Entry and exit signals are drawn without speed bars for now.
- **Run order:** the code places Z1, S1 at dead ends of yard exit tracks and D1, W5, entry and repeater, distant and ABS, exit (spurs, posts, yards), the other yard track signals and service exits, and last the signals before switches and crossings. This matters where a rule checks for signals already there.

### Exit and shunting signals on yard tracks

1. Take the longest stretch of plain circuits on the track.
2. Follow the way from it in both directions to the first junction or crossing.
3. The signal stands there, for trains leaving.
4. There is none inside a shunting limit.
5. Where the signal would look at a dead end, a different signal stands there, given per category below.
6. A yard track that ends at a dead end with no switch or crossing before it gets nothing from these rules: an [S1 signal](#signal-placement-on-yard-tracks) or a `Z1` sign stands at that end.

### Signals before switches and crossings in stations

"Station" here means yard, extra yard, service and station tracks.

1. A candidate stands on every plain station track, before each station switch at its ends.
2. A candidate stands before each crossing on the track, both ways.
3. It is dropped when the plain run behind it is shorter than the shunting block length (a locomotive does not fit).
4. It is dropped when an entry, exit, terminus or shunting signal for the same way is already there: within 5 m on the same track, or on the plain run behind it within the shunting block length.

# Inside station

## Signal placement on yard tracks

1. **Exit signals** on tracks with usage `I`, `O` or `LP`, and also `S` and `SP` if "Place exit signals on storage tracks" is on. See [yard track signals](#exit-and-shunting-signals-on-yard-tracks).
2. Of the passthrough tracks (designation `--`), only the longest one of each yard gets **exit signals**.
3. Where the way from a track with one of the exit usages above leads to a dead end, a **terminus signal** stands instead of the exit signal. Passthrough tracks get nothing there.
4. **Small shunting signals** on the other tracks with a yard name and siding number, placed the same way.
5. Where the way from such a track leads to a dead end, a **small shunting signal** stands instead.
6. An **S1 signal** stands at the dead ends of tracks with one of the exit usages above, in place of the `Z1` sign, for trains arriving there. It also counts when plain tracks without a switch lie between the yard track and the dead end.
7. **Small shunting signals** before switches and crossings. See [station candidates](#signals-before-switches-and-crossings-in-stations).

## Signal placement on extra yard tracks

These are the `A` yard tracks.

1. **Exit signals** by usage, the same as on yard tracks, with **terminus signals** where the way leads to a dead end.
2. **Small shunting signals** on the other tracks with a yard name and siding number.
3. Where a whole train (the shunting limit length) fits on the plain run behind such a shunting signal, it is an **exit signal** instead.
4. Where the way from such a track leads to a dead end, a **small shunting signal** stands instead of either.
5. An **S1 signal** stands at dead ends by usage, the same as on yard tracks.
6. **Small shunting signals** before switches and crossings.

## Signal placement on service tracks

1. **Big shunting signals** at each exit: where a plain service track meets a track that is not a service track (turntables do not count), for trains leaving. None looking at a dead end.
2. **Small shunting signals** before switches and crossings.
3. Where a whole train fits on the plain run behind such a signal, it is an **exit signal** instead.

## Signal placement on shunting limits

1. A **W5 sign** stands at the end of every [shunting limit](Track-categories#shunting-limits), for trains leaving the station.
2. An **entry signal** candidate stands opposite every W5, for trains heading into the station.
3. No exit signal of a spur or yard track, and no shunting signal at the end of a yard track, stands inside a shunting limit.

## Signal placement on other station tracks

1. **Exit signals** on passthrough tracks (designation `--`): only the longest one of each station, counted together with the passthrough extra yard tracks.
2. **Small shunting signals** before switches and crossings.
3. Where a whole train fits on the plain run behind such a signal, it is an **exit signal** instead.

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

2. **Station entries:** a **small shunting signal** stands before the first station switch, on a track outside the station that ends at it. This covers any such track except spurs and abandoned tracks. The two drop checks of [station candidates](#signals-before-switches-and-crossings-in-stations) apply.

## Signal placement on spurs

1. An **exit signal** stands where a spur's plain track meets a track that is not a spur: at the end of its last plain circuit there, for trains leaving the spur.
2. None stands inside a shunting limit or looking at a dead end.
3. A **Z1 sign** (buffer stop) stands at every dead end of a plain track, for trains arriving there. This applies to dead ends of every category, not only spurs, except yard dead ends with an exit usage (they get an `S1`) and tracks that connect to a turntable.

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
