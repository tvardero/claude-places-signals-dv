'use strict';
import * as Bezier from './bezierlib.js';
import * as Options from './options.js';
import {deadEndTracks, detectTurntableConnections} from './stationmap.js';

/** Signal placement. Only the W5 signs of the shunting limits, entry signals and Z1 and D1 signs, distant and ABS signals, exit signals of spurs, posts and yard tracks and big and small shunting signals are placed so far, the rest of the logic was erased, to be written again. */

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

const pointKey = point => `${point.x.toFixed(1)}|${point.z.toFixed(1)}`;

/** Meters a place may be off from a shunting limit range and still count as inside it (the start and the end of a range count as inside) */
const limitTolerance = 0.5;

/** Whether a place on a track (meters from its start) is inside a shunting limit */
const insideShuntingLimit = (stationMap, railTrack, at) =>
    (stationMap?.shuntingLimitRanges?.get(railTrack) ?? []).some(range => at >= range.from - limitTolerance && at <= range.to + limitTolerance);

const tracksAtCache = new WeakMap(); // circuits -> point -> the tracks with an end there

/** The tracks with an end at every point, of the tracks that have circuits (cached for the circuits) */
function tracksAtOf(circuits){
    if(!tracksAtCache.has(circuits)){
        const tracksAt = new Map();
        for(const other of circuits.keys()){
            if(!other.curves.length) continue;
            for(const point of new Set([pointKey(other.curves[0].start), pointKey(other.curves[other.curves.length - 1].end)])){
                (tracksAt.get(point) ?? tracksAt.set(point, []).get(point)).push(other);
            }
        }
        tracksAtCache.set(circuits, tracksAt);
    }
    return tracksAtCache.get(circuits);
}

/**
 * The plain run from a place on a track in a direction, up to `limit` meters: over the plain circuit pieces of the track, and on over the plain tracks
 * that join it end to end (one track after it, no switch), whatever category they are in. It stops at a piece that is not plain, a junction or a dead end.
 * @returns {{length: number, walked: Array}} walked: [{railTrack, from, to}], meters from the start of each track
 */
function plainRun(circuits, railTrack, at, forward, limit){
    const tracksAt = tracksAtOf(circuits);
    const walked = [];
    const seen = new Set();
    let length = 0;
    while(railTrack && !seen.has(railTrack) && length < limit){
        seen.add(railTrack);
        const ahead = [...(circuits.get(railTrack) ?? [])]
            .filter(piece => forward ? piece.to > at + 0.01 : piece.from < at - 0.01)
            .sort((a, b) => forward ? a.from - b.from : b.from - a.from);
        for(const piece of ahead){
            if(piece.kind != 'plain') return {length, walked};
            const begin = forward ? Math.max(piece.from, at) : piece.from, end = forward ? piece.to : Math.min(piece.to, at);
            const used = Math.min(end - begin, limit - length);
            walked.push(forward ? {railTrack, from: begin, to: begin + used} : {railTrack, from: end - used, to: end});
            length += end - begin;
            at = forward ? piece.to : piece.from;
            if(length >= limit) return {length, walked};
        }
        const point = pointKey(forward ? railTrack.curves[railTrack.curves.length - 1].end : railTrack.curves[0].start);
        const following = (tracksAt.get(point) ?? []).filter(other => other != railTrack);
        if(following.length != 1 || following[0].isJunction) break;
        railTrack = following[0];
        forward = pointKey(railTrack.curves[0].start) == point;
        at = forward ? 0 : railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
    }
    return {length, walked};
}

/** The repeater signals by their number, the state of the icon */
const repeaterStates = ['I', 'II', 'III'];
/** The forewarnings by their number, the state of the icon: the nearest one to the signal has one stripe */
const forewarningStates = ['1 stripe', '2 stripes', '3 stripes'];

/**
 * The way the trains come to a place on a track, found by walking back from it against the way they go, over plain tracks only: the walk stops at a
 * junction (and where more than one track follows, or none). It gives the places on it at visibilityRange and at repeaterDistance meters from the
 * start. When the plain run is shorter than visibilityRange the point of view is its far end, and when it is shorter than repeaterDistance there is no repeater place.
 * @param {boolean} travelForward Whether the trains go forward along the track
 * @returns {{sight: Object, repeater: (Object|undefined)}} The places as {railTrack, at, forward (the way the trains go there)}
 */
function approach(circuits, railTrack, at, travelForward){
    const tracksAt = tracksAtOf(circuits);
    const lengthOf = track => track.curves.reduce((sum, curve) => sum + curve.length, 0);
    const endsOf = track => [pointKey(track.curves[0].start), pointKey(track.curves[track.curves.length - 1].end)];
    const targets = {sight: Options.visibilityRange, repeater: Options.repeaterDistance};
    const far = Math.max(...Object.values(targets));
    const found = {};
    const seen = new Set();
    let forward = !travelForward, from = at, walked = 0;
    while(railTrack && !seen.has(railTrack) && !railTrack.isJunction){
        seen.add(railTrack);
        const available = forward ? lengthOf(railTrack) - from : from;
        for(const [name, distance] of Object.entries(targets)){
            if(!found[name] && walked + available >= distance - 1e-9){
                const along = distance - walked;
                found[name] = {railTrack, at: forward ? from + along : from - along, forward: !forward};
            }
        }
        if(walked + available >= far - 1e-9) return found;
        walked += available;
        const last = {railTrack, at: forward ? lengthOf(railTrack) : 0, forward: !forward}; // the far end of this track
        const point = endsOf(railTrack)[forward ? 1 : 0];
        const following = (tracksAt.get(point) ?? []).filter(other => other != railTrack);
        if(following.length != 1 || following[0].isJunction){
            found.sight ??= last;
            return found;
        }
        railTrack = following[0];
        forward = endsOf(railTrack)[0] == point;
        from = forward ? 0 : lengthOf(railTrack);
    }
    return found;
}

/**
 * The markers that stand ahead of a signal to announce it (repeater signals and forewarnings), as the trains see them. Number 1 goes repeaterDistance meters
 * before the signal, on the plain track before it (never past a junction: a signal with a junction less than that before it gets none), when the signal can
 * not be seen from the point visibilityRange meters before it: the angle between the normal of the signal (the way it faces) and the line from the signal to
 * that point is more than visibilityAngle. Number 2 goes before number 1 the same way, and 3 before 2, up to repeaterCount (0 to 3).
 * @param {{railTrack, at: number, entering: boolean, onTrack: {x, z}}} signal Where the signal stands, `entering` whether its trains go forward along the track
 * @param {Set} spots Where such markers stand already, filled in
 * @param {Function} properties level (1 to 3) => the properties of the marker (signalType, state)
 * @returns {Array} Markers of type `signal`
 */
function placeAhead(circuits, signal, spots, properties){
    const markers = [];
    let reference = signal;
    for(let level=1; level<=Math.min(Options.repeaterCount, repeaterStates.length); level++){
        const way = approach(circuits, reference.railTrack, reference.at, reference.entering);
        if(!way.sight || !way.repeater) break; // a junction or the end of the track comes before the place
        // The point of view, and the line from the signal to it. The signal faces the trains that come: its normal is against the way they go.
        const referenceSpot = pointAt(reference.railTrack, reference.at); // its direction along the track
        const viewpoint = pointAt(way.sight.railTrack, way.sight.at).position;
        const toViewer = {x: viewpoint.x - reference.onTrack.x, z: viewpoint.z - reference.onTrack.z};
        const distance = Math.hypot(toViewer.x, toViewer.z);
        if(distance < 1e-6) break;
        const normal = reference.entering ? {x: -referenceSpot.direction.x, z: -referenceSpot.direction.z} : referenceSpot.direction;
        const angle = Math.acos(Math.max(-1, Math.min(1, (normal.x * toViewer.x + normal.z * toViewer.z)/distance)))*180/Math.PI;
        if(angle <= Options.visibilityAngle) break;
        const spot = pointAt(way.repeater.railTrack, way.repeater.at);
        const direction = way.repeater.forward ? spot.direction : {x: -spot.direction.x, z: -spot.direction.z};
        const key = `${level}|${pointKey(spot.position)}|${direction.x.toFixed(1)}|${direction.z.toFixed(1)}`;
        if(spots.has(key)) break;
        spots.add(key);
        markers.push({type: 'signal', ...properties(level), position: offsetToRight(spot.position, direction), direction, minZoom: signMinZoom});
        reference = {railTrack: way.repeater.railTrack, at: way.repeater.at, entering: way.repeater.forward, onTrack: spot.position};
    }
    return markers;
}

/** How many tracks looksAtDeadEnd follows at most on one way */
const maxDeadEndTracks = 40;

