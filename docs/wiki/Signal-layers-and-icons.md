# Signal layers and icons

The icons are drawn with canvas paths in `js/signalicons.js`, after Polish signals.

![Signal icons in a row](images/signal_icons.png)

The picture shows, from left to right: entry signals (four speed bar variants), exit signals (four variants), repeaters I to III, distant, big shunting, small shunting, W5, dwarf exit, automatic block (two states), automatic block with S1a (two states), a signal that has since been removed (the green circle), wrong side (left and right) and W11a (3, 2 and 1 stripes). The Z1 and D1 signs and the terminus and S1 signals are not in it.

## Layers

Every layer also needs "Signage" to be on. Placed signals show from zoom 0.15.

| Layer | Shows | Placed by the logic |
|---|---|---|
| Main Signals | Entry, exit, dwarf exit, wrong side, terminus, S1 | Entry, exit, terminus, S1 |
| ABS and Distant Signals | Distant, automatic block, automatic block with S1a, W11a | Distant, automatic block, W11a |
| Repeater Signals | Repeater | Yes |
| Shunting Signals | Big shunting, small shunting, W5 | Big shunting, small shunting, W5 |
| Track End | Z1, D1 | Both |

## Types and states

| Type | States |
|---|---|
| Entry, Exit | Speed bars under the head, on one shared black backboard: green and yellow, green, yellow, none |
| Repeater | I, II, III |
| Automatic block, and with S1a | None, or "Last (W18)" with the W18 board under it |
| Wrong side signal (W15) | Signal placed on the left, or on the right (the triangle points to that side) |
| Signal forewarning (W11a) | 3, 2 or 1 diagonal stripes |
| Buffer stop (Z1) | Black square board with a white circle and a black minus |
| Track closed (D1) | Red horizontal bar with a white outline |
| Distant, big shunting, small shunting, W5, dwarf exit, terminus, S1 | None |

## Icon preview

When the map loads, one of each icon and state is also drawn in a row north of Steel Mill (from zoom 0.3). It is a preview, not placed signalling.

## Poles and outlines

| Icon | Striping |
|---|---|
| Entry, exit, stop (S1) | Red and white pole |
| Big shunting | Blue and white pole |
| Dwarf exit, terminus | Red and white outline |

All other icons, automatic block signals included, have plain white poles and outlines. The picture above was taken before the striping was added.
