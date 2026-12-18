'use strict';

import * as Bezier from './bezierlib.js';

/**
 * Signal logic evaluation.
 * Looks at the whole track network once and sorts it into collections (yards, turntables, ...).
 * It only reads the tracks and never changes them, how the collections are shown is up to the caller.
 */

/** Meters of plain track all the steps of rule 3d may walk over together */
const maxYardSwitchTravel = 200;

/** How many switches deep rule 3d looks, from the exit of a switch on */
const maxYardSwitchDepth = 3;

/** Meters of plain track an end of a yard, service or extra yard may grow over to the next junction, a longer run is not grown at all */
const maxGrowLength = 600;


/**
 * @typedef {Object} Yard
 * @property {string} id Station and yard name, like "HB|D"
 * @property {string} station
 * @property {string} name
 * @property {Array} tracks Every rail track belonging to this yard
 */

/**
 * Debug switches, one per group evaluation. A group that is off is skipped and stays empty,
 * the groups after it are evaluated as if it did not exist.
 */
export const enabledGroups = {
    abandoned: true,
    yards: true,
    service: true,
    extraYard: true,
    spurs: true,
    stationTracks: true,
    posts: true,
};

/**
 * Evaluate the whole network.
 * Collections, each track is in at most one of them (abandoned first, then service, yards, extra yard tracks, station tracks, spurs, posts):
 * - yards: the yards of the stations
 * - abandonedTracks: tracks of the abandoned yards
 * - spurTracks: dead end tracks outside of stations (not in any category above) and the switches between two spurs, nothing else touches them: no posts
 * - serviceTracks: turntables and their connections, parking (usage P*) and D usage yard tracks, M and T* yard tracks, and what grows from them (see growCategory)
 * - extraYardTracks: A yard tracks, and what grows from them like service does (see growCategory)
 * - stationTracks: every other track inside station limits ([#] and [Y]), and every junction with a leg on them
 * - postTracks: mainline track around junctions outside of stations, where a full block does not fit
 * @param {Array} railTracks
 * @returns {{yards: Yard[], abandonedTracks: Array, spurTracks: Array, serviceTracks: Array, extraYardTracks: Array, stationTracks: Array, stationNames: Map, postTracks: Array}}
 */
export function evaluate(railTracks){
    // Abandoned tracks come first, nothing else evaluated below can take them
    const abandonedTracks = enabledGroups.abandoned ? evaluateAbandonedTracks(railTracks) : [];
    const abandoned = new Set(abandonedTracks);
    const taken = new Set(abandoned);

    // Service comes before yards: yards never take service tracks
    const serviceSeeds = railTracks.filter(railTrack => isServiceTrack(railTrack) && !taken.has(railTrack));
    for(let railTrack of detectTurntableConnections(railTracks)){
        if(!taken.has(railTrack) && !isExtraYardTrack(railTrack)) serviceSeeds.push(railTrack);
    }
    const serviceTracks = enabledGroups.service ? growCategory(railTracks, serviceSeeds, taken) : [];
    serviceTracks.forEach(railTrack => taken.add(railTrack));

    const {trackGroups, unclaimed: yardEdges} = enabledGroups.yards ? evaluateYardGroups(railTracks, taken) : {trackGroups: new Map(), unclaimed: new Map()};
    trackGroups.forEach((group, railTrack) => taken.add(railTrack));

    const extraYardSeeds = railTracks.filter(railTrack => isExtraYardTrack(railTrack) && !taken.has(railTrack));
    const extraYardTracks = enabledGroups.extraYard ? growCategory(railTracks, extraYardSeeds, taken) : [];

    extraYardTracks.forEach(railTrack => taken.add(railTrack));

    // Balloon tracks: plain roads between the shunting limits of one station become station tracks. The limits are only probed for that,
    // nothing is claimed as a shunting limit. Then the station tracks are evaluated again, up to maxLimitRounds times
    const roadSeeds = new Map(); // road -> station
    let stationNames, stationTracks, spurTracks;
    let shuntingLimitSigns = [];
    for(let round=0; round<maxLimitRounds; round++){
        stationNames = enabledGroups.stationTracks ? evaluateStationTracks(railTracks, trackGroups, taken, abandoned, yardEdges, roadSeeds) : new Map();
        stationTracks = [...stationNames.keys()];
        // Spurs: dead end tracks that nothing above has taken (not station tracks either), and the junctions between them.
        // Nothing grows into them and they have no posts.
        const claimed = new Set([...taken, ...stationTracks]);
        spurTracks = enabledGroups.spurs ? growSpurs(railTracks, deadEndTracks(railTracks).filter(railTrack => !claimed.has(railTrack)), claimed) : [];
        if(!enabledGroups.stationTracks) break;
        // Abandoned tracks are not station tracks: tracks next to them are not next to a station
        const everyStationTrack = new Set([...taken].filter(railTrack => !abandoned.has(railTrack)).concat(stationTracks));
        const nameOf = stationNameResolver(railTracks, trackGroups, stationNames, everyStationTrack);
        const probe = evaluateShuntingLimits(railTracks, everyStationTrack, nameOf, spurTracks);
        shuntingLimitSigns = probe.signs;
        const newRoads = probe.roadsBetween
            .filter(road => !roadSeeds.has(road.railTrack) && !stationNames.has(road.railTrack));
        if(!newRoads.length) break;
        newRoads.forEach(road => roadSeeds.set(road.railTrack, road.station));
    }

    const posts = enabledGroups.posts ? evaluatePosts(railTracks, new Set([...taken, ...stationTracks, ...spurTracks])) : {postTracks: []};

    return {yards: collectYards(trackGroups), abandonedTracks, spurTracks, serviceTracks, extraYardTracks, stationTracks, stationNames, shuntingLimitSigns, ...posts};
}

/** Plain tracks with one end that touches no other track, and the other one that does */
export function deadEndTracks(railTracks){
    const touching = {};
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        for(let key of [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length-1].end)]){
            touching[key] = (touching[key] ?? 0) + 1;
        }
    }
    return railTracks.filter(railTrack => {
        if(!railTrack.curves.length || railTrack.isJunction || railTrack.isTurntable) return false;
        const start = pointKey(railTrack.curves[0].start);
        const end = pointKey(railTrack.curves[railTrack.curves.length-1].end);
        return start != end && (touching[start] == 1) != (touching[end] == 1);
    });
}

/**
 * Spurs, from their seeds (the unclaimed dead end tracks):
 * 2. A spur grows along plain track up to the next junction.
 * 3. A switch is a spur when a) its entry (the stem) touches a spur, or b) both of its exits (the far ends of the through and
 *    diverging tracks) touch spurs.
 * 4. A plain track with both ends touching spurs is a spur, however long.
 * 5. 2, 3 and 4 repeat until 3 produces nothing.
 * Claimed tracks (`claimed`: every other category) and turntables are never added.
 * @returns {Array} The seed tracks and everything grown from them
 */