/**
 * Whether a signal on a track, facing forward (along the track) or backward, looks at a dead end: from the signal on, every way the trains can go
 * (over plain tracks, through switches, a switch entered at its toe leads to both heels, one entered at a heel leads to the toe only) ends at an end
 * that touches nothing. A way that loops, or goes on for more than maxDeadEndTracks tracks, is not a dead end. Tracks without circuits are not known.
 */
function looksAtDeadEnd(circuits, railTrack, forward){
    const tracksAt = tracksAtOf(circuits);
    const walk = (current, goingForward, seen) => {
        if(seen.size >= maxDeadEndTracks || seen.has(current)) return false;
        const point = pointKey(goingForward ? current.curves[current.curves.length - 1].end : current.curves[0].start);
        const here = tracksAt.get(point) ?? [];
        const cameThroughSwitch = current.isJunction && here.filter(other => other.isJunction).length >= 2; // arrived at a toe from a heel
        const following = here.filter(other => other != current && !(cameThroughSwitch && other.isJunction));
        if(!following.length) return !cameThroughSwitch || here.length == 1; // nothing after it: a dead end
        const next = new Set(seen).add(current);
        return following.every(other => walk(other, pointKey(other.curves[0].start) == point, next));
    };
    return walk(railTrack, forward, new Set());
}

/** Meters a signal that stands before a switch or a crossing stands back from the end of the circuit before it, so it is clear of the switch circuit (and of the circuits of the tracks next to it that end at the same place) */
const jointClearance = 1;

/** Moves a place on a track `jointClearance` meters against the way the signal faces (back from the circuit end it was at), staying on the track */
function backOff(railTrack, at, forward){
    const length = railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
    return Math.max(0, Math.min(length, forward ? at - jointClearance : at + jointClearance));
}

/**
 * Remembers on which track and where (meters from its start) a marker stands, for the rules that look at the signals placed before them. It is not stored
 * with the marker (not enumerable): the markers are saved as plain data.
 */
const tagged = (marker, railTrack, at) => Object.defineProperty(marker, 'place', {value: {railTrack, at}, enumerable: false});

/** The position (with height) on a track `at` meters from its start, and the unit direction there, along the track */
function pointAt(railTrack, at){
    let left = Math.max(0, at);
    for(let i=0; i<railTrack.curves.length; i++){
        const curve = railTrack.curves[i];
        if(left > curve.length && i < railTrack.curves.length - 1){
            left -= curve.length;
            continue;
        }
        const t = Bezier.distanceToT(curve.start, curve.h1, curve.h2, curve.end, Math.min(left, curve.length), curve.length);
        const position = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, t);
        const velocity = Bezier.evaluateVelocity(curve.start, curve.h1, curve.h2, curve.end, t);
        const speed = Math.hypot(velocity.x, velocity.z) || 1;
        return {position: {x: position.x, y: position.y, z: position.z}, direction: {x: velocity.x / speed, z: velocity.z / speed}};
    }
}

/** How many switches an entry signal is moved behind at most, from where it started */
const maxJunctionsPassed = 6;

/** Meters along one track within which two entry signals facing the same way are the same signal, and are merged */
const sameSpot = 5;

/** Meters within which two entry signals facing the same way are the same signal on whatever tracks (where two tracks join end to end) */
const sameSpotJoint = 1;

/**
 * Placement of entry signals.
 * 1. Candidates: an entry signal stands opposite to every W5, at the same place along the track, facing the station (against the way the W5 faces).
 *    Another stands at every entry of a post: an end of a plain track that touches a track of the post, at the end of the last plain circuit piece
 *    of the track at that end (before the switch circuit of the post and what grew from it), facing the post. The track is in no category (not a
 *    post, station track, yard, spur, service or abandoned track) and is not a switch or a turntable. A track with both ends on a post gets one at each end.
 * 2. Every candidate is checked. The track before it is measured: from the signal away from the station or post, over the plain circuits of the track
 *    and the plain tracks that join it end to end, up to a circuit that is not plain (a switch, a crossing, what grew from them) or the end of the
 *    track where a switch or a branching starts. If that stretch is at least the minimal block length, the signal stays where it is.
 *    A stretch that ends at a dead end stays too, there is no junction to move behind.
 * 3. Otherwise the signal is traveled back behind the junction: to the start of the first plain circuit after the switch (what the switch circuit and its
 *    growth take is skipped). A switch entered at its toe leads to both of its heels, so a signal goes on each track that follows. A switch entered at the
 *    heel leads to the toe only. Rule 2 is checked again at the new place, past up to maxJunctionsPassed switches.
 * 4. If a station or a post is reached on the way (a track of any category, a spur too), the signal in that direction is dropped, a spur gets no signal.
 * 5. A signal is dropped when another entry signal facing the same way stands within minBlockLength on the stretch before it (measured as in rule 2,
 *    over plain circuits up to a junction or a circuit that is not plain). The signals that stay come first, then the moved ones, and only the
 *    signals that are kept count.
 * 6. Entry signals facing the same way are merged into one when they are within sameSpot meters on the same track, or within sameSpotJoint meters on
 *    any tracks. Parallel tracks (the through and diverging tracks of a switch) are never merged. The signals that stay come first, so a moved signal that lands on one
 *    is merged into it.
 * 7. Every signal stands sideOffset meters to the right of the track as it faces (the way the trains enter), with no speed bars (state 'no bars').
 * 8. Repeater signals: see addRepeaters. Repeater 1 stands repeaterDistance meters before every entry signal, on the plain track before it (never past a
 *    junction: a signal with a junction less than repeaterDistance before it gets none) when the signal can not be seen from the point visibilityRange meters before it: the angle between the normal of the signal
 *    (the way it faces) and the line from the signal to that point is more than visibilityAngle. Repeater 2 is placed the same way relative to repeater 1, repeater 3 to repeater 2, up to repeaterCount (0 to 3).
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate (track -> pieces, kind 'plain', 'crossing' or 'branch')
 * @param {Array} railTracks Every track
 * @param {Array} [placedOut] Filled with what the entry signals stand for, {railTrack, at, direction, onTrack, entering}: the markers are plain data
 * @returns {Array} Markers of type `signal`
 */
