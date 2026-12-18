'use strict';

/** Signal placement, on top of the station map (stationmap.js) and the signal circuits (signalcircuits.js). */

import * as Bezier from './bezierlib.js';
import {shuntingLimitDistance, shuntingLimitSignOffset, deadEndTracks, minBlockLength} from './stationmap.js';
import {resolveCollision as moveUntilClear} from './signalcircuits.js';
import {signalTypes, signalStates} from './signalicons.js';

/** Rules the placement follows, set from the settings (legend.js).
 * allowWrongSide: a signal may stand on the wrong side of the track (left of it, or on the right where the left is usual) to be seen better
 * distantMinimum: the least meters of mainline before an entry signal that a distant signal needs, none when there is less
 * distantMaximum: meters before an entry signal where its distant signal stands (less when the mainline is shorter, none when an ABS signal is on the way)
 * repeaterIncrement: meters between the places where a repeater signal is looked for, they stand within three increments of the entry signal (see repeaterSignals)
 * repeaterAngle: degrees the track must turn from the signal before (the entry signal, or the repeater before) to need a repeater
 * repeaterMax: the most repeaters of an entry signal, 0 to 3
 */
export const rules = {
    allowWrongSide: false,
    distantMinimum: 200,
    distantMaximum: 800,
    repeaterIncrement: 100,
    repeaterAngle: 45,
    repeaterMax: 3,
};

/** Stretches {railTrack, from, to} where no ABS signal stands in the last placement: what entry signals moved over (debug drawing) */
export let noAbsZones = [];

/** Meters before a junction where a sign that would have stood on the junction is placed (0: where the circuit of the plain track ends) */
const beforeJunctionDistance = 0;

/** Meters a sign may be moved along its track to stand where a circuit ends */
const circuitEndReach = 30;

const pointKey = p => `${p.x.toFixed(1)}|${p.z.toFixed(1)}`;

/**
 * W5 shunting limit signs, one at the end of each shunting limit of a station, standing right of the track seen from the station, left where tracks run parallel (placeOnLeftWhenParallel), standing where a circuit ends (`circuits`: result of SignalCircuits.evaluate), moved closer to the station when they collide (resolveCollision).
 * Never on spurs or dead end tracks. Never on junctions: a sign that would stand on one goes to the plain track before it
 * (on the station side), and is dropped when there is none that is not a station track.
 * Every sign gets an entry signal with it (see entrySignalMarker), and every entrance of a post (stationMap.postTracks) gets one too.
 * @returns {Array} The markers of the signs and the entry signals
 */