function growSpurs(railTracks, seeds, claimed){
    const spurs = new Set(seeds);
    const touching = {};
    const trackKeys = new Map();
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        const keys = [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length-1].end)];
        trackKeys.set(railTrack, keys);
        for(let key of keys) (touching[key] ??= []).push(railTrack);
    }
    const otherEnd = (railTrack, key) => trackKeys.get(railTrack).find(k => k != key) ?? key;
    // Switches: junction tracks sharing a stem. The entry is the stem, the exits are the far ends of the tracks.
    const switches = [];
    const inSwitch = new Set();
    for(let key in touching){
        const tracks = touching[key].filter(railTrack => railTrack.isJunction && !inSwitch.has(railTrack));
        if(tracks.length < 2) continue;
        tracks.forEach(railTrack => inSwitch.add(railTrack));
        switches.push({tracks, stem: key, exits: tracks.map(railTrack => otherEnd(railTrack, key))});
    }
    const canTake = railTrack => !spurs.has(railTrack) && !claimed.has(railTrack) && !railTrack.isTurntable;
    const touchesSpur = (key, ownTracks) => touching[key].some(other => !ownTracks.has(other) && spurs.has(other));
    // 2. Plain track next to a spur is a spur up to the next junction
    const growAlongTrack = () => {
        for(let railTrack of [...spurs]){
            for(let key of trackKeys.get(railTrack) ?? []){
                let current = railTrack;
                while(true){
                    const next = touching[key].filter(other => other != current && !spurs.has(other));
                    if(next.length != 1) break; // nothing there, a junction, or a split
                    const track = next[0];
                    if(track.isJunction || !canTake(track)) break;
                    spurs.add(track);
                    current = track;
                    key = otherEnd(track, key);
                }
            }
        }
    };
    let addedSwitch = true;
    while(addedSwitch){
        growAlongTrack();
        // 3. Switches
        addedSwitch = false;
        for(let sw of switches){
            if(!sw.tracks.every(canTake)) continue;
            const ownTracks = new Set(sw.tracks);
            if(touchesSpur(sw.stem, ownTracks) || sw.exits.every(exit => touchesSpur(exit, ownTracks))){
                sw.tracks.forEach(railTrack => spurs.add(railTrack));
                addedSwitch = true;
            }
        }
        // 4. Plain track between two spurs
        for(let [railTrack, keys] of trackKeys){
            if(railTrack.isJunction || !canTake(railTrack) || keys[0] == keys[1]) continue;
            const ownTracks = new Set([railTrack]);
            if(touchesSpur(keys[0], ownTracks) && touchesSpur(keys[1], ownTracks)) spurs.add(railTrack);
        }
    }
    return [...spurs];
}

/** Abandoned tracks, they are not in any other category */
const isAbandonedTrack = railTrack => railTrack.isYard && railTrack.yardStation && railTrack.yardName == 'Abandoned';
/** Parking tracks of the yards: a usage starting with P, like [Y]_[CS]_[M-02-P], or a designation starting with P, like [Y]_[CS]_[P1] */
const isParkingYardTrack = railTrack => railTrack.isYard && railTrack.yardStation
    && (/^P/.test(railTrack.yardUsage ?? '') || /^P/.test(railTrack.yardDesignation ?? ''));
/** Tracks with usage D in their name, like [Y]_[CS]_[B-02-D] */
const isDUsageYardTrack = railTrack => railTrack.isYard && railTrack.yardStation && railTrack.yardUsage == 'D';
/** Turntables, parking yard tracks (P), D usage yard tracks, and M and T* yard tracks */
const isServiceTrack = railTrack => railTrack.isTurntable || isHardcodedServiceTrack(railTrack) || isParkingYardTrack(railTrack) || isDUsageYardTrack(railTrack)
    || (railTrack.isYard && railTrack.yardStation && (railTrack.yardName == 'M' || /^T/.test(railTrack.yardName ?? '')));
/** Tracks that are service tracks although nothing in their name says so, by name and number (the order among the tracks of that name):
 * the spur at Iron Mine East (IME) */
const hardcodedServiceTracks = [{name: 'Road 3', number: 1}];
const isHardcodedServiceTrack = railTrack => hardcodedServiceTracks.some(({name, number}) => railTrack.name == name && railTrack.number == number);
/** A yard tracks */
const isExtraYardTrack = railTrack => railTrack.isYard && railTrack.yardStation && railTrack.yardName == 'A';
/** Yard names that are not yards */
const isNotAYardName = name => name == 'A' || name == 'M' || /^T/.test(name ?? '');

/** Meters beyond the turntable radius where a track end still counts as connected to it */
const turntableConnectionTolerance = 0.1;

const pointKey = p => `${p.x.toFixed(1)}|${p.z.toFixed(1)}`;
const trackLength = railTrack => railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);

/**
 * Service and extra yard tracks both grow from their seeds like this:
 * 1. Every end of a track of the category grows along plain track up to the next junction, if that run is at most
 *    maxGrowLength meters, a longer one is not added at all. Tracks in `taken`, turntables and named yard tracks are never added.
 * 2. A switch becomes part of the category when both of its exits (the far ends of the through and diverging tracks) touch it.
 * 1 and 2 repeat until 2 adds nothing.
 * @returns {Array} The seed tracks and everything grown from them
 */
function growCategory(railTracks, seeds, taken){
    const service = new Set(seeds);
    const touching = {};
    const trackKeys = new Map();
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        const keys = [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length-1].end)];
        trackKeys.set(railTrack, keys);
        for(let key of keys) (touching[key] ??= []).push(railTrack);
    }
    const otherEnd = (railTrack, key) => trackKeys.get(railTrack).find(k => k != key) ?? key;
    const switches = [];
    const inSwitch = new Set();
    for(let key in touching){
        const tracks = touching[key].filter(railTrack => railTrack.isJunction && !inSwitch.has(railTrack));
        if(tracks.length < 2) continue;
        tracks.forEach(railTrack => inSwitch.add(railTrack));
        switches.push({tracks, exits: tracks.map(railTrack => otherEnd(railTrack, key))});
    }
    const canTake = railTrack => !service.has(railTrack) && !taken.has(railTrack) && !railTrack.isTurntable
        && !(railTrack.isYard && railTrack.yardStation && railTrack.yardName);
    const grow = () => {
        for(let railTrack of [...service]){
            for(let key of trackKeys.get(railTrack) ?? []){
                let current = railTrack;
                const run = [];
                let length = 0;
                while(true){
                    const next = touching[key].filter(other => other != current && !service.has(other));
                    if(next.length != 1) break; // nothing there, a junction, or a split
                    const track = next[0];
                    if(track.isJunction || !canTake(track)) break;
                    run.push(track);
                    length += trackLength(track);
                    current = track;
                    key = otherEnd(track, key);
                }
                if(length <= maxGrowLength) run.forEach(track => service.add(track));
            }
        }
    };
    let changed = true;
    while(changed){
        grow();
        changed = false;
        for(let sw of switches){
            if(!sw.tracks.every(canTake)) continue;
            const ownTracks = new Set(sw.tracks);
            if(sw.exits.every(exit => touching[exit].some(other => !ownTracks.has(other) && service.has(other)))){
                sw.tracks.forEach(railTrack => service.add(railTrack));
                changed = true;
            }
        }
    }
    return [...service];
}

/**
 * Turntable connection detection.
 * The turntable bridge is a straight track, so its center is halfway between its ends and its
 * radius is half its length. Tracks with an end on that circle are the tracks connecting to it.
 * @returns {Array} The connection tracks of all turntables
 */