export function placeEntrySignals(stationMap, circuits, railTracks, placedOut = []){
    const trackLength = railTrack => railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
    const trackEnds = railTrack => [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length - 1].end)];
    const posts = new Set(stationMap?.postTracks ?? []);
    const claimed = new Set([
        ...posts, ...(stationMap?.abandonedTracks ?? []), ...(stationMap?.serviceTracks ?? []), ...(stationMap?.extraYardTracks ?? []),
        ...(stationMap?.stationTracks ?? []), ...(stationMap?.spurTracks ?? []), ...(stationMap?.yards ?? []).flatMap(yard => yard.tracks),
    ]);
    const tracksAt = new Map(); // point -> the tracks with an end there
    const junctionEnds = new Map(); // point -> how many junction tracks have an end there (2 or more: the toe of a switch)
    for(const railTrack of railTracks){
        if(!railTrack.curves.length || railTrack.isTurntable) continue;
        for(const point of new Set(trackEnds(railTrack))){
            (tracksAt.get(point) ?? tracksAt.set(point, []).get(point)).push(railTrack);
            if(railTrack.isJunction) junctionEnds.set(point, (junctionEnds.get(point) ?? 0) + 1);
        }
    }
    const piecesOf = new Map(); // track -> its pieces from the start to the end
    const pieces = railTrack => piecesOf.get(railTrack) ?? piecesOf.set(railTrack, [...(circuits.get(railTrack) ?? [])].sort((a, b) => a.from - b.from)).get(railTrack);
    const ordered = (railTrack, forward) => forward ? pieces(railTrack) : [...pieces(railTrack)].reverse();
    const otherEnd = (railTrack, point) => trackEnds(railTrack).find(end => end != point) ?? point;

    // 1. Candidates, as the track, the place along it (meters from its start) and the way the trains enter (`entering`: forward along the track)
    const candidates = [];
    for(const sign of stationMap?.shuntingLimitSigns ?? []){
        if(!circuits.has(sign.railTrack)) continue;
        candidates.push({railTrack: sign.railTrack, at: sign.fromStart ? sign.distance : trackLength(sign.railTrack) - sign.distance, entering: !sign.fromStart});
    }
    if(posts.size){
        const postEnds = new Set();
        for(const railTrack of posts) if(railTrack.curves.length) trackEnds(railTrack).forEach(point => postEnds.add(point));
        for(const railTrack of railTracks){
            if(!railTrack.curves.length || railTrack.isJunction || railTrack.isTurntable || claimed.has(railTrack) || !circuits.has(railTrack)) continue;
            const ends = trackEnds(railTrack);
            for(const atEnd of [false, true]){
                if(!postEnds.has(ends[atEnd ? 1 : 0])) continue;
                const piece = ordered(railTrack, !atEnd).find(item => item.kind == 'plain');
                if(piece) candidates.push({railTrack, at: atEnd ? piece.to : piece.from, entering: atEnd});
            }
        }
    }

    /** Entries ({railTrack, forward}) of the unclaimed plain tracks that follow a track end, away from the station, over switches */
    const beyond = (point, from, depth) => {
        if(depth > maxJunctionsPassed) return [];
        const entries = [];
        for(const next of tracksAt.get(point) ?? []){
            if(next == from || claimed.has(next)) continue; // a station, a post or a spur is reached: nothing in that direction
            if(next.isJunction){
                if(from.isJunction && (junctionEnds.get(point) ?? 0) >= 2) continue; // arrived at the toe from a heel, going back out to the other heel is a reversal
                entries.push(...beyond(otherEnd(next, point), next, depth + 1));
            }else{
                entries.push({railTrack: next, forward: trackEnds(next)[0] == point});
            }
        }
        return entries;
    };

    /** Where a signal goes when entering a track (or, with `at`, from that place on): the start of its first plain piece, or on the tracks after it when it has none */
    const resolve = (entry, depth) => {
        const first = ordered(entry.railTrack, entry.forward).find(piece => piece.kind == 'plain' && (entry.at === undefined || (entry.forward ? piece.to > entry.at : piece.from < entry.at)));
        if(first){
            const start = entry.forward ? first.from : first.to;
            return [{railTrack: entry.railTrack, at: entry.at === undefined ? start : entry.forward ? Math.max(start, entry.at) : Math.min(start, entry.at), forward: entry.forward}];
        }
        const point = trackEnds(entry.railTrack)[entry.forward ? 1 : 0];
        return beyond(point, entry.railTrack, depth).flatMap(next => resolve(next, depth + 1));
    };

    /** The stretch of plain circuits from `at` away from the station, up to minBlockLength:
     * {length, blocked, reached, railTrack, at, forward, walked}. blocked: a junction or a circuit that is not plain follows, at the given track and place.
     * reached: a station, a post or a spur follows. walked: the stretch as ranges [{railTrack, from, to}] (meters from the start of each track). */
    const stretch = (railTrack, at, forward) => {
        let length = 0;
        const walked = [];
        const seen = new Set();
        while(railTrack && !seen.has(railTrack)){
            seen.add(railTrack);
            for(const piece of ordered(railTrack, forward)){
                if(forward ? piece.to <= at : piece.from >= at) continue;
                if(piece.kind != 'plain') return {length, blocked: true, railTrack, at: forward ? Math.max(piece.from, at) : Math.min(piece.to, at), forward, walked};
                const begin = forward ? Math.max(piece.from, at) : piece.from, end = forward ? piece.to : Math.min(piece.to, at);
                const used = Math.min(end - begin, Options.minBlockLength - length);
                walked.push(forward ? {railTrack, from: begin, to: begin + used} : {railTrack, from: end - used, to: end});
                length += end - begin;
                if(length >= Options.minBlockLength) return {length, blocked: false, walked};
            }
            const point = trackEnds(railTrack)[forward ? 1 : 0];
            const following = (tracksAt.get(point) ?? []).filter(next => next != railTrack);
            if(!following.length) return {length, blocked: false, walked}; // dead end
            if(following.some(next => claimed.has(next))) return {length, reached: true, walked};
            if(following.length > 1 || following[0].isJunction) return {length, blocked: true, railTrack, at: forward ? trackLength(railTrack) : 0, forward, walked};
            railTrack = following[0];
            forward = trackEnds(railTrack)[0] == point;
            at = forward ? 0 : trackLength(railTrack);
        }
        return {length, blocked: false, walked};
    };

    // 2.-4. The signals that stay come first, then the ones traveled back
    const places = [];
    const moving = [];
    for(const {railTrack, at, entering} of candidates){
        const check = stretch(railTrack, at, !entering);
        if(check.reached) continue;
        (check.blocked ? moving : places).push(check.blocked ? {check, railTrack, at, entering} : {railTrack, at, entering});
    }
    const travel = (check, depth) => {
        const moved = depth < maxJunctionsPassed ? resolve({railTrack: check.railTrack, forward: check.forward, at: check.at}, depth) : [];
        for(const next of moved){
            const again = stretch(next.railTrack, next.at, next.forward);
            if(again.reached) continue;
            if(again.blocked && depth + 1 < maxJunctionsPassed) travel({...again}, depth + 1);
            else places.push({railTrack: next.railTrack, at: next.at, entering: !next.forward});
        }
    };
    for(const item of moving) travel(item.check, 0);

    // 5.-7. Markers, dropped and merged
    const markers = [];
    const placed = []; // what the markers stand for (the markers are stored as plain data, without tracks)
    for(const {railTrack, at, entering} of places){
        const spot = pointAt(railTrack, at);
        const direction = entering ? spot.direction : {x: -spot.direction.x, z: -spot.direction.z}; // the way the trains enter
        if(placed.some(other => other.direction.x * direction.x + other.direction.z * direction.z > 0
            && (other.railTrack == railTrack ? Math.abs(other.at - at) < sameSpot : Math.hypot(other.onTrack.x - spot.position.x, other.onTrack.z - spot.position.z) < sameSpotJoint))) continue;
        // Another entry signal facing the same way within minBlockLength on the stretch before this one: this one is dropped
        const behind = stretch(railTrack, at, !entering).walked;
        if(placed.some(other => other.direction.x * direction.x + other.direction.z * direction.z > 0
            && behind.some(range => range.railTrack == other.railTrack && other.at >= range.from - 0.01 && other.at <= range.to + 0.01))) continue;
        placed.push({railTrack, at, direction, onTrack: spot.position, entering});
        markers.push(tagged({type: 'signal', signalType: 'entry', state: 'no bars', position: offsetToRight(spot.position, direction), direction, minZoom: signMinZoom}, railTrack, at));
    }
    // 8. Repeater signals
    const repeaterSpots = new Set();
    for(const reference of placed) markers.push(...placeAhead(circuits, reference, repeaterSpots, level => ({signalType: 'repeater', state: repeaterStates[level - 1]})));
    placedOut.push(...placed);
    return markers;
}

/**
 * Placement of exit signals on spurs.
 * 1. A spur has an open end where one of its plain tracks ends at a track that is not a spur (a switch of the mainline or of a station). A dead
 *    end touches nothing and gets no signal. A switch of a spur and a turntable get none.
 * 2. The exit signal stands at the end of the last plain circuit piece of the track at that end (before the switch circuit and what grew from it),
 *    facing out of the spur, the way the trains leave it. A track with no plain piece gets none.
 * 3. A signal inside a shunting limit, or one that looks at a dead end, is dropped.
 * 4. Every signal stands sideOffset meters to the right of the track as it faces, with no speed bars (state 'no bars').
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @returns {Array} Markers of type `signal`
 */
export function placeSpurExitSignals(stationMap, circuits){
    const spurs = new Set(stationMap?.spurTracks ?? []);
    const tracksAt = new Map(); // point -> the tracks with an end there
    for(const railTrack of circuits.keys()){
        if(!railTrack.curves.length) continue;
        for(const point of new Set([pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length - 1].end)])){
            (tracksAt.get(point) ?? tracksAt.set(point, []).get(point)).push(railTrack);
        }
    }
    const markers = [];
    for(const railTrack of spurs){
        if(railTrack.isJunction || railTrack.isTurntable || !circuits.has(railTrack) || !railTrack.curves.length) continue;
        const ends = [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length - 1].end)];
        if(ends[0] == ends[1]) continue;
        const plain = circuits.get(railTrack).filter(piece => piece.kind == 'plain').sort((a, b) => a.from - b.from);
        if(!plain.length) continue;
        for(const atEnd of [false, true]){
            if(!(tracksAt.get(ends[atEnd ? 1 : 0]) ?? []).some(other => other != railTrack && !spurs.has(other))) continue;
            const piece = atEnd ? plain[plain.length - 1] : plain[0];
            if(insideShuntingLimit(stationMap, railTrack, atEnd ? piece.to : piece.from) || looksAtDeadEnd(circuits, railTrack, atEnd)) continue;
            const at = backOff(railTrack, atEnd ? piece.to : piece.from, atEnd);
            const spot = pointAt(railTrack, at);
            const direction = atEnd ? spot.direction : {x: -spot.direction.x, z: -spot.direction.z};
            markers.push(tagged({type: 'signal', signalType: 'exit', state: 'no bars', position: offsetToRight(spot.position, direction), direction, minZoom: signMinZoom}, railTrack, at));
        }
    }
    return markers;
}

