'use strict';

/*
 * Block signals on the open line, ported from the mod's Placement/BlockPlanner.cs. A stretch of open line before a
 * signal is divided into blocks. The first and the last are at least a minimal block long, those between at least as
 * long, or half as long with four state block signalling.
 * - A stretch of one block has a distant as far before its signal as the largest distant distance, or closer, down to
 *   the smallest one, which it also keeps to every signal behind it.
 * - A stretch of two blocks has a distant where they meet.
 * - A longer one has an intermediate signal at every block boundary.
 * A line with signals for both directions is split once: the boundaries are the same places for both, with the signals
 * back to back, and the blocks of both are at least as long as said.
 */

import {distance} from './layout.js';
import {StationMap} from './stationmap.js';
import {mastWidth} from './variables.js';

/** Metres between the places on the line that a block signal may stand at. */
const step = 2;
/** How far behind a signal others and stations are looked for. */
const behindReach = 20000;

/**
 * @param {object} map - The station map.
 * @param {object[]} homes - The placed signals: {t, signal, point, away}, where `point` is the index into the track's
 * points and `away` tells whether going against its trains means going towards the end of the track.
 * @param {Function} near - Whether a track not among the given ones comes within a distance of a place.
 * @returns {object[]} The distants and the intermediate signals.
 */