export function shuntingLimitMarkers(stationMap, railTracks, circuits){
    const excluded = new Set([...stationMap.spurTracks, ...deadEndTracks(railTracks), ...stationMap.abandonedTracks, ...stationMap.serviceTracks,
        ...stationMap.extraYardTracks, ...stationMap.stationTracks, ...stationMap.yards.flatMap(yard => yard.tracks)]);
    const usable = railTrack => railTrack.curves.length && !railTrack.isJunction && !railTrack.isTurntable && !excluded.has(railTrack);

    const touching = new Map();
    for(let railTrack of railTracks){
        if(!railTrack.curves.length) continue;
        for(let key of [pointKey(railTrack.curves[0].start), pointKey(railTrack.curves[railTrack.curves.length-1].end)]){
            if(!touching.has(key)) touching.set(key, []);
            touching.get(key).push(railTrack);
        }
    }

    const markers = [];
    const taken = []; // positions of the signs placed so far
    const entries = []; // the entry signals, see applyEntryRule
    const limits = []; // where the W5 signs stand: placements, the end of a station for the mainline
    for(let sign of stationMap.shuntingLimitSigns){
        if(excluded.has(sign.railTrack)) continue;
        let placement;
        if(sign.railTrack.isJunction){
            // The end of the junction track on the station side, and the plain track that touches it there
            const track = sign.railTrack;
            const end = sign.fromStart ? track.curves[0].start : track.curves[track.curves.length-1].end;
            const before = (touching.get(pointKey(end)) ?? []).find(usable);
            if(!before) continue;
            const length = trackLengthOf(before);
            const distance = Math.min(beforeJunctionDistance, length/2);
            // Facing the junction, away from the station
            const junctionAtEnd = pointKey(before.curves[before.curves.length-1].end) == pointKey(end);
            placement = {railTrack: before, forward: junctionAtEnd, distance: junctionAtEnd ? length - distance : distance};
        }
        else{
            const length = trackLengthOf(sign.railTrack);
            placement = {railTrack: sign.railTrack, forward: sign.fromStart, distance: sign.fromStart ? sign.distance : length - sign.distance};
            // It stands where a circuit ends, when one is within reach
            placement.distance = nearestCircuitEnd(circuits?.get(sign.railTrack), placement.distance) ?? placement.distance;
        }
        placement = placeOnLeftWhenParallel(placement, railTracks);
        // Closer to the station keeps the sign inside the shunting limit
        placement = resolveCollision(placement, taken, 'closer');
        if(!placement) continue;
        limits.push(placement);
        const {position, direction} = placementPoint(placement);
        taken.push(position);
        markers.push({
            type: 'shuntingLimit',
            position,
            direction,
            minZoom: 0.15,
            tooltip: `<h2>Shunting Limit (W5)</h2>${shuntingLimitDistance} meters from the end of the station`,
            tooltipHitzone: {radius: 10},
        });
        addSignal(entries, placeSignal({...placement, forward: !placement.forward}, railTracks, entries.map(entry => entry.position)));
    }
    // Entry signals of the posts: on the plain track that leads into a post, where its circuit ends, facing the post
    const posts = new Set(stationMap.postTracks);
    const done = new Set(); // ends of tracks that have a signal, as track and point
    for(let post of posts){
        if(!post.curves.length) continue;
        for(let atEnd of [false, true]){
            const key = pointKey(atEnd ? post.curves[post.curves.length-1].end : post.curves[0].start);
            // The other tracks at this end: the branches of the same switch are post too, a plain track that is not is an entrance
            const around = (touching.get(key) ?? []).filter(other => other != post);
            for(let outer of around){
                if(!usable(outer) || posts.has(outer)) continue;
                const length = trackLengthOf(outer);
                const outerAtEnd = pointKey(outer.curves[outer.curves.length-1].end) == key;
                const outerAtStart = pointKey(outer.curves[0].start) == key;
                if(outerAtEnd == outerAtStart) continue; // loops, or does not end there
                if(done.has(`${railTracks.indexOf(outer)}|${key}`)) continue;
                done.add(`${railTracks.indexOf(outer)}|${key}`);
                const pieces = circuits?.get(outer);
                // Looking into the post: toward the end of the track that touches it
                let distance = outerAtEnd ? length : 0;
                distance = nearestCircuitEnd(pieces, distance) ?? distance;
                addSignal(entries, placeSignal({railTrack: outer, forward: outerAtEnd, distance}, railTracks, entries.map(entry => entry.position), 'entry', 'Entry signal (post)'));
            }
        }
    }
    const zones = []; // stretches of track where no ABS signal is placed: what entry signals moved over
    applyEntryRule(entries, {touching, usable, circuits, railTracks, zones});
    markers.push(...entries.map(signalMarker));
    const takenSignals = entries.map(entry => entry.position);
    const placed = [...entries]; // every signal placed, for the ones that look at them
    // Signals of the spurs: where a spur ends and joins another track, on the plain spur track, facing out of the spur
    const spurs = new Set(stationMap.spurTracks);
    for(let spur of spurs){
        if(!spur.curves.length || spur.isJunction || spur.isTurntable) continue;
        const length = trackLengthOf(spur);
        for(let atEnd of [false, true]){
            const key = pointKey(atEnd ? spur.curves[spur.curves.length-1].end : spur.curves[0].start);
            if(!(touching.get(key) ?? []).some(other => other != spur && !spurs.has(other))) continue;
            const distance = nearestCircuitEnd(circuits?.get(spur), atEnd ? length : 0) ?? (atEnd ? length : 0);
            const exit = placeSignal({railTrack: spur, forward: atEnd, distance}, railTracks, takenSignals, 'exit', 'Exit signal (from spur)');
            if(exit){
                takenSignals.push(exit.position);
                placed.push(exit);
                markers.push(signalMarker(exit));
            }
        }
    }
    // Exit signals inside the posts: on a plain track of a post that is longer than the minimal block length (a siding between its switches),
    // before the junction at each of its ends, at the end of a circuit, facing the junction
    for(let post of posts){
        if(!post.curves.length || post.isJunction || post.isTurntable) continue;
        const length = trackLengthOf(post);
        if(length <= minBlockLength) continue;
        for(let atEnd of [false, true]){
            const key = pointKey(atEnd ? post.curves[post.curves.length-1].end : post.curves[0].start);
            if(!(touching.get(key) ?? []).some(other => other != post && other.isJunction)) continue;
            const distance = nearestCircuitEnd(circuits?.get(post), atEnd ? length : 0) ?? (atEnd ? length : 0);
            const exit = placeSignal({railTrack: post, forward: atEnd, distance}, railTracks, takenSignals, 'exit', 'Exit signal (post, before junction)');
            if(exit){
                takenSignals.push(exit.position);
                placed.push(exit);
                markers.push(signalMarker(exit));
            }
        }
    }
    markers.push(...absSignals({touching, usable, circuits, railTracks, posts, placed, zones, limits}).map(signalMarker));
    markers.push(...distantSignals({touching, usable, railTracks, posts, placed}, entries).map(signalMarker));
    markers.push(...repeaterSignals({touching, usable, railTracks, posts, placed}, entries).map(signalMarker));
    noAbsZones = zones;
    return markers;
}