/**
 * Placement of exit signals inside posts.
 * 1. Candidates on the plain tracks of a post: one before every switch (an end of the track that touches a switch, at the end of the last plain circuit
 *    piece at that end, before the switch circuit and what grew from it, facing the switch), and one before every shunting limit (at the end of the
 *    limit, where its W5 stands, facing the station, so before the trains enter the limit). A track between two switches has a candidate at each end.
 * 2. A candidate is dropped when it is inside a shunting limit (the ones before a limit stand at its edge on purpose), or looks at a dead end.
 * 3. One train length (the shunting limit length) must fit: the plain run behind the signal (over plain circuits and the plain tracks that join end to end, up to
 *    a junction or a circuit that is not plain) is at least that long.
 * 4. There is no other exit signal inside that length: a candidate is dropped when an exit signal of the post facing the same way stands within the plain
 *    run behind it. The ones before the switches are decided first, then the ones before the shunting limits, and only kept signals count.
 * 5. Every signal stands sideOffset meters to the right of the track as it faces, with no speed bars (state 'no bars').
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @returns {Array} Markers of type `signal`
 */
export function placePostExitSignals(stationMap, circuits){
    const trackLength = railTrack => railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
    const endsOf = railTrack => [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length - 1].end)];
    const junctionAt = new Set(); // points where a switch has an end
    for(const railTrack of circuits.keys()){
        if(railTrack.isJunction && railTrack.curves.length) endsOf(railTrack).forEach(point => junctionAt.add(point));
    }
    const posts = new Set(stationMap?.postTracks ?? []);
    const usable = railTrack => posts.has(railTrack) && !railTrack.isJunction && !railTrack.isTurntable && railTrack.curves.length && circuits.has(railTrack);
    // 1. Candidates: {railTrack, at, forward (the way it faces), atLimit}
    const candidates = [];
    for(const railTrack of posts){
        if(!usable(railTrack)) continue;
        const plain = circuits.get(railTrack).filter(piece => piece.kind == 'plain').sort((a, b) => a.from - b.from);
        const ends = endsOf(railTrack);
        if(!plain.length || ends[0] == ends[1]) continue;
        for(const atEnd of [false, true]){
            if(!junctionAt.has(ends[atEnd ? 1 : 0])) continue;
            candidates.push({railTrack, at: backOff(railTrack, atEnd ? plain[plain.length - 1].to : plain[0].from, atEnd), forward: atEnd, atLimit: false});
        }
    }
    for(const sign of stationMap?.shuntingLimitSigns ?? []){
        if(!usable(sign.railTrack)) continue;
        candidates.push({railTrack: sign.railTrack, at: sign.fromStart ? sign.distance : trackLength(sign.railTrack) - sign.distance, forward: !sign.fromStart, atLimit: true});
    }
    const kept = [];
    const markers = [];
    for(const candidate of [...candidates.filter(item => !item.atLimit), ...candidates.filter(item => item.atLimit)]){
        const {railTrack, at, forward, atLimit} = candidate;
        // 2. A signal before a limit stands at its edge, which counts as inside the limit
        if((!atLimit && insideShuntingLimit(stationMap, railTrack, at)) || looksAtDeadEnd(circuits, railTrack, forward)) continue;
        const spot = pointAt(railTrack, at);
        const direction = forward ? spot.direction : {x: -spot.direction.x, z: -spot.direction.z};
        // 3. and 4. The run behind the signal
        const run = plainRun(circuits, railTrack, at, !forward, Options.shuntingLimitDistance);
        if(run.length < Options.shuntingLimitDistance) continue;
        if(kept.some(other => other.direction.x * direction.x + other.direction.z * direction.z > 0
            && run.walked.some(range => range.railTrack == other.railTrack && other.at >= range.from - 0.01 && other.at <= range.to + 0.01))) continue;
        kept.push({railTrack, at, direction});
        markers.push(tagged({type: 'signal', signalType: 'exit', state: 'no bars', position: offsetToRight(spot.position, direction), direction, minZoom: signMinZoom}, railTrack, at));
    }
    return markers;
}

/** Usages of yard tracks that get exit signals: inbound, outbound and passenger loading (passenger transfer) */
const yardExitUsagesAlways = ['I', 'O', 'LP'];

/** Usages of the storage tracks: storage and passenger car storage. They get exit signals when the setting says so, otherwise big shunting signals. */
const storageUsages = ['S', 'SP'];

/** The usages of yard tracks that get exit signals now (the storage ones depend on the setting) */
const yardExitUsages = () => Options.exitSignalsOnStorage ? [...yardExitUsagesAlways, ...storageUsages] : yardExitUsagesAlways;

/** The designation of the unnamed yard tracks, the ones that only pass through a yard */
const passthroughDesignation = '--';

/** Meters a passthrough track has to be longer than to get exit signals */
const minPassthroughLength = 100;

/**
 * Whether a track gets exit signals: the yard and extra yard tracks with an exit usage (see yardExitUsages), and the passthrough tracks longer than
 * minPassthroughLength meters
 * @returns {function(Object): boolean}
 */
function exitTrackTest(stationMap){
    const yardTracks = new Set([...(stationMap?.yards ?? []).flatMap(yard => yard.tracks), ...(stationMap?.extraYardTracks ?? [])]);
    return railTrack => railTrack.yardDesignation == passthroughDesignation && yardTracks.has(railTrack)
        ? lengthOfTrack(railTrack) > minPassthroughLength : yardTracks.has(railTrack) && yardExitUsages().includes(railTrack.yardUsage);
}

const lengthOfTrack = railTrack => railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
const endPointsOf = railTrack => [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length - 1].end)];

/** The pieces of a track that are ahead of a place in a direction, the nearest first */
const piecesAhead = (circuits, railTrack, at, forward) => [...(circuits.get(railTrack) ?? [])]
    .filter(piece => forward ? piece.to > at + 0.01 : piece.from < at - 0.01)
    .sort((a, b) => forward ? a.from - b.from : b.from - a.from);

/** The stretches of plain circuit pieces on a track, pieces next to each other count together */
function plainStretches(circuits, railTrack){
    const stretches = [];
    for(const piece of [...(circuits.get(railTrack) ?? [])].sort((a, b) => a.from - b.from)){
        if(piece.kind != 'plain') continue;
        const last = stretches[stretches.length - 1];
        if(last && Math.abs(last.to - piece.from) < 0.01) last.to = piece.to;
        else stretches.push({from: piece.from, to: piece.to});
    }
    return stretches;
}

/**
 * Follows a track from `at` in a direction, over plain circuits and the plain tracks that join end to end, up to the first circuit that is not plain or
 * the first switch.
 * @returns {{railTrack, at: number, forward: boolean}|null} The place there, or null at a dead end (a turntable counts as one) or a loop
 */
function followToJunction(circuits, start, startAt, startForward){
    const tracksAt = tracksAtOf(circuits);
    let railTrack = start, at = startAt, forward = startForward;
    const seen = new Set();
    while(railTrack && !seen.has(railTrack)){
        seen.add(railTrack);
        for(const piece of piecesAhead(circuits, railTrack, at, forward)){
            if(piece.kind != 'plain') return {railTrack, at, forward};
            at = forward ? piece.to : piece.from;
        }
        const point = endPointsOf(railTrack)[forward ? 1 : 0];
        const following = (tracksAt.get(point) ?? []).filter(other => other != railTrack);
        if(!following.length) return null; // dead end
        if(following.length > 1 || following[0].isJunction) return {railTrack, at: forward ? lengthOfTrack(railTrack) : 0, forward};
        railTrack = following[0];
        forward = endPointsOf(railTrack)[0] == point;
        at = forward ? 0 : lengthOfTrack(railTrack);
    }
    return null;
}

/** The marker of a signal on a track, `at` meters from its start, facing forward (along the track) or backward */
function signalAt(railTrack, at, forward, properties){
    const spot = pointAt(railTrack, at);
    const direction = forward ? spot.direction : {x: -spot.direction.x, z: -spot.direction.z};
    return tagged({type: 'signal', ...properties, position: offsetToRight(spot.position, direction), direction, minZoom: signMinZoom}, railTrack, at);
}

/** Whether one of the markers that know their place stands on the same track within sameSpot meters and faces the same way */
const hasSignalAt = (markers, marker) => markers.some(other => other.place && other.place.railTrack == marker.place.railTrack
    && Math.abs(other.place.at - marker.place.at) < sameSpot && other.direction.x * marker.direction.x + other.direction.z * marker.direction.z > 0);

/**
 * Places a signal on yard tracks, the way the exit signals of yard tracks are: the seed of a track is its longest stretch of plain circuit pieces, the track is
 * followed both ways over plain circuits (and plain tracks that join it end to end) up to the first junction or crossing, and the signal stands before it, at
 * the end of the last plain circuit, facing away from the seed. A signal inside a shunting limit is dropped. Where the way ends at a dead end (no junction or crossing
 * before the end of the track) nothing is placed, the S1 or Z1 of placeDeadEndSigns stands there. Where the signal looks at a dead end further on, `deadEndSignal`
 * is placed instead.
 * @param {Function} accepts (railTrack, isYardTrack) => whether the track gets the signal
 * @param {Function} signal (railTrack, place) => properties of the marker (signalType, state), place being {railTrack, at, forward}
 * @param {Function} deadEndSignal railTrack => properties of the marker that stands where the signal looks at a dead end, or null for none
 */
