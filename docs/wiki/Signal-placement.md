# Signal placement

The code wins where this page and the code differ. Distances are in meters. "Block length" means the minimal and maximal block lengths from the [[Settings]].

## Where signals and signs stand

- Meters from the middle of the track: 2.25.
- Side: left when the track runs parallel to others and is the leftmost of them (never in the gap between two tracks), otherwise right. Parallel means within 10 m sideways and ahead, within 5 degrees of the direction, and within 2.5 m of the height.
- Circuit end: where a circuit ends within 30 m of the wanted place, the sign or signal is moved to it.
- Collisions: signals and signs closer than 8 m collide. The signal moves along its track (never sideways) in 1 m steps, up to 200 m, in the direction given for the type. If there is no free place, it is dropped.
- Never on a junction. A sign that would stand on one goes to the plain track before it, on the station side. It is dropped when there is none that is not a station track.

## W5 shunting limit sign

- One at the end of each shunting limit of a station, on the right of the track seen from the station.
- Never on spurs, dead end tracks, abandoned, service, extra yard, station or yard tracks, or turntables.
- It moves closer to the station when it collides, which keeps it inside the limit.

## Entry signals

- One for each W5 sign, facing the station.
- One for every entrance of a post: the plain track that leads into a post, at the end of its circuit, facing the post. Another post track at the same point does not count, and neither does a loop.
- Entry rule, repeated until nothing changes. From an entry signal, one minimal block length is traveled back, away from where it looks:
  - a) A junction on the way: the signal moves behind it, onto the plain track on the other side, at a circuit end. It becomes one signal per track when the junction splits there. If a signal for the same direction is already there (within 8 m), they are the same signal.
  - b) Another entry signal for the same direction on a plain track on the way: this one is merged with it (removed).
  - A signal that would have to cross a junction with no plain track behind it stays where it is.
  - The track traveled over is a "no ABS zone".

## Exit signals

- Spur exit: where a spur ends and joins another track, on the plain spur track at a circuit end, facing out of the spur.
- Post exit: on a plain post track longer than the minimal block length (a siding between its switches), before the junction at each of its ends, at a circuit end, facing the junction.

## ABS (automatic block signals)

- Both directions, where a circuit ends on the mainline. The mainline is plain tracks that are not posts, and the plain tracks joined to them end to end.
- None within 30 m of the ends of the mainline (where it meets a post, a station or a junction), and none within 30 m of a W5 sign.
- None in a no ABS zone.
- None when another signal looking the same way is closer than 8 m. It is not moved off the circuit end.
- The block after a signal runs to the next signal looking the same way, or to the end of the mainline. A signal with a block shorter than the minimal block length is removed. They are removed one at a time, starting with the one whose next signal is not short itself.
- The last ABS signal in its direction, with no signal looking the same way further along before the mainline ends, is "last" and carries the W18 board.

## Distant signals

- One for each entry signal, on the mainline looking the same way, as far before it as the distant maximum. It is closer where the mainline is shorter, up to where the mainline ends.
- None when an ABS signal looking the same way stands on that stretch (it warns of the entry signal).
- None when less than the distant minimum of mainline is before the signal.

## Repeater signals (I, II, III)

- A signal can not be seen from far when the track bends. A repeater stands where the track turns more than the repeater angle from the signal before it (the entry signal, or the repeater before).
- Back from the entry signal, a place is tried every increment, up to three increments. The first place that turns enough gets the first repeater. The next is looked for one increment after it. This goes on up to the repeater maximum.
- Only on the mainline, and never past a junction. A repeater is not moved to a circuit end.
- Signals looking the same way are the ones it avoids.

## Icons that exist but are not placed yet

Big and small shunting signals, ABS with S1a, the departure repeater, and the wrong side signals. The icons are in `js/signalicons.js`.

