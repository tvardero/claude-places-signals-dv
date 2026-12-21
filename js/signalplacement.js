'use strict';

/** Signal placement. Only the W5 signs of the shunting limits are placed so far, the rest of the logic was erased, to be written again. */

/** Meters from the middle of the track to a sign or signal, to the right of the track (looking the way the sign faces) */
export const sideOffset = 2.1;

/** Minimum map zoom at which the signs show */
const signMinZoom = 0.15;

/**
 * Moves a position to the right of the track, for every sign and signal.
 * Positions are `{x, z}` (`y` is height), directions are unit vectors. Right of a direction (x, z) is (z, -x).
 * @param {{x: number, z: number}} position On the track
 * @param {{x: number, z: number}} direction Unit vector, the way the sign or signal faces (the way the trains see it)
 * @returns {{x: number, y?: number, z: number}} The position on the side of the track, `y` kept
 */
export function offsetToRight(position, direction){
    return {...position, x: position.x + direction.z * sideOffset, z: position.z - direction.x * sideOffset};
}

/**
 * Placement of W5 signs.
 * 1. A W5 stands at the end of every shunting limit (see StationMap, `shuntingLimitSigns`), facing away from the station.
 * 2. It stands sideOffset meters to the right of the track, looking the way the trains leave the station.
 * @param {Object} stationMap The result of StationMap.evaluate
 * @returns {Array} Markers of type `signal`
 */
export function placeShuntingLimitSigns(stationMap){
    return (stationMap?.shuntingLimitSigns ?? []).map(sign => ({
        type: 'signal', signalType: 'shuntingLimit', position: offsetToRight(sign.position, sign.direction), direction: sign.direction, minZoom: signMinZoom,
    }));
}

/**
 * Places the signs and signals on the circuits.
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @returns {Array} The markers
 */
export function evaluate(stationMap, circuits){
    return [...placeShuntingLimitSigns(stationMap)];
}