function detectTurntableConnections(railTracks){
    const connections = new Set();
    for(let turntable of railTracks){
        if(!turntable.isTurntable || !turntable.curves.length) continue;
        const start = turntable.curves[0].start;
        const end = turntable.curves[turntable.curves.length-1].end;
        const center = {x: (start.x + end.x)/2, z: (start.z + end.z)/2};
        const radius = Math.hypot(start.x - end.x, start.z - end.z)/2;
        for(let railTrack of railTracks){
            if(railTrack == turntable || railTrack.isTurntable || !railTrack.curves.length) continue;
            const ends = [railTrack.curves[0].start, railTrack.curves[railTrack.curves.length-1].end];
            if(ends.some(point => Math.hypot(point.x - center.x, point.z - center.z) <= radius + turntableConnectionTolerance)){
                connections.add(railTrack);
            }
        }
    }
    return [...connections];
}

/** How many times the station tracks and the probing of the shunting limits are evaluated again, when roads between limits are found */
const maxLimitRounds = 20;

/** Meters of track that a gap fill may close between two station, yard, service or extra yard tracks */
const maxStationJoinLength = 600;

/**
 * Station tracks.
 * 1. Any track with a special name ([#] yard limits, unnamed [Y]) that is not claimed is a station track, and so is any track that
 *    yard rule 6 unclaimed from a yard (it keeps the station of the yard), and any balloon track: a plain road between the
 *    shunting limits of one station, found by probing (see evaluateShuntingLimits), the limits themselves are not kept.
 * 2. Any unclaimed switch that touches a yard, service, extra yard or station track is a station track.
 * 3. Gap fill: any free track of maxStationJoinLength meters or less with both ends on yard, service, extra yard or
 *    station tracks is a station track, if the stations at both ends are the same or unknown.
 * 4. 2 and 3 repeat until 2 produces nothing.
 * Claimed are the tracks in `taken` (abandoned, service, yards, extra yard), turntables and named yard ([Y]) tracks.
 * @param {Map} trackGroups The yard tracks and their yard ids
 * @param {Set} abandoned Abandoned tracks, they are in `taken` so they are never added, but they do not count as touching a station
 * @returns {Map} Each station track and its station name (null when unknown)
 */
function evaluateStationTracks(railTracks, trackGroups, taken, abandoned = new Set(), yardEdges = new Map(), roadSeeds = new Map()){
    const touching = {};
    const trackKeys = new Map();
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        const keys = [
            pointKey(railTrack.curves[0].start),
            pointKey(railTrack.curves[railTrack.curves.length-1].end),
        ];
        trackKeys.set(railTrack, keys);
        for(let key of keys) (touching[key] ??= []).push(railTrack);
    }
    const otherEnd = (railTrack, key) => trackKeys.get(railTrack).find(k => k != key) ?? key;

    // Switches: junction tracks sharing a stem. The legs are the stem and the far end of each track.
    const switches = [];
    const inSwitch = new Set();
    for(let key in touching){
        const tracks = touching[key].filter(railTrack => railTrack.isJunction && !inSwitch.has(railTrack));
        if(tracks.length < 2) continue;
        tracks.forEach(railTrack => inSwitch.add(railTrack));
        switches.push({tracks, legs: [key, ...tracks.map(railTrack => otherEnd(railTrack, key))]});
    }

    const stationOf = new Map(); // station track -> station name, or null when unknown
    const canAdd = railTrack => !taken.has(railTrack) && !stationOf.has(railTrack) && !railTrack.isTurntable
        && !(railTrack.isYard && railTrack.yardStation && railTrack.yardName); // named [Y] tracks belong to yards
    const counts = other => (taken.has(other) && !abandoned.has(other)) || stationOf.has(other);

    // 1. Tracks with a special name, and the yard edges that yard rule 6 gave up, they keep the station of their yard
    for(let railTrack of railTracks){
        if(railTrack.isYard && railTrack.yardName != 'Abandoned' && canAdd(railTrack)){
            stationOf.set(railTrack, railTrack.yardStation ?? null);
        }
    }
    for(let [railTrack, group] of yardEdges){
        if(canAdd(railTrack)) stationOf.set(railTrack, group.split('|')[0]);
    }
    for(let [railTrack, station] of roadSeeds){
        if(canAdd(railTrack)) stationOf.set(railTrack, station);
    }

    const stationNameOf = railTrack => trackGroups.has(railTrack) ? trackGroups.get(railTrack).split('|')[0] : stationOf.get(railTrack) ?? null;
    /** A station track without a station takes the one of a yard touching it, or of touching station tracks, repeatedly */
    const nameStations = () => {
        const touchingTracks = railTrack => trackKeys.get(railTrack).flatMap(key => touching[key]).filter(other => other != railTrack);
        for(let [railTrack, station] of stationOf){
            if(station != null) continue;
            const yardTrack = touchingTracks(railTrack).find(other => trackGroups.has(other));
            if(yardTrack) stationOf.set(railTrack, trackGroups.get(yardTrack).split('|')[0]);
        }
        let spread = true;
        while(spread){
            spread = false;
            for(let [railTrack, station] of stationOf){
                if(station != null) continue;
                const known = touchingTracks(railTrack).find(other => stationOf.get(other) != null);
                if(known){
                    stationOf.set(railTrack, stationOf.get(known));
                    spread = true;
                }
            }
        }
    };

    // 2. Switches touching a yard, service, extra yard or station track. They get its station when it has one.
    // Switches added here count as station tracks for the next ones, so this repeats.
    const addSwitches = () => {
        let added = false;
        let addedSwitch = true;
        while(addedSwitch){
            addedSwitch = false;
            for(let sw of switches){
                if(!sw.tracks.every(canAdd)) continue;
                const ownTracks = new Set(sw.tracks);
                const touched = sw.legs.flatMap(leg => touching[leg]).filter(other => !ownTracks.has(other) && counts(other));
                if(!touched.length) continue;
                const named = touched.find(other => stationNameOf(other) != null);
                const station = named ? stationNameOf(named) : null;
                sw.tracks.forEach(railTrack => stationOf.set(railTrack, station));
                addedSwitch = added = true;
            }
        }
        return added;
    };
    // 3. Any track between two tracks of yards, service, extra yard or station tracks, of the same station (or without one)
    const fillGaps = () => {
        let added = false;
        let filled = true;
        while(filled){
            filled = false;
            for(let [railTrack, keys] of trackKeys){
                if(!canAdd(railTrack) || trackLength(railTrack) > maxStationJoinLength) continue;
                const touched = keys.map(key => touching[key].find(other => other != railTrack && counts(other)));
                if(!touched.every(Boolean)) continue;
                const stationA = stationNameOf(touched[0]);
                const stationB = stationNameOf(touched[1]);
                if(stationA == null || stationB == null || stationA == stationB){
                    stationOf.set(railTrack, stationA ?? stationB);
                    filled = added = true;
                }
            }
        }
        return added;
    };
    // 4. Repeat 2 and 3 until 2 produces nothing
    while(true){
        const addedSwitches = addSwitches();
        nameStations();
        fillGaps();
        nameStations();
        if(!addedSwitches) break;
    }
    return stationOf;
}