/** The mainline: plain tracks that are not posts (usable) and the plain tracks joined to them end to end.
 * @returns {{mainline: Function, keyOf: Function, next: Function}} mainline(track): whether it is one; keyOf(track, atEnd): the key of the point at its end or start;
 * next(track, atEnd): the track that continues it at one end, null at the edge of the mainline */
function mainlineHelpers({touching, usable, posts}){
    const mainline = track => track.curves.length && !track.isJunction && usable(track) && !posts.has(track);
    const keyOf = (track, atEnd) => pointKey(atEnd ? track.curves[track.curves.length-1].end : track.curves[0].start);
    const next = (track, atEnd) => {
        const others = (touching.get(keyOf(track, atEnd)) ?? []).filter(other => other != track);
        return others.length == 1 && mainline(others[0]) && others[0] != track ? others[0] : null;
    };
    return {mainline, keyOf, next};
}

/**
 * Distant signals: one for each entry signal, rules.distantMaximum meters before it on the mainline (looking the same way), or closer to it
 * where the mainline is shorter than that (up to where it ends). None when an ABS signal looking the same way stands on that stretch (it
 * warns of the entry signal), and none when less than rules.distantMinimum meters of mainline are before the signal.
 * @param {Array} entries The entry signals
 * @param {Array} placed Every signal placed, the new ones are added
 * @returns {Array} The new signals
 */
function distantSignals({touching, usable, railTracks, posts, placed}, entries){
    const {keyOf, next} = mainlineHelpers({touching, usable, posts});
    const meters = rules.distantMaximum;
    const result = [];
    for(let entry of entries){
        // Walks back from the entry signal, against the way it looks
        let {railTrack: current, forward, distance} = entry.placement;
        let back = !forward; // true: toward the end of the current track
        let left = meters;
        const visited = new Set([current]);
        let place = null;
        let blocked = false;
        for(;;){
            const length = trackLengthOf(current);
            const target = back ? Math.min(length, distance + left) : Math.max(0, distance - left);
            const low = Math.min(distance, target), high = Math.max(distance, target);
            // An ABS signal looking the way of the entry signal (the other way than the one we walk) on this stretch
            if(placed.some(other => other.signalType.startsWith('abs') && other.placement.railTrack == current && other.placement.forward == !back
                && other.placement.distance > low && other.placement.distance < high)){
                blocked = true;
                break;
            }
            left -= high - low;
            if(left <= 0.001){
                place = {railTrack: current, forward: !back, distance: target};
                break;
            }
            const following = next(current, back);
            if(!following || visited.has(following)){
                place = {railTrack: current, forward: !back, distance: target}; // the end of the mainline
                break;
            }
            visited.add(following);
            const enteredAtStart = keyOf(following, false) == keyOf(current, back);
            back = enteredAtStart;
            distance = enteredAtStart ? 0 : trackLengthOf(following);
            current = following;
        }
        if(blocked || !place || meters - left < rules.distantMinimum) continue;
        const same = placed.map(other => other.position);
        const signal = placeSignal(place, railTracks, same, 'distant');
        if(!signal) continue;
        placed.push(signal);
        result.push(signal);
    }
    return result;
}

