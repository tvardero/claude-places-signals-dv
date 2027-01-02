'use strict';

/*
 * Where signals stand. Outside stations:
 * - Spurs get none, neither inside nor on their exit to the mainline.
 * - One stands before every post entry.
 * - Inside posts, a road at least a train long has one at both of its ends.
 * - One stands at every station entry.
 * - Then entry signals with less than a minimal block of track before them are dropped, and those inside posts with
 *   less than a train length of it.
 * Inside stations:
 * - Every segment at least as long as a passthrough track of a mainline named yard or passthrough track is signalled
 *   at both ends. Switches and crossings cut a track into segments.
 * - Switches on the mainline are signalled, except a station's entry switches and yard switches. Exits from other tracks
 *   onto the mainline and all rail crossings are signalled.
 * - On the mainline a signal with less than a train length of track before it is dropped, or on a named yard or
 *   passthrough track with less than a passthrough track length. Off the mainline one with less than a locomotive
 *   length moves back until it has that much.
 * - Signals off the mainline are dwarfs. A mainline one is a dwarf where a mast has no room and either the track behind
 *   it leads to a dead end or trains run at medium speed or less up to the next signal.
 * - Anywhere, a signal with another for the same direction behind it on the track, with no switch between and within
 *   the length its check looks at, is dropped.
 * Distants and intermediate signals of the open line are added last, by blocks.js.
 * Places where these rules cannot be met, or work against each other, are returned as problems.
 */

import {StationMap} from './stationmap.js';
import {findCrossings, distance as between} from './layout.js';
import {placeBlockSignals} from './blocks.js';
import {mastWidth, dwarfWidth} from './variables.js';

/** How far past the place a signal protects tracks count as the way ahead, not as ones to stay clear of. */
const aheadReach = 15;
const step = 0.5;
/** How far back from its node the place where a signal is clear is looked for. */
const searchReach = 300;
/** How far past where a train is clear a signal inside a station may go to be clear itself. */
const roomReach = 30;
/** How far back a signal inside a station may be moved. */
const moveReach = 1000;
/** Signals of one direction this near each other on a track are one. */
const sameSignal = 3;
/** Signals of one direction following each other this closely are a double. */
const doubleReach = 10;
/** The highest speed that is still medium. */
const mediumSpeed = 59;

