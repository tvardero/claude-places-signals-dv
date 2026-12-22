'use strict';
import * as Bezier from './bezierlib.js';
import * as Options from './options.js';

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

const pointKey = point => `${point.x.toFixed(1)}|${point.z.toFixed(1)}`;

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
 *    growth take is skipped). A switch entered at its stem leads to each of its legs, so a signal goes on each track that follows. A switch entered at the
 *    end of a leg leads to the stem only. Rule 2 is checked again at the new place, past up to maxJunctionsPassed switches.
 * 4. If a station or a post is reached on the way (a track of any category, a spur too), the signal in that direction is dropped, a spur gets no signal.
 * 5. Entry signals facing the same way are merged into one when they are within sameSpot meters on the same track, or within sameSpotJoint meters on
 *    any tracks. Parallel tracks (the legs of a switch) are never merged. The signals that stay come first, so a moved signal that lands on one
 *    is merged into it.
 * 6. Every signal stands sideOffset meters to the right of the track as it faces (the way the trains enter), with no speed bars (state 'no bars').
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate (track -> pieces, kind 'plain', 'crossing' or 'branch')
 * @param {Array} railTracks Every track
 * @returns {Array} Markers of type `signal`
 */
export function placeEntrySignals(stationMap, circuits, railTracks){
    const trackLength = railTrack => railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
    const trackEnds = railTrack => [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length - 1].end)];
    const posts = new Set(stationMap?.postTracks ?? []);
    const claimed = new Set([
        ...posts, ...(stationMap?.abandonedTracks ?? []), ...(stationMap?.serviceTracks ?? []), ...(stationMap?.extraYardTracks ?? []),
        ...(stationMap?.stationTracks ?? []), ...(stationMap?.spurTracks ?? []), ...(stationMap?.yards ?? []).flatMap(yard => yard.tracks),
    ]);
    const tracksAt = new Map(); // point -> the tracks with an end there
    const junctionEnds = new Map(); // point -> how many junction tracks have an end there (2 or more: the stem of a switch)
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
                if(from.isJunction && (junctionEnds.get(point) ?? 0) >= 2) continue; // arrived at the stem over a leg, going back out over another leg is a reversal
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
     * {length, blocked, reached, railTrack, at, forward}. blocked: a junction or a circuit that is not plain follows, at the given track and place.
     * reached: a station, a post or a spur follows. */
    const stretch = (railTrack, at, forward) => {
        let length = 0;
        const seen = new Set();
        while(railTrack && !seen.has(railTrack)){
            seen.add(railTrack);
            for(const piece of ordered(railTrack, forward)){
                if(forward ? piece.to <= at : piece.from >= at) continue;
                if(piece.kind != 'plain') return {length, blocked: true, railTrack, at: forward ? Math.max(piece.from, at) : Math.min(piece.to, at), forward};
                length += forward ? piece.to - Math.max(piece.from, at) : Math.min(piece.to, at) - piece.from;
                if(length >= Options.minBlockLength) return {length, blocked: false};
            }
            const point = trackEnds(railTrack)[forward ? 1 : 0];
            const following = (tracksAt.get(point) ?? []).filter(next => next != railTrack);
            if(!following.length) return {length, blocked: false}; // dead end
            if(following.some(next => claimed.has(next))) return {length, reached: true};
            if(following.length > 1 || following[0].isJunction) return {length, blocked: true, railTrack, at: forward ? trackLength(railTrack) : 0, forward};
            railTrack = following[0];
            forward = trackEnds(railTrack)[0] == point;
            at = forward ? 0 : trackLength(railTrack);
        }
        return {length, blocked: false};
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

    // 5., 6. Markers, merged
    const markers = [];
    const placed = []; // what the markers stand for (the markers are stored as plain data, without tracks)
    for(const {railTrack, at, entering} of places){
        const spot = pointAt(railTrack, at);
        const direction = entering ? spot.direction : {x: -spot.direction.x, z: -spot.direction.z}; // the way the trains enter
        if(placed.some(other => other.direction.x * direction.x + other.direction.z * direction.z > 0
            && (other.railTrack == railTrack ? Math.abs(other.at - at) < sameSpot : Math.hypot(other.onTrack.x - spot.position.x, other.onTrack.z - spot.position.z) < sameSpotJoint))) continue;
        placed.push({railTrack, at, direction, onTrack: spot.position});
        markers.push({type: 'signal', signalType: 'entry', state: 'no bars', position: offsetToRight(spot.position, direction), direction, minZoom: signMinZoom});
    }
    return markers;
}

/**
 * Places the signs and signals on the circuits.
 * @param {Object} stationMap The result of StationMap.evaluate
 * @param {Map} circuits The result of SignalCircuits.evaluate
 * @param {Array} railTracks Every track
 * @returns {Array} The markers
 */
export function evaluate(stationMap, circuits, railTracks = []){
    return [...placeShuntingLimitSigns(stationMap), ...placeEntrySignals(stationMap, circuits, railTracks)];
}
