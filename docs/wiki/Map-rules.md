# Map rules

The code wins where this page and the code differ. Distances are in meters.

- Zoom: scroll steps are 1.25x and button steps 1.5x. Zoom goes from 0.01 to 60. The default map padding is 500.
- Anything more than 60 px outside the view is culled.
- Zones are at most 700 m long.
- Curve grade, length and curvature are sampled at 80 steps per Bezier curve.
- Grade colors, the speed gradient and the altitude gradient are in `config.js`. Siding usage codes: I Inbound, O Outbound, L Loading, P Locomotive Parking, S Car Storage, LP Passenger Transfer, SP Passenger Car Storage, D Service & Repair.

