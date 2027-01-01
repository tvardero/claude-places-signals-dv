'use strict';

/* Port of the mod's Placement/StationMap*.cs: sorts every track into stations, posts, spurs and the mainline. */

import {distance} from './layout.js';
import {all, union, Heap} from './util.js';

const maxGrowLength = 600;
const maxYardSwitchTravel = 200;
const maxYardSwitchDepth = 3;
/** A "--" track shorter than this is a piece of a ladder, not a passthrough track. */
const passthroughLength = 100;
/** A service point this near a track is on it. */
const servicePointReach = 2;
const maxStationJoinLength = 600;
// const shuntingLimit = 300;
// const balloonSearch = 600;
// const maxLimitRounds = 20;
/** A curve tighter than this is driven slower. */
const tightRadius = 170;
/** How much longer a metre of tight curve takes: 90 km/h against 40. */
const tightCost = 90/40;

const yardName = /\[(#)\]|\[(Y)\][_-]\[(.*?)\][_-]\[((.*?)[_-](.*?)[_-](.*?)|.*)\]/;
export const numberedTrack = /^\[Y\]_\[(?<yard>\w+\]_\[\w+)-\d+-(?<use>\w+)\]/;

function parse(name){
    const turntable = name.includes('Turntable Track');
    const match = yardName.exec(name);
    if(!match) return {yard: false, station: null, designation: null, name: null, usage: null, turntable};
    if(match[1]) return {yard: true, station: null, designation: null, name: null, usage: null, turntable: false};

    // "--", a track through a station, matches with an empty yard name.
    const group = i => match[i] || null;
    return {yard: true, station: group(3), designation: group(4), name: group(5), usage: group(7), turntable: false};
}

export class StationMap {
    /** The yards the mainline runs through, such as "HB]_[B". */
    mainlineYards = new Set();

    /** Tracks with a service point on them, set before the tracks are sorted. */
    serviceTracks = new Set();

    constructor(layout, variables){
        this.layout = layout;
        this.variables = variables;
        this.count = layout.tracks.length;
        this.buildNodes();
        this.touching = Array.from({length: this.nodes}, () => []);
        for(let t=0; t<this.count; t++){
            const [a, b] = this.ends[t];
            this.touching[a].push(t);
            if(b != a) this.touching[b].push(t);
        }

        this.length = layout.tracks.map(track => track.length);
        this.parsed = layout.tracks.map(track => parse(track.name));
        this.tracks = layout.tracks.map(() => ({category: 'Mainline', station: null, yard: null, post: -1, mainline: false, kind: 'None'}));

        /** Switches as their two leg tracks, the point they share (toe) and their far ends (heels). */
        this.switches = [];
        this.switchOf = new Array(this.count).fill(null);
        for(const sw of layout.switches){
            const legs = sw.ports.slice(1).map(p => p.track);
            if(legs.some(t => this.switchOf[t])) continue;

            const toe = this.end(sw.ports[1].track, sw.ports[1].start);
            const heels = sw.ports.slice(1).map(p => this.end(p.track, !p.start));
            const added = {toe, tracks: legs, heels, ends: [toe, ...heels]};
            this.switches.push(added);
            for(const t of legs) this.switchOf[t] = added;
        }
    }

    static build(layout, variables, platforms, servicePoints = []){
        const map = new StationMap(layout, variables);
        for(const at of servicePoints) map.serviceTracks.add(map.trackAt(at));
        map.categorise();
        map.findPosts();
        map.findMainline(platforms);
        map.findKinds(platforms);
        return map;
    }

    static inStation(info){
        return info.category == 'Station' || info.category == 'Yard' || info.category == 'ExtraYard' || info.category == 'Service';
    }

    static openLine(info){
        return info.category == 'Mainline' || info.category == 'Post';
    }

    /** Gives the two ends of every track the number of the point where they are. */
    buildNodes(){
        const parent = Array.from({length: this.count*2}, (_, i) => i);
        const root = i => {
            while(parent[i] != i) i = parent[i] = parent[parent[i]];
            return i;
        };
        const join = (a, b) => parent[root(a)] = root(b);
        const id = (track, start) => track*2 + (start ? 0 : 1);

        for(const sw of this.layout.switches){
            for(const port of sw.ports) join(id(port.track, port.start), id(sw.ports[0].track, sw.ports[0].start));
        }
        this.layout.tracks.forEach((track, t) => {
            for(const [connection, start] of [[track.start, true], [track.end, false]]){
                if(connection && connection.track !== undefined) join(id(t, start), id(connection.track, connection.trackStart));
            }
        });

        const numbers = new Map();
        const number = i => {
            const r = root(i);
            if(!numbers.has(r)) numbers.set(r, numbers.size);
            return numbers.get(r);
        };
        this.ends = [];
        for(let t=0; t<this.count; t++) this.ends.push([number(id(t, true)), number(id(t, false))]);
        this.nodes = numbers.size;
    }

    /** The track nearest to a place on the map. */
    trackAt(at){
        let best = -1;
        let nearest = servicePointReach;
        this.layout.tracks.forEach((track, t) => {
            for(const p of track.points){
                const away = Math.hypot(p.x-at.x, p.z-at.z);
                if(away >= nearest) continue;
                nearest = away;
                best = t;
            }
        });
        return best;
    }

    end(track, start){
        return this.ends[track][start ? 0 : 1];
    }

    other(track, node){
        return this.ends[track][0] != node ? this.ends[track][0] : this.ends[track][1];
    }

    touchingBoth(t){
        return [...this.touching[this.ends[t][0]], ...this.touching[this.ends[t][1]]];
    }

    isJunction(t){
        return this.switchOf[t] != null;
    }

    isNamedYard(t){
        const p = this.parsed[t];
        return p.yard && p.station != null && p.name != null;
    }

    isAbandonedName(t){
        const p = this.parsed[t];
        return p.yard && p.station != null && p.name == 'Abandoned';
    }

    isExtraYard(t){
        const p = this.parsed[t];
        return p.yard && p.station != null && p.name == 'A';
    }

    isParking(t){
        const p = this.parsed[t];
        return p.yard && p.station != null && (p.usage?.startsWith('P') || p.designation?.startsWith('P') || false);
    }

    isServiceName(t){
        const p = this.parsed[t];
        return p.turntable || (this.serviceTracks.has(t) && !this.isExtraYard(t)) || this.isParking(t)
            || (p.yard && p.station != null && (p.usage == 'D' || p.name == 'M' || (p.name?.startsWith('T') ?? false)));
    }

    categorise(){
        const abandoned = this.abandoned();
        const taken = new Set(abandoned);

        const seeds = all(this.count, t => this.isServiceName(t) && !taken.has(t));
        for(const t of this.turntableConnections()){
            if(!taken.has(t) && !this.isExtraYard(t) && !seeds.includes(t)) seeds.push(t);
        }
        const service = this.grow(seeds, taken, false);
        union(taken, service);

        const {groups: yards, unclaimed: yardEdges} = this.yardGroups(taken);
        union(taken, yards.keys());

        const extra = this.grow(all(this.count, t => this.isExtraYard(t) && !taken.has(t)), taken, true);
        union(taken, extra);

        // Shunting limits and balloon tracks are disabled, to see what changes without them.
        const stations = this.stationTracks(yards, taken, abandoned, yardEdges, new Map());
        const claimed = new Set([...taken, ...stations.keys()]);
        const spurs = this.spurs(all(this.count, t => this.isDeadEnd(t) && !claimed.has(t)), claimed);

//         // Plain roads between the shunting limits of one station (balloon tracks) become station tracks, which moves the limits.
//         const roads = new Map();
//         let stations = new Map();
//         let spurs = new Set();
//         for(let round=0; round<maxLimitRounds; round++){
//             stations = this.stationTracks(yards, taken, abandoned, yardEdges, roads);
//             const claimed = new Set([...taken, ...stations.keys()]);
//             spurs = this.spurs(all(this.count, t => this.isDeadEnd(t) && !claimed.has(t)), claimed);

//             const everyStationTrack = new Set([...[...taken].filter(t => !abandoned.has(t)), ...stations.keys()]);
//             const names = this.stationNames(yards, stations, everyStationTrack);
//             let added = false;
//             for(const [track, name] of this.roadsBetweenLimits(everyStationTrack, names, spurs)){
//                 if(stations.has(track) || roads.has(track)) continue;
//                 roads.set(track, name);
//                 added = true;
//             }
//             if(!added) break;
//         }

        const set = (t, category, station) => {
            this.tracks[t].category = category;
            this.tracks[t].station = station;
        };
        for(const t of abandoned) set(t, 'Abandoned', this.parsed[t].station);
        for(const t of service) set(t, 'Service', this.parsed[t].station);
        for(const [t, yard] of yards){
            set(t, 'Yard', yard.station);
            this.tracks[t].yard = yard.yard;
        }
        for(const t of extra) set(t, 'ExtraYard', this.parsed[t].station);
        for(const [t, station] of stations) set(t, 'Station', station);
        for(const t of spurs) set(t, 'Spur', null);

        // Service and extra yard tracks without a station in their name take the one of a track they touch.
        const inStation = new Set(all(this.count, t => StationMap.inStation(this.tracks[t])));
        for(const [t, name] of this.stationNames(yards, stations, inStation)) this.tracks[t].station ??= name;
    }

    touchesAny(node, set, own){
        return this.touching[node].some(o => !own.includes(o) && set.has(o));
    }

    abandoned(){
        const abandoned = new Set(all(this.count, t => this.isAbandonedName(t)));
        if(!abandoned.size) return abandoned;

        const canTake = t => !abandoned.has(t) && !this.parsed[t].turntable && !this.isNamedYard(t);

        let changed = true;
        while(changed){
            changed = false;
            for(const sw of this.switches){
                if(!sw.tracks.every(canTake)) continue;
                if(!this.touchesAny(sw.toe, abandoned, sw.tracks) && !sw.heels.every(h => this.touchesAny(h, abandoned, sw.tracks))) continue;
                union(abandoned, sw.tracks);
                changed = true;
            }

            for(let t=0; t<this.count; t++){
                const [a, b] = this.ends[t];
                if(this.isJunction(t) || a == b || !canTake(t)) continue;
                if(this.touchesAny(a, abandoned, [t]) && this.touchesAny(b, abandoned, [t])){
                    abandoned.add(t);
                    changed = true;
                }
            }
        }

        return abandoned;
    }

    /** Tracks with an end on the circle a turntable's bridge turns in. */
    turntableConnections(){
        const result = [];
        for(const table of all(this.count, t => this.parsed[t].turntable)){
            const points = this.layout.tracks[table].points;
            const a = points[0], b = points[points.length-1];
            const x = (a.x+b.x)/2, z = (a.z+b.z)/2;
            const radius = Math.hypot(a.x-b.x, a.z-b.z)/2;

            for(let t=0; t<this.count; t++){
                if(this.parsed[t].turntable) continue;
                const other = this.layout.tracks[t].points;
                if([other[0], other[other.length-1]].some(p => Math.sqrt((p.x-x)**2 + (p.z-z)**2) <= radius + 0.1)) result.push(t);
            }
        }
        return result;
    }

    /** Plain tracks from a node on, joined end to end, until a junction, a split or a track that may not be taken. */
    plainRun(track, node, skip, canTake){
        const run = [];
        let current = track;
        for(;;){
            const next = this.touching[node].filter(o => o != current && !skip(o) && !run.includes(o));
            if(next.length != 1 || this.isJunction(next[0]) || !canTake(next[0])) return run;
            current = next[0];
            run.push(current);
            node = this.other(current, node);
        }
    }

    sum(tracks){
        return tracks.reduce((total, t) => total + this.length[t], 0);
    }

    /** Service and extra yard tracks: their seeds, plain track to the next junction and the switches with both heels on them. */
    grow(seeds, taken, shrink){
        const grown = new Set(seeds);
        const canTake = t => !grown.has(t) && !taken.has(t) && !this.parsed[t].turntable && !this.isNamedYard(t);

        let changed = true;
        while(changed){
            for(const t of [...grown]){
                for(const node of this.ends[t]){
                    const run = this.plainRun(t, node, o => grown.has(o), canTake);
                    if(this.sum(run) <= maxGrowLength) union(grown, run);
                }
            }

            changed = false;
            for(const sw of this.switches){
                if(!sw.tracks.every(canTake) || !sw.heels.every(h => this.touchesAny(h, grown, sw.tracks))) continue;
                union(grown, sw.tracks);
                changed = true;
            }
        }

        if(!shrink) return grown;

        // Loose ends are given up.
        const seedSet = new Set(seeds);
        this.trim(grown, t => grown.has(t) && !this.isJunction(t) && !seedSet.has(t));
        return grown;
    }

    /** Removes the removable tracks that lead from an end of the set that touches nothing of it. */
    trim(set, removable){
        const unclaim = new Set();
        for(const start of [...set].filter(removable)){
            for(const key of this.ends[start]){
                if(this.touchesAny(key, set, [start])) continue;
                let current = start;
                let next = this.other(start, key);
                unclaim.add(current);
                for(;;){
                    const others = this.touching[next].filter(o => o != current && set.has(o));
                    if(others.length != 1 || !removable(others[0]) || unclaim.has(others[0])) break;
                    unclaim.add(others[0]);
                    current = others[0];
                    next = this.other(current, next);
                }
            }
        }
        for(const t of unclaim) set.delete(t);
    }

    yardGroups(excluded){
        const groups = new Map();

        for(let t=0; t<this.count; t++){
            const p = this.parsed[t];
            if(this.isNamedYard(t) && !excluded.has(t) && !['Abandoned', 'A', 'M'].includes(p.name) && !p.name.startsWith('T')
                && !this.isParking(t)){
                groups.set(t, {station: p.station, yard: p.name, key: p.station+'|'+p.name});
            }
        }

        const unnamed = t => {
            const p = this.parsed[t];
            return p.yard && p.station != null && p.name == null;
        };
        const canGrow = t => !this.isJunction(t) && !this.parsed[t].turntable && !excluded.has(t) && !groups.has(t)
            && (this.parsed[t].station == null || this.parsed[t].name == null);

        const atEnd = new Map();
        for(const sw of this.switches){
            for(const end of sw.ends){
                if(!atEnd.has(end)) atEnd.set(end, []);
                atEnd.get(end).push(sw);
            }
        }

        const groupsAt = (node, own) => this.touching[node].filter(o => !own.includes(o) && groups.has(o)).map(o => groups.get(o));
        const has = (list, group) => list.some(g => g.key == group.key);

        // The first free switch met from a point over plain track, and the end of it that is reached.
        const nextSwitch = (node, own, seen, travelled) => {
            const crossed = new Set(own);
            for(;;){
                const found = atEnd.get(node)?.find(c => !seen.has(c) && !c.tracks.some(t => excluded.has(t) || groups.has(t)));
                if(found) return {sw: found, node, travelled};

                const others = this.touching[node].filter(o => !crossed.has(o));
                if(others.length != 1 || this.isJunction(others[0]) || !canGrow(others[0])) return null;
                travelled += this.length[others[0]];
                if(travelled > maxYardSwitchTravel) return null;
                crossed.add(others[0]);
                node = this.other(others[0], node);
            }
        };

        const yardNear = (sw, arrival, group, depth, seen, travelled) => {
            const reached = sw.ends.filter(end => end != arrival && !groupsAt(end, sw.tracks).length)
                .map(end => nextSwitch(end, sw.tracks, seen, travelled))
                .filter(r => r);

            if(reached.some(r => r.node == r.sw.toe && r.sw.heels.some(h => has(groupsAt(h, r.sw.tracks), group)))) return true;

            return depth < maxYardSwitchDepth
                && reached.some(r => yardNear(r.sw, r.node, group, depth+1, new Set([...seen, r.sw]), r.travelled));
        };

        let added = true;
        while(added){
            added = false;

            for(const t of [...groups.keys()]){
                const group = groups.get(t);
                for(const node of this.ends[t]){
                    const run = this.plainRun(t, node, o => groups.has(o),
                        o => canGrow(o) && (this.parsed[o].station == null || this.parsed[o].station == group.station));
                    if(this.sum(run) > maxGrowLength) continue;
                    for(const o of run) groups.set(o, group);
                }
            }

            for(const sw of this.switches){
                if(sw.tracks.some(t => excluded.has(t) || groups.has(t))) continue;

                const toe = groupsAt(sw.toe, sw.tracks);
                const heels = sw.heels.map(h => groupsAt(h, sw.tracks));
                let found = null;

                const unnamedOf = (node, station) =>
                    this.touching[node].some(o => !sw.tracks.includes(o) && !excluded.has(o) && unnamed(o) && this.parsed[o].station == station);

                for(const group of [...toe, ...heels.flat()]){
                    const inToe = has(toe, group);
                    const on = heels.filter(h => has(h, group)).length;
                    const other = sw.heels.filter((_, i) => !has(heels[i], group)).some(h => unnamedOf(h, group.station));
                    if((inToe && on > 0) || on == heels.length || (on > 0 && other) || (inToe && other)){
                        found = group;
                        break;
                    }
                }

                for(let i=0; !found && i<heels.length; i++){
                    for(const group of heels[i]){
                        if(!yardNear(sw, sw.heels[i], group, 1, new Set([sw]), 0)) continue;
                        found = group;
                        break;
                    }
                }

                if(!found) continue;
                for(const t of sw.tracks) groups.set(t, found);
                added = true;
            }

            let grew = true;
            while(grew){
                grew = false;
                for(let t=0; t<this.count; t++){
                    if(!unnamed(t) || groups.has(t) || excluded.has(t) || this.isJunction(t)) continue;

                    for(const o of this.touchingBoth(t)){
                        const group = groups.get(o);
                        if(o == t || !group || group.station != this.parsed[t].station) continue;
                        groups.set(t, group);
                        grew = added = true;
                        break;
                    }
                }
            }
        }

        // Loose ends are given up: from an end that touches no other yard track, up to the first switch or named track.
        const gone = new Map();
        const loose = t => groups.has(t) && !this.isJunction(t) && !this.isNamedYard(t);
        for(const start of [...groups.keys()].filter(loose)){
            for(const key of this.ends[start]){
                if(this.touching[key].some(o => o != start && groups.has(o))) continue;
                let current = start;
                let next = this.other(start, key);
                gone.set(current, groups.get(current).station);
                for(;;){
                    const others = this.touching[next].filter(o => o != current && groups.has(o));
                    if(others.length != 1 || !loose(others[0]) || gone.has(others[0])) break;
                    current = others[0];
                    gone.set(current, groups.get(current).station);
                    next = this.other(current, next);
                }
            }
        }

        for(const t of gone.keys()) groups.delete(t);
        return {groups, unclaimed: gone};
    }

    stationTracks(yards, taken, abandoned, yardEdges, roads){
        const stations = new Map();

        const canAdd = t => !taken.has(t) && !stations.has(t) && !this.parsed[t].turntable && !this.isNamedYard(t);
        const counts = t => (taken.has(t) && !abandoned.has(t)) || stations.has(t);
        const nameOf = t => yards.get(t)?.station ?? stations.get(t) ?? null;

        for(let t=0; t<this.count; t++){
            if(this.parsed[t].yard && this.parsed[t].name != 'Abandoned' && canAdd(t)) stations.set(t, this.parsed[t].station);
        }

        for(const [t, name] of [...yardEdges, ...roads]){
            if(canAdd(t)) stations.set(t, name);
        }

        const nameStations = () => {
            let spread = true;
            while(spread){
                spread = false;
                for(const t of [...stations].filter(([, name]) => name == null).map(([t]) => t)){
                    const name = this.touchingBoth(t).filter(o => o != t).map(nameOf).find(n => n != null);
                    if(name === undefined) continue;
                    stations.set(t, name);
                    spread = true;
                }
            }
        };

        for(;;){
            let addedAny = false;
            let added = true;
            while(added){
                added = false;
                for(const sw of this.switches){
                    if(!sw.tracks.every(canAdd)) continue;
                    const touched = sw.ends.flatMap(e => this.touching[e]).filter(o => !sw.tracks.includes(o) && counts(o));
                    if(!touched.length) continue;
                    const name = touched.map(nameOf).find(n => n != null) ?? null;
                    for(const t of sw.tracks) stations.set(t, name);
                    added = addedAny = true;
                }
            }

            nameStations();

            // Gaps between two tracks of one station are filled.
            let filled = true;
            while(filled){
                filled = false;
                for(let t=0; t<this.count; t++){
                    if(!canAdd(t) || this.length[t] > maxStationJoinLength) continue;
                    const at = this.ends[t].map(n => this.touching[n].find(o => o != t && counts(o)));
                    if(at.some(o => o === undefined)) continue;
                    const first = nameOf(at[0]), second = nameOf(at[1]);
                    if(first != null && second != null && first != second) continue;
                    stations.set(t, first ?? second);
                    filled = true;
                }
            }

            nameStations();
            if(!addedAny) return stations;
        }
    }

    isDeadEnd(t){
        const [a, b] = this.ends[t];
        return !this.isJunction(t) && !this.parsed[t].turntable && a != b && (this.touching[a].length == 1) != (this.touching[b].length == 1);
    }

    spurs(seeds, claimed){
        const spurs = new Set(seeds);
        const canTake = t => !spurs.has(t) && !claimed.has(t) && !this.parsed[t].turntable;

        let added = true;
        while(added){
            for(const t of [...spurs]){
                for(const node of this.ends[t]) union(spurs, this.plainRun(t, node, o => spurs.has(o), canTake));
            }

            added = false;
            for(const sw of this.switches){
                if(!sw.tracks.every(canTake)) continue;
                if(!this.touchesAny(sw.toe, spurs, sw.tracks) && !sw.heels.every(h => this.touchesAny(h, spurs, sw.tracks))) continue;
                union(spurs, sw.tracks);
                added = true;
            }

            for(let t=0; t<this.count; t++){
                const [a, b] = this.ends[t];
                if(this.isJunction(t) || !canTake(t) || a == b) continue;
                if(this.touchesAny(a, spurs, [t]) && this.touchesAny(b, spurs, [t])) spurs.add(t);
            }
        }

        return spurs;
    }

    stationNames(yards, stations, everyStationTrack){
        const names = new Map();
        for(const t of everyStationTrack){
            const name = yards.get(t)?.station ?? stations.get(t) ?? this.parsed[t].station;
            if(name != null) names.set(t, name);
        }

        let spread = true;
        while(spread){
            spread = false;
            for(const t of everyStationTrack){
                if(names.has(t)) continue;
                for(const o of this.touchingBoth(t)){
                    if(o == t || !names.has(o)) continue;
                    names.set(t, names.get(o));
                    spread = true;
                    break;
                }
            }
        }

        return names;
    }

//     /**
//      * Grows every station's shunting limit out from its outermost switches, and gives the plain roads that run from one
//      * limit of a station to another of the same station.
//      */
//     roadsBetweenLimits(stationTracks, names, spurs){
//         const walkable = t => !stationTracks.has(t) && !this.parsed[t].turntable && !spurs.has(t)
//             && !(this.parsed[t].yard && this.parsed[t].name == 'Abandoned');

//         const sources = new Map();
//         for(const t of stationTracks){
//             for(const node of this.ends[t]){
//                 if(!this.touching[node].some(walkable)) continue;
//                 if(!sources.has(node)) sources.set(node, new Set());
//                 if(names.has(t)) sources.get(node).add(names.get(t));
//             }
//         }

//         const coverage = new Map();
//         const ends = [];

//         for(const [source, own] of sources){
//             // Distance from the station, so the limit only grows away from it.
//             const distances = this.distances(walkable, [source], Infinity);
//             const others = [...sources].filter(([node, set]) => node != source && ![...set].some(s => own.has(s))).map(([node]) => node);
//             const otherDistances = this.distances(walkable, others, shuntingLimit*2);
//             const get = (map, node) => map.get(node) ?? Infinity;

//             const best = new Map();
//             const queue = [[source, shuntingLimit, -1]];
//             for(let i=0; i<queue.length; i++){
//                 const [node, left, from] = queue[i];
//                 if(best.has(node) && best.get(node) >= left) continue;
//                 best.set(node, left);

//                 const throughSwitch = from >= 0 && this.isJunction(from) && this.touching[node].some(o => o != from && this.isJunction(o));
//                 for(const track of this.touching[node]){
//                     if(!walkable(track) || (throughSwitch && this.isJunction(track))) continue;
//                     const to = this.other(track, node);
//                     if(get(distances, to) <= get(distances, node)) continue;

//                     const length = this.length[track];
//                     let leftHere = left;
//                     const walked = shuntingLimit - left;
//                     const here = get(otherDistances, node), there = get(otherDistances, to);
//                     if(here < Infinity || there < Infinity){
//                         if(walked >= here) continue;
//                         const middle = (there + length - walked)/2;
//                         if(middle < Math.min(left, length)) leftHere = Math.max(middle, 0);
//                         if(leftHere <= 0) continue;
//                     }

//                     const forward = this.ends[track][0] == node;
//                     const covered = Math.min(leftHere, length);
//                     if(!coverage.has(track)) coverage.set(track, new Map());
//                     const byStation = coverage.get(track);
//                     for(const station of own){
//                         if(!byStation.has(station)) byStation.set(station, []);
//                         byStation.get(station).push(forward ? {from: 0, to: covered, source} : {from: length-covered, to: length, source});
//                     }

//                     if(leftHere <= length) ends.push({track, nextNode: to, rest: length-leftHere, source, stations: own, forward});
//                     else queue.push([to, leftHere-length, track]);
//                 }
//             }
//         }

//         const roads = new Map();
//         for(const end of ends){
//             const walked = [];
//             let travelled = 0;
//             let track = end.track, entered = -1, node = end.nextNode;

//             for(;;){
//                 const left = balloonSearch - travelled;
//                 const length = this.length[track];
//                 const [from, to] = !walked.length
//                     ? end.forward
//                         ? [length-end.rest, Math.min(length, length-end.rest+left)]
//                         : [Math.max(0, end.rest-left), end.rest]
//                     : this.ends[track][0] == entered
//                         ? [0, Math.min(length, left)]
//                         : [Math.max(0, length-left), length];
//                 walked.push(track);

//                 const byStation = coverage.get(track);
//                 const hit = byStation && [...end.stations].find(s => byStation.get(s)?.some(
//                     c => c.source != end.source && c.from <= to + 0.01 && from <= c.to + 0.01));
//                 if(hit != null){
//                     for(const t of walked) roads.set(t, hit);
//                     break;
//                 }

//                 travelled += to - from;
//                 if(travelled >= balloonSearch) break;

//                 const next = this.touching[node].filter(o => o != track && walkable(o));
//                 if(next.length != 1 || this.isJunction(next[0]) || this.touching[node].some(t => this.isJunction(t))) break;
//                 entered = node;
//                 track = next[0];
//                 node = this.other(track, node);
//             }
//         }

//         return roads;
//     }

//     distances(walkable, from, cut){
//         const distances = new Map(from.map(n => [n, 0]));
//         const open = new Heap();
//         for(const n of from) open.push([0, n]);
//         while(open.size){
//             const [total, node] = open.pop();
//             if(total >= cut || total > distances.get(node)) continue;

//             for(const t of this.touching[node]){
//                 if(!walkable(t)) continue;
//                 const to = this.other(t, node);
//                 const next = total + this.length[t];
//                 if(distances.has(to) && distances.get(to) <= next) continue;
//                 distances.set(to, next);
//                 open.push([next, to]);
//             }
//         }
//         return distances;
//     }

    /** Posts: switches on the open line, grown over the roads that cannot fit a full block and the switches between them. */
    findPosts(){
        const unused = t => this.tracks[t].category == 'Mainline' && !this.parsed[t].turntable && !this.parsed[t].yard;

        // The length of the plain track between two switches that a track is part of.
        const road = track => {
            const seen = new Set([track]);
            let total = this.length[track];
            for(const node of this.ends[track]){
                const run = this.plainRun(track, node, t => seen.has(t), t => !seen.has(t));
                union(seen, run);
                total += this.sum(run);
            }
            return total;
        };

        const posts = new Set();
        const queue = [];
        const add = tracks => {
            for(const t of tracks){
                if(posts.has(t)) continue;
                posts.add(t);
                queue.push(...this.ends[t]);
            }
        };

        for(const sw of this.switches){
            if(sw.tracks.every(unused)) add(sw.tracks);
        }

        const visited = new Set();
        for(let i=0; i<queue.length; i++){
            const node = queue[i];
            if(visited.has(node)) continue;
            visited.add(node);

            for(const t of this.touching[node]){
                if(posts.has(t) || !unused(t)) continue;
                const sw = this.switchOf[t];
                if(sw){
                    if(sw.tracks.every(unused)) add(sw.tracks);
                }else if(road(t) < this.variables.minBlockLength){
                    add([t]);
                }
            }
        }

        // A track with both ends on the same post only loops around it.
        const parent = Array.from({length: this.nodes}, (_, i) => i);
        const root = n => {
            while(parent[n] != n) n = parent[n] = parent[parent[n]];
            return n;
        };
        for(const t of posts) parent[root(this.ends[t][0])] = root(this.ends[t][1]);

        let added = true;
        while(added){
            added = false;
            for(let t=0; t<this.count; t++){
                const [a, b] = this.ends[t];
                if(posts.has(t) || !unused(t) || root(a) != root(b)) continue;
                if(this.touchesAny(a, posts, [t]) && this.touchesAny(b, posts, [t])){
                    posts.add(t);
                    added = true;
                }
            }
        }

        this.trim(posts, t => posts.has(t) && !this.isJunction(t));

        let number = 0;
        for(const first of [...posts].sort((a, b) => a-b)){
            if(this.tracks[first].post >= 0) continue;

            const open = [first];
            while(open.length){
                const t = open.pop();
                if(this.tracks[t].post >= 0) continue;
                this.tracks[t].post = number;
                this.tracks[t].category = 'Post';
                for(const o of this.touchingBoth(t)){
                    if(posts.has(o)) open.push(o);
                }
            }
            number++;
        }
    }

    /**
     * The mainline is the open line, and inside each station the fastest ways from its passenger platforms and its
     * passthrough tracks to every line that leaves it. A station with neither has instead the fastest way from every line
     * that enters it to each neighbouring station that can be reached through it. Trains do not reverse on these ways.
     */
    findMainline(given){
        for(const info of this.tracks) info.mainline = StationMap.openLine(info);

        const toeTracks = new Set();
        const switchNodes = new Set();
        for(const sw of this.layout.switches){
            const node = this.end(sw.ports[0].track, sw.ports[0].start);
            toeTracks.add(node+','+sw.ports[0].track);
            switchNodes.add(node);
        }

        // Trains pass a switch between the single track and one leg.
        const canPass = (node, from, to) =>
            from != to && (!switchNodes.has(node) || toeTracks.has(node+','+from) != toeTracks.has(node+','+to));

        const cost = all(this.count, () => true).map(t => this.cost(t));
        const stations = [...new Set(this.tracks.filter(t => StationMap.inStation(t) && t.station != null).map(t => t.station))];

        for(const station of stations){
            const inside = t => StationMap.inStation(this.tracks[t]) && this.tracks[t].station == station;

            // A way in: the point where open line meets the station, and the station track it leads onto.
            const entries = [];
            for(let first=0; first<this.count; first++){
                if(!inside(first)) continue;
                for(const node of this.ends[first]){
                    for(const line of this.touching[node]){
                        if(!StationMap.openLine(this.tracks[line]) || !canPass(node, line, first)) continue;
                        entries.push({node, line, first, neighbours: this.neighbours(line, this.other(line, node), station, canPass)});
                    }
                }
            }

            // Cheapest first, from the state given, with the way to each. A state is a track and the end it is left by.
            const search = (startTrack, startNode) => {
                const previous = new Map();
                const best = new Map();
                const open = new Heap();
                const reached = [];

                const offer = (track, node, total, from) => {
                    const key = track+','+node;
                    if(best.has(key) && best.get(key) <= total) return;
                    best.set(key, total);
                    previous.set(key, from);
                    open.push([total, track, node]);
                };

                offer(startTrack, startNode, cost[startTrack], null);
                const done = new Set();
                while(open.size){
                    const [total, on, at] = open.pop();
                    const key = on+','+at;
                    if(total > best.get(key) || done.has(key)) continue;
                    done.add(key);
                    const state = {track: on, node: at, key};
                    reached.push(state);

                    for(const next of this.touching[at]){
                        if(inside(next) && canPass(at, on, next)) offer(next, this.other(next, at), total + cost[next], state);
                    }
                }

                return {reached, previous};
            };

            const mark = (state, previous) => {
                for(let at=state; at; at=previous.get(at.key)) this.tracks[at.track].mainline = true;
            };

            const leaves = (state, exit) =>
                exit.node == state.node && exit.first == state.track && canPass(state.node, state.track, exit.line);

            let seeded = false;
            for(const seed of all(this.count, inside)){
                const platform = this.parsed[seed].usage == 'LP' || given.has(seed);
                const passthrough = this.layout.tracks[seed].name.includes('[--]') && this.layout.tracks[seed].length >= passthroughLength;
                if(!platform && !passthrough) continue;

                const ways = this.ends[seed].map(node => search(seed, node));
                // A track with a way out from one end only is no way through.
                if(!platform && !ways.every(way => way.reached.some(state => entries.some(e => leaves(state, e))))) continue;

                for(const exit of entries){
                    for(const {reached, previous} of ways){
                        const at = reached.find(state => leaves(state, exit));
                        if(!at) continue;
                        mark(at, previous);
                        seeded = true;
                    }
                }
            }

            if(seeded) continue;

            for(const entry of entries){
                const {reached, previous} = search(entry.first, this.other(entry.first, entry.node));

                // The states were reached cheapest first, so the first one that leads somewhere is the fastest way there.
                const served = new Set();
                for(const state of reached){
                    for(const exit of entries){
                        if(exit.node == entry.node || !leaves(state, exit)) continue;
                        const fresh = [...exit.neighbours].filter(n => !served.has(n));
                        if(!fresh.length) continue;
                        union(served, fresh);
                        mark(state, previous);
                    }
                }
            }
        }
    }

    /** The stations a train reaches first when it leaves the station along this line. */
    neighbours(line, node, station, canPass){
        const found = new Set();
        const visited = new Set();
        const open = [[line, node]];
        while(open.length){
            const [track, at] = open.pop();
            if(visited.has(track+','+at)) continue;
            visited.add(track+','+at);

            for(const next of this.touching[at]){
                if(!canPass(at, track, next)) continue;
                const info = this.tracks[next];
                if(StationMap.openLine(info)) open.push([next, this.other(next, at)]);
                else if(StationMap.inStation(info) && info.station != null && info.station != station) found.add(info.station);
            }
        }
        return found;
    }

    /** The length of a track, with its tight curves counted as longer. */
    cost(track){
        const points = this.layout.tracks[track].points;
        let total = 0;
        let last = 0;
        for(let i=1; i<points.length; i++){
            const length = distance(points[last], points[i]);
            if(length < 10 && i < points.length-1) continue;

            // The circle through both ends of the stretch and the point halfway.
            const middle = points[(last+i) >> 1];
            const ax = middle.x-points[last].x, az = middle.z-points[last].z;
            const bx = points[i].x-points[last].x, bz = points[i].z-points[last].z;
            const cross = Math.abs(ax*bz - az*bx);
            const sides = Math.sqrt((ax*ax+az*az) * (bx*bx+bz*bz) * ((bx-ax)*(bx-ax) + (bz-az)*(bz-az)));
            const tight = cross > 1e-6 && sides/(2*cross) < tightRadius;
            total += tight ? length*tightCost : length;
            last = i;
        }
        return total;
    }

    isPassthrough(t){
        const name = this.layout.tracks[t].name;
        return name.startsWith('[Y]') && name.includes('[--]') && this.length[t] >= passthroughLength;
    }

    yardOf(t){
        return numberedTrack.exec(this.layout.tracks[t].name)?.groups.yard ?? null;
    }

    /**
     * The tracks a train can run on to after this one, each with whether it enters it at its start. With `reversing`,
     * every track that joins there, as measured along the rails.
     */
    onward(track, fromStart, reversing = false){
        const next = fromStart ? this.layout.tracks[track].end : this.layout.tracks[track].start;
        if(!next) return [];
        if(next.sw === undefined) return [[next.track, next.trackStart]];

        // Trains pass a switch between the single track and one leg.
        return this.layout.switches[next.sw].ports
            .filter((_, p) => reversing ? p != next.port : (next.port == 0) != (p == 0))
            .map(port => [port.track, port.start]);
    }

    /**
     * A yard has the mainline running through it if it has a passenger platform, or has a passthrough track or a track on
     * the mainline and does not head into a dead end. A yards need the platform.
     */
    findKinds(given){
        const numbered = all(this.count, t => this.yardOf(t) != null);
        const through = new Set(all(this.count, t => this.isPassthrough(t)).flatMap(t => this.yardsJoinedBy(t)));
        union(through, numbered.filter(t => this.tracks[t].mainline).map(t => this.yardOf(t)));

        for(const t of numbered){
            const yard = this.yardOf(t);
            const platform = this.parsed[t].usage == 'LP' || given.has(t);
            if(platform || (through.has(yard) && !yard.endsWith('_[A') && this.reachesMainline(t, true) && this.reachesMainline(t, false))){
                this.mainlineYards.add(yard);
            }
        }

        for(const t of numbered) this.tracks[t].kind = this.mainlineYards.has(this.yardOf(t)) ? 'MainlineYard' : 'Other';
        for(let t=0; t<this.count; t++){
            const info = this.tracks[t];
            if(info.kind == 'None' && StationMap.inStation(info) && info.mainline) info.kind = 'Mainline';
        }

        for(const t of all(this.count, t => this.isPassthrough(t))){
            const yards = this.yardsJoinedBy(t);
            if(yards.length) this.tracks[t].kind = yards.some(y => this.mainlineYards.has(y)) ? 'MainlineYard' : 'Other';
        }

        // A ladder that both kinds of yard use belongs to the yard with the mainline.
        this.ladders(numbered.filter(t => this.tracks[t].kind == 'MainlineYard'), 'MainlineYard');
        this.ladders(all(this.count, t => this.tracks[t].kind == 'Other' || (this.tracks[t].category == 'Service' && !this.tracks[t].mainline)), 'Other');
    }

    /** Gives the kind to all that trains run over between these tracks and the mainline or another yard track. */
    ladders(from, kind){
        const open = [];
        for(const t of from){
            if(this.tracks[t].kind == 'None') this.tracks[t].kind = kind;
            open.push([t, true], [t, false]);
        }

        const visited = new Set();
        while(open.length){
            const at = open.pop();
            if(visited.has(String(at))) continue;
            visited.add(String(at));

            for(const next of this.onward(at[0], at[1])){
                const info = this.tracks[next[0]];
                // A yard with the mainline has no use for a way that leads only into other yard tracks.
                if(!StationMap.inStation(info) || info.mainline || this.yardOf(next[0]) != null || (info.kind != 'None' && info.kind != kind)
                    || (kind == 'MainlineYard' && !this.reachesMainline(next[0], next[1], true))){
                    continue;
                }

                info.kind = kind;
                open.push(next);
            }
        }
    }

    /** Whether a train leaving this track this way can go on to the mainline without reversing. */
    reachesMainline(track, fromStart, ladderOnly = false){
        const open = [[track, fromStart]];
        const visited = new Set();

        while(open.length){
            const at = open.pop();
            if(visited.has(String(at))) continue;
            visited.add(String(at));

            for(const next of this.onward(at[0], at[1])){
                if(this.tracks[next[0]].mainline) return true;
                if(ladderOnly && this.yardOf(next[0]) != null) continue;
                open.push(next);
            }
        }

        return false;
    }

    /**
     * The yard whose ladder both ends of a passthrough track join: the one with the least track from those ends to its
     * numbered tracks. A yard that only runs alongside is much farther by rail.
     */
    yardsJoinedBy(track){
        const ends = [this.yardsFrom(track, true), this.yardsFrom(track, false)];
        const totals = [...new Set(ends.flatMap(end => [...end.keys()]))].map(yard => ({
            yard,
            ends: ends.filter(end => end.has(yard)).length,
            length: ends.reduce((sum, end) => sum + (end.get(yard) ?? 0), 0),
        }));
        if(!totals.length) return [];

        // A yard reached from more ends comes first.
        const best = [...totals].sort((a, b) => b.ends-a.ends || a.length-b.length)[0];
        return totals.filter(t => t.ends == best.ends && t.length-best.length < 1).map(t => t.yard);
    }

    /** How far each yard's nearest numbered track is by rail beyond one end of a passthrough track. */
    yardsFrom(track, fromStart){
        const found = new Map();
        const best = new Map();
        const open = new Heap();
        open.push([0, track, fromStart ? 1 : 0]);

        while(open.size){
            const [length, at, start] = open.pop();

            for(const next of this.onward(at, !!start, true)){
                const [t, s] = next;
                if(t == track) continue;

                const yard = this.yardOf(t);
                if(yard != null){
                    if(!found.has(yard) || length < found.get(yard)) found.set(yard, length);
                    continue;
                }

                const total = length + this.length[t];
                const key = String(next);
                if(this.isPassthrough(t) || total > 2*this.variables.trainLength || (best.has(key) && best.get(key) <= total)) continue;

                best.set(key, total);
                open.push([total, t, s ? 1 : 0]);
            }
        }

        return found;
    }
}
