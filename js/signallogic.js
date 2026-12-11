'use strict';

import * as Bezier from './bezierlib.js';

/**
 * Signal logic evaluation.
 * Looks at the whole track network once and sorts it into collections (yards, turntables, ...).
 * It only reads the tracks and never changes them, how the collections are shown is up to the caller.
 */

/** Meters of plain track that may sit between a switch leg and the yard it connects to */
const maxChainLength = 600;

/**
 * @typedef {Object} Yard
 * @property {string} id Station and yard name, like "HB|D"
 * @property {string} station
 * @property {string} name
 * @property {Array} tracks Every rail track belonging to this yard
 */

/**
 * Evaluate the whole network.
 * Collections, each track is in at most one of them (yards first, then service, then extra yard tracks):
 * - yards: the yards of the stations
 * - abandonedTracks: tracks of the abandoned yards
 * - serviceTracks: turntables and their connections, and M and T* yard tracks
 * - extraYardTracks: A yard tracks
 * - stationTracks: every other track inside station limits ([#] and [Y]), and every junction with a leg on them
 * - shuntingLimits: for each curve (track section) the parts of it within 300 m of the end of a station,
 *   in all directions, as meters from the start of the curve: Map curve -> [{from, to}]
 * - stationConnections: tracks that shunting limits of two different stations both reach, kept for later use:
 *   [{stations: [A, B], tracks}] with the stations sorted by name, so FM and OWC share a connection
 * - postTracks: mainline track around junctions outside of stations, where a full block does not fit
 * - postSegments: parts of tracks that are post, in tracks that are only partly post: Map curve -> [{from, to}]
 * - shuntingLimitSigns: where the limits end, [{position, direction}] with direction pointing away from the station, and the position on its right-hand side
 * @param {Array} railTracks
 * @returns {{yards: Yard[], abandonedTracks: Array, serviceTracks: Array, extraYardTracks: Array, stationTracks: Array, stationNames: Map, shuntingLimits: Map, shuntingLimitSigns: Array, stationConnections: Array, postTracks: Array, postSegments: Map}}
 */
export function evaluate(railTracks){
    // Abandoned tracks come first, nothing else evaluated below can take them
    const abandonedTracks = evaluateAbandonedTracks(railTracks);
    const abandoned = new Set(abandonedTracks);
    const trackGroups = evaluateYardGroups(railTracks, abandoned);
    const taken = new Set([...abandoned, ...trackGroups.keys()]);

    const serviceSeeds = railTracks.filter(railTrack => isServiceTrack(railTrack) && !taken.has(railTrack));
    for(let railTrack of detectTurntableConnections(railTracks)){
        if(!taken.has(railTrack) && !isExtraYardTrack(railTrack)) serviceSeeds.push(railTrack);
    }
    const serviceTracks = growCategory(railTracks, serviceSeeds, taken);
    serviceTracks.forEach(railTrack => taken.add(railTrack));

    const extraYardSeeds = railTracks.filter(railTrack => isExtraYardTrack(railTrack) && !taken.has(railTrack));
    const extraYardTracks = growCategory(railTracks, extraYardSeeds, taken);

    extraYardTracks.forEach(railTrack => taken.add(railTrack));

    // A road with shunting limits of the same station at both of its ends is a station track, which can
    // change the station and so its shunting limits. So this repeats until no more roads are found.
    const roadSeeds = new Map(); // road -> station
    let stationNames, stationTracks, shuntingLimits, shuntingLimitSigns, stationConnections, limitEnds;
    for(let round=0; round<20; round++){
        stationNames = evaluateStationTracks(railTracks, trackGroups, taken, roadSeeds, abandoned);
        stationTracks = [...stationNames.keys()];
        // Abandoned tracks are not station tracks: tracks next to them are not next to a station
        const everyStationTrack = new Set([...taken].filter(railTrack => !abandoned.has(railTrack)).concat(stationTracks));
        const nameOf = stationNameResolver(railTracks, trackGroups, stationNames, everyStationTrack);
        const limits = evaluateShuntingLimits(railTracks, everyStationTrack, nameOf);
        shuntingLimits = limits.limits;
        shuntingLimitSigns = limits.signs;
        stationConnections = limits.stationConnections;
        limitEnds = limits.limitEnds;
        const newRoads = limits.roadsBetween.filter(road => !roadSeeds.has(road.railTrack) && !stationNames.has(road.railTrack));
        if(!newRoads.length) break;
        newRoads.forEach(road => roadSeeds.set(road.railTrack, road.station));
    }

    return {yards: collectYards(trackGroups), abandonedTracks, serviceTracks, extraYardTracks, stationTracks, stationNames, shuntingLimits, shuntingLimitSigns, stationConnections, ...evaluatePosts(railTracks, new Set([...taken, ...stationTracks]), shuntingLimits, limitEnds)};
}