/** The placement `meters` back from a placement along the mainline (against the way it looks), over joined plain tracks, null when the mainline ends first */
function placementBack(placement, meters, {keyOf, next}){
    let {railTrack: current, forward, distance} = placement;
    let back = !forward; // true: toward the end of the current track
    let left = meters;
    const visited = new Set([current]);
    for(;;){
        const length = trackLengthOf(current);
        const room = back ? length - distance : distance;
        if(left <= room) return {railTrack: current, forward: !back, distance: back ? distance + left : distance - left};
        left -= room;
        const following = next(current, back);
        if(!following || visited.has(following)) return null;
        visited.add(following);
        const enteredAtStart = keyOf(following, false) == keyOf(current, back);
        back = enteredAtStart;
        distance = enteredAtStart ? 0 : trackLengthOf(following);
        current = following;
    }
}

/**
 * Repeater signals (I, II, III) of the entry signals: a signal can not be seen from far when the track bends, so a repeater stands
 * where the track turns more than rules.repeaterAngle degrees from the signal before it. Back from the entry signal, a place is tried every
 * rules.repeaterIncrement meters, up to three increments (100, 200, 300 with the default). The first place that turns enough gets the first
 * repeater, the next is looked for from one increment after it, against the repeater, and so on up to rules.repeaterMax repeaters.
 * Only on the mainline (joined plain tracks), never past a junction. A repeater is not moved to a circuit end.
 * @param {Array} entries The entry signals
 * @param {Array} placed Every signal placed, the new ones are added
 * @returns {Array} The new signals
 */
function repeaterSignals({touching, usable, railTracks, posts, placed}, entries){
    const helpers = mainlineHelpers({touching, usable, posts});
    const {repeaterIncrement: increment, repeaterAngle: angle, repeaterMax: most} = rules;
    const result = [];
    if(most < 1 || increment < 1) return result;
    const reach = 3*increment;
    for(let entry of entries){
        let previous = entry.direction;
        let count = 0;
        for(let meters=increment; meters<=reach && count<Math.min(most, signalStates.repeater.length);){
            const place = placementBack(entry.placement, meters, helpers);
            if(!place) break; // the mainline ends
            const {direction} = placementPoint({...place, side: 'right'});
            const turn = Math.acos(Math.max(-1, Math.min(1, previous.x*direction.x + previous.z*direction.z)))*180/Math.PI;
            if(turn > angle){
                const same = placed.filter(other => other.direction.x*direction.x + other.direction.z*direction.z > 0.5).map(other => other.position);
                const signal = placeSignal(place, railTracks, same, 'repeater');
                if(signal){
                    signal.state = signalStates.repeater[count];
                    placed.push(signal);
                    result.push(signal);
                    previous = direction;
                    count++;
                    meters += increment; // the next one is looked for one increment after this one
                    continue;
                }
            }
            meters += increment;
        }
    }
    return result;
}

/** Meters from the ends of a mainline where no automatic block signal stands: the entry and exit signals of what it leads to are there */
const absEdgeReach = circuitEndReach;

/**
 * Automatic block signals (ABS), for both directions, where a circuit ends on a mainline: plain tracks that are not posts (usable) and the
 * plain tracks joined to them end to end. Not within absEdgeReach of the ends of the mainline, where it meets a post, a station or a junction,
 * nor of a shunting limit sign (W5), where a station ends.
 * A signal is left out when another signal looking the same way is closer than collisionDistance (it is not moved off the circuit end).
 * @param {Array} placed The signals placed so far, the new ones are added
 * @param {Array} zones Stretches {railTrack, from, to} without ABS signals
 * @param {Array} limits Placements of the W5 signs: no ABS signals within absEdgeReach meters of them along the track
 * @returns {Array} The new signals
 */
