# Routing

The directions panel (`js/directions.js`, `js/pathfinder.js`). Distances are in meters, speeds in km/h.

## Using it

The first click sets the start, the second the end. "Add stop" inserts a stop before the end. A route with stops is found leg by leg.

## Finding the route

- The route is the **fastest** one (A* over a graph of the track curves).
- A clicked point snaps to the nearest track (each curve is sampled in 48 steps). Points more than 1200 m from any track give no route.
- Every curve can be driven both ways, and switch geometry is **not** considered: a route may reverse at a switch.

## Speed on a stretch

1. Start from the posted speed. A posted speed of 0 can not be used at all.
2. A posted speed of 120 or more is treated as unposted and capped at 90.
3. A curve with a radius under 170 m is capped at 40.
4. The panel's maximum speed applies (default 120, at least 10).
5. A grade above the maximum grade (default 6 %) is impassable. Below it, the speed is multiplied by `max(0.35, 1 - penalty x grade in %)`. The penalty is 0.04 by default.

The maximum speed, maximum grade and grade penalty can be changed in the panel.

## Time estimate

The train starts and ends at rest, accelerates at 0.35 m/s² and brakes at 0.5 m/s² between the speeds of neighbouring stretches.

The panel shows the distance, the estimated time, the steepest grade, the highest speed used and the highest speed limit. The route line is sampled every 25 m.