/** Meters from the end of a station where the shunting limit is placed */
export let shuntingLimitDistance = 300;

/** Sets the length of the shunting limit (from the settings), the logic has to be evaluated again */
export function setShuntingLimitDistance(meters){
    shuntingLimitDistance = meters;
}

/** Meters of plain track after the end of a limit where the limits of the same station are looked for */
const shuntingLimitSearchDistance = 600;

/** Meters from the middle of the track to where signals and signs stand */
export const shuntingLimitSignOffset = 2.25;

/**
 * Shunting limits.
 * 1. Seeds: the unclaimed tracks that touch a station track (any category) are where the limits start.
 * 2. A limit grows from a seed over unclaimed tracks and unclaimed junctions only (not station tracks, turntables, spurs or abandoned tracks):
 *    - a junction passed from one of its exits is only passed toward its entry,
 *    - a junction passed from its entry is passed through all of its exits, separately.
 *    It also never steps to a point closer to the station along the track than the one it is on.
 * 3. The growth stops shuntingLimitDistance meters from the station track, or in the middle between the station and the nearest end of another station (limits of two stations do not overlap). A track section is only partly inside the limit when
 *    the limit falls in the middle of it, that part is given as a range in meters along the curve, the tracks themselves are not split.
 * 4. From the end of every limit the same plain track is followed shuntingLimitSearchDistance meters further, up to the first
 *    junction. If a limit of another end of the same station is passed on the way, that plain track is given back in
 *    roadsBetween, the caller makes it a station track and evaluates everything again.
 * @param {Set} stationTracks Every track of the yards, service, extra yard and station tracks
 * @param {Function} stationNameOf Gives the station a station track belongs to, or null
 * @param {Array} spurTracks Spurs, the limits never grow into them
 * @returns {{limits: Map, signs: Array, roadsBetween: Array, limitEnds: Array, stationConnections: Array}} limits: curve -> [{from, to}], meters from the start of the curve.
 * roadsBetween: [{railTrack, station}] the plain tracks between the limits of one station.
 * stationConnections: [{stations: [A, B], tracks}] tracks reached by the limits of two different stations.
 * signs: the end of each limit, [{position, direction, railTrack, fromStart, distance}], direction being a unit vector (x, z) pointing away from the station.
 */