function absSignals({touching, usable, circuits, railTracks, posts, placed, zones, limits}){
    const {mainline, keyOf, next} = mainlineHelpers({touching, usable, posts});
    const result = [];
    const boundary = (track, distance) => {
        if(zones.some(zone => zone.railTrack == track && distance >= zone.from - 0.5 && distance <= zone.to + 0.5)) return; // no ABS zone
        // The end of a station, where its shunting limit sign stands, is an edge of the mainline as well
        if(limits.some(limit => limit.railTrack == track && Math.abs(limit.distance - distance) < absEdgeReach)) return;
        for(let forward of [true, false]){
            const signal = placeSignal({railTrack: track, forward, distance}, railTracks, [], 'abs');
            if(!signal) continue;
            if(placed.some(other => other.direction.x*signal.direction.x + other.direction.z*signal.direction.z > 0.5
                && Math.hypot(other.position.x - signal.position.x, other.position.z - signal.position.z) < collisionDistance)) continue;
            placed.push(signal);
            result.push(signal);
        }
    };
    const order = new Map(railTracks.map((track, i) => [track, i]));
    for(let track of railTracks){
        if(!mainline(track)) continue;
        const pieces = circuits?.get(track) ?? [];
        if(!pieces.length) continue;
        const length = trackLengthOf(track);
        const startEdge = !next(track, false), endEdge = !next(track, true);
        const allowed = distance => !(startEdge && distance < absEdgeReach) && !(endEdge && length - distance < absEdgeReach);
        // Inside of the track
        pieces.forEach((piece, i) => {
            if(i && piece.circuit != pieces[i-1].circuit && Math.abs(piece.from - pieces[i-1].to) < 0.5 && allowed(piece.from)) boundary(track, piece.from);
        });
        // Where it is joined to the next mainline track, once for the two of them
        const joined = next(track, true);
        if(joined && order.get(track) < order.get(joined)){
            const other = circuits?.get(joined) ?? [];
            const touchesStart = keyOf(joined, false) == keyOf(track, true);
            const piece = other.length ? (touchesStart ? other[0] : other[other.length-1]) : null;
            if(piece && piece.circuit != pieces[pieces.length-1].circuit && allowed(length)) boundary(track, length);
        }
    }
    // The block after a signal is the distance to the next signal that looks the same way, or to where the mainline ends. A signal with a block
    // of less than the minimal block length is left out. Left out one by one: first one whose next signal is not short itself, since
    // removing that one makes the block of the one before it longer.
    // Whether `other` is the next signal, looking the same way, on the way ahead of `signal`
    const isAhead = (signal, other) => {
        const there = blockAfter(signal);
        const {railTrack, forward, distance} = signal.placement;
        if(other.placement.railTrack == railTrack && other.placement.forward == forward
            && (forward ? other.placement.distance > distance : other.placement.distance < distance)) return true;
        return there < minBlockLength && other.placement.forward != undefined && next(railTrack, forward) == other.placement.railTrack;
    };
    const blockAfter = signal => {
        let {railTrack: current, forward, distance} = signal.placement;
        let walked = 0;
        const visited = new Set([current]);
        for(;;){
            const ahead = placed.filter(other => other != signal && other.placement.railTrack == current && other.placement.forward == forward
                && (forward ? other.placement.distance > distance : other.placement.distance < distance));
            if(ahead.length) return walked + Math.min(...ahead.map(other => Math.abs(other.placement.distance - distance)));
            const length = trackLengthOf(current);
            walked += forward ? length - distance : distance;
            if(walked >= minBlockLength) return walked;
            const following = next(current, forward);
            if(!following || visited.has(following)) return walked;
            visited.add(following);
            forward = keyOf(following, false) == keyOf(current, forward);
            distance = forward ? 0 : trackLengthOf(following);
            current = following;
        }
    };
    for(;;){
        const short = result.filter(signal => blockAfter(signal) < minBlockLength);
        if(!short.length) break;
        // The one whose next signal (looking the same way) is not short, found by removing from the end: the shortest distance to the end of the mainline first
        const leaf = short.find(signal => !short.some(other => other != signal && isAhead(signal, other))) ?? short[0];
        result.splice(result.indexOf(leaf), 1);
        placed.splice(placed.indexOf(leaf), 1);
    }
    // The last signal in its direction: no signal looks the same way further along the mainline before it ends
    const byTrack = new Map();
    for(let signal of result){
        if(!byTrack.has(signal.placement.railTrack)) byTrack.set(signal.placement.railTrack, []);
        byTrack.get(signal.placement.railTrack).push(signal);
    }
    for(let signal of result){
        const {railTrack, forward, distance} = signal.placement;
        let last = !(byTrack.get(railTrack) ?? []).some(other => other != signal && other.placement.forward == forward
            && (forward ? other.placement.distance > distance : other.placement.distance < distance));
        let current = railTrack, atEnd = forward;
        const visited = new Set([railTrack]);
        while(last){
            const following = next(current, atEnd);
            if(!following || visited.has(following)) break;
            visited.add(following);
            const enteredAtStart = keyOf(following, false) == keyOf(current, atEnd);
            if((byTrack.get(following) ?? []).some(other => other.placement.forward == enteredAtStart)) last = false;
            current = following;
            atEnd = enteredAtStart;
        }
        if(last){
            signal.last = true;
            signal.signalType = 'absLast';
            signal.name = signalTypes[signal.signalType];
        }
    }
    return result;
}