function placeOnYardTracks(stationMap, circuits, railTracks, accepts, signal, deadEndSignal){
    const yardTracks = new Set([...(stationMap?.yards ?? []).flatMap(yard => yard.tracks), ...(stationMap?.extraYardTracks ?? [])]);
    const markers = [];
    const done = new Set();
    for(const railTrack of railTracks){
        if(!railTrack.isYard || !railTrack.curves.length) continue;
        if(!accepts(railTrack, yardTracks.has(railTrack))) continue;
        const runs = plainStretches(circuits, railTrack);
        if(!runs.length) continue;
        const seed = runs.reduce((best, run) => run.to - run.from > best.to - best.from ? run : best);
        for(const forward of [false, true]){
            const place = followToJunction(circuits, railTrack, forward ? seed.to : seed.from, forward);
            if(!place || insideShuntingLimit(stationMap, place.railTrack, place.at)) continue;
            const deadEnd = looksAtDeadEnd(circuits, place.railTrack, place.forward);
            const properties = deadEnd ? deadEndSignal(railTrack) : signal(railTrack, place);
            if(!properties) continue;
            const at = backOff(place.railTrack, place.at, place.forward);
            const spot = pointAt(place.railTrack, at);
            const direction = place.forward ? spot.direction : {x: -spot.direction.x, z: -spot.direction.z};
            const key = `${pointKey(spot.position)}|${direction.x.toFixed(1)}|${direction.z.toFixed(1)}`;
            if(done.has(key)) continue;
            done.add(key);
            markers.push(tagged({type: 'signal', ...properties, position: offsetToRight(spot.position, direction), direction, minZoom: signMinZoom}, place.railTrack, at));
        }
    }
    return markers;
}

/**
 * Placement of exit signals on yard tracks.
 * 1. The tracks are the yard tracks and the extra yard (A) tracks with the usage inbound (I), outbound (O) or passenger loading (LP) (and storage (S) and
 *    passenger car storage (SP) when the setting "Place exit signals on storage tracks" is on), and every
 *    passthrough yard track (unnamed, designation "--") longer than minPassthroughLength meters, also the ones of the extra yards.
 * 2. The seed of a track is its longest stretch of plain circuit pieces (pieces next to each other count together, what crossings and the growth
 *    of switches take splits a track into stretches).
 * 3. From the seed the track is followed in both directions over plain circuits up to the first junction or crossing (a circuit that is not plain),
 *    over the plain tracks that join it end to end too.
 * 4. The exit signal stands before that junction or crossing, at the end of the last plain circuit, facing away from the seed, the way the trains leave.
 *    Only that one is placed in each direction. A signal inside a shunting limit is dropped.
 *    Where every way ahead of the signal ends at a dead end, a terminus signal stands instead of the exit signal. Where the track itself ends at a
 *    dead end nothing is placed here, an S1 stands there (see placeDeadEndSigns).
 * 5. Every signal stands sideOffset meters to the right of the track as it faces, with no speed bars (state 'no bars').
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @param {Array} railTracks Every track
 * @returns {Array} Markers of type `signal`
 */
export function placeYardExitSignals(stationMap, circuits, railTracks){
    const getsExit = exitTrackTest(stationMap);
    return placeOnYardTracks(stationMap, circuits, railTracks, getsExit,
        () => ({signalType: 'exit', state: 'no bars'}),
        () => ({signalType: 'terminus'}));
}

/** A named yard track: it has a yard name and a siding number, like A-01-S (the unnamed ones, like "--", only join the named ones) */
const isNamedYardTrack = railTrack => !!railTrack.yardName && !!railTrack.yardSidingNumber;

/**
 * Placement of big shunting signals on named yard tracks and on service tracks.
 * 1. Named yard tracks and named extra yard (A) tracks that get no exit signals (see exitTrackTest) get big shunting signals, placed the way the exit
 *    signals of yard tracks are: the seed is the longest stretch of plain circuits, the track is followed both ways up to the first junction or crossing,
 *    and the signal stands before it, at the end of the last plain circuit, facing away from the seed. A signal inside a shunting limit is dropped, and so
 *    is one where an exit signal facing the same way stands already. Where the track itself ends at a dead end nothing is placed here, the Z1 stands there.
 *    Where every way ahead of the signal ends at a dead end, a small shunting signal stands instead.
 * 2. Service tracks (turntables and their connections, parking, usage D, M and T yard tracks, and what grows from them): see placeServiceSignals.
 * 3. Every signal stands sideOffset meters to the right of the track as it faces.
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @param {Array} railTracks Every track
 * @param {Array} [placed] The markers placed so far
 * @returns {Array} Markers of type `signal`
 */
export function placeBigShuntingSignals(stationMap, circuits, railTracks, placed = []){
    const getsExit = exitTrackTest(stationMap);
    const exits = placed.filter(marker => marker.place && ['exit', 'terminus'].includes(marker.signalType));
    const hasExit = marker => exits.some(other => other.place.railTrack == marker.place.railTrack && Math.abs(other.place.at - marker.place.at) < sameSpot
        && other.direction.x * marker.direction.x + other.direction.z * marker.direction.z > 0);
    const shunting = () => ({signalType: 'bigShunting'});
    const markers = placeOnYardTracks(stationMap, circuits, railTracks,
        (railTrack, isYardTrack) => isYardTrack && isNamedYardTrack(railTrack) && !getsExit(railTrack),
        shunting, () => ({signalType: 'smallShunting'})).filter(marker => !hasExit(marker));
    return [...markers, ...placeServiceSignals(stationMap, circuits, [...placed, ...markers])];
}

/**
 * The first places behind what stops the run behind a signal: going on from `at` in the direction `backward`, over switches and crossings and what grew
 * from them, the near end of the first plain circuit. A switch entered at its toe leads to both heels, one entered at a heel leads to the toe only.
 * @returns {Array<{railTrack, at: number, forward: boolean}>} forward: the way a signal there faces
 */
function placesBehind(circuits, railTrack, at, backward, depth = 0){
    const piece = piecesAhead(circuits, railTrack, at, backward).find(item => item.kind == 'plain');
    if(piece) return [{railTrack, at: backward ? piece.from : piece.to, forward: !backward}];
    if(depth > maxJunctionsPassed) return [];
    const tracksAt = tracksAtOf(circuits);
    const point = endPointsOf(railTrack)[backward ? 1 : 0];
    const here = tracksAt.get(point) ?? [];
    const atToe = here.filter(other => other.isJunction).length >= 2;
    return here.filter(other => other != railTrack && !(railTrack.isJunction && atToe && other.isJunction)).flatMap(next => {
        const forward = endPointsOf(next)[0] == point;
        return placesBehind(circuits, next, forward ? 0 : lengthOfTrack(next), forward, depth + 1);
    });
}

/**
 * The run behind a signal, against the way it faces, over plain circuits and plain tracks that join end to end.
 * @returns {{blocked: ({railTrack, at: number, backward: boolean}|undefined)}} blocked: where a switch or a crossing stops the run before `length` meters.
 * Not set when the run is long enough, or ends at a dead end.
 */
function runBehind(circuits, railTrack, at, forward, length){
    const tracksAt = tracksAtOf(circuits);
    const seen = new Set();
    let backward = !forward, run = 0;
    while(!seen.has(railTrack)){
        seen.add(railTrack);
        for(const piece of piecesAhead(circuits, railTrack, at, backward)){
            if(piece.kind != 'plain') return {blocked: {railTrack, at, backward}};
            const end = backward ? piece.to : piece.from;
            run += Math.abs(end - at);
            at = end;
            if(run >= length) return {};
        }
        const point = endPointsOf(railTrack)[backward ? 1 : 0];
        const following = (tracksAt.get(point) ?? []).filter(other => other != railTrack);
        if(!following.length) return {}; // dead end
        if(following.length > 1 || following[0].isJunction) return {blocked: {railTrack, at: backward ? lengthOfTrack(railTrack) : 0, backward}};
        railTrack = following[0];
        backward = endPointsOf(railTrack)[0] == point;
        at = backward ? 0 : lengthOfTrack(railTrack);
    }
    return {};
}

