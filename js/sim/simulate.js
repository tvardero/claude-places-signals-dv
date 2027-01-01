'use strict';

/*
 * Runs the simulation and gives it in the shape of a signal dump. Also holds the ports of Placement/DistantPlanner.cs,
 * Placement/SignalNames.cs and of what DV Signals does to signals near a rail crossing after placement.
 */

import {buildLayout, distance, findCrossings} from './layout.js';
import {StationMap} from './stationmap.js';
import {plan, noRoom} from './signalplanner.js';
import {variables, passengerJobsPlatforms} from './variables.js';

const distantStep = 2;
/** DV Signals: a signal this near a rail crossing is moved. */
const crossingMinDistance = 7.5;
/** DV Signals: how far past the crossing it is put. */
const crossingPast = 2.5;
/** Metres between the points a track is drawn with. */
const pointSpacing = 10;

const headings = ['north', 'east', 'south', 'west'];
const yardTrack = /\[(?<yard>[A-Za-z]+)-0*(?<number>\d+)-[A-Za-z]+\]/;
const roadName = /Road\s*(?<number>\w+)/;

/** Direction of the track at a point, pointing away from the switch. */
function away(points, point, forward){
    const before = points[Math.max(point-1, 0)];
    const after = points[Math.min(point+1, points.length-1)];
    let x = after.x-before.x, z = after.z-before.z;
    if(!forward){
        x = -x;
        z = -z;
    }
    const size = Math.max(Math.sqrt(x*x + z*z), 1e-9);
    return {x: x/size, z: z/size};
}

/** Where the signal stands, right of the trains it holds, which run towards the switch. */
function place(layout, signal, offset){
    const points = layout.tracks[signal.track].points;
    const p = points[signal.point];
    const a = away(points, signal.point, signal.forward);
    return {
        x: p.x - a.z*offset,
        y: p.y,
        z: p.z + a.x*offset,
        heading: (Math.atan2(-a.x, -a.z)*180/Math.PI + 360) % 360,
    };
}

/** The station a signal is at, or null for the signals of posts and of the open line. */
function stationOf(layout, map, signal){
    const info = map.tracks[signal.track];
    if(info.station != null || info.post >= 0) return info.station;
    return map.tracks[layout.switches[signal.sw].ports[0].track].station;
}

function trackLabel(name){
    const yard = yardTrack.exec(name);
    if(yard) return yard.groups.yard + yard.groups.number;
    if(name.includes('[--]')) return 'through';
    const road = roadName.exec(name);
    if(road) return 'R' + road.groups.number;
    return name.replaceAll('[#]', '').replaceAll('[y]', '').replaceAll('_', ' ').replaceAll('[', '').replaceAll(']', '').trim();
}

function signalNames(layout, map, signals){
    const used = new Set();
    return signals.map(signal => {
        let where = stationOf(layout, map, signal);
        if(where == null){
            const info = map.tracks[signal.track];
            const at = map.tracks[layout.switches[signal.sw].ports[0].track];
            where = info.post >= 0 ? `P${info.post+1}` : at.post >= 0 ? `P${at.post+1}` : 'ML';
        }
        const a = away(layout.tracks[signal.track].points, signal.point, signal.forward);
        const degrees = (Math.atan2(-a.x, -a.z)*180/Math.PI + 360) % 360;
        const name = `${where} ${trackLabel(signal.governs)} ${headings[Math.round(degrees/90) % 4]}`;
        let unique = name;
        for(let n=2; used.has(unique); n++) unique = `${name} ${n}`;
        used.add(unique);
        return unique;
    });
}

/**
 * Distant signals: on the open line, the farthest distance before the signal they announce, or closer if the signal
 * before that one does not leave the room, down to the closest distance.
 */