/** The distance of the end of a circuit on a track (where a circuit follows another) nearest to `distance`, within circuitEndReach, or null */
function nearestCircuitEnd(pieces, distance){
    let nearest = null;
    (pieces ?? []).forEach((piece, i) => {
        if(i && piece.circuit != pieces[i-1].circuit && Math.abs(piece.from - pieces[i-1].to) < 0.5
            && (nearest == null || Math.abs(piece.from - distance) < Math.abs(nearest - distance))) nearest = piece.from;
    });
    return nearest != null && Math.abs(nearest - distance) <= circuitEndReach ? nearest : null;
}

/**
 * A signal on its track: the side of the track is chosen (placeOnLeftWhenParallel) and it is moved back, away from where it looks, when it
 * collides with another signal (resolveCollision).
 * @param {object} wanted Placement facing the trains that it is for (side is chosen here)
 * @param {Array<{x, z}>} taken Positions of the other signals
 * @param {string} [signalType] 'entry', or 'exit' for a signal that lets trains out of a spur
 * @param {string} [name] Tooltip title
 * @returns {object|null} {placement, position, direction, signalType, name}, null when there is no free place
 */
function placeSignal(wanted, railTracks, taken, signalType = 'entry', name = signalTypes[signalType]){
    let placement = placeOnLeftWhenParallel(wanted, railTracks);
    placement = resolveCollision(placement, taken, 'closer');
    if(!placement) return null;
    return {placement, ...placementPoint(placement), signalType, name};
}

function addSignal(signals, signal){
    if(signal) signals.push(signal);
}

function signalMarker(signal){
    return {
        type: 'signal',
        signalType: signal.signalType,
        last: signal.last,
        state: signal.state,
        position: signal.position,
        direction: signal.direction,
        minZoom: 0.15,
        tooltip: `<h2>${signal.name}</h2>${signal.state ? 'State: ' + signal.state : ''}`,
        tooltipHitzone: {radius: 14},
    };
}

/**
 * The rule for entry signals, repeated for all of them until nothing changes. From an entry signal, one minimal block length is
 * traveled back (away from where it looks) and:
 * a) when a junction is found, the signal moves behind it: onto the plain track on the other side of the junction, onto each of the
 *    tracks when the junction splits there (the signal is one per track then), where the circuit ends;
 * b) when another entry signal for the same direction stands on a plain track on the way, this signal is merged with that one (removed).
 * (When the signal behind the junction is there already, this one is merged with it.) Signals that would have to cross a junction with no plain track behind it stay where they are.
 * The track that was traveled over on the way (between the old place of the signal and the new one, or the signal that it is merged with)
 * is a no ABS zone: stretches {railTrack, from, to} are added to `zones`.
 * @param {Array} entries Signals of placeSignal, changed in place
 * @param {Array} zones Stretches where no ABS signal is placed, added to
 */
