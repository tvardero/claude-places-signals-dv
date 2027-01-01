'use strict';

/* The numbers of the simulation. Lengths and distances in metres. The US Signals tab changes them. */

export const variables = {
    /** A block at least this long fits a train, which can stop before the next signal. */
    trainLength: 300,
    /** A yard block at least this long fits a locomotive. */
    locoLength: 25,
    /** Not used yet. */
    visibilityRange: 200,
    /** Degrees. Not used yet. */
    visibilityAngle: 15,
    distantMinDistance: 600,
    distantMaxDistance: 200,
    /** The braking distance of a train. */
    minBlockLength: 600,
    /** Longer blocks are to be split for ABS. */
    maxBlockLength: 1500,
    trainWidth: 3.5,
    /** A "--" track at least this long is a passthrough track, a shorter one is a piece of a ladder. */
    passthroughLength: 100,
    /** From the side of a train to the left edge of a mast's bounding box. */
    mastOffset: 0.1,
    /** The same for a dwarf. */
    dwarfOffset: 0.1,
    /** How far from its destined spot a signal stands at least and at most. */
    mastBackoffMin: 1,
    mastBackoffMax: 30,
    dwarfBackoffMin: 0.5,
    dwarfBackoffMax: 5,
    /** Whether storage (S) and passenger car storage (SP) tracks get exit signals. */
    departFromStorage: false,
};

/** Width of a mast's bounding box: the 24 inch background plate of the mod's colour light head. */
export const mastWidth = 0.61;
/** Width of a dwarf's: the 9 inch case of the mod's dwarf head. */
export const dwarfWidth = 0.23;

/** Platforms of Passenger Jobs 5.3.1: track ids, and places "x,y,z" of rural stations. */
export const passengerJobsPlatforms = 'CW-B6LP;CW-B5LP;CW-B4LP;CW-B3LP;MF-D1LP;MF-D2LP;FF-B1LP;FF-B2LP;HB-F1LP;HB-F2LP;GF-C3LP;GF-C2LP;CS-A1LP;CS-A2LP;11792.7,160.754517,7433.053;5312.737,146.535461,5354.309;15532.8818,204.4381,11374.4219;8487.341,156.609726,3403.3125;2073.348,145.267212,8931.03;6018.0,124.0,6626.0;5764.708,145.195129,8758.323;5326.653,175.088455,3693.73853;12939.7422,190.8844,11526.7051;12176.8506,189.277588,15517.5215;13631.4189,161.466568,6947.2627;14938.7744,248.259033,15141.7217;2089.65039,133.771973,13401.6113;3897.00366,151.275009,14342.68;5541.986,162.702789,13954.9209;6415.56348,144.12381,11011.3164;4747.0,123.0,6296.0;11535.1387,122.406914,11638.7725;15714.89,157.255356,8127.413;9851.902,158.187866,5740.5127;6390.53369,167.738281,3172.55957;7800.0,132.0,7225.0;11229.6367,183.6388,13101.377;1364.18542,147.419846,2219.94019;3199.84546,138.706543,3161.954;9336.0,122.0,9405.0;3819.96,125.730927,8482.87';
