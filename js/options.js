'use strict';

/** Options of the signal logic: the values the settings change (js/settings.js, through js/mapdata.js). The modules that import the `let` values see the new ones, but the logic has to be evaluated again. */

/** Meters from the end of a station where the shunting limit is placed */
export let shuntingLimitDistance = 300;

/** Sets the length of the shunting limit (from the settings), the logic has to be evaluated again */
export function setShuntingLimitDistance(meters){
    shuntingLimitDistance = meters;
}

/**
 * Meters of track the shortest block needs (the default, set from the settings). A road shorter than this has no room for a block.
 * The default is 600 m, about the braking distance of a heavy loaded train. The sidings of the double track maps are 602 m and longer, apart from three short ones (262, 388 and 452 m), so every regular siding fits.
 */
export let minBlockLength = 600;
/** Meters of track the longest block has */
export let maxBlockLength = 1500;

/** Sets the block lengths (from the settings), the modules that import them see the new values. The logic has to be evaluated again. */
export function setBlockLengths(min, max){
    minBlockLength = min;
    maxBlockLength = max;
}

/** Meters from which a signal can be seen by the driver (set from the settings) */
export let visibilityRange = 300;
/** Degrees of the cone the driver sees a signal in, around the way the train goes (set from the settings) */
export let visibilityAngle = 15;

/** Sets how far a signal is seen, in meters (from the settings), the logic has to be evaluated again */
export function setVisibilityRange(meters){
    visibilityRange = meters;
}

/** Sets the angle a signal is seen in, in degrees (from the settings), the logic has to be evaluated again */
export function setVisibilityAngle(degrees){
    visibilityAngle = degrees;
}

/** Meters from a signal to its repeater signal (set from the settings) */
export let repeaterDistance = 100;

/** Sets the distance of a repeater signal from its signal, in meters (from the settings), the logic has to be evaluated again */
export function setRepeaterDistance(meters){
    repeaterDistance = meters;
}

/** How many repeater signals a signal has, from 0 to 3 (set from the settings) */
export let repeaterCount = 3;

/** Sets the number of repeater signals of a signal (from the settings), the logic has to be evaluated again */
export function setRepeaterCount(count){
    repeaterCount = count;
}

/** Whether the storage tracks (storage and passenger car storage) get exit signals, otherwise they get big shunting signals (set from the settings) */
export let exitSignalsOnStorage = false;

/** Sets whether the storage tracks get exit signals (from the settings), the logic has to be evaluated again */
export function setExitSignalsOnStorage(flag){
    exitSignalsOnStorage = flag;
}

/**
 * Meters of track a shunting block has: the length of a locomotive (set from the settings). The default is the longest locomotive of the game, the
 * S282 steam locomotive with its tender, about 22 m, rounded up to a multiple of 5 m (25 m).
 */
export let shuntingBlockLength = 25;

/** Sets the length of a shunting block, in meters (from the settings), the logic has to be evaluated again */
export function setShuntingBlockLength(meters){
    shuntingBlockLength = meters;
}

/** Meters wide a train is (set from the settings): a circuit takes an area of this width around its track, and the edge where a circuit ends must be half of it from every other track */
export let trainWidth = 3.5;

/** Sets the width of a train, in meters (from the settings), the logic has to be evaluated again */
export function setTrainWidth(meters){
    trainWidth = meters;
}

/**
 * What an entry or exit signal shows a speed indication for (set from the settings): 'diverging' (the diverging tracks by the map data on its routes),
 * 'slowerThanInbound' (routes slower than the track at the signal) or 'slowestBranch' (the slower track of each switch on its routes)
 */
export let speedIndication = 'diverging';

/** Sets when a signal shows a speed indication (from the settings), the logic has to be evaluated again */
export function setSpeedIndication(rule){
    speedIndication = rule;
}
