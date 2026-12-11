'use strict';

import * as Bezier from './bezierlib.js';
import {shuntingLimitSignOffset} from './signallogic.js';

/**
 * Signal placement.
 * Takes the result of the station mapping (signallogic.js) and works out where signals stand.
 * It only reads the tracks and the evaluation, and returns signals as
 * {signalType, position, direction}: direction is the way a train drives that looks at the signal, a unit vector (x, z).
 */

/** Meters from the end of a track where an entry signal in front of a post stands */
const postEntryDistance = 8;

const pointKey = p => `${p.x.toFixed(1)}|${p.z.toFixed(1)}`;
const trackLength = railTrack => railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);

/**
 * Place every signal.
 * @param {Array} railTracks
 * @param {Object} signalLogic Result of SignalLogic.evaluate
 * @returns {Array<{signalType: string, position: Object, direction: Object}>}
 */
export function place(railTracks, signalLogic){
    const grid = trackPoints(railTracks);
    const entrySignals = [
        ...placeStationEntrySignals(signalLogic, grid),
        ...placePostEntrySignals(railTracks, signalLogic, grid),
        ...placePostEntrySignalsFromStation(signalLogic, grid),
    ];
    return [...entrySignals, ...entrySignals.flatMap(signal => placeRepeaters(signal, grid))];
}

/** Meters between an entry signal and its first repeater, and between repeaters */
const repeaterSpacing = 150;
/** Degrees the track has to turn between two signals for the next repeater to be needed */
const repeaterAngle = 40;
const maxRepeaters = 3;
const repeaterStates = ['I', 'II', 'III'];

/** Meters from the entry signal that the last repeater can stand at */
const repeaterReach = 450;

/**
 * Repeaters of an entry signal, on the approach to it. The first one stands where the track points more than 40 degrees away
 * from the way it points at the signal, looked for 150, 300 and then 450 m before it. The next one is looked for
 * in the same way from there, 150 m and further, and each is compared with the one before.
 * All of them within 450 m of the signal, so a repeater at 300 m leaves room for one more, one at 450 m for none.
 * Only on the track the signal is on, never past its end (a junction).
 */
function placeRepeaters(entry, grid){
    const repeaters = [];
    const length = trackLength(entry.railTrack);
    const baseDistance = entry.distance;
    let previous = entry;
    let previousNominal = baseDistance;
    for(let i=0; i<maxRepeaters; i++){
        let found = null;
        for(let nominal = previousNominal + repeaterSpacing; nominal <= baseDistance + repeaterReach && nominal <= length - 0.5; nominal += repeaterSpacing){
            const candidate = signalAt(entry.railTrack, entry.atEnd, nominal);
            const cosine = candidate.direction.x*previous.direction.x + candidate.direction.z*previous.direction.z;
            if(Math.acos(Math.max(-1, Math.min(1, cosine))) * 180/Math.PI > repeaterAngle){
                found = {nominal, candidate};
                break;
            }
        }
        if(!found) break;
        const repeater = isClear(grid, found.candidate.position) ? {...found.candidate, distance: found.nominal} : signalClearOfTracks(entry.railTrack, entry.atEnd, found.nominal, grid);
        repeaters.push({signalType: 'repeater', state: repeaterStates[i], ...repeater, railTrack: entry.railTrack, atEnd: entry.atEnd});
        previous = {...repeater, direction: found.candidate.direction};
        previousNominal = found.nominal;
    }
    return repeaters;
}

/** Meters a signal has to keep from the middle of any track */
const signalClearance = 2.5;
/** Meters the signal is moved along the track each time it collides */
const signalStep = 2;
const gridCell = 10;

/** Points along every track, in a grid, to find tracks near a position */
function trackPoints(railTracks){
    const grid = new Map();
    for(let railTrack of railTracks){
        for(let curve of railTrack.curves){
            const steps = Math.max(2, Math.ceil(curve.length/1.5));
            for(let i=0; i<=steps; i++){
                const p = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, i/steps);
                const cell = `${Math.floor(p.x/gridCell)}|${Math.floor(p.z/gridCell)}`;
                if(!grid.has(cell)) grid.set(cell, []);
                grid.get(cell).push(p);
            }
        }
    }
    return grid;
}

/** Moves a point to the right of the way a train drives */
function toRight(position, direction, offset){
    return {x: position.x + direction.z*offset, y: position.y, z: position.z - direction.x*offset};
}

function isClear(grid, position){
    const cx = Math.floor(position.x/gridCell), cz = Math.floor(position.z/gridCell);
    for(let dx=-1; dx<=1; dx++){
        for(let dz=-1; dz<=1; dz++){
            for(let p of grid.get(`${cx+dx}|${cz+dz}`) ?? []){
                if(Math.hypot(p.x - position.x, p.z - position.z) < signalClearance) return false;
            }
        }
    }
    return true;
}

/**
 * Entry signals at the shunting limits of stations, looking towards the station.
 * They stand on the other side of the track than the shunting limit sign: the right-hand side seen driving towards the station.
 */
function placeStationEntrySignals(signalLogic, grid){
    return signalLogic.shuntingLimitSigns.map(sign => ({signalType: 'entry', ...signalClearOfTracks(sign.railTrack, !sign.fromStart, sign.distance, grid)}));
}