/** Abandoned tracks, they are not in any other category */
const isAbandonedTrack = railTrack => railTrack.isYard && railTrack.yardStation && railTrack.yardName == 'Abandoned';
/** Turntables, and M and T* yard tracks */
const isServiceTrack = railTrack => railTrack.isTurntable
    || (railTrack.isYard && railTrack.yardStation && (railTrack.yardName == 'M' || /^T/.test(railTrack.yardName ?? '')));
/** A yard tracks */
const isExtraYardTrack = railTrack => railTrack.isYard && railTrack.yardStation && railTrack.yardName == 'A';
/** Yard names that are not yards */
const isNotAYardName = name => name == 'A' || name == 'M' || /^T/.test(name ?? '');

/** Meters beyond the turntable radius where a track end still counts as connected to it */
const turntableConnectionTolerance = 0.1;

/** Meters: a track outside yard limits is still grown into when it is this short, such as the stub to a dead end */
const maxOutsideGrowLength = 150;

const pointKey = p => `${p.x.toFixed(1)}|${p.z.toFixed(1)}`;
const trackLength = railTrack => railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
/** Whether yard or extra station tracks may grow into this track: inside yard limits, or short enough */
const canGrowInto = railTrack => railTrack.isYard || trackLength(railTrack) <= maxOutsideGrowLength;

/**
 * Grows a category of tracks from its seed tracks. A junction touching the category with two of its
 * legs is part of it as well, and so is the plain track next to it up to the next junction, and so on.
 * The tracks in `taken` (yards, other categories) are never added.
 * legsNeeded is how many legs of a switch must touch the category (2 by default, so it connects it).
 * With growAlongTrack off only the switch rule is used, the plain track next to a switch is not grown into.
 * @returns {Array} The seed tracks and everything grown from them
 */