export function placeSignals(map){
    const layout = map.layout;
    const v = map.variables;
    const side = v.trainWidth/2 + v.mastOffset + mastWidth/2;
    const unsignalled = t => map.tracks[t].category == 'Spur' || map.tracks[t].category == 'Abandoned';
    /** The signals by track and the node they face, each with how far before that node it stands. */
    const standing = new Map();
    const dropped = [];
    /** How far back the signals placed from a track and node stand, which may be on an earlier track. */
    const depth = new Map();
    const problems = [];
    const crossings = new Map();
    for(const c of findCrossings(layout)){
        if(!crossings.has(c.track)) crossings.set(c.track, []);
        crossings.get(c.track).push(c.distance);
    }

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

    /** How far the crossings of a track are before the node it is run towards. */
    const crossingsBefore = (t, node) =>
        (crossings.get(t) ?? []).map(c => map.ends[t][0] == node ? c : map.length[t]-c);

    /**
     * How long the track behind a signal is, up to the previous switch, the end of the line or, where they count, the
     * previous rail crossing.
     */
    const trackBefore = (track, node, distance, withCrossings, passed = new Set()) => {
        const seen = new Set([track]);
        let t = track, to = node, from = distance, total = 0;
        for(;;){
            passed.add(t);
            const behind = withCrossings ? crossingsBefore(t, to).filter(c => c > from) : [];
            if(behind.length) return total + Math.min(...behind) - from;
            total += Math.max(map.length[t] - from, 0);

            const at = map.other(t, to);
            const next = map.touching[at].filter(o => o != t);
            if(next.length != 1 || seen.has(next[0])) return total;
            // Going back, the next track is run towards the node it shares with this one.
            to = at;
            t = next[0];
            seen.add(t);
            from = 0;
        }
    };

    /**
     * How far back from a signal a train stays clear of other tracks: up to where the legs of the switch behind it, or a
     * track crossing it, come too near, or where the track before it ends.
     */
    const clearBefore = (track, node, distance) => {
        const passed = new Set();
        const length = trackBefore(track, node, distance, true, passed);

        const stretch = [...passed];
        const last = stretch[stretch.length-1];
        const far = stretch.length > 1
            ? map.other(last, map.ends[stretch[stretch.length-2]].find(n => map.ends[last].includes(n)))
            : map.other(track, node);
        const own = new Set([...passed, ...ahead(last, far), ...ahead(track, node)]);

        let t = track, to = node, from = distance;
        for(let back=0, i=0; back<length; back+=step, from+=step){
            while(from > map.length[t] && i+1 < stretch.length){
                from -= map.length[t];
                to = map.other(t, to);
                t = stretch[++i];
            }
            const at = pointBefore(t, to, from);
            if(near(at, at.y, v.trainWidth, own)) return back;
        }
        return length;
    };

    /** How much track a signal inside a station needs before it. */
    const mainlineNeeds = (t, onMain) => !onMain ? v.locoLength
        : map.isNamedYard(t) || map.isPassthrough(t) ? v.passthroughLength : v.trainLength;

    const isThere = (t, to, d) => (standing.get(t+','+to) ?? []).some(s => Math.abs(s.d - d) < sameSignal);

    const add = (t, to, d, dwarf, rule, why, mast, at, extra) => {
        if(isThere(t, to, d)) return;
        const key = t+','+to;
        if(!standing.has(key)) standing.set(key, []);
        standing.get(key).push({t, to, d, signal: {
            kind: dwarf ? 'dwarf' : 'mast', heads: 1, x: +mast.x.toFixed(2), z: +mast.z.toFixed(2),
            heading: +(Math.atan2(at.dx, at.dz)*180/Math.PI).toFixed(1), track: layout.tracks[t].name, rule,
            restricting: rule != 'before a post entry' && rule != 'end of a post road that holds a train',
            note: why,
        }, ...extra});
    };

    /** How far from the middle of its track a signal stands. */
    const sideOf = dwarf => dwarf ? v.trainWidth/2 + v.dwarfOffset + dwarfWidth/2 : side;

    /**
     * Puts signals before a node, for trains on this track running towards it. The destined spot is the first place,
     * going back, where the train is clear of other tracks. The signal stands there, or as soon after as it is clear of
     * them too. Where the track ends first, each way leading to it is followed.
     *
     * Outside stations they are masts. Inside them, `start` is how far before the node to begin, the kind follows from the
     * mainline, and the track before the signal is checked.
     */
    /**
     * How far past a node a train on this track comes to a switch: nothing if the node is one. Infinity if the track
     * ends first, and the minimal junction clearance or more if the switch is at least that far.
     */
    const switchAhead = (track, node) => {
        const seen = new Set([track]);
        let t = track, at = node, distance = 0;
        while(map.touching[at].length == 2 && distance < v.minJunctionClearance){
            const next = map.touching[at].find(o => o != t);
            if(seen.has(next)) break;
            seen.add(next);
            distance += map.length[next];
            t = next;
            at = map.other(next, at);
        }
        return map.touching[at].length > 2 || distance >= v.minJunctionClearance ? distance : Infinity;
    };

    const stand = (first, node, rule, {inside = false, start = 0, forceDwarf = false} = {}) => {
        if(unsignalled(first)){
            if(map.tracks[first].category == 'Spur' && rule == 'before a post entry'){
                const at = pointBefore(first, node, 0);
                problems.push({x: at.x, z: at.z, text: 'Post entry from a spur: "before every post entry" against "spurs are not signalled"'});
            }
            return;
        }
        const own = ahead(first, node);
        const seen = new Set();

        const goBack = (t, to, travelled, path, spot, least) => {
            const visit = [t, to, Math.round(travelled), Math.round(least), spot === null ? '' : Math.round(spot)].join();
            if(seen.has(visit)) return;
            seen.add(visit);

            const onPath = new Set([...path, t]);
            const passed = new Set([...own, ...onPath]);
            const from = map.other(t, to);
            const previous = map.touching[from].filter(o => !onPath.has(o) && !unsignalled(o) && map.canPass(from, t, o));
            // A way back leading on from this track is not a neighbour of it.
            const behind = new Set([...passed, ...ahead(t, from)]);
            const end = travelled + map.length[t];
            const onMain = map.tracks[t].mainline;
            const dwarf = forceDwarf || (inside && !onMain);
            const offset = sideOf(dwarf);
            const place = d => {
                const at = pointBefore(t, to, d-travelled);
                return {at, mast: {x: at.x + at.dz*offset, z: at.z - at.dx*offset}};
            };
            /** Places it, or gives how far back to look on if the track before it is too short. */
            const put = (d, why) => {
                const {at, mast} = place(d);
                if(inside){
                    let length = trackBefore(t, to, d-travelled, true);
                    // Off the mainline the locomotive has to stand clear of the switch or crossing behind it too.
                    if(!onMain) length = clearBefore(t, to, d-travelled);
                    const needed = mainlineNeeds(t, onMain);
                    if(length < needed){
                        if(!onMain) return d + length + step;
                        dropped.push({x: mast.x, z: mast.z, track: layout.tracks[t].name,
                            reason: `${rule}: ${Math.round(length)} m of mainline track before it, less than ${needed} m`});
                        return null;
                    }
                }
                depth.set(first+','+node, Math.max(depth.get(first+','+node) ?? 0, d));
                add(t, to, d-travelled, dwarf, rule, why, mast, at, {inside, onMain, crowded: !!why, origin: [first, node, start]});
                return null;
            };

            for(let d=Math.max(travelled, least); d <= end; d += step){
                const {at, mast} = place(d);
                const trainClear = !near(at, at.y, v.trainWidth, behind);
                // Inside stations tracks run side by side: the mast's box must stay out of the room of the train on the next one.
                // Outside them a little overlap is let pass.
                const room = inside ? v.trainWidth/2 + (dwarf ? dwarfWidth : mastWidth)/2 : offset - 0.2;
                const clear = trainClear && !near(mast, at.y, room, onPath);
                // Outside stations the destined spot has room for the mast too.
                if(inside ? trainClear : clear) spot ??= d;
                let why, here = false;
                if(spot === null){
                    if(d > (inside ? moveReach : searchReach)) here = !!(why = 'no place clear of other tracks');
                }else if(clear && d <= spot + roomReach){
                    here = true;
                }else if(d + step > spot + roomReach){
                    here = !!(why = `${dwarf ? 'dwarf' : 'mast'} has no room beside the track within ${roomReach} m of where the train is clear`);
                }
                if(!here) continue;

                const further = put(d, why);
                if(further === null) return;
                // Too little track before it: look again from behind the switch or crossing.
                least = further;
                spot = null;
                d = further - step;
                if(further > moveReach) break;
            }

            if(previous.length && end < moveReach){
                for(const o of previous) goBack(o, from, end, onPath, spot, least);
            }else if(!inside){
                put(end, 'the track ends before a clear place');
            }else{
                const {mast} = place(end);
                dropped.push({x: mast.x, z: mast.z, track: layout.tracks[t].name, reason: `${rule}: no place with enough track before it`});
                problems.push({x: mast.x, z: mast.z, text: `${rule}: no place with enough track before it`});
            }
        };
        goBack(first, node, 0, new Set(), null, Math.max(start, v.minJunctionClearance - switchAhead(first, node)));
    };

    const post = t => map.tracks[t].post;
    const inStation = t => StationMap.inStation(map.tracks[t]);
    for(let node=0; node<map.nodes; node++){
        for(const from of map.touching[node]){
            const info = map.tracks[from];
            if(!StationMap.openLine(info)) continue;
            for(const to of map.touching[node]){
                if(!map.canPass(node, from, to)) continue;
                if(post(to) >= 0 && post(from) != post(to)) stand(from, node, 'before a post entry');
                if(inStation(to)) stand(from, node, 'station entry');
            }
        }
    }

    /** Tracks joined end to end, between switches, and for each of its ends the last track and node. */
    const road = (first, done, may) => {
        const tracks = [first];
        const ends = [];
        done.add(first);
        for(const start of map.ends[first]){
            let t = first, node = start;
            for(;;){
                const next = map.touching[node].filter(o => o != t);
                if(next.length != 1 || !may(next[0]) || done.has(next[0])) break;
                t = next[0];
                tracks.push(t);
                done.add(t);
                node = map.other(t, node);
            }
            ends.push([t, node]);
        }
        return {tracks, ends};
    };
    const leads = (t, node) => map.touching[node].some(o => map.canPass(node, t, o));

    // Roads of posts.
    const roads = [];
    const done = new Set();
    for(let first=0; first<map.count; first++){
        if(post(first) < 0 || done.has(first)) continue;
        const {tracks, ends} = road(first, done, t => post(t) >= 0);
        if(map.sum(tracks) < v.trainLength) continue;
        const signalled = ends.filter(([t, node]) => leads(t, node));
        for(const [t, node] of signalled) stand(t, node, 'end of a post road that holds a train');
        roads.push({road: tracks, signalled});
    }

    // The checks of the signals outside stations: one with too little track before it is dropped.
    for(const [key, list] of standing){
        standing.set(key, list.filter(({t, to, d, signal}) => {
            const inPost = signal.rule == 'end of a post road that holds a train';
            const needed = inPost ? v.trainLength : v.minBlockLength;
            const length = trackBefore(t, to, d, false);
            signal.trackBefore = Math.round(length);
            if(length >= needed) return true;
            dropped.push({x: signal.x, z: signal.z, track: signal.track, key,
                reason: `${signal.rule}: ${Math.round(length)} m of track before it, less than ${inPost ? 'a train' : 'a minimal block'} (${needed} m)`});
            return false;
        }));
    }

    // Named yard and passthrough tracks of the mainline. Switches and crossings cut one into segments, and each segment
    // at least as long as a passthrough track is signalled.
    const passthrough = t => inStation(t) && map.tracks[t].mainline && map.isPassthrough(t);
    const segments = [];
    const cut = new Set();
    for(let first=0; first<map.count; first++){
        const name = layout.tracks[first].name;
        const same = map.isNamedYard(first)
            ? t => layout.tracks[t].name == name && inStation(t) && map.tracks[t].mainline
            : passthrough;
        if(!(map.isNamedYard(first) || map.isPassthrough(first)) || !same(first) || cut.has(first)) continue;
        const {ends} = road(first, cut, same);

        // From one end of the road to the other, each end of a segment with how far it is before the node faced.
        const [t0, node0] = ends[0];
        let t = t0, towards = node0, length = 0;
        let open = {t: t0, node: node0, start: 0};
        for(;;){
            const ahead = map.other(t, towards);
            const inside = crossingsBefore(t, towards).sort((a, b) => a-b);
            let at = 0;
            for(const c of inside){
                segment(open, {t, node: ahead, start: map.length[t]-c}, length + c - at);
                open = {t, node: towards, start: c};
                length = 0;
                at = c;
            }
            length += map.length[t] - at;
            const next = map.touching[ahead].filter(o => o != t);
            if(next.length != 1 || !same(next[0])) break;
            t = next[0];
            towards = ahead;
        }
        segment(open, {t, node: map.other(t, towards), start: 0}, length);

        function segment(from, to, length){
            if(length >= v.passthroughLength) segments.push([from, to]);
        }
    }
    for(const ends of segments){
        for(const {t, node, start} of ends){
            if(leads(t, node) || start) stand(t, node, 'mainline yard or passthrough track', {inside: true, start});
        }
    }

    /** Whether the way from a switch along one of its tracks gets to the open line before any other switch. */
    const toOpenLine = (t, node) => {
        const seen = new Set();
        while(!seen.has(t)){
            if(!inStation(t)) return StationMap.openLine(map.tracks[t]);
            seen.add(t);
            node = map.other(t, node);
            const next = map.touching[node].filter(o => o != t);
            if(next.length != 1) return false;
            t = next[0];
        }
        return false;
    };
    const entrySwitch = node => map.touching[node].some(t => toOpenLine(t, node));
    const yardSwitch = node => map.switches.some(sw => sw.toe == node
        && sw.tracks.some(t => map.tracks[t].category == 'Yard' || map.tracks[t].category == 'ExtraYard'));

    // Switches on the mainline, and exits onto it.
    for(let node=0; node<map.nodes; node++){
        const isSwitch = map.touching[node].length > 2;
        for(const from of map.touching[node]){
            if(!inStation(from)) continue;
            const main = map.tracks[from].mainline;
            // A station's entry switches have the entry signals, and yard switches get none.
            if(main && (!isSwitch || entrySwitch(node) || yardSwitch(node))) continue;
            if(!map.touching[node].some(to => map.canPass(node, from, to) && map.tracks[to].mainline)) continue;
            stand(from, node, main ? 'switch on the mainline' : 'exit to the mainline', {inside: true});
        }
    }

    // Rail crossings of stations, on both tracks and from both sides.
    for(const [t, list] of crossings){
        if(!inStation(t)) continue;
        for(const c of list){
            stand(t, map.ends[t][1], 'rail crossing', {inside: true, start: map.length[t]-c});
            stand(t, map.ends[t][0], 'rail crossing', {inside: true, start: c});
        }
    }

    /** The signals for the same direction that a train comes to next, with the distance and the top speed on the way. */
    const nextSignals = (from, reach) => {
        const found = [];
        const ownList = standing.get(from.t+','+from.to).filter(s => s.d < from.d - sameSignal);
        if(ownList.length){
            const other = ownList.reduce((a, b) => a.d > b.d ? a : b);
            return [{other, apart: from.d - other.d, speed: layout.tracks[from.t].speed}];
        }
        const follow = (t, at, travelled, speed, seen) => {
            for(const next of map.touching[at]){
                if(seen.has(next) || !map.canPass(at, t, next)) continue;
                const to = map.other(next, at);
                const list = standing.get(next+','+to);
                const total = travelled + map.length[next];
                const top = Math.max(speed, layout.tracks[next].speed);
                if(list?.length){
                    const other = list.reduce((a, b) => a.d > b.d ? a : b);
                    found.push({other, apart: total - other.d, speed: top});
                }else if(total < reach){
                    follow(next, to, total, top, new Set([...seen, next]));
                }else{
                    found.push({other: null, apart: total, speed: top});
                }
            }
        };
        follow(from.t, from.to, from.d, layout.tracks[from.t].speed, new Set([from.t]));
        return found;
    };

    /** Whether every way back from a signal ends without getting to the open line. */
    const deadEndBehind = s => {
        const seen = new Set();
        const reachesLine = (t, node) => {
            if(StationMap.openLine(map.tracks[t])) return true;
            seen.add(t+','+node);
            const back = map.other(t, node);
            return map.touching[back].some(o => map.canPass(back, t, o) && !seen.has(o+','+back) && reachesLine(o, back));
        };
        return !reachesLine(s.t, s.to);
    };

    // A mainline mast without room is a dwarf where the track behind it leads to a dead end, or where trains run no
    // faster than medium speed up to the next signal.
    const slow = [...standing.values()].flat().filter(s => s.inside && s.onMain && s.crowded
        && (deadEndBehind(s) || nextSignals(s, moveReach).every(n => n.speed <= mediumSpeed)));
    for(const s of slow){
        const list = standing.get(s.t+','+s.to);
        list.splice(list.indexOf(s), 1);
        const [first, node, start] = s.origin;
        stand(first, node, s.signal.rule, {inside: true, start, forceDwarf: true});
    }

    // Two ways of finding places can put two signals for one direction side by side. The one outside stations stays, or
    // else the first a train comes to, which is the farther one from the switch.
    const remove = s => {
        const list = standing.get(s.t+','+s.to);
        if(list.includes(s)) list.splice(list.indexOf(s), 1);
    };
    for(const s of [...standing.values()].flat()){
        if(!standing.get(s.t+','+s.to).includes(s)) continue;
        for(const n of nextSignals(s, doubleReach)){
            if(!n.other || n.apart >= doubleReach) continue;
            if(s.inside && !n.other.inside){
                remove(s);
                break;
            }
            if(n.other.inside) remove(n.other);
        }
    }

    /**
     * The signals for the same direction behind this one on its track, up to the previous switch. Rail crossings do not
     * end the track here.
     */
    const behindOnTrack = s => {
        const stretch = new Set();
        trackBefore(s.t, s.to, s.d, false, stretch);
        const found = [];
        let to = s.to, from = s.d, previous = null, travelled = 0;
        for(const t of stretch){
            if(previous !== null){
                // Going back, a track is run towards the node it shares with the one before.
                to = map.other(previous, to);
                from = 0;
            }
            for(const other of standing.get(t+','+to) ?? []){
                if(other != s && other.d >= from) found.push({other, apart: travelled + other.d - from});
            }
            travelled += map.length[t] - from;
            previous = t;
        }
        return found;
    };

    // A signal with another one for the same direction behind it on the track, within the length its own check looks at,
    // is dropped for that one. Those farther back are settled first, so that a dropped signal drops no
    // other.
    const settled = new Set();
    const settle = s => {
        if(settled.has(s)) return;
        settled.add(s);
        behindOnTrack(s).forEach(({other}) => settle(other));
        // The length this signal's check looks at.
        const reach = s.inside ? mainlineNeeds(s.t, s.onMain)
            : s.signal.rule == 'end of a post road that holds a train' ? v.trainLength : v.minBlockLength;
        if(!behindOnTrack(s).some(n => n.apart <= reach)) return;
        remove(s);
        dropped.push({x: s.signal.x, z: s.signal.z, track: s.signal.track,
            reason: `${s.signal.rule}: another signal for the same direction stands behind it on the track`});
    };
    [...standing.values()].flat().forEach(settle);
    const all = [...standing.values()].flat();
    let number = 0;
    for(const {signal} of all){
        signal.name = `S${++number}`;
        if(signal.note) problems.push({x: signal.x, z: signal.z, text: `${signal.name}: ${signal.note}`});
    }

    for(const {road, signalled} of roads){
        const kept = signalled.filter(([t, node]) => !dropped.some(x => x.key == t+','+node));
        const room = kept.reduce((left, [t, node]) => left - (depth.get(t+','+node) ?? 0), map.sum(road));
        if(kept.length && room < v.trainLength){
            const points = layout.tracks[road[0]].points;
            const middle = points[Math.floor(points.length/2)];
            problems.push({x: middle.x, z: middle.z,
                text: `Post road ${Math.round(map.sum(road))} m long has ${Math.round(room)} m past its signals, less than a train`});
        }
    }

    // Two signals for the same direction closer than a train: a train held at the second still stands past the first.
    for(const s of all){
        let shortest = null;
        for(const n of nextSignals(s, v.trainLength + roomReach)){
            if(n.other && n.apart < v.trainLength && (!shortest || n.apart < shortest.apart)) shortest = n;
        }
        if(shortest){
            problems.push({x: s.signal.x, z: s.signal.z,
                text: `${s.signal.name}: next signal ${shortest.other.signal.name} is only ${Math.round(shortest.apart)} m ahead, less than a train`});
        }
    }

    // Several ways back can end at the same place.
    const once = list => [...new Map(list.map(x => [`${x.reason ?? x.text},${Math.round(x.x)},${Math.round(x.z)}`, x])).values()];

    // The signals of the open line: distants and intermediate ones.
    const homes = all.map(s => {
        const at = pointBefore(s.t, s.to, s.d);
        const points = layout.tracks[s.t].points;
        let point = 0;
        for(let i=1; i<points.length; i++){
            if(between(points[i], at) < between(points[point], at)) point = i;
        }
        return {...s, point, away: map.ends[s.t][0] == s.to};
    });
    const blocks = placeBlockSignals(map, homes, near);

    return {signals: [...all.map(s => s.signal), ...blocks], skipped: once(dropped), problems: once(problems)};
}