/**
 * Placement of big shunting signals on service tracks.
 * 1. A big shunting signal is placed at each end of every plain service track, the way the yard signals are: the track is followed both ways from its
 *    longest stretch of plain circuits up to the first switch or crossing, and the signal stands there, facing away from the stretch.
 * 2. Where the way reaches a turntable with no switch or crossing before it, the signal is dropped.
 * 3. Where it reaches a dead end the same way, nothing is placed, the Z1 stands there.
 * 4. Where a locomotive does not fit behind the signal (the plain run behind it is shorter than shuntingBlockLength, up to a switch or a crossing), the
 *    signal is moved back behind that switch or crossing, to the near end of the next plain circuit. That repeats, past at most maxJunctionsPassed of them.
 *    A run that ends at a dead end keeps the signal.
 * 5. A signal inside a shunting limit is dropped, and so is one where a signal facing the same way stands already.
 * @returns {Array} Markers of type `signal`
 */
function placeServiceSignals(stationMap, circuits, placed){
    const markers = [];
    const consider = (railTrack, circuitEnd, forward, passed) => {
        const at = backOff(railTrack, circuitEnd, forward);
        const {blocked} = runBehind(circuits, railTrack, at, forward, Options.shuntingBlockLength);
        if(blocked){
            if(passed >= maxJunctionsPassed) return;
            for(const next of placesBehind(circuits, blocked.railTrack, blocked.at, blocked.backward)) consider(next.railTrack, next.at, next.forward, passed + 1);
            return;
        }
        if(insideShuntingLimit(stationMap, railTrack, at)) return;
        const marker = signalAt(railTrack, at, forward, {signalType: 'bigShunting'});
        if(!hasSignalAt(placed, marker) && !hasSignalAt(markers, marker)) markers.push(marker);
    };
    for(const railTrack of stationMap?.serviceTracks ?? []){
        if(railTrack.isJunction || railTrack.isTurntable || !railTrack.curves.length) continue;
        const stretches = plainStretches(circuits, railTrack);
        if(!stretches.length) continue;
        const longest = stretches.reduce((best, stretch) => stretch.to - stretch.from > best.to - best.from ? stretch : best);
        for(const forward of [false, true]){
            const place = followToJunction(circuits, railTrack, forward ? longest.to : longest.from, forward);
            if(place) consider(place.railTrack, place.at, place.forward, 0);
        }
    }
    return markers;
}

/**
 * Placement of exit signals on station tracks.
 * 1. On the station tracks, every plain segment (between switches, crossings and dead ends) longer than the train length (shuntingLimitDistance) gets an
 *    exit signal at its end before a switch or a crossing, facing out of the segment. An end at a dead end gets none.
 * 2. A signal inside a shunting limit is dropped, and so is one where a signal facing the same way stands already.
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @param {Array} placed The markers placed so far
 * @returns {Array} Markers of type `signal`
 */
export function placeStationExitSignals(stationMap, circuits, placed){
    const markers = [];
    for(const railTrack of stationMap?.stationTracks ?? []){
        if(railTrack.isJunction || railTrack.isTurntable || !railTrack.curves.length) continue;
        for(const stretch of plainStretches(circuits, railTrack)){
            for(const forward of [false, true]){
                const place = followToJunction(circuits, railTrack, forward ? stretch.to : stretch.from, forward);
                if(!place) continue;
                const at = backOff(place.railTrack, place.at, place.forward);
                if(insideShuntingLimit(stationMap, place.railTrack, at)) continue;
                if(plainRun(circuits, place.railTrack, place.at, !place.forward, Options.shuntingLimitDistance).length < Options.shuntingLimitDistance) continue;
                const marker = signalAt(place.railTrack, at, place.forward, {signalType: 'exit', state: 'no bars'});
                if(!hasSignalAt(placed, marker) && !hasSignalAt(markers, marker)) markers.push(marker);
            }
        }
    }
    return markers;
}

/**
 * Placement of Z1 signs at dead ends.
 * 1. A Z1 stands at every dead end: the end of a plain track that touches no other track (see StationMap, `deadEndTracks`: the track has another end that
 *    does touch). Turntables, the tracks that connect to a turntable (an end on its circle)
 *    and switches get none.
 * 2. It stands at the end of the track, facing the way the trains arrive, sideOffset meters to the right of the track as it faces.
 * 3. A dead end gets an S1 signal instead of the Z1 when the dead end track, or one of the plain tracks before it up to the first switch, gets exit
 *    signals (see exitTrackTest).
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Array} railTracks Every track
 * @returns {Array} Markers of type `signal`
 */
export function placeDeadEndSigns(stationMap, railTracks){
    const ends = railTrack => [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length - 1].end)];
    const touching = new Map(); // point -> the tracks with an end there
    for(const railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        for(const point of ends(railTrack)) (touching.get(point) ?? touching.set(point, []).get(point)).push(railTrack);
    }
    const getsExit = exitTrackTest(stationMap);
    /** Whether a track that gets exit signals is on the plain run from the free end of a dead end track up to the first switch */
    const isYardDeadEnd = (railTrack, freeEnd) => {
        let point = freeEnd;
        const seen = new Set();
        while(railTrack && !railTrack.isJunction && !seen.has(railTrack)){
            if(getsExit(railTrack)) return true;
            seen.add(railTrack);
            point = ends(railTrack).find(end => end != point) ?? point;
            const following = touching.get(point).filter(other => other != railTrack);
            railTrack = following.length == 1 ? following[0] : null;
        }
        return false;
    };
    const turntableTracks = new Set(detectTurntableConnections(railTracks));
    const markers = [];
    for(const railTrack of deadEndTracks(railTracks)){
        if(turntableTracks.has(railTrack)) continue;
        const atEnd = touching.get(ends(railTrack)[1]).length == 1; // the free end
        const spot = pointAt(railTrack, atEnd ? railTrack.curves.reduce((sum, curve) => sum + curve.length, 0) : 0);
        const direction = atEnd ? spot.direction : {x: -spot.direction.x, z: -spot.direction.z};
        const signalType = isYardDeadEnd(railTrack, ends(railTrack)[atEnd ? 1 : 0]) ? 's1' : 'z1';
        const marker = {type: 'signal', signalType, position: offsetToRight(spot.position, direction), direction, minZoom: signMinZoom};
        markers.push(tagged(marker, railTrack, atEnd ? lengthOfTrack(railTrack) : 0));
    }
    return markers;
}

/**
 * Placement of D1 signs at the entries of abandoned tracks.
 * 1. A D1 stands at every end of an abandoned track that touches a track that is not abandoned (a turntable does not count).
 * 2. It stands in the middle of the track, with no offset to the right, at the end of the track, facing the way the trains would enter the abandoned track.
 *    Tracks of an abandoned switch that share the end give one sign.
 * @param {Object} stationMap The result of StationMap.evaluate
 * @returns {Array} Markers of type `signal`
 */
export function placeAbandonedEntrySigns(stationMap, railTracks){
    const abandoned = new Set(stationMap?.abandonedTracks ?? []);
    const ends = railTrack => [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length - 1].end)];
    const tracksAt = new Map();
    for(const railTrack of railTracks){
        if(!railTrack.curves.length || railTrack.isTurntable) continue;
        for(const point of new Set(ends(railTrack))) (tracksAt.get(point) ?? tracksAt.set(point, []).get(point)).push(railTrack);
    }
    const markers = [];
    const done = new Set();
    for(const railTrack of abandoned){
        if(!railTrack.curves.length || railTrack.isTurntable) continue;
        const length = railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
        const trackEnds = ends(railTrack);
        for(const atEnd of [false, true]){
            if(!(tracksAt.get(trackEnds[atEnd ? 1 : 0]) ?? []).some(other => other != railTrack && !abandoned.has(other))) continue;
            const spot = pointAt(railTrack, atEnd ? length : 0);
            const direction = atEnd ? {x: -spot.direction.x, z: -spot.direction.z} : spot.direction; // into the abandoned track
            const key = `${trackEnds[atEnd ? 1 : 0]}|${direction.x.toFixed(1)}|${direction.z.toFixed(1)}`;
            if(done.has(key)) continue;
            done.add(key);
            markers.push({type: 'signal', signalType: 'd1', position: spot.position, direction, minZoom: signMinZoom});
        }
    }
    return markers;
}

/**
 * Placement of distant signals and automatic block (ABS) signals on the roads between entry signals.
 * 1. Candidates: plain tracks that are in no category (not a station, post, yard, spur, service or abandoned track), with an entry signal facing each way on
 *    them: one facing forward and one facing backward, the backward one before the forward one. The road is the stretch between these two signals.
 * 2. The blocks of a road are its plain circuits between the two entry signals. A road with fewer than two blocks gets nothing.
 * 3. Two blocks: a distant signal is placed both ways at the end of the first circuit, in the middle of the road, one facing each way.
 * 4. Three or more blocks: an ABS signal is placed both ways at every circuit end between two circuits (the ends in the middle of the road).
 *    The last one before the entry signal in each direction has the state 'Last (W18)'.
 * 5. Every signal stands sideOffset meters to the right of the track as it faces, facing the way the trains go.
 * 6. Forewarnings (W11a) are placed ahead of every distant and ABS signal the way repeater signals are ahead of entry signals (see placeAhead): the same
 *    distance, visibility and count. The nearest one has 1 stripe, then 2 and 3.
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @param {Array} entryPlaces What the entry signals stand for (see placeEntrySignals, `placedOut`)
 * @returns {Array} Markers of type `signal`
 */