function planDistants(layout, map, signals){
    const signalled = new Set(signals.map(s => s.sw*4 + s.port));
    const grid = new Map();
    const reach = variables.mastClearance;
    const cell = Math.ceil(reach);
    layout.tracks.forEach((track, t) => {
        for(const p of track.points){
            const key = Math.floor(p.x/cell)*100000 + Math.floor(p.z/cell);
            if(!grid.has(key)) grid.set(key, []);
            grid.get(key).push([t, p]);
        }
    });

    // Whether the signal beside this place is clear of every other track.
    const clear = spot => {
        const points = layout.tracks[spot.track].points;
        const p = points[spot.point];
        const a = away(points, spot.point, spot.forward);
        const sx = p.x - a.z*variables.signalOffset, sz = p.z + a.x*variables.signalOffset;
        const x = Math.floor(sx/cell), z = Math.floor(sz/cell);
        for(let i=x-1; i<=x+1; i++){
            for(let j=z-1; j<=z+1; j++){
                for(const [t, other] of grid.get(i*100000 + j) ?? []){
                    const dx = other.x-sx, dz = other.z-sz;
                    if(t != spot.track && dx*dx + dz*dz < reach*reach && Math.abs(other.y-p.y) < 4) return false;
                }
            }
        }
        return true;
    };

    const isSpur = ({track, start}) => {
        const visited = new Set();
        while(!visited.has(track)){
            visited.add(track);
            if(map.tracks[track].category == 'Spur') return true;
            const next = start ? layout.tracks[track].end : layout.tracks[track].start;
            if(!next || next.sw !== undefined) break;
            track = next.track;
            start = next.trackStart;
        }
        return false;
    };

    // The track on the other side of a switch, if it is the only way a train can have come from.
    const through = at => {
        const ports = layout.switches[at.sw].ports;
        const otherLegs = ports.map((_, p) => p).filter(p => p != 0 && p != at.port && !isSpur(ports[p]));
        let from;
        if(at.port == 0){
            if(otherLegs.length != 1) return null;
            from = otherLegs[0];
        }else{
            if(otherLegs.length) return null;
            from = 0;
        }
        return signalled.has(at.sw*4 + from) ? null : ports[from];
    };

    // The line a train comes over to reach the signal, backwards, as far as there is only one way.
    const behind = (signal, maxDistance) => {
        const line = [];
        const visited = new Set();
        let track = signal.track, forward = signal.forward, i = signal.point;
        let walked = 0;
        let previous = layout.tracks[track].points[i];

        while(walked <= maxDistance && !visited.has(track+','+forward)){
            visited.add(track+','+forward);
            const points = layout.tracks[track].points;
            for(; i>=0 && i<points.length; i += forward ? 1 : -1){
                walked += distance(previous, points[i]);
                previous = points[i];
                if(!line.length || walked - line[line.length-1].distance >= distantStep) line.push({track, point: i, forward, distance: walked});
            }

            const next = forward ? layout.tracks[track].end : layout.tracks[track].start;
            if(!next) break;
            if(next.sw !== undefined){
                const port = through(next);
                if(!port) break;
                track = port.track;
                forward = port.start;
            }else{
                track = next.track;
                forward = next.trackStart;
            }
            i = forward ? 0 : layout.tracks[track].points.length-1;
        }

        return {line, length: walked};
    };

    const distants = [];
    signals.forEach((signal, home) => {
        const {line, length} = behind(signal, variables.maxDistantDistance + variables.distantSwitchGap);
        const limit = Math.min(variables.maxDistantDistance, length - variables.distantSwitchGap);
        if(limit < variables.minDistantDistance) return;

        // As far back as there is room for, then closer until the place is on the open line and clear of other tracks.
        for(let i=line.length-1; i>=0; i--){
            const spot = line[i];
            if(spot.distance > limit) continue;
            if(spot.distance < variables.minDistantDistance) break;
            if(!StationMap.openLine(map.tracks[spot.track]) || !clear(spot)) continue;

            distants.push({home, ...spot});
            break;
        }
    });
    return distants;
}

/**
 * DV Signals 1.1.3 moves every signal within 7.5 m of a rail crossing: by the distance to 2.5 m past the farthest such
 * crossing, always towards the end of the track, whichever way the signal faces.
 * @returns {object|null} The new place of the signal, or null if it stays.
 */
