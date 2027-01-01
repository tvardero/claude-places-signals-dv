'use strict';

/*
 * Where signals stand, by these rules for outside stations (inside them: to be decided):
 * - Spurs get none, neither inside nor on their exit to the mainline.
 * - One stands before every post entry.
 * - Inside posts, a road at least a train long has one at both of its ends.
 * - One stands at every station entry.
 * - Then entry signals with less than a minimal block of track before them are dropped, and those inside posts with
 *   less than a train length of it.
 * Places where these rules cannot be met, or work against each other, are returned as problems.
 */

import {StationMap} from './stationmap.js';
import {mastWidth} from './variables.js';

/** How far past the place a signal protects tracks count as the way ahead, not as ones to stay clear of. */
const aheadReach = 15;
const step = 0.5;
/** How far back from its node the place where a signal is clear is looked for. */
const searchReach = 300;

export function placeSignals(map){
    const layout = map.layout;
    const v = map.variables;
    const side = v.trainWidth/2 + v.mastOffset + mastWidth/2;
    const unsignalled = t => map.tracks[t].category == 'Spur' || map.tracks[t].category == 'Abandoned';
    const signals = new Map();
    /** How far before its node the signal of each track and node stands. */
    const back = new Map();
    /** The same for the signal on the way back from a track and node, which may stand on an earlier track. */
    const depth = new Map();
    const problems = [];

    const cells = new Map();
    const cell = (x, z) => `${Math.floor(x/8)},${Math.floor(z/8)}`;
    layout.tracks.forEach((track, t) => {
        for(const p of track.points){
            const key = cell(p.x, p.z);
            if(!cells.has(key)) cells.set(key, []);
            cells.get(key).push([t, p]);
        }
    });
    /** Whether a track not among `own` comes this close. */
    const near = (at, y, reach, own) => {
        for(let i=-1; i<=1; i++){
            for(let j=-1; j<=1; j++){
                for(const [t, p] of cells.get(cell(at.x+i*8, at.z+j*8)) ?? []){
                    if(!own.has(t) && Math.abs(p.y-y) < 4 && Math.hypot(p.x-at.x, p.z-at.z) < reach) return true;
                }
            }
        }
        return false;
    };

    /** The tracks a train goes on to from this one past this node, as far as matters for clearance. */
    const ahead = (from, node) => {
        const found = new Set();
        const follow = (track, at, travelled) => {
            for(const next of map.touching[at]){
                if(found.has(next) || !map.canPass(at, track, next)) continue;
                found.add(next);
                const total = travelled + map.length[next];
                if(total < aheadReach) follow(next, map.other(next, at), total);
            }
        };
        follow(from, node, 0);
        return found;
    };

    /** The point and direction of travel this far before the node a track is run towards. */
    const pointBefore = (t, node, distance) => {
        const points = map.ends[t][0] == node ? layout.tracks[t].points : layout.tracks[t].points.toReversed();
        let left = distance;
        for(let i=1; i<points.length; i++){
            const a = points[i-1], b = points[i];
            const length = Math.hypot(b.x-a.x, b.z-a.z);
            if(left <= length || i == points.length-1){
                const u = length ? Math.min(left/length, 1) : 0;
                const dx = (a.x-b.x)/(length || 1), dz = (a.z-b.z)/(length || 1);
                return {x: a.x + (b.x-a.x)*u, y: a.y + (b.y-a.y)*u, z: a.z + (b.z-a.z)*u, dx, dz};
            }
            left -= length;
        }
    };

    /**
     * Puts signals before a node, for trains on this track running towards it. The destined spot is the first place,
     * going back, where the train is clear of other tracks and so is the mast on its right. The signal stands the backoff
     * from there. Where the track ends first, each way leading to it is followed.
     */
    const stand = (first, node, rule) => {
        if(unsignalled(first)){
            if(map.tracks[first].category == 'Spur' && rule == 'before a post entry'){
                const at = pointBefore(first, node, 0);
                problems.push({x: at.x, z: at.z, text: 'Post entry from a spur: "before every post entry" against "spurs are not signalled"'});
            }
            return;
        }
        const own = ahead(first, node);

        const goBack = (t, to, travelled, path, spot) => {
            const onPath = new Set([...path, t]);
            const passed = new Set([...own, ...onPath]);
            const from = map.other(t, to);
            const previous = map.touching[from].filter(o => !onPath.has(o) && !unsignalled(o) && map.canPass(from, t, o));
            // A way back leading on from this track is not a neighbour of it.
            const behind = new Set([...passed, ...ahead(t, from)]);
            const end = travelled + map.length[t];
            const place = d => {
                const at = pointBefore(t, to, d-travelled);
                return {at, mast: {x: at.x + at.dz*side, z: at.z - at.dx*side}};
            };
            const put = (d, why) => {
                const {at, mast} = place(d);
                depth.set(first+','+node, Math.max(depth.get(first+','+node) ?? 0, d));
                add(t, to, mast, at, rule, why, d-travelled);
            };

            for(let d=travelled; d <= end; d += step){
                const {at, mast} = place(d);
                const clear = !near(at, at.y, v.trainWidth, behind) && !near(mast, at.y, side - 0.2, onPath);
                if(clear) spot ??= d;
                if(spot === null){
                    if(d > searchReach) return put(d, `no place clear of other tracks within ${searchReach} m`);
                    continue;
                }
                if(clear && d >= spot + v.mastBackoffMin && d <= spot + v.mastBackoffMax) return put(d);
                if(d + step > spot + v.mastBackoffMax){
                    return put(d, `not clear of other tracks between ${v.mastBackoffMin} and ${v.mastBackoffMax} m from where it first is`);
                }
            }

            if(!previous.length) return put(end, 'the track ends before a clear place');
            for(const o of previous) goBack(o, from, end, onPath, spot);
        };
        goBack(first, node, 0, new Set(), null);
    };

    const add = (track, node, mast, at, rule, why, before) => {
        const key = track+','+node;
        if(signals.has(key)) return;
        back.set(key, before);
        signals.set(key, {
            kind: 'mast', heads: 1, x: +mast.x.toFixed(2), z: +mast.z.toFixed(2),
            heading: +(Math.atan2(at.dx, at.dz)*180/Math.PI).toFixed(1), track: layout.tracks[track].name, rule,
            note: why,
        });
    };

    /** How long the track behind a signal is, up to the previous switch or the end of the line. */
    const trackBefore = (track, node, distance) => {
        let total = Math.max(map.length[track] - distance, 0);
        const seen = new Set([track]);
        let t = track, at = map.other(track, node);
        for(;;){
            const next = map.touching[at].filter(o => o != t);
            if(next.length != 1 || seen.has(next[0])) return total;
            t = next[0];
            seen.add(t);
            total += map.length[t];
            at = map.other(t, at);
        }
    };

    const post = t => map.tracks[t].post;
    for(let node=0; node<map.nodes; node++){
        for(const from of map.touching[node]){
            const info = map.tracks[from];
            if(!StationMap.openLine(info)) continue;
            for(const to of map.touching[node]){
                if(!map.canPass(node, from, to)) continue;
                if(post(to) >= 0 && post(from) != post(to)) stand(from, node, 'before a post entry');
                if(StationMap.inStation(map.tracks[to])) stand(from, node, 'station entry');
            }
        }
    }

    // Roads: post tracks joined end to end, between switches.
    const roads = [];
    const done = new Set();
    for(let first=0; first<map.count; first++){
        if(post(first) < 0 || done.has(first)) continue;
        const road = [first];
        const ends = [];
        done.add(first);
        for(const start of map.ends[first]){
            let t = first, node = start;
            for(;;){
                const next = map.touching[node].filter(o => o != t);
                if(next.length != 1 || post(next[0]) < 0 || done.has(next[0])) break;
                t = next[0];
                road.push(t);
                done.add(t);
                node = map.other(t, node);
            }
            ends.push([t, node]);
        }
        if(map.sum(road) < v.trainLength) continue;
        const signalled = ends.filter(([t, node]) => map.touching[node].some(o => map.canPass(node, t, o)));
        for(const [t, node] of signalled) stand(t, node, 'end of a post road that holds a train');
        roads.push({road, signalled});
    }

    // The checks after placing: a signal with too little track before it is dropped.
    const dropped = new Map();
    for(const [key, signal] of signals){
        const [track, node] = key.split(',').map(Number);
        const inside = signal.rule == 'end of a post road that holds a train';
        const needed = inside ? v.trainLength : v.minBlockLength;
        const length = trackBefore(track, node, back.get(key));
        signal.trackBefore = Math.round(length);
        if(length >= needed) continue;
        dropped.set(key, {x: signal.x, z: signal.z, track: signal.track,
            reason: `${signal.rule}: ${Math.round(length)} m of track before it, less than ${inside ? 'a train' : 'a minimal block'} (${needed} m)`});
        signals.delete(key);
        back.delete(key);
    }

    let number = 0;
    for(const signal of signals.values()){
        signal.name = `S${++number}`;
        if(signal.note) problems.push({x: signal.x, z: signal.z, text: `${signal.name}: ${signal.note}`});
    }

    for(const {road, signalled} of roads){
        const standing = signalled.filter(([t, node]) => !dropped.has(t+','+node));
        const room = standing.reduce((left, [t, node]) => left - (depth.get(t+','+node) ?? 0), map.sum(road));
        if(standing.length && room < v.trainLength){
            const points = layout.tracks[road[0]].points;
            const middle = points[Math.floor(points.length/2)];
            problems.push({x: middle.x, z: middle.z,
                text: `Post road ${Math.round(map.sum(road))} m long has ${Math.round(room)} m past its signals, less than a train`});
        }
    }

    // Two signals for the same direction closer than a train: a train held at the second still stands past the first.
    for(const [key, signal] of signals){
        const [track, node] = key.split(',').map(Number);
        let shortest = null;
        const follow = (t, at, travelled, seen) => {
            for(const next of map.touching[at]){
                if(seen.has(next) || !map.canPass(at, t, next)) continue;
                const to = map.other(next, at);
                const other = back.get(next+','+to);
                if(other !== undefined){
                    const apart = travelled + map.length[next] - other;
                    if(apart < v.trainLength && (!shortest || apart < shortest.apart)){
                        shortest = {apart, name: signals.get(next+','+to).name};
                    }
                }else if(travelled + map.length[next] < v.trainLength + v.mastBackoffMax){
                    follow(next, to, travelled + map.length[next], new Set([...seen, next]));
                }
            }
        };
        follow(track, node, back.get(key), new Set([track]));
        if(shortest){
            problems.push({x: signal.x, z: signal.z,
                text: `${signal.name}: next signal ${shortest.name} is only ${Math.round(shortest.apart)} m ahead, less than a train`});
        }
    }

    return {signals: [...signals.values()], skipped: [...dropped.values()], problems};
}
