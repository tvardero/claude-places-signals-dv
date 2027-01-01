'use strict';

/*
 * Block signals on the open line, ported from the mod's Placement/BlockPlanner.cs. A stretch of open line before a
 * signal is divided into blocks. The first and the last are at least a minimal block long, those between at least as
 * long, or half as long with four state block signalling.
 * - A stretch of one block has a distant as far before its signal as the largest distant distance, or closer, down to
 *   the smallest one, which it also keeps to every signal behind it.
 * - A stretch of two blocks has a distant where they meet.
 * - A longer one has an intermediate signal at every block boundary.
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
        const seen = new Set();
        let track = signal.t, away = signal.away, i = signal.point, walked = 0;

        while(StationMap.openLine(map.tracks[track]) && !seen.has(track+','+away)){
            seen.add(track+','+away);
            const points = layout.tracks[track].points;
            const taken = signalsOn(track, away);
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
            if(blocked) break;

            let next = away ? layout.tracks[track].end : layout.tracks[track].start;
            if(next?.sw !== undefined){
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

        return {spots, length: walked};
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

    /** The place nearest to a boundary, between the two given, where a signal is clear of other tracks. */
    const boundary = (stretch, at, earliest, latest) => stretch.spots
        .filter(s => stretch.length - s.distance >= earliest && stretch.length - s.distance <= latest)
        .sort((a, b) => Math.abs(stretch.length - a.distance - at) - Math.abs(stretch.length - b.distance - at))
        .find(clear);

    /** The compass direction from the beginning of a stretch to its signal. */
    const compass = (stretch, home) => {
        const to = layout.tracks[home.t].points[home.point];
        const far = stretch.spots[stretch.spots.length-1];
        const from = layout.tracks[far.track].points[far.point];
        const degrees = (Math.atan2(to.x - from.x, to.z - from.z)*180/Math.PI + 360) % 360;
        return ['N', 'E', 'S', 'W'][Math.round(degrees/90) % 4];
    };

    /** Puts a signal at every boundary between the blocks, evenly if the end blocks are then long enough. */
    const intermediates = (home, stretch, count) => {
        const length = stretch.length;
        const end = Math.max(v.minBlockLength, length/count);
        const inner = (length - 2*end)/(count-2);
        const placed = [];
        let previous = 0;

        for(let k=1; k<count; k++){
            const earliest = previous + (k == 1 ? v.minBlockLength : innerBlock);
            const latest = length - v.minBlockLength - (count-1-k)*innerBlock;
            const spot = boundary(stretch, end + (k-1)*inner, earliest, latest);
            if(!spot) return false;
            placed.push(spot);
            previous = length - spot.distance;
        }

        const station = stationBehind(home);
        const origin = `${station?.name ?? 'ML'} ${compass(stretch, home)}`;
        for(const spot of placed){
            // The number plate: the distance from the station in hundreds of metres.
            const metres = station ? station.distance - spot.distance : length - spot.distance;
            const number = String(Math.round(Math.max(metres, 0)/100));
            add(spot, {kind: 'intermediate', name: `${origin} ${number}`, number, home: home.signal.name,
                rule: `block signal before ${home.signal.name}, ${Math.round(spot.distance)} m from it`});
        }
        return true;
    };

    /** A distant for a stretch of one block. */
    const distant = (home, stretch) => {
        // It keeps the smallest distance to the signals behind it, on whichever way they are.
        const limit = Math.min(v.distantMaxDistance, signalBehind(home) - v.distantMinDistance);
        for(let i=stretch.spots.length-1; i>=0; i--){
            const spot = stretch.spots[i];
            if(spot.distance > limit) continue;
            if(spot.distance < v.distantMinDistance) break;
            if(!clear(spot)) continue;
            addDistant(home, spot);
            break;
        }
    };

    homes.forEach((home, i) => {
        // Of two signals before one switch, only the first a train meets is announced.
        if(!advance(i) && sides[i] && advanced.has(sides[i].key)) return;

        const stretch = behind(home);
        const ends = 2*v.minBlockLength;
        let count = stretch.length < ends ? 1 : 2 + Math.floor((stretch.length - ends)/innerBlock);
        while(count > 2 && !intermediates(home, stretch, count)) count--;
        if(count > 2) return;

        const middle = count == 2 && boundary(stretch, stretch.length/2, v.minBlockLength, stretch.length - v.minBlockLength);
        if(middle) addDistant(home, middle);
        else distant(home, stretch);
    });

    return found;
}
