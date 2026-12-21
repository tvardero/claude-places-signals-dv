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
