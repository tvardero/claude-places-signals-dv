'use strict';

/* The rulebook "test": signalPlacementVariables. Lengths and distances in metres. Edit and reload the page. */

const values = {
    // Set from the US Signals tab: the "train length" and "minimal block length" of the map's old signal logic.
    trainLength: 300,
    minBlockLength: 600,
    maxDistantDistance: 800,
    minDistantDistance: 400,
    distantSwitchGap: 100,
    signalOffset: 2,
    facingSwitchGap: 12,
    trailingSwitchGap: 8,
    signalSearchLength: 250,
    crossingReach: 200,
    sharedLeadLength: 40,
    yardLeadLength: 34,
    departureLeadLength: 250,
    runTrackLength: 300,
    sharedLeadTracks: 4,
    handThrownSwitches: 8,
    passthroughLength: 100,
    ladderReach: 600,
    trackClearance: 3.8,
    tightTrackClearance: 3.2,
    squeezedTrackClearance: 2.9,
    squeezedSignalOffset: 1.75,
    mastClearance: 2.3,
    dwarfClearance: 1.8,
    mastExtraDistance: 30,
};

/** The mod holds them as floats. */
export const variables = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, Math.fround(value)]));

/** Set from the US Signals tab: whether storage (S) and passenger car storage (SP) tracks get exit signals, which are masts. */
variables.departFromStorage = false;

/** Platforms of Passenger Jobs 5.3.1: track ids, and places "x,y,z" of rural stations. */
export const passengerJobsPlatforms = 'CW-B6LP;CW-B5LP;CW-B4LP;CW-B3LP;MF-D1LP;MF-D2LP;FF-B1LP;FF-B2LP;HB-F1LP;HB-F2LP;GF-C3LP;GF-C2LP;CS-A1LP;CS-A2LP;11792.7,160.754517,7433.053;5312.737,146.535461,5354.309;15532.8818,204.4381,11374.4219;8487.341,156.609726,3403.3125;2073.348,145.267212,8931.03;6018.0,124.0,6626.0;5764.708,145.195129,8758.323;5326.653,175.088455,3693.73853;12939.7422,190.8844,11526.7051;12176.8506,189.277588,15517.5215;13631.4189,161.466568,6947.2627;14938.7744,248.259033,15141.7217;2089.65039,133.771973,13401.6113;3897.00366,151.275009,14342.68;5541.986,162.702789,13954.9209;6415.56348,144.12381,11011.3164;4747.0,123.0,6296.0;11535.1387,122.406914,11638.7725;15714.89,157.255356,8127.413;9851.902,158.187866,5740.5127;6390.53369,167.738281,3172.55957;7800.0,132.0,7225.0;11229.6367,183.6388,13101.377;1364.18542,147.419846,2219.94019;3199.84546,138.706543,3161.954;9336.0,122.0,9405.0;3819.96,125.730927,8482.87';
