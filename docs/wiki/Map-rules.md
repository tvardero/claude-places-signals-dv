# Map rules

How the map itself is drawn. Distances are in meters.

## View

- Zoom goes from 0.01 to 60. One scroll step is 1.25x, one zoom button press 1.5x.
- The map is loaded with 500 m of padding around the tracks.
- Markers more than 60 px outside the view are not drawn.

## Grade and speed signs

- A grade arrow or speed sign covers a zone of track with the same grade class (and direction) or posted speed. A zone is closed once it passes 700 m.
- Flat zones get no grade arrow.
- Grade, length and curvature of each Bezier curve are sampled in 80 steps.
- The posted speed comes from the curve radius. Named yard tracks and turntables are limited to 50 km/h, except passenger loading (`LP`) tracks. Unnamed yard tracks (`[#]` and passthrough, designation `--`) are not limited. Abandoned yard tracks have 0.
- Short zones and high speeds only show their sign when zoomed in further. Speed signs above 30 on yard tracks and switches need more zoom too.

## Yard labels

- A yard name shows at the average position of its sidings, between zoom 0.25 and 2.5.
- Siding labels show from zoom 2.5. Passthrough sidings (designation `--`) and abandoned yards have none.

Siding usage codes (the last part of a siding name):

| Code | Usage |
|---|---|
| `I` | Inbound |
| `O` | Outbound |
| `L` | Loading |
| `P` | Locomotive parking |
| `S` | Car storage |
| `LP` | Passenger transfer |
| `SP` | Passenger car storage |
| `D` | Service and repair |

## Color modes

| Mode | Tracks are colored by |
|---|---|
| None | White |
| Grade (default) | Grade class |
| Altitude | Height, on a gradient |
| Speed | Posted speed, on a gradient |
| Track Type | Designated yard, other yard, switch, turntable, abandoned, other |
| Track Random | One random color per track |
| Curve Random | One random color per Bezier curve |
| Stations and posts | [Track category](Track-categories): abandoned black, spur pink, service purple, yards blue (one shade per yard), extra yard teal, station yellow, post red, mainline grey |
| Signal circuits random | One color per [signal circuit](Signal-circuits). Turntables are dark |

In the None, Grade and Altitude modes, track with a posted speed of 0 is tinted dark red.

In "Signal circuits random" the tooltip of a circuit shows its number (written like `c261`, while tracks and switches are `#261`), its kind, its length, the piece under the cursor and what that piece overlaps.

Grade colors and the speed and altitude gradients are in `config.js`.