function evaluateShuntingLimits(railTracks, stationTracks, stationNameOf, spurTracks = []){
    const touching = {};
    const trackKeys = new Map();
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        const keys = [
            pointKey(railTrack.curves[0].start),
            pointKey(railTrack.curves[railTrack.curves.length-1].end),
        ];
        trackKeys.set(railTrack, keys);
        for(let key of keys) (touching[key] ??= []).push(railTrack);
    }
    const spurSet = new Set(spurTracks);
    const walkable = railTrack => !stationTracks.has(railTrack) && !railTrack.isTurntable && !spurSet.has(railTrack)
        && !(railTrack.isYard && railTrack.yardName == 'Abandoned');

    const limits = new Map();
    const signs = [];
    const limitEnds = []; // where a limit ends inside a track
    const signKeys = new Set();
    const otherEnd = (railTrack, key) => trackKeys.get(railTrack).find(k => k != key) ?? key;
    const keys0Forward = (railTrack, key) => trackKeys.get(railTrack)[0] == key;

    // Where the station ends: points where a station track meets a track that is not one
    const sources = new Map(); // point key -> stations of the tracks there
    const addSource = (key, railTrack) => {
        if(!sources.has(key)) sources.set(key, new Set());
        const station = stationNameOf(railTrack);
        if(station != null) sources.get(key).add(station);
    };
    for(let railTrack of stationTracks){
        for(let key of trackKeys.get(railTrack) || []){
            if(touching[key].some(other => walkable(other))) addSource(key, railTrack);
        }
    }

    const coverage = new Map(); // track -> station -> [{from, to}] meters along the track covered by its shunting limit
    for(let [source, sourceStations] of sources){
        // How far every point is from this end of the station along the track (shortest way)
        const distance = {[source]: 0};
        const open = new Set([source]);
        while(open.size){
            let current = null;
            for(let key of open){
                if(current == null || distance[key] < distance[current]) current = key;
            }
            open.delete(current);
            if(distance[current] >= shuntingLimitDistance) continue;
            for(let railTrack of touching[current]){
                if(!walkable(railTrack)) continue;
                const to = otherEnd(railTrack, current);
                const toDistance = distance[current] + trackLength(railTrack);
                if(distance[to] == null || toDistance < distance[to]){
                    distance[to] = toDistance;
                    open.add(to);
                }
            }
        }

        // How far every point is from the nearest end of another station: the limits of two stations do not overlap, they meet in the
        // middle between the stations (the limit stops where it is as far from its own station as from the other one)
        const otherDistance = {};
        const otherOpen = new Set();
        for(let [otherSource, otherStations] of sources){
            if(otherSource == source || [...otherStations].some(station => sourceStations.has(station))) continue;
            otherDistance[otherSource] = 0;
            otherOpen.add(otherSource);
        }
        while(otherOpen.size){
            let current = null;
            for(let key of otherOpen){
                if(current == null || otherDistance[key] < otherDistance[current]) current = key;
            }
            otherOpen.delete(current);
            if(otherDistance[current] >= 2*shuntingLimitDistance) continue;
            for(let railTrack of touching[current]){
                if(!walkable(railTrack)) continue;
                const to = otherEnd(railTrack, current);
                const toDistance = otherDistance[current] + trackLength(railTrack);
                if(otherDistance[to] == null || toDistance < otherDistance[to]){
                    otherDistance[to] = toDistance;
                    otherOpen.add(to);
                }
            }
        }

        // Walk out in every direction, but only ever to points further from the station than where we are
        const best = {}; // point key -> most distance left when arriving there, so a point is not walked twice
        const queue = [{key: source, left: shuntingLimitDistance, from: null}];
        for(let i=0; i<queue.length; i++){
            const {key, left, from} = queue[i];
            if(best[key] != null && best[key] >= left) continue;
            best[key] = left;
            // Coming into a switch from a leg we are at its stem, and can not go out the other leg without reversing
            const cameThroughSwitch = from != null && from.isJunction && touching[key].some(other => other != from && other.isJunction);
            for(let railTrack of touching[key]){
                if(!walkable(railTrack)) continue;
                if(cameThroughSwitch && railTrack.isJunction) continue;
                const to = otherEnd(railTrack, key);
                if((distance[to] ?? Infinity) <= distance[key]) continue; // that is back towards the station
                if(!coverage.has(railTrack)) coverage.set(railTrack, new Map());
                const trackCoverage = coverage.get(railTrack);
                const trackLengthHere = trackLength(railTrack);
                // How far it goes on this track: not past the middle between this station and the nearest other one
                let leftHere = left;
                const walkedHere = shuntingLimitDistance - left;
                const otherHere = otherDistance[key] ?? Infinity, otherThere = otherDistance[to] ?? Infinity;
                if(otherHere < Infinity || otherThere < Infinity){
                    if(walkedHere >= otherHere) continue; // already in the middle or beyond
                    const middle = (otherThere + trackLengthHere - walkedHere)/2;
                    if(middle < Math.min(left, trackLengthHere)) leftHere = Math.max(middle, 0);
                    if(leftHere <= 0) continue;
                }
                const coveredHere = Math.min(leftHere, trackLengthHere);
                for(let station of sourceStations){
                    if(!trackCoverage.has(station)) trackCoverage.set(station, []);
                    trackCoverage.get(station).push({...(keys0Forward(railTrack, key) ? {from: 0, to: coveredHere} : {from: trackLengthHere - coveredHere, to: trackLengthHere}), source});
                }
                const keys = trackKeys.get(railTrack);
                const forward = keys[0] == key;
                const ordered = forward ? railTrack.curves : [...railTrack.curves].reverse();
                let remaining = leftHere;
                for(let curveIndex=0; curveIndex<ordered.length; curveIndex++){
                    const curve = ordered[curveIndex];
                    if(remaining <= 0) break;
                    const covered = Math.min(remaining, curve.length);
                    if(!limits.has(curve)) limits.set(curve, []);
                    limits.get(curve).push(forward ? {from: 0, to: covered} : {from: curve.length - covered, to: curve.length});
                    if(remaining <= curve.length){
                        // The limit ends inside this curve: what is left of the track after it is remembered
                        // as ranges (meters from the start of each curve), a sign goes here
                        const rest = [forward ? {curve, from: remaining, to: curve.length} : {curve, from: 0, to: curve.length - remaining}];
                        for(let later of ordered.slice(curveIndex + 1)) rest.push({curve: later, from: 0, to: later.length});
                        limitEnds.push({railTrack, nextKey: to, rest, restLength: rest.reduce((sum, range) => sum + range.to - range.from, 0), source, stations: sourceStations, forward});
                        const t = Bezier.distanceToT(curve.start, curve.h1, curve.h2, curve.end, forward ? remaining : curve.length - remaining, curve.length);
                        const position = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, t);
                        const velocity = Bezier.evaluateVelocity(curve.start, curve.h1, curve.h2, curve.end, t);
                        const speed = Math.hypot(velocity.x, velocity.z) || 1;
                        const signKey = `${position.x.toFixed(0)}|${position.z.toFixed(0)}|${forward ? 1 : 0}`; // facing both ways at the middle between two stations
                        if(!signKeys.has(signKey)){
                            signKeys.add(signKey);
                            const direction = {x: (forward ? 1 : -1) * velocity.x / speed, z: (forward ? 1 : -1) * velocity.z / speed};
                            // Signs stand on the right side of the track, as seen walking away from the station
                            signs.push({
                                position: {x: position.x + direction.z * shuntingLimitSignOffset, y: position.y, z: position.z - direction.x * shuntingLimitSignOffset},
                                direction,
                                // The track it stands on, and how far along it from the station end of it (the start when `fromStart`)
                                railTrack, fromStart: forward,
                                distance: ordered.slice(0, curveIndex).reduce((sum, earlier) => sum + earlier.length, 0) + remaining,
                            });
                        }
                    }
                    remaining -= curve.length;
                }
                if(remaining > 0) queue.push({key: to, left: remaining, from: railTrack});
            }
        }
    }
    // From every end of a limit, 600 m more on the same plain track, up to the first junction: if the limit of another end of
    // the same station is passed on the way, all of that plain track is a station track
    const roadsBetween = [];
    for(let end of limitEnds){
        const length = trackLength(end.railTrack);
        const walked = [];
        let travelled = 0;
        let track = end.railTrack;
        let enteredAt = null;
        let key = end.nextKey; // the end of the track that we walk on to
        // The part of the first track after the limit end, and then the part of each next track within reach, as meters from its start
        let rest = end.forward ? {from: length - end.restLength, to: length} : {from: 0, to: end.restLength};
        while(true){
            const left = shuntingLimitSearchDistance - travelled;
            const part = walked.length == 0
                ? (end.forward ? {from: rest.from, to: Math.min(rest.to, rest.from + left)} : {from: Math.max(rest.from, rest.to - left), to: rest.to})
                : (trackKeys.get(track)[0] == enteredAt ? {from: 0, to: Math.min(trackLength(track), left)} : {from: Math.max(0, trackLength(track) - left), to: trackLength(track)});
            walked.push(track);
            const hit = [...end.stations].find(station => (coverage.get(track)?.get(station) ?? []).some(other => other.source != end.source && other.from <= part.to + 0.01 && part.from <= other.to + 0.01));
            if(hit != null){
                walked.forEach(railTrack => roadsBetween.push({railTrack, station: hit}));
                break;
            }
            travelled += part.to - part.from;
            if(travelled >= shuntingLimitSearchDistance) break;
            // On over plain track only, up to the first junction
            const next = touching[key].filter(other => other != track && walkable(other));
            if(next.length != 1 || next[0].isJunction || touching[key].some(other => other.isJunction)) break;
            enteredAt = key;
            track = next[0];
            key = otherEnd(track, key);
        }
    }
    // Tracks where the shunting limits of two different stations meet or overlap, remembered as
    // connections between the stations. A track only reached by one limit near each end, with a gap in
    // between, is not a connection.
    const connections = new Map(); // "A|B" -> {stations, tracks}
    for(let [railTrack, stationCoverage] of coverage){
        const sorted = [...stationCoverage.keys()].sort();
        for(let i=0; i<sorted.length; i++){
            for(let j=i+1; j<sorted.length; j++){
                const intersect = stationCoverage.get(sorted[i]).some(a => stationCoverage.get(sorted[j]).some(b => a.from <= b.to + 0.01 && b.from <= a.to + 0.01));
                if(!intersect) continue;
                const id = sorted[i] + '|' + sorted[j];
                if(!connections.has(id)) connections.set(id, {stations: [sorted[i], sorted[j]], tracks: []});
                connections.get(id).tracks.push(railTrack);
            }
        }
    }
    return {limits, signs, roadsBetween, limitEnds, stationConnections: [...connections.values()]};
}

/**
 * Finds the station of every yard, service, extra yard and station track.
 * Yard and station tracks know theirs. Tracks of A, M and T* yards have it in their name. Turntables
 * and their connection tracks do not, they take the station of a track touching them, repeatedly.
 * @returns {Function} railTrack -> station name, or null when it can not be known
 */
function stationNameResolver(railTracks, trackGroups, stationNames, everyStationTrack){
    const names = new Map();
    for(let railTrack of everyStationTrack){
        const name = trackGroups.has(railTrack) ? trackGroups.get(railTrack).split('|')[0]
            : stationNames.get(railTrack) ?? railTrack.yardStation ?? null;
        if(name != null) names.set(railTrack, name);
    }
    const touching = {};
    const trackKeys = new Map();
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        const keys = [
            pointKey(railTrack.curves[0].start),
            pointKey(railTrack.curves[railTrack.curves.length-1].end),
        ];
        trackKeys.set(railTrack, keys);
        for(let key of keys) (touching[key] ??= []).push(railTrack);
    }
    let spread = true;
    while(spread){
        spread = false;
        for(let railTrack of everyStationTrack){
            if(names.has(railTrack) || !trackKeys.has(railTrack)) continue;
            const known = trackKeys.get(railTrack).flatMap(key => touching[key]).find(other => other != railTrack && names.has(other));
            if(known){
                names.set(railTrack, names.get(known));
                spread = true;
            }
        }
    }
    return railTrack => names.get(railTrack) ?? null;
}