function applyEntryRule(entries, {touching, usable, circuits, railTracks, zones}){
    const maxPasses = 50;
    const end = (railTrack, atEnd) => pointKey(atEnd ? railTrack.curves[railTrack.curves.length-1].end : railTrack.curves[0].start);
    // The signals on a track looking the way that leads to `key` (the end of the track that has that point), with their distance from it
    const lookingTo = (railTrack, key, exclude) => {
        const atEnd = end(railTrack, true) == key;
        const length = trackLengthOf(railTrack);
        return entries.filter(other => other != exclude && other.placement.railTrack == railTrack && other.placement.forward == atEnd)
            .map(other => atEnd ? length - other.placement.distance : other.placement.distance);
    };
    // Plain tracks behind the junction `junction`, entered at `key`, each as a placement looking at the junction
    const behind = (junction, key) => {
        if(!junction.curves.length) return [];
        const far = end(junction, end(junction, false) == key);
        if(far == key) return [];
        const result = [];
        for(let track of touching.get(far) ?? []){
            if(track == junction || track.isJunction || !usable(track)) continue;
            const atEnd = end(track, true) == far;
            if(atEnd == (end(track, false) == far)) continue;
            const length = trackLengthOf(track);
            const distance = atEnd ? length : 0;
            result.push({railTrack: track, forward: atEnd, distance: nearestCircuitEnd(circuits?.get(track), distance) ?? distance});
        }
        return result;
    };
    // Looks back from `key`, the end of `railTrack` that was left, `walked` meters from the signal
    const look = (signal, railTrack, key, walked, visited, path) => {
        const next = (touching.get(key) ?? []).filter(other => other != railTrack);
        const targets = [];
        for(let other of next) if(other.isJunction) targets.push(...behind(other, key));
        if(targets.length) return {targets, path};
        for(let other of next){
            if(other.isJunction || !usable(other) || visited.has(other) || !other.curves.length) continue;
            visited.add(other);
            const length = trackLengthOf(other);
            const near = lookingTo(other, key, signal).filter(distance => walked + distance <= minBlockLength);
            if(near.length){
                const closest = Math.min(...near);
                return {merge: true, path: [...path, end(other, true) == key ? {railTrack: other, from: length - closest, to: length} : {railTrack: other, from: 0, to: closest}]};
            }
            const far = end(other, end(other, false) == key);
            if(far == key || walked + length >= minBlockLength) continue;
            const found = look(signal, other, far, walked + length, visited, [...path, {railTrack: other, from: 0, to: length}]);
            if(found) return found;
        }
        return null;
    };
    for(let pass=0; pass<maxPasses; pass++){
        let changed = false;
        for(let signal of [...entries]){
            const {railTrack, forward, distance} = signal.placement;
            const length = trackLengthOf(railTrack);
            // On the same track, behind
            const sameTrack = entries.find(other => other != signal && other.placement.railTrack == railTrack && other.placement.forward == forward
                && (forward ? other.placement.distance < distance : other.placement.distance > distance)
                && Math.abs(other.placement.distance - distance) <= minBlockLength);
            const walked = forward ? distance : length - distance;
            const own = forward ? {railTrack, from: 0, to: distance} : {railTrack, from: distance, to: length};
            const found = sameTrack ? {merge: true, path: [{railTrack, from: Math.min(distance, sameTrack.placement.distance), to: Math.max(distance, sameTrack.placement.distance)}]}
                : walked < minBlockLength ? look(signal, railTrack, end(railTrack, !forward), walked, new Set([railTrack]), [own]) : null;
            if(!found) continue;
            const others = entries.filter(other => other != signal);
            if(found.targets){
                const moved = [];
                let same = 0; // targets that have such a signal already
                for(let target of found.targets){
                    // Another signal on that track looking the same way, close, is the same signal
                    if(others.some(other => other.placement.railTrack == target.railTrack && other.placement.forward == target.forward
                        && Math.abs(other.placement.distance - target.distance) < collisionDistance)){
                        same++;
                        continue;
                    }
                    const placed = placeSignal(target, railTracks, [...others, ...moved].map(other => other.position), signal.signalType, signal.name);
                    if(placed) moved.push(placed);
                }
                if(!moved.length && !same) continue;
                zones.push(...found.path);
                for(let target of found.targets){
                    // From the junction to the new place, looking to the junction means the junction is at the end of the track
                    const trackLength = trackLengthOf(target.railTrack);
                    zones.push(target.forward ? {railTrack: target.railTrack, from: target.distance, to: trackLength} : {railTrack: target.railTrack, from: 0, to: target.distance});
                }
                entries.splice(entries.indexOf(signal), 1, ...moved);
            }
            else{
                entries.splice(entries.indexOf(signal), 1);
                zones.push(...found.path);
            }
            changed = true;
        }
        if(!changed) break;
    }
}

function trackLengthOf(railTrack){
    return railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
}

// ---- Helpers ----

/** A placement is {railTrack, distance, forward, side}: meters from the start of the track, whether the signal faces the direction
 * from the start of the track to its end, and the side of the track it stands on ('right' or 'left', seen along its direction). */

/** Meters from the middle of the track to where a signal or sign stands */
const sideOffset = shuntingLimitSignOffset;

/** Signs and signals closer to each other than this collide, in meters */
export const collisionDistance = 8;

/** The step and the reach of the search for a free place along a track, in meters */
const collisionStep = 1;
const collisionReach = 200;

/** Parallel tracks: within this distance sideways, this angle of each other, and this height difference */
const parallelDistance = 10;
const parallelAngle = 5;
const parallelHeight = 2.5;

