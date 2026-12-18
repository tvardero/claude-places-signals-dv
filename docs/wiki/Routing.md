# Routing (directions)

The code wins where this page and the code differ. Distances are in meters.

- The route is the fastest one, found over a graph of the tracks. Start and end points snap to the network: the search takes 48 steps, up to 1200 m away.
- Speed on a stretch is the posted speed, with these limits:
  - a posted speed of 120 or more is treated as unposted and capped at 90 km/h;
  - a curve with a radius under 170 m is capped at 40 km/h;
  - the speed never goes above 120 km/h.
- A grade over 6% is impassable. Below that, speed is multiplied by max(0.35, 1 - 0.04 x grade in %).
- The time estimate accelerates at 0.35 and brakes at 0.5 between speed limits.
- The route line is sampled every 25 m.