function growCategory(railTracks, seeds, taken, growAlongTrack = true, legsNeeded = 2){
    const extra = new Set(seeds);
    const touching = {}; // point key -> tracks with an end there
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
    // A junction is a switch: the through and diverging tracks sharing a stem. Its three legs are
    // the stem and the far end of each track. It touches extra on "both ends" with two of its legs.
    const switches = [];
    const inSwitch = new Set();
    for(let key in touching){
        const tracks = touching[key].filter(railTrack => railTrack.isJunction && !inSwitch.has(railTrack));
        if(tracks.length < 2) continue;
        tracks.forEach(railTrack => inSwitch.add(railTrack));
        switches.push({tracks, legs: [key, ...tracks.map(railTrack => trackKeys.get(railTrack).find(k => k != key) ?? key)]});
    }
    // Grow every extra track along plain track inside yard limits, until the next junction
    const growExtra = () => {
        let grown = false;
        for(let railTrack of [...extra]){
            for(let key of trackKeys.get(railTrack) || []){
                let current = railTrack;
                while(true){
                    const next = touching[key].filter(other => other != current && !extra.has(other));
                    if(next.length != 1) break; // nothing there, a junction, or a split
                    const track = next[0];
                    if(track.isJunction || track.isTurntable || !canGrowInto(track) || taken.has(track)) break;
                    if(track.yardStation && track.yardName) break;
                    extra.add(track);
                    grown = true;
                    current = track;
                    key = trackKeys.get(track).find(k => k != key) ?? key;
                }
            }
        }
        return grown;
    };
    // Grow to the next junction, test it, then do it again until nothing changes
    let changed = true;
    while(changed){
        changed = growAlongTrack && growExtra();
        for(let sw of switches){
            if(sw.tracks.some(railTrack => extra.has(railTrack) || taken.has(railTrack))) continue;
            const ownTracks = new Set(sw.tracks);
            const legsOnExtra = sw.legs.filter(leg => touching[leg].some(other => !ownTracks.has(other) && extra.has(other)));
            if(legsOnExtra.length >= legsNeeded){
                sw.tracks.forEach(railTrack => extra.add(railTrack));
                changed = true;
            }
        }
    }
    return [...extra];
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

/** Meters of non-station track that may be added to connect two separate pieces of a station */
const maxStationJoinLength = 600;

/**
 * Station tracks.
 * 1. Switches that touch a yard, service, extra yard or station track are station tracks.
 * 2. Any track with a special name ([#] yard limits, unnamed [Y]) is a station track.
 * 3. Station tracks grow until they are connected to another station track of the same station:
 *    the shortest track between two separate pieces of a station becomes station track too.
 * 4. Any other track with both ends on yard, service, extra yard or station tracks of the same station is station track as well.
 * Tracks in `taken` (yards, service, extra yard tracks) are never added.
 * @param {Map} trackGroups The yard tracks and their yard ids
 * @param {Map} roadSeeds Roads that are station tracks because they have shunting limits at both ends, road -> station
 * @param {Set} abandoned Abandoned tracks, they are in `taken` so they are never added, but they do not count as touching a station
* @returns {Map} Each station track and its station name (null when unknown)
 */
function evaluateStationTracks(railTracks, trackGroups, taken, roadSeeds = new Map(), abandoned = new Set()){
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
    const switchOf = new Map();
    const switches = [];
    for(let key in touching){
        const tracks = touching[key].filter(railTrack => railTrack.isJunction && !switchOf.has(railTrack));
        if(tracks.length < 2) continue;
        const sw = {tracks, legs: [key, ...tracks.map(railTrack => otherEnd(railTrack, key))]};
        tracks.forEach(railTrack => switchOf.set(railTrack, sw));
        switches.push(sw);
    }

    const stationOf = new Map(); // station track -> station name, or null when unknown
    const canAdd = railTrack => !taken.has(railTrack) && !stationOf.has(railTrack) && !railTrack.isTurntable
        && !(railTrack.isYard && railTrack.yardStation && railTrack.yardName); // named [Y] tracks belong to yards

    // 2. Tracks with a special name
    for(let railTrack of railTracks){
        if(railTrack.isYard && railTrack.yardName != 'Abandoned' && canAdd(railTrack)){
            stationOf.set(railTrack, railTrack.yardStation ?? null);
        }
    }
    // Roads found by their shunting limits
    for(let [railTrack, station] of roadSeeds){
        if(canAdd(railTrack)) stationOf.set(railTrack, station);
    }
    // 1. Switches touching a yard, service, extra yard or station track. They get its station when it has one.
    // Switches added here count as station tracks for the next ones, so this repeats.
    let addedSwitch = true;
    while(addedSwitch){
        addedSwitch = false;
        for(let sw of switches){
            if(!sw.tracks.every(canAdd)) continue;
            const ownTracks = new Set(sw.tracks);
            const touched = sw.legs.flatMap(leg => touching[leg]).filter(other => !ownTracks.has(other) && ((taken.has(other) && !abandoned.has(other)) || stationOf.has(other)));
            if(!touched.length) continue;
            const named = touched.find(other => trackGroups.has(other) || stationOf.get(other) != null);
            const station = named ? (trackGroups.has(named) ? trackGroups.get(named).split('|')[0] : stationOf.get(named)) : null;
            sw.tracks.forEach(railTrack => stationOf.set(railTrack, station));
            addedSwitch = true;
        }
    }
    // A track touching a yard is in that station, and stations spread over touching station tracks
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

    // 3. Connect the separate pieces of each station
    const unionParent = {};
    const findRoot = key => {
        if(unionParent[key] == null) unionParent[key] = key;
        while(unionParent[key] != key){
            unionParent[key] = unionParent[unionParent[key]];
            key = unionParent[key];
        }
        return key;
    };
    const union = (a, b) => { unionParent[findRoot(a)] = findRoot(b); };
    for(let [railTrack] of stationOf){
        const keys = trackKeys.get(railTrack);
        union(keys[0], keys[1]);
    }
    const stations = new Set([...stationOf.values()].filter(station => station != null));
    for(let station of stations){
        const startKeys = [...stationOf].filter(([, name]) => name == station).map(([railTrack]) => trackKeys.get(railTrack)[0]);
        let joined = true;
        while(joined){
            joined = false;
            const roots = new Set(startKeys.map(findRoot));
            if(roots.size <= 1) break;
            for(let sourceRoot of roots){
                // Dijkstra from every point of this piece, until another piece of the station is reached
                const dist = {};
                const prev = {};
                const open = new Set();
                for(let key in unionParent){
                    if(findRoot(key) == sourceRoot){ dist[key] = 0; open.add(key); }
                }
                const done = new Set();
                let target = null;
                while(open.size){
                    let current = null;
                    for(let key of open){
                        if(current == null || dist[key] < dist[current]) current = key;
                    }
                    open.delete(current);
                    done.add(current);
                    if(dist[current] > maxStationJoinLength) break;
                    if(roots.has(findRoot(current)) && findRoot(current) != sourceRoot){ target = current; break; }
                    for(let railTrack of touching[current] || []){
                        const to = otherEnd(railTrack, current);
                        if(done.has(to)) continue;
                        const isStation = stationOf.has(railTrack);
                        if(isStation ? stationOf.get(railTrack) != station : !canAdd(railTrack)) continue;
                        const cost = isStation ? 0 : trackLength(railTrack);
                        if(dist[to] == null || dist[current] + cost < dist[to]){
                            dist[to] = dist[current] + cost;
                            prev[to] = {from: current, railTrack};
                            open.add(to);
                        }
                    }
                }
                if(target == null) continue;
                for(let key = target; prev[key] != null; key = prev[key].from){
                    const railTrack = prev[key].railTrack;
                    const group = switchOf.has(railTrack) ? switchOf.get(railTrack).tracks : [railTrack];
                    for(let member of group){
                        if(canAdd(member)){
                            stationOf.set(member, station);
                            union(...trackKeys.get(member));
                        }
                    }
                    union(prev[key].from, key);
                }
                joined = true;
                break;
            }
        }
    }
    // 4. Any track between two tracks of yards, service, extra yard or station tracks, of the same station
    // (or one without a station) is station track as well
    const stationNameOf = railTrack => trackGroups.has(railTrack) ? trackGroups.get(railTrack).split('|')[0] : stationOf.get(railTrack) ?? null;
    let filled = true;
    while(filled){
        filled = false;
        for(let [railTrack, keys] of trackKeys){
            if(!canAdd(railTrack) || trackLength(railTrack) > maxStationJoinLength) continue;
            const touched = keys.map(key => touching[key].find(other => other != railTrack && ((taken.has(other) && !abandoned.has(other)) || stationOf.has(other))));
            if(!touched.every(Boolean)) continue;
            const stationA = stationNameOf(touched[0]);
            const stationB = stationNameOf(touched[1]);
            if(stationA == null || stationB == null || stationA == stationB){
                stationOf.set(railTrack, stationA ?? stationB);
                filled = true;
            }
        }
    }
    return stationOf;
}

/** Meters from the end of a station where the shunting limit is placed */
export const shuntingLimitDistance = 300;

/** Meters from the middle of the track to where the shunting limit sign stands */
const shuntingLimitSignOffset = 3.5;

/**
 * Shunting limits.
 * From every point where a station track (any category) meets a track that is not one, walk out along
 * the track, into every branch at switches, until shuntingLimitDistance meters from the station.
 * Only away from the station: a walk never steps to a point closer to that end of the station than the one it is on,
 * and it follows the track the way a train would: from a leg of a switch it can only go on through the stem,
 * it can not turn around inside the switch into the other leg.
 * A track section is only partly inside the limit when the limit falls in the middle of it, that part
 * is given as a range in meters along the curve, the tracks themselves are not split.
 * @param {Set} stationTracks Every track of the yards, service, extra yard and station tracks
 * @param {Function} stationNameOf Gives the station a station track belongs to, or null
 * @returns {{limits: Map, signs: Array, roadsBetween: Array, stationConnections: Array}} limits: curve -> [{from, to}], meters from the start of the curve.
 * roadsBetween: [{railTrack, station}] roads that have shunting limits of the same station at both ends.
 * stationConnections: [{stations: [A, B], tracks}] tracks reached by the limits of two different stations.
 * signs: the end of each limit, [{position, direction}], direction being a unit vector (x, z) pointing away from the station.
 */
function evaluateShuntingLimits(railTracks, stationTracks, stationNameOf){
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
    const walkable = railTrack => !stationTracks.has(railTrack) && !railTrack.isTurntable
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
    const stationSwitches = new Map(); // stem point -> the station junction tracks sharing it
    for(let railTrack of stationTracks){
        const keys = trackKeys.get(railTrack) || [];
        if(railTrack.isJunction){
            const stem = keys.find(key => touching[key].filter(other => other.isJunction).length >= 2);
            if(stem != null) stationSwitches.set(stem, [...(stationSwitches.get(stem) ?? []), railTrack]);
            continue;
        }
        for(let key of keys){
            if(touching[key].some(other => walkable(other))) addSource(key, railTrack);
        }
    }
    // A station switch only leads out the way a train goes through it: if the station is on its stem it
    // leads out of either leg, if the station is on a leg it leads out of the stem only.
    for(let [stem, tracks] of stationSwitches){
        const ownTracks = new Set(tracks);
        const legs = tracks.map(railTrack => trackKeys.get(railTrack).find(key => key != stem));
        const touchesStation = key => touching[key].some(other => !ownTracks.has(other) && stationTracks.has(other));
        const touchesOutside = key => touching[key].some(other => !ownTracks.has(other) && walkable(other));
        if(touchesOutside(stem) && legs.some(touchesStation)) addSource(stem, tracks[0]);
        if(touchesStation(stem)) legs.filter(touchesOutside).forEach(leg => addSource(leg, tracks[0]));
    }

    const coverage = new Map(); // track -> station -> [{from, to}] meters along the track covered by its shunting limit
    const entries = new Map(); // road -> end point -> stations whose limit enters the road there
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
                const coveredHere = Math.min(left, trackLengthHere);
                for(let station of sourceStations){
                    if(!trackCoverage.has(station)) trackCoverage.set(station, []);
                    trackCoverage.get(station).push(keys0Forward(railTrack, key) ? {from: 0, to: coveredHere} : {from: trackLengthHere - coveredHere, to: trackLengthHere});
                }
                if(!railTrack.isJunction){
                    if(!entries.has(railTrack)) entries.set(railTrack, new Map());
                    const ends = entries.get(railTrack);
                    if(!ends.has(key)) ends.set(key, new Set());
                    sourceStations.forEach(station => ends.get(key).add(station));
                }
                const keys = trackKeys.get(railTrack);
                const forward = keys[0] == key;
                const ordered = forward ? railTrack.curves : [...railTrack.curves].reverse();
                let remaining = left;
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
                        limitEnds.push({railTrack, nextKey: to, rest, restLength: rest.reduce((sum, range) => sum + range.to - range.from, 0)});
                        const t = Bezier.distanceToT(curve.start, curve.h1, curve.h2, curve.end, forward ? remaining : curve.length - remaining, curve.length);
                        const position = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, t);
                        const velocity = Bezier.evaluateVelocity(curve.start, curve.h1, curve.h2, curve.end, t);
                        const speed = Math.hypot(velocity.x, velocity.z) || 1;
                        const signKey = `${position.x.toFixed(0)}|${position.z.toFixed(0)}`;
                        if(!signKeys.has(signKey)){
                            signKeys.add(signKey);
                            const direction = {x: (forward ? 1 : -1) * velocity.x / speed, z: (forward ? 1 : -1) * velocity.z / speed};
                            // Signs stand on the right side of the track, as seen walking away from the station
                            signs.push({
                                position: {x: position.x + direction.z * shuntingLimitSignOffset, y: position.y, z: position.z - direction.x * shuntingLimitSignOffset},
                                direction,
                            });
                        }
                    }
                    remaining -= curve.length;
                }
                if(remaining > 0) queue.push({key: to, left: remaining, from: railTrack});
            }
        }
    }
    // Roads with the limits of one station at both ends
    const roadsBetween = [];
    for(let [railTrack, ends] of entries){
        const keys = trackKeys.get(railTrack);
        if(keys[0] == keys[1] || !ends.has(keys[0]) || !ends.has(keys[1])) continue;
        // The same station at both ends. Limits without a known station never match.
        const station = [...ends.get(keys[0])].find(name => ends.get(keys[1]).has(name));
        if(station != null) roadsBetween.push({railTrack, station});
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

/** Meters of track a full block needs. A road shorter than this has no room for one */
export const blockLength = 700;

/**
 * Posts.
 * 1. Seeds are the junctions outside of stations: switches that no category has claimed.
 * 2. They grow in all directions, over the roads that could not fit one full block (shorter than
 *    blockLength) and the junctions between them. A road of a full block or longer is not part of a post.
 * 3. Only unused mainline track is used: nothing that a station category or a shunting limit has.
 * 4. A track that is not a post, with both of its ends on the same post, is part of that post.
 * @param {Set} claimed Every track of the yards, service, extra yard and station tracks
 * 5. Between the end of a shunting limit and a post: if it is less than blockLength, that stretch of track
 *    is post as well, as no full block fits in it.
 * @param {Map} shuntingLimits curve -> ranges, the tracks they are on are used
 * @param {Array} limitEnds Where each shunting limit ends, {rest, restLength, nextKey}
 * @returns {{postTracks: Array, postSegments: Map}} Whole tracks, and the ranges of curves in tracks that are only partly post
 */
function evaluatePosts(railTracks, claimed, shuntingLimits, limitEnds){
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
    const unused = railTrack => !claimed.has(railTrack) && !railTrack.isTurntable && !railTrack.isYard
        && !railTrack.curves.some(curve => shuntingLimits.has(curve));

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
            }else if(trackLength(railTrack) < blockLength){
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
    // 5. The stretch between the end of a shunting limit and a post, when no full block fits in it
    const segments = new Map(); // curve -> [{from, to}]
    const addSegment = (curve, from, to) => {
        // Not where a shunting limit already is
        let pieces = [{from, to}];
        for(let range of shuntingLimits.get(curve) ?? []){
            pieces = pieces.flatMap(piece => {
                if(range.to <= piece.from || range.from >= piece.to) return [piece];
                return [{from: piece.from, to: range.from}, {from: range.to, to: piece.to}].filter(part => part.to - part.from > 0.01);
            });
        }
        for(let piece of pieces){
            if(!segments.has(curve)) segments.set(curve, []);
            segments.get(curve).push(piece);
        }
    };
    for(let end of limitEnds){
        if(end.restLength >= blockLength) continue;
        // Walk on from the end of the track the limit ends in, over unused track, to reach a post
        const reach = (key, distance, path, from) => {
            if(touching[key].some(other => posts.has(other) && !path.includes(other))) return [path];
            const cameThroughSwitch = from != null && from.isJunction && touching[key].some(other => other != from && other.isJunction);
            let found = [];
            for(let railTrack of touching[key]){
                if(path.includes(railTrack) || railTrack == end.railTrack || !unused(railTrack)) continue;
                if(cameThroughSwitch && railTrack.isJunction) continue;
                const newDistance = distance + trackLength(railTrack);
                if(newDistance >= blockLength) continue;
                const other = trackKeys.get(railTrack).find(k => k != key) ?? key;
                found = found.concat(reach(other, newDistance, [...path, railTrack], railTrack));
            }
            return found;
        };
        const paths = reach(end.nextKey, end.restLength, [], end.railTrack);
        if(!paths.length) continue;
        for(let range of end.rest) addSegment(range.curve, range.from, range.to);
        for(let railTrack of paths.flat()) posts.add(railTrack);
    }

    return {postTracks: [...posts], postSegments: segments};
}

/**
 * Abandoned tracks.
 * 1. Tracks of the abandoned yards are abandoned.
 * 2. A track between two abandoned tracks is abandoned too: both of its ends touch abandoned tracks.
 *    A switch is abandoned as a whole, its through and diverging tracks, when any of its legs touches
 *    an abandoned track.
 *    This repeats, so a run of tracks between abandoned ones is filled in.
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
        switches.push({tracks, legs: [key, ...tracks.map(railTrack => trackKeys.get(railTrack).find(k => k != key) ?? key)]});
    }
    const canTake = railTrack => !abandoned.has(railTrack) && !railTrack.isTurntable
        && !(railTrack.isYard && railTrack.yardStation && railTrack.yardName);
    const touchesAbandoned = (key, ownTracks) => touching[key].some(other => !ownTracks.has(other) && abandoned.has(other));
    let changed = true;
    while(changed){
        changed = false;
        for(let sw of switches){
            if(!sw.tracks.every(canTake)) continue;
            const ownTracks = new Set(sw.tracks);
            if(sw.legs.some(leg => touchesAbandoned(leg, ownTracks))){
                sw.tracks.forEach(railTrack => abandoned.add(railTrack));
                changed = true;
            }
        }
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
 * 1. Every yard that is not A, M, T* or Abandoned is looked at separately, by group id "station|name".
 * 2. Its numbered tracks (A-01, B-02, ...) are the starting point.
 * 3. A switch (the through and diverging track of a junction, sharing a stem) is grown towards
 *    from each of its three legs, over plain track, until it meets yard.
 * 4. If two legs meet the same yard, the switch connects it and becomes yard, with the plain
 *    track that was crossed to get there. * 5. 3 and 4 repeat until nothing changes.
 * 6. An unnamed ([--]) track touching a yard track is yard as well. So is one between two switches that
 *    touch the same yard (a bypass). This runs inside the same repeat.
 * 7. The yard ends on its last switches: the plain track after each of their legs is yard up to the next junction.
 * Tracks in `excluded` (abandoned) are never part of a yard.
 * @returns {Map} track -> group id
 */
function evaluateYardGroups(railTracks, excluded = new Set()){
    const trackGroups = new Map();

    // Connectivity: tracks touch when they share an end point
    const adjacency = {}; // point key -> [{railTrack}]
    const trackKeys = new Map();
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        const keys = [
            pointKey(railTrack.curves[0].start),
            pointKey(railTrack.curves[railTrack.curves.length-1].end),
        ];
        trackKeys.set(railTrack, keys);
        for(let key of keys) (adjacency[key] ??= []).push({railTrack});
    }

    // 1-2. Numbered tracks of every yard that is not A, M, T* or Abandoned
    for(let railTrack of railTracks){
        if(railTrack.isYard && railTrack.yardStation && railTrack.yardName && !excluded.has(railTrack)
            && railTrack.yardName != 'Abandoned' && !isNotAYardName(railTrack.yardName)){
            trackGroups.set(railTrack, railTrack.yardStation + '|' + railTrack.yardName);
        }
    }

    const isUnnamedYardTrack = railTrack => railTrack.isYard && railTrack.yardStation && !railTrack.yardName;
    // Plain track a yard can grow over: not a junction, not a turntable, not a numbered yard track of any yard
    const canGrowOver = railTrack => !railTrack.isJunction && !railTrack.isTurntable && !excluded.has(railTrack) && (!railTrack.yardStation || !railTrack.yardName);
    const otherEnd = (railTrack, key) => trackKeys.get(railTrack).find(k => k != key) ?? key;

    // Switches: junction tracks sharing a stem point. Legs are the stem and the far end of each track.
    const junctionsAt = {};
    for(let [railTrack, keys] of trackKeys){
        if(!railTrack.isJunction) continue;
        for(let key of keys) (junctionsAt[key] ??= []).push(railTrack);
    }
    const switches = [];
    const inSwitch = new Set();
    for(let key in junctionsAt){
        const tracks = junctionsAt[key].filter(railTrack => !inSwitch.has(railTrack));
        if(tracks.length < 2) continue;
        tracks.forEach(railTrack => inSwitch.add(railTrack));
        switches.push({tracks, legs: [key, ...tracks.map(railTrack => otherEnd(railTrack, key))]});
    }

    // Union-find over end points, so we can tell which separate pieces of a yard are already connected
    const unionParent = {};
    const findRoot = key => {
        if(unionParent[key] == null) unionParent[key] = key;
        while(unionParent[key] != key){
            unionParent[key] = unionParent[unionParent[key]];
            key = unionParent[key];
        }
        return key;
    };
    const union = (a, b) => { unionParent[findRoot(a)] = findRoot(b); };
    const setGroup = (railTrack, group) => {
        trackGroups.set(railTrack, group);
        const keys = trackKeys.get(railTrack);
        union(keys[0], keys[1]);
    };
    for(let [railTrack] of trackGroups){
        const keys = trackKeys.get(railTrack);
        union(keys[0], keys[1]);
    }

    // 3-5. Grow the numbered tracks of a yard along the track, through switches, until they all meet.
    // Each time the closest two separate pieces are joined, and the track between them becomes yard.
    for(let group of new Set(trackGroups.values())){
        const station = group.split('|')[0];
        const startKeys = [...trackGroups].filter(([, g]) => g == group).map(([railTrack]) => trackKeys.get(railTrack)[0]);
        let joined = true;
        while(joined){
            joined = false;
            const roots = new Set(startKeys.map(findRoot));
            if(roots.size <= 1) break;
            for(let sourceRoot of roots){
                const dist = {};
                const prev = {};
                const open = new Set();
                for(let key in unionParent){
                    if(findRoot(key) == sourceRoot){ dist[key] = 0; open.add(key); }
                }
                const done = new Set();
                let target = null;
                while(open.size){
                    let current = null;
                    for(let key of open){
                        if(current == null || dist[key] < dist[current]) current = key;
                    }
                    open.delete(current);
                    done.add(current);
                    if(dist[current] > maxChainLength) break;
                    if(roots.has(findRoot(current)) && findRoot(current) != sourceRoot){ target = current; break; }
                    for(let {railTrack} of adjacency[current] || []){
                        const to = otherEnd(railTrack, current);
                        if(done.has(to)) continue;
                        if(excluded.has(railTrack)) continue;
                        const trackGroup = trackGroups.get(railTrack);
                        if(trackGroup ? trackGroup != group : !canGrowOver(railTrack) && !railTrack.isJunction) continue;
                        if(railTrack.isTurntable) continue;
                        if(!trackGroup && railTrack.yardStation && railTrack.yardStation != station) continue;
                        const cost = trackGroup ? 0 : trackLength(railTrack);
                        if(dist[to] == null || dist[current] + cost < dist[to]){
                            dist[to] = dist[current] + cost;
                            prev[to] = {from: current, railTrack};
                            open.add(to);
                        }
                    }
                }
                if(target == null) continue;
                for(let key = target; prev[key] != null; key = prev[key].from){
                    if(!trackGroups.has(prev[key].railTrack)) setGroup(prev[key].railTrack, group);
                    union(prev[key].from, key);
                }
                joined = true;
                break;
            }
        }
    }

    const switchOf = new Map();
    switches.forEach(sw => sw.tracks.forEach(railTrack => switchOf.set(railTrack, sw)));
    /** The yard a switch reaches with one of its legs (touching it, or over plain track), if any */
    const switchYardGroup = sw => {
        const ownTracks = new Set(sw.tracks);
        for(let leg of sw.legs){
            const reached = growToYard(leg, ownTracks);
            if(reached) return reached.group;
        }
        return null;
    };

    /**
     * Grow from a switch leg over plain track until a yard track is touched.
     * @returns {{group: string, chain: Array}|null} The yard reached, and the plain track crossed to get there
     */
    const growToYard = (startKey, ownTracks) => {
        const chain = [];
        let key = startKey;
        let length = 0;
        while(true){
            const others = (adjacency[key] || []).map(entry => entry.railTrack).filter(railTrack => !ownTracks.has(railTrack) && !chain.includes(railTrack));
            const touched = others.find(railTrack => trackGroups.has(railTrack));
            if(touched){
                const group = trackGroups.get(touched);
                const station = group.split('|')[0];
                if(chain.some(railTrack => railTrack.yardStation && railTrack.yardStation != station)) return null;
                return {group, chain};
            }
            if(others.length != 1 || !canGrowOver(others[0])) return null;
            length += trackLength(others[0]);
            if(length > maxChainLength) return null;
            chain.push(others[0]);
            key = otherEnd(others[0], key);
        }
    };

    // A switch is yard as a whole: its through and diverging tracks. And 6, an unnamed ([--]) track touching yard is yard.
    let changed = true;
    while(changed){
        changed = false;
        for(let sw of switches){
            if(sw.tracks.some(railTrack => excluded.has(railTrack))) continue;
            let group = sw.tracks.map(railTrack => trackGroups.get(railTrack)).find(Boolean);
            let chains = [];
            if(group == null){
                // 3-4. Grow from each leg over plain track until yard is met. A switch with two legs
                // on the same yard connects it, so it is yard too, with the track crossed on the way.
                const ownTracks = new Set(sw.tracks);
                const reached = sw.legs.map(leg => growToYard(leg, ownTracks)).filter(Boolean);
                group = reached.map(r => r.group).find(g => reached.filter(r => r.group == g).length >= 2);
                if(group != null) chains = reached.filter(r => r.group == group).flatMap(r => r.chain);
            }
            if(group == null) continue;
            for(let railTrack of sw.tracks.concat(chains)){
                if(!trackGroups.has(railTrack)){ setGroup(railTrack, group); changed = true; }
            }
        }
        // 6b. An unnamed track between two switches that both touch the same yard is a bypass of the yard
        for(let [railTrack, keys] of trackKeys){
            if(trackGroups.has(railTrack) || !isUnnamedYardTrack(railTrack)) continue;
            const groups = keys.map(key => {
                const here = (adjacency[key] || []).map(entry => entry.railTrack).filter(other => other != railTrack);
                const yardTrack = here.find(other => trackGroups.has(other));
                if(yardTrack) return trackGroups.get(yardTrack);
                const nextSwitch = here.map(other => switchOf.get(other)).find(Boolean);
                return nextSwitch ? switchYardGroup(nextSwitch) : null;
            });
            if(groups[0] && groups[0] == groups[1] && groups[0].split('|')[0] == railTrack.yardStation){
                setGroup(railTrack, groups[0]);
                changed = true;
            }
        }
        for(let [railTrack, keys] of trackKeys){
            if(trackGroups.has(railTrack) || !isUnnamedYardTrack(railTrack)) continue;
            for(let key of keys){
                const touched = (adjacency[key] || []).map(entry => entry.railTrack).find(other => other != railTrack
                    && trackGroups.has(other) && trackGroups.get(other).split('|')[0] == railTrack.yardStation);
                if(touched){
                    setGroup(railTrack, trackGroups.get(touched));
                    changed = true;
                    break;
                }
            }
        }
    }

    // 7. The track after the last switches, up to the next junction
    for(let sw of switches){
        const group = trackGroups.get(sw.tracks[0]);
        if(group == null) continue;
        const station = group.split('|')[0];
        const ownTracks = new Set(sw.tracks);
        for(let leg of sw.legs){
            let key = leg;
            while(true){
                const others = (adjacency[key] || []).map(entry => entry.railTrack).filter(railTrack => !ownTracks.has(railTrack));
                if(others.length != 1) break; // nothing there, a junction, or a split
                const next = others[0];
                if(trackGroups.has(next) || !canGrowOver(next) || !canGrowInto(next)) break;
                if(next.yardStation && next.yardStation != station) break;
                trackGroups.set(next, group);
                key = otherEnd(next, key);
            }
        }
    }

    return trackGroups;
}
