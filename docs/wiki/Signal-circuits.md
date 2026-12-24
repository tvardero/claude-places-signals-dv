# Signal circuits

Stage 2 of the [signal logic](Home#the-signal-pipeline), in `js/signalcircuits.js`. It cuts every track into circuits. Distances are in meters. The values named here are [settings](Settings).

A circuit takes an area as wide as a train (3.8 m by default, 1.9 m on each side of the track). Turntables are in no circuit. Turn on the "Circuit areas" debug layer to see them on the map.

## Kinds of pieces

| Kind | What it is |
|---|---|
| Branch | A switch, with what it grew over plain track |
| Crossing | A level crossing, with what it grew |
| Plain | A circuit of plain track |

## Rules

### 1. Switches

Every switch is one circuit.

### 2. Crossings

Two plain tracks that cross without a switch, within 3 m of the same height, make a crossing.

- It reaches `1.5 m / sin(angle)` in each direction on both tracks (the sine is taken as at least 0.1).
- It is one circuit, and both tracks are cut there.
- Crossings that overlap on a track are merged. A gap under 2 m between two crossings goes to the first one.

### 3. Clearance

Switch and crossing circuits grow over the neighbouring plain tracks (along chains of plain tracks joined end to end) until a train standing at the end would be clear.

- "Clear" means the edge across the track, as wide as a train, is at least half a train width from every other track at about the same height (3 m).
- Growth is limited to 100 m. Growth that was needed gets 1 m extra.
- Crossings grow first, then switches, from their heels. A switch does not grow from its toe.
- When two growing circuits run out of room, they meet in the middle of the gap.
- A heel growing into the toe of another switch has nothing to meet, so it grows as far as it needs.

### 4. Plain track

What rules 1 to 3 leave of a plain track is a plain circuit.

### 5. Shunting limit cuts

A plain circuit is cut where a shunting limit ends, whatever the block lengths. There is no cut on spurs, dead end tracks, or inside what rule 3 grew.

### 6. Block length

A plain circuit longer than the maximal block length (1500 m by default) is split into equal parts, as few as needed to get each at most that long. No part is made shorter than the minimal block length (600 m), so a circuit under twice the minimum stays whole even if it is over the maximum.

### 7. Short circuits

A plain circuit under 10 m is merged into its shortest neighbour (which may be a switch), shortest circuit first. A neighbour follows it on a track or shares a track end with it.

For this rule, the length of a switch circuit is the shorter of its through and diverging tracks, and of a crossing its shortest segment.

### Switched off: aligning ends on parallel tracks

The code also has a rule that lines up circuit ends on parallel tracks (`alignEnds`). Its call is commented out, so it has no effect.

## Overlaps

For each grown piece, the code notes which pieces of other circuits its area overlaps (middle lines closer than a train width, near the same height). The tooltip in the "Signal circuits random" color mode shows them. No placement rule uses them yet.
