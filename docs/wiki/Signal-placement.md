# Signal placement

Stage 3 of the [signal logic](Home#the-signal-pipeline), in `js/signalplacement.js`. Distances are in meters. The values named here are [settings](Settings).

## Common rules

- Every signal is **for trains going one way**. It stands 2.1 m to the right of the track, as those trains see it (the D1 sign is the exception).
- Signals are placed in the order below. Later ones can see earlier ones.

| Order | What | Where |
|---|---|---|
| 1 | [Z1 and D1 signs](#1-z1-and-d1-signs) | Dead ends and abandoned tracks |
| 2 | [W5 signs](#2-w5-signs) | Ends of shunting limits |
| 3 | [Entry signals and repeaters](#3-entry-signals) | Into stations and posts |
| 4 | [Distant and ABS signals](#4-distant-and-abs-signals) | Mainline between entry signals |
| 5 | [Exit signals](#5-exit-signals) | Spurs, posts, yards |
| 6 | [Big shunting signals](#6-big-shunting-signals) | Yard and service tracks |
| 7 | [Small shunting and dwarf exit signals](#7-small-shunting-and-dwarf-exit-signals) | Switches and crossings in stations |

Terms used below:

- **Plain run:** the unbroken stretch of plain circuits, over plain tracks joined end to end, up to a switch, a crossing or what grew from them.
- **Looks at a dead end:** every way ahead of the signal, through switches too, ends at a track end that touches nothing. A way that loops or runs over more than 40 tracks does not count.
- **Back-off:** exit and shunting signals placed at the end of a circuit stand 1 m back from it, so they are clear of the switch.

## 1. Z1 and D1 signs

- **Z1 (buffer stop):** at every dead end of a plain track, for trains arriving there. Not on tracks that connect to a turntable.
- **D1 (track closed):** at every end of an abandoned track that touches a track which is not abandoned, for trains about to enter it. It stands in the middle of the track. The through and diverging tracks of one switch sharing the end get one sign.

## 2. W5 signs

One at the end of every [shunting limit](Track-categories#shunting-limits), for trains leaving the station.

## 3. Entry signals

### Candidates

- Opposite every W5, for trains heading into the station.
- At every entry of a post: where a mainline plain track meets the post, at the end of its last plain circuit, for trains heading into the post.

### Fitting a block before the signal

1. The plain run before the signal is measured. If it is at least the minimal block length, or ends at a dead end, the signal stays.
2. Otherwise the signal moves back behind the junction, to the start of the first plain circuit there. A switch entered at its toe leads to both heels, so each gets a signal. A switch entered at a heel leads to its toe only.
3. This repeats, past at most 6 switches.
4. If the way reaches a station, post or spur (any category), no signal is placed that way.

### Removing duplicates

Signals that did not move are placed first. A later signal for the same way of travel is dropped when another one:

- is within 5 m on the same track, or within 1 m on any track, or
- stands on the plain run before it, within the minimal block length.

Entry signals are drawn without speed bars for now.

### Repeater signals

1. Repeater I goes the repeater distance (100 m) before the entry signal, only if there is that much plain track with no switch.
2. It is placed only when the signal **can not be seen** from the visibility range (300 m) before it, or from the far end of the plain track if a switch comes sooner: the angle between the signal's normal and the line to that point is more than the visibility angle (15°).
3. Repeater II is placed the same way before repeater I, and III before II, up to the repeater count.

## 4. Distant and ABS signals

These go on a mainline track that carries **both** its entry signals, one for each way of travel. The **road** is the stretch between them, and its **blocks** are its plain circuits.

| Blocks | Placed |
|---|---|
| 0 or 1 | Nothing |
| 2 | A distant signal for each way, at the border between the blocks |
| 3 or more | An ABS signal for each way at every border between blocks. The last one before the entry signal has the state "Last (W18)" |

## 5. Exit signals

All exit signals are drawn without speed bars for now.

### Spurs

At each end where a spur's plain track meets a track that is not a spur: at the end of its last plain circuit there, for trains leaving the spur. None inside a shunting limit or looking at a dead end.

### Posts

On the plain tracks of a post, candidates stand before every switch, and before every shunting limit (for trains about to enter it). A candidate is kept only if:

1. it is not inside a shunting limit (those before a limit are on its edge on purpose),
2. it does not look at a dead end,
3. a whole train (the shunting limit length) fits on the plain run behind it,
4. no other post exit signal for the same way stands on that run. Candidates before switches are decided first.

### Yards

These tracks get exit signals:

- yard and extra yard tracks with usage `I`, `O` or `LP`,
- the same with usage `S` or `SP`, if "Place exit signals on storage tracks" is on,
- of the passthrough tracks (designation `--`), only the longest one of each yard (for those outside a yard, of each station).

From the longest stretch of plain circuits on the track, the way is followed in both directions to the first junction or crossing. The signal stands there, for trains leaving. None at a dead end, inside a shunting limit, or looking at a dead end.

## 6. Big shunting signals

### Named yard tracks

Tracks with a yard name and siding number (yard or extra yard) that do **not** get exit signals get big shunting signals, placed exactly like yard exit signals.

On extra yard (`A`) tracks, if a whole train fits on the plain run behind the signal, it is an exit signal instead.

### Service tracks

At each end where a plain service track meets a track that is not a service track (turntables do not count), for trains leaving. None looking at a dead end.

## 7. Small shunting and dwarf exit signals

"Station" here means yard, extra yard, service and station tracks. Spurs get none.

### Candidates

- **Inside stations:** on every plain station track, before each station switch at its ends, and before each crossing on it (both ways).
- **Station entries:** on a track outside the station (not a spur or abandoned), before the first station switch.

### Checks

A candidate is dropped when:

- the plain run behind it is shorter than the shunting block length (a locomotive does not fit), or
- an entry, exit or shunting signal for the same way is already there: within 5 m on the same track, or on the plain run behind it within the shunting block length.

### Which signal

It is a **dwarf exit signal** when it is inside a station but not on a yard or extra yard track, and a whole train fits on the plain run behind it. Otherwise it is a **small shunting signal**. Station entries are always small shunting signals.
