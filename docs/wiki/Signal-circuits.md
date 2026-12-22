# Signal circuits

The code wins where this page and the code differ. Distances are in meters. "Block length" means the minimal and maximal block lengths from the [[Settings]].

Turntables are in no circuit. A circuit takes an area half of the train width on each side of its track (1.9 m on each side, 3.8 m wide, by default; the train width is a [[setting|Settings]]).

1. Every switch is one circuit.
2. Two plain tracks that cross without a switch, within 3 m of the same height, make a crossing. It reaches 1.5 m / sin(angle) in each direction from the crossing point on both tracks. The sine is never taken as less than 0.1. It is one circuit, and the tracks are cut there. Crossings that still overlap on a track are merged.
3. Clearance: switch and crossing circuits grow over the plain tracks next to them (along chains of plain tracks that join end to end). They grow until the edge where they end is half the train width (1.9 m) or more from every other track at about the same height (3 m), up to 100 m. A growth that was needed gets 1 m more, as a margin.
   - Crossings grow first, then switches from the ends of their branches. A switch does not grow from its entry (the stem, the throat).
   - When two circuits meet before both are clear: crossing and crossing, or crossing and switch branch, meet at the middle of the gap. Switch branch and switch branch meet at the middle of the gap too.
   - A switch branch that grows into the stem (the throat) of another switch, which does not grow, has nothing to meet: it grows its full need (to get clear, and the margin), not cut short.
   - Metadata: once a circuit has grown, the places where the area of each grown piece overlaps the area of another track are noted (middle lines closer than the train width, near the same height, not counting the tracks that continue the chain at its ends). Each grown piece keeps the pieces of other circuits that it overlaps: the track, the circuit, the piece (meters from the start of the track) and its kind. Overlaps with its own circuit and places in no circuit are left out. A switch's branches are the grown pieces on the plain tracks after them, so each branch lists what overlaps it. In the "Signal circuits random" color mode the tooltip of a circuit shows its number (written cNNN, like c261, while tracks and switches are #NNN), kind, length, the piece under the cursor and the overlaps of that piece: the track and piece of this circuit, the track and piece it overlaps, and that circuit.
4. Every plain track is a circuit, made of what rules 1 to 3 leave of it.
5. Shunting limits cut circuits on plain tracks where a limit ends. This does not apply on spurs and dead end tracks. A limit that ends on a switch is cut where the switch circuit starts anyway. A limit inside what rule 3 grew is not cut. Block length does not matter for these cuts.
6. A plain track circuit longer than the maximal block length is split into as few equal parts as it takes to get each part at most that long. A part is never shorter than the minimal block length. A circuit under twice the minimal length stays whole, even above the maximal length. This is done for each part the earlier rules left.
7. Circuit length: for a plain track its own length, for a switch the shortest of its branches, for a crossing the shortest of its two track segments.
8. A plain track circuit shorter than 10 m is merged with its shorter neighbour (a switch circuit too), the shortest first. Neighbours follow each other on a track or have a track end at the same point. Lengths add up, and a merged circuit that is still plain and under 10 m goes on.
9. Switched off for now (the call is commented out in the code). Align the ends on parallel tracks. Tracks run parallel when they are less than 10 m apart and within 15 degrees of each other's direction. An end may move toward an end on the parallel track. It may be the start of a switch circuit on a plain track, or a free cut between two parts of a split circuit. A cut of a shunting limit never moves.
   - The most it moves is 25 m, or 5 m when a yard track is involved.
   - a) A free cut and a switch circuit end move toward each other, each by up to the limit. A cut past the switch circuit end moves alone.
   - b) A switch circuit end grows over the plain track after it toward a switch circuit end that is further on, never the other way round.
   - c) Two free cuts meet half way.
   - At least 5 m of a circuit is always left.
   - Tracks of one yard line up along the whole yard, whatever the distance between the tracks.