/**
 * Entry signals at posts, for trains coming out of a station: where a shunting limit ends and the rest of the track is post,
 * in front of the first junction of the post, looking away from the station.
 */
function placePostEntrySignalsFromStation(signalLogic, grid){
    return signalLogic.shuntingLimitSigns
        .filter(sign => sign.railTrack.curves.some(curve => signalLogic.postSegments.has(curve)))
        .map(sign => {
            // In front of the first junction, at the far end of the track, not where the limit ends
            const rest = Math.max(0, trackLength(sign.railTrack) - sign.distance);
            return {signalType: 'entry', ...signalClearOfTracks(sign.railTrack, sign.fromStart, Math.min(postEntryDistance, rest/2), grid)};
        });
}

/**
 * Entry signals at posts, one in front of the first junction of a post for each way a train can drive into it.
 * Stands on the plain track next to the post, looking at it, on the right-hand side.
 */
function placePostEntrySignals(railTracks, signalLogic, grid){
    const posts = new Set(signalLogic.postTracks);
    const touching = {};
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        for(let key of [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length-1].end)]){
            (touching[key] ??= []).push(railTrack);
        }
    }
    const abandoned = new Set([...signalLogic.abandonedTracks, ...signalLogic.spurTracks]);
    const partlyPost = railTrack => railTrack.curves.some(curve => signalLogic.postSegments.has(curve));
    const canStandOn = railTrack => !posts.has(railTrack) && !railTrack.isJunction && !railTrack.isTurntable
        && !abandoned.has(railTrack) && !partlyPost(railTrack) && railTrack.curves.length;

    const signals = [];
    const done = new Set();
    for(let post of posts){
        if(!post.curves.length) continue;
        for(let key of [pointKey(post.curves[0].start), pointKey(post.curves[post.curves.length-1].end)]){
            for(let railTrack of touching[key]){
                if(!canStandOn(railTrack) || done.has(railTrack + '|' + key)) continue;
                const start = pointKey(railTrack.curves[0].start);
                const end = pointKey(railTrack.curves[railTrack.curves.length-1].end);
                if(start == end) continue;
                done.add(railTrack + '|' + key);
                done.add(railTrack);
                const signal = signalClearOfTracks(railTrack, key == end, Math.min(postEntryDistance, trackLength(railTrack)/2), grid);
                if(signal) signals.push({signalType: 'entry', ...signal});
            }
        }
    }
    // Trains coming from a dead end that is part of the post: the signal stands on the plain track before the first junction
    const endKey = railTrack => pointKey(railTrack.curves[railTrack.curves.length-1].end);
    const startKey = railTrack => pointKey(railTrack.curves[0].start);
    for(let post of posts){
        if(post.isJunction || !post.curves.length || startKey(post) == endKey(post)) continue;
        const deadEnds = [startKey(post), endKey(post)].filter(key => touching[key].length == 1);
        if(deadEnds.length != 1) continue;
        let current = post;
        let key = deadEnds[0] == startKey(post) ? endKey(post) : startKey(post);
        while(true){
            const others = touching[key].filter(other => other != current);
            if(others.length != 1 || others[0].isJunction || !posts.has(others[0]) || !others[0].curves.length) break;
            current = others[0];
            key = startKey(current) == key ? endKey(current) : startKey(current);
            if(current == post) break;
        }
        const signal = signalClearOfTracks(current, key == endKey(current), Math.min(postEntryDistance, trackLength(current)/2), grid);
        signals.push({signalType: 'entry', ...signal});
    }
    return signals;
}

/**
 * A signal on a track, `distance` meters before one of its ends, looking at that end, on the right-hand side.
 * When it would stand on another track (at a junction, say) it is moved further from that end, along the track.
 * @param {boolean} atEnd Whether it is the end of the track (true) or the start (false)
 */
function signalClearOfTracks(railTrack, atEnd, distance, grid){
    const length = trackLength(railTrack);
    distance = Math.min(distance, length - 0.5);
    const first = signalAt(railTrack, atEnd, distance);
    const at = (signal, moved) => ({...signal, railTrack, atEnd, distance: moved});
    if(isClear(grid, first.position)) return at(first, distance);
    for(let moved = distance + signalStep; moved < length - 0.5; moved += signalStep){
        const signal = signalAt(railTrack, atEnd, moved);
        if(isClear(grid, signal.position)) return at(signal, moved);
    }
    return at(first, distance);
}

function signalAt(railTrack, atEnd, distance){
    const ordered = atEnd ? [...railTrack.curves].reverse() : railTrack.curves;
    let remaining = distance;
    for(let curve of ordered){
        if(remaining > curve.length && curve != ordered[ordered.length-1]){ remaining -= curve.length; continue; }
        remaining = Math.min(remaining, curve.length);
        const t = Bezier.distanceToT(curve.start, curve.h1, curve.h2, curve.end, atEnd ? curve.length - remaining : remaining, curve.length);
        const position = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, t);
        const velocity = Bezier.evaluateVelocity(curve.start, curve.h1, curve.h2, curve.end, t);
        const speed = Math.hypot(velocity.x, velocity.z) || 1;
        const direction = {x: (atEnd ? 1 : -1)*velocity.x/speed, z: (atEnd ? 1 : -1)*velocity.z/speed};
        return {position: toRight(position, direction, shuntingLimitSignOffset), direction};
    }
}