function moveByCrossing(layout, crossings, signal, offset){
    const at = place(layout, signal, offset);
    const near = crossings.filter(c => (c.at.x-at.x)**2 + (c.at.y-at.y)**2 + (c.at.z-at.z)**2 < crossingMinDistance**2);
    if(!near.length) return null;

    const points = layout.tracks[signal.track].points;
    const a = away(points, signal.point, signal.forward);
    // Towards the switch.
    const fx = -a.x, fz = -a.z;
    const dot = c => fx*(c.at.x-at.x) + fz*(c.at.z-at.z);
    const target = near.reduce((best, c) => dot(c) > dot(best) ? c : best);
    let left = Math.hypot(target.at.x + fx*crossingPast - at.x, target.at.y - at.y, target.at.z + fz*crossingPast - at.z);

    let point = signal.point;
    while(point+1 < points.length && left > 0){
        left -= distance(points[point], points[point+1]);
        point++;
    }
    return {...signal, point};
}

function thin(points){
    const line = [];
    let since = Infinity;
    for(let i=0; i<points.length; i++){
        if(i > 0) since += distance(points[i-1], points[i]);
        if(since < pointSpacing && i < points.length-1) continue;
        line.push([points[i].x, points[i].z]);
        since = 0;
    }
    return line;
}

/** Where the map's points of interest have a service point: repair, diesel or charger. */
function servicePoints(pois){
    return pois.flatMap(poi => poi.children ?? []).filter(child => child.type == 'service').map(child => child.position);
}

/**
 * @param {object[]} trackData - The content of a trackdata_*.json of the map.
 * @param {boolean} passengerJobs - Whether to count the platforms of Passenger Jobs.
 * @returns {object} The result in the shape of a SignalDump.json.
 */
export function simulate(trackData, passengerJobs, pois){
    const layout = buildLayout(trackData);
    const {signals, skipped, map} = plan(layout, variables, passengerJobs ? passengerJobsPlatforms : '', servicePoints(pois));
    const names = signalNames(layout, map, signals);
    const distants = planDistants(layout, map, signals);

    // Each crossing once, findCrossings gives it for both tracks.
    const crossings = [...new Map(findCrossings(layout).map(c => [`${Math.round(c.at.x)},${Math.round(c.at.z)}`, c])).values()];

    const output = (signal, offset, extra) => {
        const moved = moveByCrossing(layout, crossings, signal, offset);
        const at = place(layout, moved ?? signal, offset);
        return {
            x: at.x, z: at.z, heading: at.heading,
            track: signal.governs,
            standsBy: layout.tracks[signal.track].name,
            junction: layout.switches[signal.sw].name,
            port: signal.port,
            rule: signal.rule,
            moved: moved ? Math.round(distance(layout.tracks[signal.track].points[signal.point], layout.tracks[signal.track].points[moved.point])*10)/10 : 0,
            ...extra,
        };
    };

    return {
        signals: [
            ...signals.map((signal, i) => output(signal, signal.offset ?? variables.signalOffset, {
                name: names[i],
                kind: signal.dwarf ? 'dwarf' : 'mast',
                kindReason: signal.reason,
                lastResort: signal.lastResort,
                heads: signal.routes,
            })),
            ...distants.map(d => {
                const home = signals[d.home];
                return output(
                    {...home, track: d.track, point: d.point, forward: d.forward, rule: `${Math.round(d.distance)} m before ${names[d.home]}`},
                    variables.signalOffset,
                    {name: `${names[d.home]} distant`, kind: 'distant', heads: 1});
            }),
        ],
        skipped: skipped.map(s => {
            const port = layout.switches[s.sw].ports[s.port];
            const points = layout.tracks[port.track].points;
            const p = points[port.start ? 0 : points.length-1];
            return {junction: layout.switches[s.sw].name, port: s.port, track: s.governs, x: p.x, z: p.z, reason: s.reason};
        }),
        tracks: layout.tracks.map((track, i) => ({
            name: track.name,
            category: map.tracks[i].category,
            station: map.tracks[i].station,
            yard: map.tracks[i].yard,
            post: map.tracks[i].post,
            mainline: map.tracks[i].mainline,
            points: thin(track.points),
        })),
        counts: {
            masts: signals.filter(s => !s.dwarf).length,
            dwarfs: signals.filter(s => s.dwarf).length,
            distants: distants.length,
            noRoom: skipped.filter(s => s.reason == noRoom).length,
        },
        // The plan as the mod makes it, to compare with the mod's own code.
        plan: {signals, distants},
    };
}