export function placeBlockSignals(stationMap, circuits, entryPlaces){
    const claimed = new Set([
        ...(stationMap?.postTracks ?? []), ...(stationMap?.abandonedTracks ?? []), ...(stationMap?.serviceTracks ?? []), ...(stationMap?.extraYardTracks ?? []),
        ...(stationMap?.stationTracks ?? []), ...(stationMap?.spurTracks ?? []), ...(stationMap?.yards ?? []).flatMap(yard => yard.tracks),
    ]);
    const entries = new Map(); // track -> {forward: [at], backward: [at]}
    for(const place of entryPlaces){
        const railTrack = place.railTrack;
        if(claimed.has(railTrack) || railTrack.isJunction || railTrack.isTurntable || !circuits.has(railTrack)) continue;
        const list = entries.get(railTrack) ?? entries.set(railTrack, {forward: [], backward: []}).get(railTrack);
        (place.entering ? list.forward : list.backward).push(place.at);
    }
    const markers = [];
    const forewarningSpots = new Set();
    for(const [railTrack, {forward, backward}] of entries){
        if(!forward.length || !backward.length) continue;
        const from = Math.min(...backward), to = Math.max(...forward);
        if(from >= to) continue;
        const blocks = circuits.get(railTrack)
            .filter(piece => piece.kind == 'plain' && piece.from >= from - 0.01 && piece.to <= to + 0.01)
            .sort((a, b) => a.from - b.from);
        if(blocks.length < 2) continue;
        // The ends between two circuits that follow each other on the track
        const ends = [];
        for(let i=0; i<blocks.length-1; i++) if(Math.abs(blocks[i].to - blocks[i+1].from) < 0.01) ends.push(blocks[i].to);
        ends.forEach((at, index) => {
            const spot = pointAt(railTrack, at);
            for(const goesForward of [true, false]){
                const direction = goesForward ? spot.direction : {x: -spot.direction.x, z: -spot.direction.z};
                const marker = {type: 'signal', position: offsetToRight(spot.position, direction), direction, minZoom: signMinZoom};
                if(blocks.length == 2){
                    marker.signalType = 'distant';
                }else{
                    marker.signalType = 'abs';
                    if(index == (goesForward ? ends.length - 1 : 0)) marker.state = 'Last (W18)';
                }
                markers.push(tagged(marker, railTrack, at));
                markers.push(...placeAhead(circuits, {railTrack, at, entering: goesForward, onTrack: spot.position}, forewarningSpots,
                    level => ({signalType: 'w11a', state: forewarningStates[level - 1]})));
            }
        });
    }
    return markers;
}

/**
 * Placement of small shunting signals in stations. None is placed on spurs.
 * 1. Before every switch and crossing in a station, on the tracks of every station category (yards, extra yards, service tracks and station tracks): at
 *    the end of each plain circuit that a switch or a crossing follows, facing it.
 * 2. It is only placed where there is no signal yet: it is dropped when an entry, exit, terminus or shunting signal that faces the same way already
 *    stands on that track within shuntingBlockLength meters behind it (or within sameSpot meters before it).
 * 3. It is dropped when a locomotive does not fit before it: the plain run behind it is stopped by a switch or a crossing before shuntingBlockLength
 *    meters. A run that ends at a dead end keeps it.
 * 4. The entry of a station: before the first switch of a station (a switch of the yards, extra yards, service tracks or station tracks) on
 *    the track outside the station (not a spur) that ends at it, at the end of its last plain circuit, facing the switch. The same checks apply.
 * 5. Every signal stands sideOffset meters to the right of the track as it faces.
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @param {Array} placed The markers placed so far
 * @returns {Array} Markers of type `signal`
 */
export function placeSmallShuntingSignals(stationMap, circuits, placed){
    const endsOf = railTrack => [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length - 1].end)];
    const station = new Set([
        ...(stationMap?.yards ?? []).flatMap(yard => yard.tracks), ...(stationMap?.extraYardTracks ?? []),
        ...(stationMap?.serviceTracks ?? []), ...(stationMap?.stationTracks ?? []),
    ]);
    const existing = placed.filter(marker => marker.place && ['entry', 'exit', 'bigShunting', 'smallShunting', 'terminus'].includes(marker.signalType));
    const markers = [];
    const spurs = new Set(stationMap?.spurTracks ?? []);
    const abandoned = new Set(stationMap?.abandonedTracks ?? []);
    /** Places a signal at a place on a track, facing the way given, when a locomotive fits behind it and the switch or crossing has no signal yet */
    const consider = (railTrack, circuitEnd, forward) => {
        const at = backOff(railTrack, circuitEnd, forward); // a little before the end of the circuit
        const spot = pointAt(railTrack, at);
        const direction = forward ? spot.direction : {x: -spot.direction.x, z: -spot.direction.z};
        // 3. A locomotive has to fit behind it
        if(runBehind(circuits, railTrack, at, forward, Options.shuntingBlockLength).blocked) return;
        const run = plainRun(circuits, railTrack, at, !forward, Options.shuntingBlockLength);
        // 2. No signal of the switch or the crossing yet
        if([...existing, ...markers].some(other => other.direction.x * direction.x + other.direction.z * direction.z > 0
            && (other.place.railTrack == railTrack && Math.abs(other.place.at - at) < sameSpot
                || run.walked.some(range => range.railTrack == other.place.railTrack && other.place.at >= range.from - 0.01 && other.place.at <= range.to + 0.01)))) return;
        markers.push(tagged({type: 'signal', signalType: 'smallShunting', position: offsetToRight(spot.position, direction), direction, minZoom: signMinZoom}, railTrack, at));
    };
    for(const railTrack of station){
        if(railTrack.isJunction || railTrack.isTurntable || !railTrack.curves.length || !circuits.has(railTrack)) continue;
        for(const stretch of plainStretches(circuits, railTrack)){
            for(const forward of [false, true]){
                const end = forward ? stretch.to : stretch.from;
                // A switch or a crossing follows: on this track, or after the plain tracks that join it
                const next = piecesAhead(circuits, railTrack, end, forward)[0];
                const place = next ? {railTrack, at: end, forward} : followToJunction(circuits, railTrack, end, forward);
                if(place) consider(place.railTrack, place.at, place.forward);
            }
        }
    }
    // The entries of the stations: before the first switch of a station, on the track outside the station that ends at it (facing the switch). Always a small shunting signal.
    const stationJunctionAt = new Set();
    for(const railTrack of station){
        if(railTrack.isJunction && railTrack.curves.length && circuits.has(railTrack)) endsOf(railTrack).forEach(point => stationJunctionAt.add(point));
    }
    for(const railTrack of circuits.keys()){
        if(station.has(railTrack) || spurs.has(railTrack) || abandoned.has(railTrack) || railTrack.isJunction || railTrack.isTurntable || !railTrack.curves.length) continue;
        const plain = circuits.get(railTrack).filter(piece => piece.kind == 'plain').sort((a, b) => a.from - b.from);
        const ends = endsOf(railTrack);
        if(!plain.length || ends[0] == ends[1]) continue;
        for(const atEnd of [false, true]){
            if(stationJunctionAt.has(ends[atEnd ? 1 : 0])) consider(railTrack, atEnd ? plain[plain.length - 1].to : plain[0].from, atEnd);
        }
    }
    return markers;
}

/** The signals a route ends at: any main signal. Shunting, repeater and distant signals (and signs) do not end one. */
const routeEndSignals = ['entry', 'exit', 'abs', 'terminus', 's1'];

/** Meters a route is followed at most to the next signal */
const maxRouteLength = 5000;

/** Km/h from which a route gets the yellow and the green speed bar */
const yellowBarSpeed = 40;
const greenBarSpeed = 60;

/** The lowest posted speed of the curves of a track between two places (meters from its start) */
function lowestSpeed(railTrack, from, to){
    let offset = 0, lowest = Infinity;
    for(const curve of railTrack.curves){
        if(offset + curve.length > from + 0.01 && offset < to - 0.01) lowest = Math.min(lowest, curve.postedSpeed);
        offset += curve.length;
    }
    return lowest;
}