/** World position and unit direction (the direction the signal faces) of a placement */
export function placementPoint(placement){
    const {railTrack, distance, forward, side} = placement;
    let left = Math.max(0, Math.min(distance, trackLengthOf(railTrack)));
    for(let i=0; i<railTrack.curves.length; i++){
        const curve = railTrack.curves[i];
        if(left > curve.length && i < railTrack.curves.length - 1){
            left -= curve.length;
            continue;
        }
        left = Math.min(left, curve.length);
        const t = Bezier.distanceToT(curve.start, curve.h1, curve.h2, curve.end, left, curve.length);
        const point = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, t);
        const velocity = Bezier.evaluateVelocity(curve.start, curve.h1, curve.h2, curve.end, t);
        const speed = Math.hypot(velocity.x, velocity.z) || 1;
        const sign = forward ? 1 : -1;
        const direction = {x: sign*velocity.x/speed, z: sign*velocity.z/speed};
        // Right of the direction is (z, -x), left is (-z, x)
        const side_ = side == 'left' ? -1 : 1;
        return {
            position: {x: point.x + side_*direction.z*sideOffset, y: point.y, z: point.z - side_*direction.x*sideOffset},
            direction,
        };
    }
    return null;
}

/**
 * Moves a signal or sign along its track (never sideways) until it collides with none of the others, with the helper of signalcircuits.js.
 * @param {object} placement
 * @param {Array<{x, z}>} others World positions of the signals and signs already placed
 * @param {'further'|'closer'} mode 'further' moves it in the direction the signal faces, 'closer' moves it back against it
 * @returns {object|null} The placement, moved when it had to be, or null when there is no free place on the track within reach
 */
export function resolveCollision(placement, others, mode = 'further'){
    const direction = (placement.forward ? 1 : -1) * (mode == 'closer' ? -1 : 1);
    const at = moveUntilClear(placement.distance, direction, distance => {
        const {position} = placementPoint({...placement, distance});
        return others.some(other => Math.hypot(other.x - position.x, other.z - position.z) < collisionDistance);
    }, {min: 0, max: trackLengthOf(placement.railTrack), reach: collisionReach, step: collisionStep});
    return at == null ? null : {...placement, distance: at};
}

/**
 * Chooses the side of the track a signal stands on: left when the track runs parallel to others and is the leftmost of them
 * (so never in the gap between two tracks), right otherwise.
 * @param {object} placement
 * @param {Array} railTracks
 * @returns {object} The placement with `side` set
 */
export function placeOnLeftWhenParallel(placement, railTracks){
    const {position, direction} = placementPoint({...placement, side: 'right'});
    const middle = {x: position.x - direction.z*sideOffset, z: position.z + direction.x*sideOffset}; // back on the track
    const height = position.y;
    const leftOf = {x: -direction.z, z: direction.x};
    let parallel = 0;
    let leftmost = true;
    for(let other of railTracks){
        if(other == placement.railTrack || other.isTurntable) continue;
        const found = nearestParallel(other, middle, direction, height);
        if(!found) continue;
        parallel++;
        if(found.sideways > 0) leftmost = false; // sideways is measured toward the left of the placement
    }
    const side = parallel >= 1 && leftmost ? 'left' : 'right';
    return {...placement, side};

    function nearestParallel(other, point, direction, height){
        let best = null;
        for(let curve of other.curves){
            if(Math.hypot(curve.start.x - point.x, curve.start.z - point.z) > curve.length + parallelDistance + 1) continue;
            // A point every 2 meters or so: with fewer a track on the other side of a long curve is missed, and the side flips along the track
            const samples = Math.max(8, Math.ceil(curve.length/2));
            for(let i=0; i<=samples; i++){
                const t = i/samples;
                const p = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, t);
                const dx = p.x - point.x, dz = p.z - point.z;
                const sideways = dx*leftOf.x + dz*leftOf.z;
                const ahead = dx*direction.x + dz*direction.z;
                if(Math.abs(sideways) > parallelDistance || Math.abs(ahead) > parallelDistance || Math.abs(sideways) < 0.5) continue;
                if(Math.abs(p.y - height) > parallelHeight) continue;
                const v = Bezier.evaluateVelocity(curve.start, curve.h1, curve.h2, curve.end, t);
                const speed = Math.hypot(v.x, v.z) || 1;
                const cos = Math.abs((v.x*direction.x + v.z*direction.z)/speed);
                if(Math.acos(Math.min(1, cos))*180/Math.PI > parallelAngle) continue;
                if(!best || Math.abs(sideways) < Math.abs(best.sideways)) best = {sideways};
            }
        }
        return best;
    }
}
