'use strict';

/* Pairs the signals of a loaded dump with the simulated ones. */

/** Signals farther apart than this are different ones. */
const reach = 30;
/** So are signals facing more than this many degrees apart. */
const turn = 60;

/**
 * @param {object[]} simulated - Signals of the simulation.
 * @param {object[]} dumped - Signals of a SignalDump.json. Distants pair only with distants and
 * intermediate signals with intermediate ones. A dump does not say which way those face.
 * @returns {{signals: object[], paired: number, simulationOnly: number, dumpOnly: number}} All signals of both, each with
 * its `source`, the dumped ones first so that the simulated are drawn over them. And how many pair up.
 */
export function compare(simulated, dumped){
    const group = signal => signal.kind == 'distant' || signal.kind == 'intermediate' ? signal.kind : 'controlled';
    const pairs = [];
    simulated.forEach((a, i) => dumped.forEach((b, j) => {
        const apart = Math.hypot(a.x-b.x, a.z-b.z);
        const angle = b.heading === undefined ? 0 : Math.abs((((a.heading-b.heading) % 360) + 540) % 360 - 180);
        if(group(a) == group(b) && apart <= reach && angle <= turn) pairs.push({i, j, apart});
    }));
    pairs.sort((a, b) => a.apart-b.apart);

    const first = new Set();
    const second = new Map();
    for(const {i, j} of pairs){
        if(first.has(i) || second.has(j)) continue;
        first.add(i);
        second.set(j, i);
    }

    return {
        signals: [
            // A paired one without a heading is drawn with its pair's.
            ...dumped.map((signal, j) => ({heading: simulated[second.get(j)]?.heading, ...signal, source: 'dump'})),
            ...simulated.map(signal => ({...signal, source: 'simulation'})),
        ],
        paired: first.size,
        simulationOnly: simulated.length - first.size,
        dumpOnly: dumped.length - second.size,
    };
}
