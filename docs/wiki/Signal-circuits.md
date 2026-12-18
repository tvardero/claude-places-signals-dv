# Signal circuits

The code wins where this page and the code differ. Distances are in meters. "Block length" means the minimal and maximal block lengths from the [[Settings]].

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