export function placeBlockSignals(map, homes, near){
    const layout = map.layout;
    const v = map.variables;
    const found = [];
    const innerBlock = v.absStates == 4 ? v.minBlockLength/2 : v.minBlockLength;

    /** The points of the signals on each track, by the way they face. */
    const standing = new Map();
    const signalsOn = (track, away) => standing.get(track+','+away) ?? [];
    for(const s of homes){
        const key = s.t+','+s.away;
        if(!standing.has(key)) standing.set(key, []);
        standing.get(key).push(s.point);
    }

    /** The switch the trains of a signal come to, the side of it they arrive at, and how far that is. */
    const nextSwitch = s => {
        const way = new Set();
        let track = s.t, forward = map.ends[s.t][1] == s.to, ahead = s.d, travelled = 0;
        while(!way.has(track)){
            way.add(track);
            travelled += ahead;
            const next = forward ? layout.tracks[track].end : layout.tracks[track].start;
            if(next?.sw !== undefined) return {key: next.sw+','+next.port, travelled};
            if(next?.track === undefined) break;
            track = next.track;
            forward = next.trackStart;
            ahead = map.length[track];
        }
        return null;
    };
    // In the mod's order, by switch and side: of two directions sharing a line, the first one's places are split.
    const order = s => nextSwitch(s)?.key.split(',').map(Number) ?? [-1, 0];
    homes = homes.map(home => ({home, key: order(home)}))
        .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1])
        .map(x => x.home);
    // Of several signals before one switch, the nearest to it is the switch's own. The others are advance signals.
    const sides = homes.map(nextSwitch);
    const nearest = new Map();
    sides.forEach((side, i) => {
        if(side && (!nearest.has(side.key) || side.travelled < sides[nearest.get(side.key)].travelled)) nearest.set(side.key, i);
    });
    const advance = i => sides[i] !== null && nearest.get(sides[i].key) != i;
    const advanced = new Set(homes.map((s, i) => advance(i) ? sides[i].key : null));

    const isSpur = from => {
        let {track, start} = from;
        const seen = new Set();
        while(!seen.has(track)){
            seen.add(track);
            if(map.tracks[track].category == 'Spur') return true;
            const next = start ? layout.tracks[track].end : layout.tracks[track].start;
            if(next?.track === undefined) break;
            track = next.track;
            start = next.trackStart;
        }
        return false;
    };

    /**
     * The track on the other side of a switch, if it is the only way a train can have come from and no signal stands
     * before it there.
     */
    const through = at => {
        const ports = layout.switches[at.sw].ports;
        const otherLegs = ports.map((p, i) => i).filter(i => i > 0 && i != at.port && !isSpur(ports[i]));
        // Out of the stem, a train may have come from either leg. Out of a leg, it might as well have taken another one.
        if(otherLegs.length != (at.port == 0 ? 1 : 0)) return null;
        const from = at.port == 0 ? otherLegs[0] : 0;
        return nearest.has(at.sw+','+from) ? null : ports[from];
    };

    /**
     * The open line a train comes over to reach the signal, from the signal backwards, as far as there is only one way:
     * up to the signal before, a junction, a station or the end of the track. Switches into spurs are passed.
     */
    const behind = signal => {
        const spots = [];
        /** The tracks of the stretch: how much of each is past the signal, and how far back the walk comes to it. */
        const tracks = [];
        const seen = new Set();
        let track = signal.t, away = signal.away, i = signal.point, walked = 0;
        /** How far back the switches on the way are, spur switches included. */
        const switches = [];

        while(StationMap.openLine(map.tracks[track]) && !seen.has(track+','+away)){
            seen.add(track+','+away);
            const points = layout.tracks[track].points;
            const taken = signalsOn(track, away);
            const from = walked;
            // How much of the track is nearer to the switch or end ahead than where the walk starts.
            const near = tracks.length ? 0
                : away ? lengthBetween(track, 0, signal.point) : lengthBetween(track, signal.point, points.length-1);
            let previous = points[i], blocked = false;

            for(; i >= 0 && i < points.length; i += away ? 1 : -1){
                walked += distance(previous, points[i]);
                previous = points[i];
                // Another signal for these trains ends the stretch.
                if(walked > step && taken.includes(i)){
                    blocked = true;
                    break;
                }
                if(!spots.length || walked - spots[spots.length-1].distance >= step){
                    spots.push({track, point: i, away, distance: walked});
                }
            }
            tracks.push({track, away, near, from});
            if(blocked) break;

            let next = away ? layout.tracks[track].end : layout.tracks[track].start;
            if(next?.sw !== undefined){
                switches.push(walked);
                const port = through(next);
                if(!port) break;
                track = port.track;
                away = port.start;
            }else if(next?.track !== undefined){
                track = next.track;
                away = next.trackStart;
            }else break;

            i = away ? 0 : layout.tracks[track].points.length-1;
        }

        return {spots, tracks, length: walked, switches, toSwitch: switches[0] ?? Infinity};
    };

    const lengthBetween = (track, from, to) => {
        const points = layout.tracks[track].points;
        let length = 0;
        for(let i=Math.min(from, to)+1; i<=Math.max(from, to); i++) length += distance(points[i-1], points[i]);
        return length;
    };

    /**
     * Follows every way back from a signal, nearest first, until `find` answers for a track: it is given the track, the
     * way the walk runs, the point it enters at and the distance there.
     */
    const back = (signal, find) => {
        const open = [{distance: 0, track: signal.t, away: signal.away, point: signal.point}];
        const seen = new Set();
        while(open.length){
            let first = 0;
            for(let i=1; i<open.length; i++){
                if(open[i].distance < open[first].distance) first = i;
            }
            const at = open.splice(first, 1)[0];
            if(at.distance > behindReach) break;
            if(at.distance > 0){
                if(seen.has(at.track+','+at.away)) continue;
                seen.add(at.track+','+at.away);
            }
            const result = find(at.track, at.away, at.point, at.distance);
            if(result !== null) return result;

            const points = layout.tracks[at.track].points;
            const total = at.distance + lengthBetween(at.track, at.point, at.away ? points.length-1 : 0);
            const add = (track, start) => open.push({distance: total, track, away: start,
                point: start ? 0 : layout.tracks[track].points.length-1});
            const next = at.away ? layout.tracks[at.track].end : layout.tracks[at.track].start;
            if(next?.sw !== undefined){
                layout.switches[next.sw].ports.forEach((port, i) => {
                    if((next.port == 0) != (i == 0)) add(port.track, port.start);
                });
            }else if(next?.track !== undefined) add(next.track, next.trackStart);
        }
        return null;
    };

    /** How far back the nearest signal for the same direction is. */
    const signalBehind = signal => back(signal, (track, away, point, travelled) => {
        const list = signalsOn(track, away)
            .filter(p => (away ? p >= point : p <= point) && (travelled > 0 || p != point))
            .map(p => travelled + lengthBetween(track, point, p));
        return list.length ? Math.min(...list) : null;
    }) ?? Infinity;

    /** The nearest station behind a signal, and how far back it begins. */
    const stationBehind = signal => back(signal, (track, away, point, travelled) => {
        const info = map.tracks[track];
        return StationMap.inStation(info) && info.station ? {name: info.station, distance: travelled} : null;
    });

    /** Where a signal beside a place of the line stands, facing its train on the train's right. */
    const beside = spot => {
        const points = layout.tracks[spot.track].points;
        const p = points[spot.point];
        const before = points[Math.max(spot.point-1, 0)];
        const after = points[Math.min(spot.point+1, points.length-1)];
        let x = after.x - before.x, z = after.z - before.z;
        if(!spot.away){
            x = -x;
            z = -z;
        }
        const size = Math.hypot(x, z);
        if(size < 1e-6) return null;
        const side = v.trainWidth/2 + v.mastOffset + mastWidth/2;
        return {x: p.x - z/size*side, y: p.y, z: p.z + x/size*side, heading: Math.atan2(-x, -z)*180/Math.PI};
    };

    /** Whether a signal beside this place is clear of every other track. */
    const clear = spot => {
        const at = beside(spot);
        return at !== null && !near(at, at.y, (v.trainWidth + mastWidth)/2, new Set([spot.track]));
    };

    const add = (spot, signal) => {
        const at = beside(spot);
        found.push({x: +at.x.toFixed(2), z: +at.z.toFixed(2), heading: +at.heading.toFixed(1), heads: 1,
            track: layout.tracks[spot.track].name, ...signal});
    };
    const addDistant = (home, spot) => add(spot, {kind: 'distant', name: home.signal.name,
        rule: `${Math.round(spot.distance)} m before ${home.signal.name}`});

    /**
     * Whether a signal at this place keeps the minimal junction clearance to the switches of the stretch. For the other
     * direction the switch ahead is on the other side of the signal.
     */
    const clearOfSwitches = (stretch, spot, bothSides) => !stretch.switches.some(s =>
        Math.abs(spot.distance - s) < v.minJunctionClearance && (bothSides || spot.distance >= s));

    /** Whether a distant may stand beside this track: one of the open line, not of a post. */
    const takesDistant = track => map.tracks[track].category == 'Mainline';

    /** The place nearest to a boundary, between the two given, where a signal is clear of other tracks. */
    const boundary = (stretch, at, earliest, latest, bothSides, distant) => stretch.spots
        .filter(s => stretch.length - s.distance >= earliest && stretch.length - s.distance <= latest)
        .sort((a, b) => Math.abs(stretch.length - a.distance - at) - Math.abs(stretch.length - b.distance - at))
        // With signals for both directions, one stands on each side of the track.
        .find(spot => (!distant || takesDistant(spot.track)) && clearOfSwitches(stretch, spot, bothSides) && clear(spot)
            && (!bothSides || clear({...spot, away: !spot.away})));

    /** The compass direction from the beginning of a stretch to its signal. */
    const compass = (stretch, home) => {
        const to = layout.tracks[home.t].points[home.point];
        const far = stretch.spots[stretch.spots.length-1];
        const from = layout.tracks[far.track].points[far.point];
        const degrees = (Math.atan2(to.x - from.x, to.z - from.z)*180/Math.PI + 360) % 360;
        return ['N', 'E', 'S', 'W'][Math.round(degrees/90) % 4];
    };

    /**
     * The places between `count` blocks, evenly if the end blocks are then long enough, in the order a train comes to
     * them, or null if they do not fit. The blocks are spread from `from` to `to`, the places are between `start` and
     * `end`, all measured along the stretch.
     */
    const boundaries = (stretch, count, {start, end, from, to}, bothSides) => {
        const endBlock = Math.max(v.minBlockLength, (to - from)/count);
        const inner = count > 2 ? (to - from - 2*endBlock)/(count-2) : 0;
        const placed = [];
        let previous = start;

        for(let k=1; k<count; k++){
            const earliest = previous + (k == 1 ? v.minBlockLength : innerBlock);
            const latest = end - v.minBlockLength - (count-1-k)*innerBlock;
            // Of two blocks, the place between is a distant's.
            const spot = boundary(stretch, from + endBlock + (k-1)*inner, earliest, latest, bothSides, count == 2);
            if(!spot) return null;
            placed.push(spot);
            previous = stretch.length - spot.distance;
        }
        return placed;
    };

    /** An intermediate signal at every boundary of a stretch. */
    const line = (home, stretch, placed) => {
        const length = stretch.length;
        const station = stationBehind(home);
        const origin = `${station?.name ?? 'ML'} ${compass(stretch, home)}`;
        for(const spot of placed){
            // The number plate: the distance from the station in hundreds of metres.
            const metres = station ? station.distance - spot.distance : length - spot.distance;
            const number = String(Math.round(Math.max(metres, 0)/100));
            add(spot, {kind: 'intermediate', name: `${origin} ${number}`, number, home: home.signal.name,
                rule: `block signal before ${home.signal.name}, ${Math.round(spot.distance)} m from it`});
        }
    };

    /** A distant for a stretch of one block. */
    const distant = (home, stretch) => {
        // It keeps the smallest distance to the signals behind it, on whichever way they are.
        const limit = Math.min(v.distantMaxDistance, signalBehind(home) - v.distantMinDistance, stretch.toSwitch);
        for(let i=stretch.spots.length-1; i>=0; i--){
            const spot = stretch.spots[i];
            if(spot.distance > limit) continue;
            if(spot.distance < v.distantMinDistance) break;
            if(!takesDistant(spot.track) || !clearOfSwitches(stretch, spot, false) || !clear(spot)) continue;
            addDistant(home, spot);
            break;
        }
    };

    const stretches = new Map();
    homes.forEach((home, i) => {
        // Of two signals before one switch, only the first a train meets is announced.
        if(!advance(i) && sides[i] && advanced.has(sides[i].key)) return;
        stretches.set(i, behind(home));
    });

    /**
     * The stretch for the other direction over the same line as this one, which shares more than half of the shorter of
     * the two: its signal, and the distance back from either signal to a place added to the one from the other.
     */
    const partnerOf = (i, stretch) => {
        let best = null, most = 0;
        for(const [other, far] of stretches){
            for(const a of stretch.tracks){
                for(const b of far.tracks){
                    if(a.track != b.track || a.away == b.away) continue;
                    // Back from one signal the track is entered at its start, back from the other at its end.
                    const turn = a.from - a.near + b.from - b.near + map.length[a.track];
                    const shared = Math.min(stretch.length, turn) - Math.max(0, turn - far.length);
                    if(shared > most && shared > Math.min(stretch.length, far.length)/2){
                        most = shared;
                        best = {other, turn};
                    }
                }
            }
        }
        return best;
    };
    const partners = new Map([...stretches].map(([i, stretch]) => [i, partnerOf(i, stretch)]));

    /** Builds what a stretch of `count` blocks gets. */
    const build = (i, count, places) => {
        const home = homes[i], stretch = stretches.get(i);
        if(count > 2) line(home, stretch, places);
        else if(count == 2 && places[0].distance <= stretch.toSwitch) addDistant(home, places[0]);
        else distant(home, stretch);
    };

    for(const [i, stretch] of stretches){
        const own = partners.get(i);
        const partner = own && partners.get(own.other)?.other == i ? own : null;
        // A shared line is split when the first of its two is come to.
        if(partner && partner.other < i) continue;

        const length = stretch.length;
        // Places along the stretch: what both directions share, and what the blocks are spread evenly over.
        let span = {start: 0, end: length, from: 0, to: length};
        if(partner){
            const otherHome = length - partner.turn;
            const otherFar = otherHome + stretches.get(partner.other).length;
            span = {start: Math.max(0, otherHome), end: Math.min(length, otherFar),
                from: otherHome/2, to: (length + otherFar)/2};
        }

        const shared = span.end - span.start;
        let count = shared < 2*v.minBlockLength ? 1 : 2 + Math.floor((shared - 2*v.minBlockLength)/innerBlock);
        let places = null;
        while(count > 1 && !(places = boundaries(stretch, count, span, partner !== null))) count--;

        build(i, count, places);
        // The same places seen by the other direction, in the order its trains come to them.
        if(partner){
            build(partner.other, count, places?.toReversed()
                .map(s => ({...s, away: !s.away, distance: partner.turn - s.distance})));
        }
    }

    return found;
}