/**
 * The switch tracks that count as diverging branches, and their speed: the lowest posted speed of the track and of the first curve after its heel. A switch is a through and a diverging
 * track that start at the same point, the toe.
 * - 'diverging': the diverging track by the map data.
 * - 'slowestBranch': the track with the lower speed. With equal speeds, the one whose curve after the heel is slower (the slowest of them when several
 *   follow), and with equal speeds there too the diverging one by the map data.
 * @returns {Map} railTrack -> speed
 */
function divergingBranches(circuits){
    const tracksAt = tracksAtOf(circuits);
    /** The posted speed of the first curve after the heel (the end of a switch track) */
    const speedAfter = railTrack => {
        const heel = endPointsOf(railTrack)[1];
        return Math.min(Infinity, ...(tracksAt.get(heel) ?? []).filter(other => other != railTrack)
            .map(other => other.curves[endPointsOf(other)[0] == heel ? 0 : other.curves.length - 1].postedSpeed));
    };
    const speedOf = railTrack => Math.min(lowestSpeed(railTrack, 0, lengthOfTrack(railTrack)), speedAfter(railTrack));
    const throughAt = new Map(); // toe -> the through track of the switch there
    const diverging = [];
    for(const railTrack of circuits.keys()){
        if(!railTrack.isJunction) continue;
        if(/\[track through\]/.test(railTrack.name)) throughAt.set(endPointsOf(railTrack)[0], railTrack);
        else diverging.push(railTrack);
    }
    const branches = new Map();
    for(const track of diverging){
        let branch = track;
        const through = throughAt.get(endPointsOf(track)[0]);
        if(through && Options.speedIndication == 'slowestBranch'
            && (speedOf(through) - speedOf(track) || speedAfter(through) - speedAfter(track) || 0) < 0) branch = through;
        branches.set(branch, speedOf(branch));
    }
    return branches;
}

/** The nearest of the signals a route ends at that stands ahead on a track and faces the way given, as meters from the start of the track, or null */
function signalAhead(ends, railTrack, at, forward){
    const ahead = (ends.get(railTrack) ?? []).filter(end => end.forward == forward && (forward ? end.at > at + 1 : end.at < at - 1));
    return ahead.length ? (forward ? Math.min : Math.max)(...ahead.map(end => end.at)) : null;
}

/** The point a train reaches at the end of a track, and the tracks it can go on to: a switch entered at a heel leads to the toe only */
function onward(circuits, railTrack, forward){
    const point = endPointsOf(railTrack)[forward ? 1 : 0];
    const here = tracksAtOf(circuits).get(point) ?? [];
    const atToe = here.filter(other => other.isJunction).length >= 2;
    return here.filter(other => other != railTrack && !(railTrack.isJunction && atToe && other.isJunction))
        .map(next => ({railTrack: next, forward: endPointsOf(next)[0] == point}));
}

/**
 * The speeds of the routes from a signal through posts and stations: to the next signal that faces the same way, or to where the route leaves a post.
 * A switch entered at its toe leads to both heels. A way with neither within maxRouteLength meters is not a route.
 * @returns {number[]} The lowest posted speed of every route
 */
function routeSpeeds(circuits, ends, posts, start){
    const speeds = [];
    const seen = new Set();
    const queue = [{...start, speed: Infinity, length: 0}];
    for(let i=0; i<queue.length; i++){
        const {railTrack, at, forward, speed, length} = queue[i];
        const signal = signalAhead(ends, railTrack, at, forward);
        const stop = signal ?? (forward ? lengthOfTrack(railTrack) : 0);
        const from = Math.min(at, stop), to = Math.max(at, stop);
        const lowest = Math.min(speed, lowestSpeed(railTrack, from, to));
        if(signal !== null){
            speeds.push(lowest);
            continue;
        }
        if(length + to - from > maxRouteLength) continue;
        for(const next of onward(circuits, railTrack, forward)){
            if(posts.has(railTrack) && !posts.has(next.railTrack)){
                speeds.push(lowest); // out of the post
                continue;
            }
            const key = `${next.railTrack.name}#${next.railTrack.number}|${next.forward}|${lowest}`;
            if(seen.has(key)) continue;
            seen.add(key);
            queue.push({...next, at: next.forward ? 0 : lengthOfTrack(next.railTrack), speed: lowest, length: length + to - from});
        }
    }
    return speeds;
}

/**
 * The speeds of the diverging branches of the first switch ahead of a signal, the other switches are not looked at. A switch entered at its toe offers
 * both heels, one entered at a heel only the track the train is on.
 * @param {Map} branches Switch track -> its speed, of the tracks that count as the diverging branch
 * @returns {number[]} One speed, or none when the train can not go over a diverging branch there, or another signal comes first
 */
function firstBranchSpeeds(circuits, ends, branches, start){
    const seen = new Set();
    let {railTrack, at, forward} = start;
    while(!seen.has(railTrack)){
        seen.add(railTrack);
        if(signalAhead(ends, railTrack, at, forward) !== null) return [];
        const next = onward(circuits, railTrack, forward);
        const switchTracks = next.filter(item => item.railTrack.isJunction);
        if(switchTracks.length) return switchTracks.filter(item => branches.has(item.railTrack)).map(item => branches.get(item.railTrack));
        if(next.length != 1) return [];
        ({railTrack, forward} = next[0]);
        at = forward ? 0 : lengthOfTrack(railTrack);
    }
    return [];
}

/**
 * Speed indication: the speed bars of the entry and exit signals. A speed asks for the green bar from greenBarSpeed km/h, for the yellow one from
 * yellowBarSpeed up to that, and for none below. By the speed indication setting:
 * 1. 'diverging' and 'slowestBranch': only the first switch ahead of the signal counts (see firstBranchSpeeds), by the speed of its diverging branch
 *    (see divergingBranches for which track that is). So a signal has one bar at most.
 * 2. 'slowerThanInbound': every route through posts and stations (see routeSpeeds) that is slower than the track at the signal asks for a bar by its
 *    speed, so a signal can have both.
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @param {Array} markers Every marker, the states of the entry and exit ones are set
 */
export function setSpeedIndications(stationMap, circuits, markers){
    const forwardOf = marker => {
        const direction = pointAt(marker.place.railTrack, marker.place.at).direction;
        return direction.x * marker.direction.x + direction.z * marker.direction.z > 0;
    };
    const ends = new Map(); // track -> [{at, forward}] of the signals a route ends at
    for(const marker of markers){
        if(!marker.place || !routeEndSignals.includes(marker.signalType)) continue;
        (ends.get(marker.place.railTrack) ?? ends.set(marker.place.railTrack, []).get(marker.place.railTrack)).push({at: marker.place.at, forward: forwardOf(marker)});
    }
    const byInbound = Options.speedIndication == 'slowerThanInbound';
    const posts = new Set(stationMap?.postTracks ?? []);
    const branches = byInbound ? new Map() : divergingBranches(circuits);
    for(const marker of markers){
        if(!marker.place || (marker.signalType != 'entry' && marker.signalType != 'exit')) continue;
        const {railTrack, at} = marker.place;
        const start = {railTrack, at, forward: forwardOf(marker)};
        let speeds;
        if(byInbound){
            const inbound = lowestSpeed(railTrack, at - 0.5, at + 0.5);
            speeds = routeSpeeds(circuits, ends, posts, start).filter(speed => speed < inbound);
        }else{
            speeds = firstBranchSpeeds(circuits, ends, branches, start);
        }
        const green = speeds.some(speed => speed >= greenBarSpeed);
        const yellow = speeds.some(speed => speed >= yellowBarSpeed && speed < greenBarSpeed);
        marker.state = green && yellow ? 'green and yellow bars' : green ? 'green bar' : yellow ? 'yellow bar' : 'no bars';
    }
}

/**
 * Places the signs and signals on the circuits.
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @param {Array} railTracks Every track
 * @returns {Array} The markers
 */
export function evaluate(stationMap, circuits, railTracks = []){
    const entryPlaces = [];
    // The Z1 and D1 signs come first, before the W5 signs. The entry signals are placed before the block signals, which are between them.
    const markers = [...placeDeadEndSigns(stationMap, railTracks), ...placeAbandonedEntrySigns(stationMap, railTracks), ...placeShuntingLimitSigns(stationMap), ...placeEntrySignals(stationMap, circuits, railTracks, entryPlaces), ...placeBlockSignals(stationMap, circuits, entryPlaces), ...placeSpurExitSignals(stationMap, circuits), ...placePostExitSignals(stationMap, circuits), ...placeYardExitSignals(stationMap, circuits, railTracks)];
    markers.push(...placeBigShuntingSignals(stationMap, circuits, railTracks, markers));
    markers.push(...placeStationExitSignals(stationMap, circuits, markers));
    // The small shunting signals come last: they only go where a switch of a station has no signal yet
    const all = [...markers, ...placeSmallShuntingSignals(stationMap, circuits, markers)];
    setSpeedIndications(stationMap, circuits, all);
    return all;
}
