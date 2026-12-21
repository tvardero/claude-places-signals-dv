# Signal placement

The signal placement logic was mostly erased, to be written again. Only the W5 signs are placed (`js/signalplacement.js`).

1. A W5 stands at the end of every shunting limit (the signs found by the [[Track categories|Track-categories]]), facing away from the station.
2. Every sign and signal stands 2.1 m to the right of the track, looking the way the sign faces (`sideOffset` and `offsetToRight` in the code). The W5 faces the way trains leave the station.

The icons stay in `js/signalicons.js`: entry and exit signals, repeaters, distant, big and small shunting signals, ABS (with S1a, last), the departure repeater, the wrong side signals, W5 and W11a.