/**
 * Meters of track the shortest block needs (the default, set from the settings). A road shorter than this has no room for a block.
 * The sidings of the double track maps are 602 m and longer, apart from three short ones (262, 388 and 452 m), so with 600 m every regular siding fits.
 */
export let minBlockLength = 800;
/** Meters of track the longest block has */
export let maxBlockLength = 2000;

/** Sets the block lengths (from the settings), the modules that import them see the new values. The logic has to be evaluated again. */
export function setBlockLengths(min, max){
    minBlockLength = min;
    maxBlockLength = max;
}

/**
 * Posts.
 * 1. Seeds are the junctions outside of stations: switches that no category has claimed.
 * 2. They grow in all directions, over the roads that could not fit one full block (shorter than
 *    minBlockLength) and the junctions between them. A road of a full block or longer is not part of a post.
 * 3. Only unused mainline track is used: nothing that a station category or a spur has.
 * 4. A track that is not a post, with both of its ends on the same post, is part of that post.
 * 5. Sidings: when both exits of a switch of a post lead over a plain road of at least minBlockLength and less than two minBlockLength
 *    to a switch of one and the same post, the two roads are post too, and the posts at both ends are one post.
 * 6. Ungrow: a post end that touches no other post track is a loose end. From a loose end, the plain tracks up to the first switch
 *    are not post. The switch and its branches stay.
 * @param {Set} claimed Every track of the yards, service, extra yard, station tracks and spurs
 * @returns {{postTracks: Array}} Whole tracks
 */
function evaluatePosts(railTracks, claimed){
    const touching = {};
    const trackKeys = new Map();
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        const keys = [
            pointKey(railTrack.curves[0].start),
            pointKey(railTrack.curves[railTrack.curves.length-1].end),
        ];
        trackKeys.set(railTrack, keys);
        for(let key of keys) (touching[key] ??= []).push(railTrack);
    }
    const unused = railTrack => !claimed.has(railTrack) && !railTrack.isTurntable && !railTrack.isYard;

    // Junction tracks that share a stem form a switch, which is taken whole or not at all
    const switchOf = new Map();
    for(let key in touching){
        const tracks = touching[key].filter(railTrack => railTrack.isJunction && !switchOf.has(railTrack));
        if(tracks.length < 2) continue;
        tracks.forEach(railTrack => switchOf.set(railTrack, tracks));
    }
    const posts = new Set();
    const queue = [];
    const addTracks = tracks => {
        for(let railTrack of tracks){
            if(posts.has(railTrack)) continue;
            posts.add(railTrack);
            queue.push(...trackKeys.get(railTrack));
        }
    };
    for(let [railTrack, tracks] of switchOf){
        if(tracks.every(unused)) addTracks(tracks);
    }
    const visited = new Set();
    for(let i=0; i<queue.length; i++){
        const key = queue[i];
        if(visited.has(key)) continue;
        visited.add(key);
        for(let railTrack of touching[key]){
            if(posts.has(railTrack) || !unused(railTrack)) continue;
            if(railTrack.isJunction){
                const tracks = switchOf.get(railTrack) ?? [railTrack];
                if(tracks.every(unused)) addTracks(tracks);
            }else if(trackLength(railTrack) < minBlockLength){
                addTracks([railTrack]);
            }
        }
    }
    // 4. A track that is not a post yet, with both ends on the same post, is part of it: it only loops around
    const parent = {};
    const findRoot = key => {
        if(parent[key] == null) parent[key] = key;
        while(parent[key] != key){
            parent[key] = parent[parent[key]];
            key = parent[key];
        }
        return key;
    };
    for(let railTrack of posts){
        const keys = trackKeys.get(railTrack);
        parent[findRoot(keys[0])] = findRoot(keys[1]);
    }
    let added = true;
    while(added){
        added = false;
        for(let [railTrack, keys] of trackKeys){
            if(posts.has(railTrack) || !unused(railTrack)) continue;
            const onPost = keys.map(key => touching[key].some(other => other != railTrack && posts.has(other)));
            if(onPost[0] && onPost[1] && findRoot(keys[0]) == findRoot(keys[1])){
                posts.add(railTrack);
                added = true;
            }
        }
    }
    // 5. Sidings: both exits of a switch of a post lead over a road of one block or more, but less than two blocks, to a switch of
    // the same post. The two roads join the posts: they are part of the post, which is now one
    const otherEndOf = (railTrack, key) => trackKeys.get(railTrack).find(k => k != key) ?? key;
    /** The plain road from a point away from its switch, up to the next junction: {tracks, length, end} or null when it is no road */
    const roadFrom = (startKey, ownTracks) => {
        const tracks = [];
        let key = startKey;
        let current = null;
        while(true){
            const next = touching[key].filter(other => other != current && !ownTracks.has(other));
            if(next.length != 1 || next[0].isJunction || !unused(next[0]) || tracks.includes(next[0])) break;
            tracks.push(next[0]);
            current = next[0];
            key = otherEndOf(current, key);
        }
        if(!tracks.length || !touching[key].some(other => other != current && other.isJunction && posts.has(other))) return null;
        return {tracks, length: tracks.reduce((sum, railTrack) => sum + trackLength(railTrack), 0), end: key};
    };
    let joined = true;
    while(joined){
        joined = false;
        for(let tracks of new Set(switchOf.values())){
            if(!tracks.every(railTrack => posts.has(railTrack))) continue;
            const stem = trackKeys.get(tracks[0]).find(key => tracks.every(railTrack => trackKeys.get(railTrack).includes(key)));
            const own = new Set(tracks);
            const roads = tracks.map(railTrack => roadFrom(otherEndOf(railTrack, stem), own));
            if(roads.length != 2 || roads.some(road => road == null || road.tracks.every(railTrack => posts.has(railTrack)))) continue;
            if(roads.some(road => road.length < minBlockLength || road.length >= 2*minBlockLength)) continue;
            if(findRoot(roads[0].end) != findRoot(roads[1].end)) continue;
            roads.forEach(road => road.tracks.forEach(railTrack => {
                posts.add(railTrack);
                const keys = trackKeys.get(railTrack);
                parent[findRoot(keys[0])] = findRoot(keys[1]);
            }));
            parent[findRoot(stem)] = findRoot(roads[0].end);
            joined = true;
        }
    }
    // 6. Ungrow: from a loose end, a post end that touches no other post track, the plain tracks up to the first switch are not post.
    // The switch and its branches stay.
    const otherEnd = (railTrack, key) => trackKeys.get(railTrack).find(k => k != key) ?? key;
    const removable = railTrack => posts.has(railTrack) && !railTrack.isJunction;
    const unclaim = new Set();
    for(let start of posts){
        if(!removable(start)) continue;
        for(let key of trackKeys.get(start)){
            if(touching[key].some(other => other != start && posts.has(other))) continue;
            let current = start;
            let next = otherEnd(start, key);
            unclaim.add(current);
            while(true){
                const others = touching[next].filter(other => other != current && posts.has(other));
                if(others.length != 1 || !removable(others[0]) || unclaim.has(others[0])) break;
                current = others[0];
                unclaim.add(current);
                next = otherEnd(current, next);
            }
        }
    }
    unclaim.forEach(railTrack => posts.delete(railTrack));

    return {postTracks: [...posts]};
}

/**
 * Abandoned tracks.
 * 1. Tracks of the abandoned yards are the seeds.
 * 2. A switch is abandoned as a whole (its through and diverging tracks) when
 *    a) the track touching its stem (the entry) is abandoned, or
 *    b) the tracks touching the far ends of both exit branches are abandoned.
 * 3. A plain track with both of its ends touching abandoned tracks is abandoned.
 * 2 and 3 repeat until nothing changes. Nothing else is abandoned.
 * Named yard tracks of other yards and turntables are never taken.
 * @returns {Array} The abandoned tracks
 */
function evaluateAbandonedTracks(railTracks){
    const abandoned = new Set(railTracks.filter(isAbandonedTrack));
    if(!abandoned.size) return [];
    const touching = {};
    const trackKeys = new Map();
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        const keys = [
            pointKey(railTrack.curves[0].start),
            pointKey(railTrack.curves[railTrack.curves.length-1].end),
        ];
        trackKeys.set(railTrack, keys);
        for(let key of keys) (touching[key] ??= []).push(railTrack);
    }
    const switches = [];
    const inSwitch = new Set();
    for(let key in touching){
        const tracks = touching[key].filter(railTrack => railTrack.isJunction && !inSwitch.has(railTrack));
        if(tracks.length < 2) continue;
        tracks.forEach(railTrack => inSwitch.add(railTrack));
        switches.push({tracks, stem: key, exits: tracks.map(railTrack => trackKeys.get(railTrack).find(k => k != key) ?? key)});
    }
    const canTake = railTrack => !abandoned.has(railTrack) && !railTrack.isTurntable
        && !(railTrack.isYard && railTrack.yardStation && railTrack.yardName);
    const touchesAbandoned = (key, ownTracks) => touching[key].some(other => !ownTracks.has(other) && abandoned.has(other));
    let changed = true;
    while(changed){
        changed = false;
        // 2. Switches
        for(let sw of switches){
            if(!sw.tracks.every(canTake)) continue;
            const ownTracks = new Set(sw.tracks);
            if(touchesAbandoned(sw.stem, ownTracks) || sw.exits.every(exit => touchesAbandoned(exit, ownTracks))){
                sw.tracks.forEach(railTrack => abandoned.add(railTrack));
                changed = true;
            }
        }
        // 3. A plain track between two abandoned tracks
        for(let [railTrack, keys] of trackKeys){
            if(railTrack.isJunction || !canTake(railTrack)) continue;
            const ownTracks = new Set([railTrack]);
            if(keys[0] != keys[1] && touchesAbandoned(keys[0], ownTracks) && touchesAbandoned(keys[1], ownTracks)){
                abandoned.add(railTrack);
                changed = true;
            }
        }
    }
    return [...abandoned];
}

function collectYards(trackGroups){
    const yards = new Map();
    for(let [railTrack, id] of trackGroups){
        if(!yards.has(id)){
            const [station, name] = id.split('|');
            yards.set(id, {id, station, name, tracks: []});
        }
        yards.get(id).tracks.push(railTrack);
    }
    return [...yards.values()];
}

/**
 * Works out which yard every yard track belongs to.
 *
 * 1. Seeds: the numbered tracks (A-01, B-02, ...) of every yard by group id "station|name".
 *    Not A, M, T*, parking (usage P*) or Abandoned yards, and nothing in `excluded` (abandoned and service tracks).
 * 2. Every end of the yard grows along plain track up to the next junction (never into the yard tracks of another
 *    station or named yard tracks of another yard, turntables or excluded tracks). A run longer than maxGrowLength
 *    is not added at all.
 * 3. A switch (the through and diverging track of a junction, sharing a stem) becomes yard when
 *    a) the track touching its stem (the entry) and the track touching one of its exits are the same yard, or
 *    b) the tracks touching the far ends of both of its exits are yard of the same yard, or
 *    c) one exit touches yard and the other one an unnamed ([Y] without a yard name) track of the same station, or
 *    d) its entry touches yard, and one of its exits an unnamed ([Y] without a yard name) track of the same station, or
 *    e) one of its exits touches a yard, and in the directions of the switch that are not claimed yet:
 *       1. another leg is the entry of a different switch, with an exit that touches the same yard, or if not
 *       2. travelling on from the switch over plain track, less than maxYardSwitchTravel meters, to a next switch, the same
 *          is checked from there (its legs but the one we came in by), or if not
 *       3. one more time from that switch, to a third one. That is up to maxYardSwitchDepth switches deep.
 * 4. An unnamed track of the same station becomes yard when it touches yard on any end.
 * 5. 2 to 4 repeat until 3 and 4 add nothing.
 * 6. Unclaim from the loose ends: a yard end that touches no other yard track is a loose end. The tracks without a yard name (plain,
 *    unnamed [Y] and [#]) from a loose end up to the first switch or the first numbered track are not yard. The switch and its branches stay.
 * @returns {{trackGroups: Map, unclaimed: Map}} track -> group id, and the tracks rule 6 unclaimed with the group they were in
 */
function evaluateYardGroups(railTracks, excluded = new Set()){
    const trackGroups = new Map();
    const touching = {};
    const trackKeys = new Map();
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        const keys = [
            pointKey(railTrack.curves[0].start),
            pointKey(railTrack.curves[railTrack.curves.length-1].end),
        ];
        trackKeys.set(railTrack, keys);
        for(let key of keys) (touching[key] ??= []).push(railTrack);
    }
    const otherEnd = (railTrack, key) => trackKeys.get(railTrack).find(k => k != key) ?? key;

    // 1. Seeds
    for(let railTrack of railTracks){
        if(railTrack.isYard && railTrack.yardStation && railTrack.yardName && !excluded.has(railTrack)
            && railTrack.yardName != 'Abandoned' && !isNotAYardName(railTrack.yardName) && !isParkingYardTrack(railTrack)){
            trackGroups.set(railTrack, railTrack.yardStation + '|' + railTrack.yardName);
        }
    }

    const isUnnamedYardTrack = railTrack => railTrack.isYard && railTrack.yardStation && !railTrack.yardName;
    const canGrowOver = railTrack => !railTrack.isJunction && !railTrack.isTurntable && !excluded.has(railTrack)
        && !trackGroups.has(railTrack) && (!railTrack.yardStation || !railTrack.yardName);

    // Switches: junction tracks sharing a stem. The entry is the stem, the exits are the far ends of the tracks.
    const switches = [];
    const inSwitch = new Set();
    for(let key in touching){
        const tracks = touching[key].filter(railTrack => railTrack.isJunction && !inSwitch.has(railTrack));
        if(tracks.length < 2) continue;
        tracks.forEach(railTrack => inSwitch.add(railTrack));
        switches.push({tracks, stem: key, exits: tracks.map(railTrack => otherEnd(railTrack, key))});
    }
    const switchAtStem = new Map(switches.map(sw => [sw.stem, sw]));
    const switchOfLeg = new Map(); // leg point -> the switches having a leg there
    for(let sw of switches){
        for(let leg of [sw.stem, ...sw.exits]) switchOfLeg.set(leg, [...(switchOfLeg.get(leg) ?? []), sw]);
    }
    /** Groups of the yard tracks touching any leg of a switch */
    const groupsOfSwitch = sw => {
        const ownTracks = new Set(sw.tracks);
        return [sw.stem, ...sw.exits].flatMap(leg => groupsAt(leg, ownTracks));
    };
    /** Whether a switch is free to become yard: none of its tracks is in a yard or excluded */
    const unclaimedSwitch = sw => !sw.tracks.some(railTrack => excluded.has(railTrack) || trackGroups.has(railTrack));
    /**
     * Rule 3e on a switch reached by the leg `arrival`: is there a switch with an exit on the yard `group`, as the entry (stem)
     * of the next switch in one of its other, unclaimed legs, or further on, when travelling on over plain track?
     */
    const yardNear = (sw, arrival, group, depth, seen, travelled = 0) => {
        const ownTracks = new Set(sw.tracks);
        const legs = [sw.stem, ...sw.exits].filter(leg => leg != arrival && !groupsAt(leg, ownTracks).length);
        // The first switch reached from each leg over plain track (the leg itself may be at one already)
        const reached = legs.map(leg => nextSwitch(leg, ownTracks, seen, travelled)).filter(Boolean);
        // 1. It is entered by its stem, and has an exit on the yard
        for(let {next, key} of reached){
            if(key != next.stem) continue;
            const nextTracks = new Set(next.tracks);
            if(next.exits.some(exit => groupsAt(exit, nextTracks).includes(group))) return true;
        }
        // 2, 3. The same from the next switch, it is entered by whatever leg we came to
        if(depth >= maxYardSwitchDepth) return false;
        return reached.some(({next, key, length}) => yardNear(next, key, group, depth + 1, new Set(seen).add(next), length));
    };
    /**
     * The first free switch met from a point over plain track, and the leg of it we come to. The plain track walked in all
     * the steps of one check together is at most maxYardSwitchTravel meters, `travelled` is what the earlier steps used.
     * @returns {{next: Object, key: string, length: number}|null} length: the plain track walked so far, with `travelled`
     */
    const nextSwitch = (key, ownTracks, seen, travelled) => {
        let length = travelled;
        const crossed = new Set(ownTracks);
        while(true){
            const found = (switchOfLeg.get(key) ?? []).find(candidate => !seen.has(candidate) && unclaimedSwitch(candidate));
            if(found) return {next: found, key, length};
            const others = touching[key].filter(other => !crossed.has(other));
            if(others.length != 1 || others[0].isJunction || !canGrowOver(others[0])) return null;
            length += trackLength(others[0]);
            if(length > maxYardSwitchTravel) return null;
            crossed.add(others[0]);
            key = otherEnd(others[0], key);
        }
    };
    /** Groups of the yard tracks touching a point, other than the given tracks */
    const groupsAt = (key, ownTracks) => touching[key].filter(other => !ownTracks.has(other) && trackGroups.has(other)).map(other => trackGroups.get(other));

    // 2. Growth along plain track up to the next junction
    const growAlongTrack = sources => {
        for(let railTrack of [...sources]){
            const group = trackGroups.get(railTrack);
            const station = group.split('|')[0];
            for(let key of trackKeys.get(railTrack)){
                let current = railTrack;
                const run = [];
                let length = 0;
                while(true){
                    const next = touching[key].filter(other => other != current && !trackGroups.has(other));
                    if(next.length != 1) break; // nothing there, a junction, or a split
                    const track = next[0];
                    if(!canGrowOver(track) || (track.yardStation && track.yardStation != station)) break;
                    run.push(track);
                    length += trackLength(track);
                    current = track;
                    key = otherEnd(track, key);
                }
                if(length <= maxGrowLength) run.forEach(track => trackGroups.set(track, group));
            }
        }
    };

    let changed = true;
    while(changed){
        growAlongTrack([...trackGroups.keys()]);
        changed = false;
        // 3. Switches
        for(let sw of switches){
            if(sw.tracks.some(railTrack => trackGroups.has(railTrack) || excluded.has(railTrack))) continue;
            const ownTracks = new Set(sw.tracks);
            const exitGroups = sw.exits.map(exit => groupsAt(exit, ownTracks));
            // a) the entry and one exit, b) both exits
            let group = groupsAt(sw.stem, ownTracks).find(g => exitGroups.some(groups => groups.includes(g)))
                ?? exitGroups[0].find(g => exitGroups.every(groups => groups.includes(g)));
            const unnamedAt = (exit, station) => touching[exit].some(other => !ownTracks.has(other) && !excluded.has(other)
                && isUnnamedYardTrack(other) && other.yardStation == station);
            if(group == null){
                // c) One exit is yard, the other one an unnamed track of the same station
                group = exitGroups.flat().find(g => sw.exits.some((exit, i) => exitGroups[i].includes(g)
                    && sw.exits.some((other, j) => j != i && unnamedAt(other, g.split('|')[0]))));
            }
            if(group == null){
                // d) The entry is yard, and one exit is an unnamed track of the same station
                group = groupsAt(sw.stem, ownTracks).find(g => sw.exits.some(exit => unnamedAt(exit, g.split('|')[0])));
            }
            if(group == null){
                // e) One exit is yard, and a switch with an exit on the same yard is near
                group = exitGroups.flat().find(g => sw.exits.some((exit, i) => exitGroups[i].includes(g)
                    && yardNear(sw, exit, g, 1, new Set([sw]))));
            }
            if(group == null) continue;
            sw.tracks.forEach(railTrack => trackGroups.set(railTrack, group));
            changed = true;
        }
        // 4. Unnamed tracks touching yard
        for(let [railTrack, keys] of trackKeys){
            if(trackGroups.has(railTrack) || excluded.has(railTrack) || !isUnnamedYardTrack(railTrack)) continue;
            const ownTracks = new Set([railTrack]);
            const group = keys.flatMap(key => groupsAt(key, ownTracks)).find(g => g.split('|')[0] == railTrack.yardStation);
            if(group != null){
                trackGroups.set(railTrack, group);
                changed = true;
            }
        }
    }
    // 6. Unclaim from the loose ends to the first switch
    const removable = railTrack => trackGroups.has(railTrack) && !railTrack.isJunction && !railTrack.yardName;
    const unclaim = new Set();
    for(let [start] of trackGroups){
        if(!removable(start)) continue;
        for(let key of trackKeys.get(start)){
            if(touching[key].some(other => other != start && trackGroups.has(other))) continue;
            // start has a loose end at key: walk to its other end, over single tracks that can be unclaimed
            let current = start;
            let next = otherEnd(start, key);
            unclaim.add(current);
            while(true){
                const others = touching[next].filter(other => other != current && trackGroups.has(other));
                if(others.length != 1 || !removable(others[0]) || unclaim.has(others[0])) break;
                current = others[0];
                unclaim.add(current);
                next = otherEnd(current, next);
            }
        }
    }
    const unclaimed = new Map([...unclaim].map(railTrack => [railTrack, trackGroups.get(railTrack)]));
    unclaim.forEach(railTrack => trackGroups.delete(railTrack));
    return {trackGroups, unclaimed};
}
