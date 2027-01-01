'use strict';

/*
 * Port of the mod's Placement/SignalPlanner.cs: decides where signals stand.
 * - Switches close to each other form one interlocking. Signals stand on the tracks that enter it, not inside it.
 * - A yard has signals on its tracks and ladder only if the mainline runs through it. Every other yard and every
 *   service area has only one on each way out.
 * - Numbered tracks of a signalled yard that join into one lead share a signal on it. Where a ladder runs straight into
 *   the mainline, and in yards that trains depart from, each track has its own.
 * - A signalled yard's through track and a long road through a station are signalled at both ends.
 * - A station behind a single short line has one signal out and one in on that line.
 * - Spurs, abandoned track and buffer ends get none.
 * - The mainline, through tracks and platform exits have masts, everything else dwarfs.
 */

import {distance, findCrossings} from './layout.js';
import {StationMap, numberedTrack} from './stationmap.js';

export const noRoom = 'no room clear of the neighbouring tracks';

const platformExit = 'exit from a passenger platform';
const storageExit = 'exit from a storage track';
const cellSize = 8;
/** How far from its track the place of a rural platform may be. */
const platformReach = 15;

const stationTrack = /^\[Y\]_\[(?<station>\w+)\]_/;
const trackId = /^(?<station>\w+)-(?<yard>[A-Z])(?<number>\d+)(?<use>[A-Z]+)$/;

/** Sides of switches are kept as one number, so that they can be keys of maps and sets. */
const side = (sw, port) => sw*4 + port;
const switchOf = key => key >> 2;
const portOf = key => key & 3;

export function plan(layout, variables, platforms = '', servicePoints = []){
    const planner = new SignalPlanner(layout, variables);
    planner.servicePoints = servicePoints;
    planner.findPlatforms(platforms);
    return planner.run();
}

class SignalPlanner {
    /** Passenger platform tracks besides those named "-LP". */
    platforms = new Set();
    links = new Map();
    handThrown = new Set();
    /** The two signals on the line of a station that hangs off a single one. */
    singleLine = new Map();
    /** The sides of switches in such a station. */
    behindSingleLine = new Set();
    /** The signals that trains leaving a platform or a yard track on the mainline come to first, which are masts. */
    mastExits = new Map();

    constructor(layout, variables){
        this.layout = layout;
        this.variables = variables;
    }

    ports(sw){
        return this.layout.switches[sw].ports.length;
    }

    /** The sides a train can leave by after arriving at this one. */
    exitsOf(key){
        const result = [];
        for(let exit=0; exit<this.ports(switchOf(key)); exit++){
            if((portOf(key) == 0) != (exit == 0)) result.push(side(switchOf(key), exit));
        }
        return result;
    }

    findPlatforms(platforms){
        const tracks = this.layout.tracks;
        for(const platform of platforms.split(';').filter(p => p)){
            const id = trackId.exec(platform);
            if(id){
                const {station, yard, number, use} = id.groups;
                const name = `[Y]_[${station}]_[${yard}-${String(Number(number)).padStart(2, '0')}-${use}]`;
                tracks.forEach((track, t) => {
                    if(track.name == name) this.platforms.add(t);
                });
                continue;
            }

            const xyz = platform.split(',');
            if(xyz.length != 3) continue;
            const at = {x: Number(xyz[0]), y: Number(xyz[1]), z: Number(xyz[2])};

            let nearest = -1;
            let best = platformReach;
            tracks.forEach((track, t) => {
                for(const point of track.points){
                    const d = distance(point, at);
                    if(d < best){
                        nearest = t;
                        best = d;
                    }
                }
            });
            if(nearest >= 0) this.platforms.add(nearest);
        }
    }

    isPlatform(track){
        return this.platforms.has(track) || numberedTrack.exec(this.layout.tracks[track].name)?.groups.use == 'LP';
    }

    run(){
        this.map = StationMap.build(this.layout, this.variables, this.platforms, this.servicePoints);
        this.buildGrid();
        this.buildLinks();
        this.findCrossings();
        this.findHandThrown();
        this.markOrdinary();
        this.findSingleLineStations();

        const places = [];
        const skipped = [];
        const exits = this.exits();
        for(const [key, link] of this.links){
            const [needed, why] = this.singleLine.has(key) ? [true, this.singleLine.get(key)]
                : this.behindSingleLine.has(key) ? [false, 'in a station behind a single line']
                : exits.has(key) ? [true, exits.get(key)]
                : this.isClosed(link) ? [false, 'inside a yard with signals only on its ways out']
                : this.judge(switchOf(key), link);
            if(needed) places.push({key, rule: why});
            else skipped.push({sw: switchOf(key), port: portOf(key), governs: link.governs, reason: why});
        }

        this.behindCrossings(places);
        places.sort((a, b) => a.key-b.key);
        const signalled = new Set(places.map(p => p.key));
        const signals = [];

        for(const {key, rule} of places){
            const link = this.links.get(key);
            const mast = this.mastExits.get(key) ?? this.mastFor(link);
            // A station's single line can be too short to clear the tracks beside it. Its signals stand there all the same.
            const spot = this.stand(link, portOf(key), mast)
                ?? (this.singleLine.has(key) ? this.squeeze(link, portOf(key)) : null)
                ?? this.between(link, portOf(key));
            if(!spot){
                skipped.push({sw: switchOf(key), port: portOf(key), governs: link.governs, reason: noRoom});
                continue;
            }

            const crossed = [...new Set(link.crossings
                .filter(c => c.at < spot.distance && link.parts.every(([track]) => track != c.other))
                .map(c => c.other))];
            signals.push({
                sw: switchOf(key), port: portOf(key), track: spot.track, point: spot.point, forward: spot.forward,
                dwarf: spot.dwarf, routes: this.hasDivergingRoute(key, signalled) ? 2 : 1, governs: link.governs,
                rule, reason: spot.reason, lastResort: !!spot.lastResort, offset: spot.offset ?? null, crossed,
            });
        }

        return {signals, skipped, map: this.map};
    }

    /** Where crossings leave no room for a signal before its switch, it goes behind that switch, on each way that leads to it. */
    behindCrossings(places){
        const taken = new Set(places.map(p => p.key));
        // Those moved back, which may have to move back once more where the legs run close together.
        const moved = new Set();
        for(let i=0; i<places.length; i++){
            const {key, rule} = places[i];
            const link = this.links.get(key);
            const far = link.to;
            if((!link.crossings.length && !moved.has(key)) || far == null || this.stand(link, portOf(key))
                || (this.singleLine.has(key) && this.squeeze(link, portOf(key)))){
                continue;
            }

            const behind = [];
            for(let p=0; p<this.ports(switchOf(far)); p++){
                const other = side(switchOf(far), p);
                if((portOf(far) == 0) != (p == 0) && !taken.has(other)){
                    taken.add(other);
                    behind.push(other);
                }
            }
            if(!behind.length) continue;

            places.splice(i--, 1);
            for(const other of behind){
                places.push({key: other, rule});
                moved.add(other);
                // A station's single line is as short behind the switch.
                if(this.singleLine.has(key)) this.singleLine.set(other, this.singleLine.get(key));
            }
        }
    }

    /**
     * Where trains leave the numbered yard tracks and the service areas. Tracks that join into one lead with room for a
     * signal share the signal on it. Without such a lead each track has its own.
     */
    exits(){
        const exits = new Map();
        const yardsUsed = use => new Set(this.layout.tracks
            .map(t => numberedTrack.exec(t.name))
            .filter(m => m?.groups.use == use)
            .map(m => m.groups.yard));
        const departures = yardsUsed('O');
        // Only the platforms the map names: those of Passenger Jobs do not change how much room a lead needs.
        const passenger = yardsUsed('LP');

        // The key is the side of the switch a train leaves through, so the walk from it runs back along the track.
        for(const [key, link] of this.links){
            if(this.isClosed(link)) continue;

            // No signal where the only way on leads to more sidings.
            if(link.yardTrack == null || !this.reachesMainline(key)) continue;

            const yard = yardName(link.yardTrack);
            const room = passenger.has(yard) || (departures.has(yard) && link.to != null && this.reachesMainline(link.to))
                ? this.variables.departureLeadLength
                : this.variables.yardLeadLength;
            let at = key;
            let best = at;
            const visited = new Set([at]);

            // Follow the train on for as long as its way only joins others.
            while(portOf(at) != 0 && !this.joinsRunningLine(side(switchOf(at), 3-portOf(at)))){
                const next = this.links.get(side(switchOf(at), 0)).to;
                if(next == null || visited.has(next)) break;
                visited.add(next);
                const onward = this.links.get(next);
                if(onward.category == 'Abandoned' || onward.yardTrack != null) break;
                if(this.isThroughLink(onward) || (onward.mainline && onward.length >= this.variables.sharedLeadLength
                    && (!onward.inStation || onward.length >= this.variables.runTrackLength
                        || this.tracksBehind(switchOf(at)) < this.variables.sharedLeadTracks))) break;

                at = next;
                if(onward.length >= room && this.stand(onward, portOf(at))) best = at;
            }

            exits.set(best, best == key ? 'yard track exit' : 'lead out of a yard');
            // The link of a numbered track starts at the switch its trains leave by.
            const mast = this.mastFor(link);
            if(mast && (!this.mastExits.has(best) || mast == platformExit)) this.mastExits.set(best, mast);
        }

        this.closedExits(exits);
        return exits;
    }

    /**
     * The signals of the yards without the mainline and of the service areas. Trains from each track get one at the last
     * place that all their ways to the mainline pass. A signal that another one follows on every way is left out.
     */
    closedExits(exits){
        const found = new Map();
        for(const [key, link] of this.links){
            if(!this.isClosed(link) || (link.yardTrack == null && link.category != 'Service')) continue;

            // Ways that run through another yard track count only if there are no others.
            let past = false;
            let {reached, leaves} = this.reach(key, past, null);
            if(!leaves) ({reached, leaves} = this.reach(key, past = true, null));
            if(!leaves) continue;

            // The places that every way passes, nearest to the mainline first.
            const spot = [...reached].reverse().find(at =>
                (at == key || !this.leavesWithout(key, past, new Set([at])))
                && (this.links.get(at).yardTrack != null || this.links.get(at).length >= this.variables.yardLeadLength)
                && this.stand(this.links.get(at), portOf(at))) ?? key;

            if(this.isStorageExit(link)) this.mastExits.set(spot, storageExit);
            found.set(spot, this.links.get(spot).category == 'Service' ? 'exit of a service area'
                : this.links.get(spot).yardTrack != null ? 'yard track exit'
                : 'lead out of a yard');
        }

        for(const at of [...found.keys()].sort((a, b) => a-b)){
            const others = new Set([...found.keys()].filter(other => other != at && this.stand(this.links.get(other), portOf(other))));
            if(!this.leavesWithout(at, false, others) && !this.leavesWithout(at, true, others)) found.delete(at);
        }

        for(const [key, why] of found) exits.set(key, why);
    }

    leavesWithout(from, past, without){
        return this.reach(from, past, without).leaves;
    }

    /**
     * Where a train can go inside the closed yard from here, nearest first, and whether it can get from there to the
     * mainline. The first place never counts as one to avoid.
     */
    reach(from, past, without){
        const reached = [from];
        const seen = new Set(reached);
        let leaves = false;

        for(let i=0; i<reached.length; i++){
            for(const exit of this.exitsOf(reached[i])){
                const onward = this.links.get(exit);
                if(onward.category == 'Spur' || onward.category == 'Abandoned') continue;
                if(!this.isClosed(onward)){
                    leaves ||= onward.mainline || (onward.to != null && this.reachesMainline(onward.to));
                }else if((past || onward.yardTrack == null) && onward.to != null && !without?.has(onward.to) && !seen.has(onward.to)){
                    seen.add(onward.to);
                    reached.push(onward.to);
                }
            }
        }

        return {reached, leaves};
    }

    /** A link of a yard without the mainline or of a service area, which has no signals inside. */
    isClosed(link){
        const tracks = this.map.tracks;
        return link.yardTrack != null
            ? !this.map.mainlineYards.has(yardName(link.yardTrack))
            : !link.mainline && link.parts.some(([t]) => tracks[t].kind == 'Other') && link.parts.every(([t]) => tracks[t].kind != 'MainlineYard');
    }

    /** Without signals of its own, a yard's through track is just one more of its tracks. */
    markOrdinary(){
        for(const link of this.links.values()){
            // The passthrough track itself says whose it is, not the short pieces at its ends.
            link.ordinary = link.yardTrack == null && link.parts.some(([t]) => this.layout.tracks[t].name.includes('[--]')
                && this.layout.tracks[t].length >= this.variables.passthroughLength
                && this.map.tracks[t].kind == 'Other');
        }
    }

    /** A yard's through track, "--" in its name. */
    isThroughLink(link){
        return !link.ordinary && link.name.startsWith('[Y]') && link.name.includes('[--]') && link.length >= this.variables.passthroughLength;
    }

    /**
     * Finds the stations that one line cuts off from every other station, taking for each the line farthest from it. If
     * that line is long, it is a branch line and the station is left as it is.
     */
    findSingleLineStations(){
        const tracks = new Map();
        this.layout.tracks.forEach((track, t) => {
            const match = this.map.tracks[t].category != 'Abandoned' && stationTrack.exec(track.name);
            if(match) tracks.set(t, match.groups.station);
        });
        const sizes = new Map();
        for(const station of tracks.values()) sizes.set(station, (sizes.get(station) ?? 0) + 1);
        const found = [];

        for(const [key, link] of this.links){
            const far = link.to;
            if(far == null || link.parts.some(([t]) => tracks.has(t))) continue;
            const switches = this.sideOfLine(key, far);
            if(!switches) continue;

            const inside = new Set([...switches]
                .flatMap(s => this.layout.switches[s].ports.flatMap((_, p) => this.links.get(side(s, p)).parts))
                .map(([t]) => t)
                .filter(t => tracks.has(t)));
            const stations = [...new Set([...inside].map(t => tracks.get(t)))];
            if(stations.length != 1 || inside.size != sizes.get(stations[0])) continue;

            found.push({station: stations[0], switches, into: key, outOf: far});
        }

        for(const station of new Set(found.map(line => line.station))){
            const lines = found.filter(line => line.station == station).sort((a, b) => b.switches.size-a.switches.size);
            if(this.links.get(lines[0].into).length >= this.variables.runTrackLength) continue;

            const {switches, into, outOf} = lines[0];
            const sides = [...switches].flatMap(s => this.layout.switches[s].ports.map((_, p) => side(s, p)));

            // Trains leave from the platforms the game names, so those stations are signalled in full.
            if(sides.flatMap(at => this.links.get(at).parts)
                .some(([t]) => numberedTrack.exec(this.layout.tracks[t].name)?.groups.use == 'LP')){
                continue;
            }

            for(const at of sides) this.behindSingleLine.add(at);
            this.singleLine.set(outOf, 'way out of a station on a single line');
            this.singleLine.set(into, 'way into a station on a single line');
        }
    }

    /** The switches on the near side of a link, or null if there is another way to its far end. */
    sideOfLine(near, far){
        if(switchOf(near) == switchOf(far)) return null;
        const switches = new Set([switchOf(near)]);
        const open = [...switches];

        while(open.length){
            const at = open.pop();
            for(let p=0; p<this.ports(at); p++){
                const next = this.links.get(side(at, p)).to;
                if(side(at, p) == near || next == null) continue;
                if(switchOf(next) == switchOf(far)) return null;
                if(!switches.has(switchOf(next))){
                    switches.add(switchOf(next));
                    open.push(switchOf(next));
                }
            }
        }

        return switches;
    }

    onMainline(track){
        return this.map.tracks[track].mainline && numberedTrack.test(this.layout.tracks[track].name);
    }

    /** Whether the link runs over a storage track that trains are to depart from. */
    isStorageExit(link){
        return this.variables.departFromStorage
            && link.parts.some(([t]) => ['S', 'SP'].includes(numberedTrack.exec(this.layout.tracks[t].name)?.groups.use));
    }

    /** Why trains leaving along this numbered track come to a mast, if they do. */
    mastFor(link){
        if(link.parts.some(([t]) => this.isPlatform(t))) return platformExit;

        if(this.isStorageExit(link)) return storageExit;

        // Only in a yard with signals of its own: the others have just their ways out.
        return link.parts.some(([t]) => this.onMainline(t) && this.map.mainlineYards.has(yardName(this.layout.tracks[t].name)))
            ? 'exit from a yard track on the mainline'
            : null;
    }

    /** How many numbered tracks join into one at this switch. */
    tracksBehind(sw){
        const open = [side(sw, 1), side(sw, 2)];
        const visited = new Set();
        const tracks = new Set();

        while(open.length){
            const at = open.pop();
            if(visited.has(at)) continue;
            visited.add(at);

            const link = this.links.get(at);
            if(link.yardTrack != null) tracks.add(link.yardTrack);
            else if(link.length < this.variables.runTrackLength && link.to != null) open.push(...this.exitsOf(link.to));
        }

        return tracks.size;
    }

    /** Whether this side of a switch leads to a running line over nothing but the short pieces of a ladder. */
    joinsRunningLine(key){
        const open = [key];
        const visited = new Set();

        while(open.length){
            const at = open.pop();
            if(visited.has(at)) continue;
            visited.add(at);

            const link = this.links.get(at);
            // The open line, or a through track of a yard.
            if((link.mainline && !link.inStation) || this.isThroughLink(link)) return true;
            if(link.length >= this.variables.sharedLeadLength || link.yardTrack != null || link.to == null) continue;
            open.push(...this.exitsOf(link.to));
        }

        return false;
    }

    /** Whether a train that reaches this side of a switch can go on to the mainline without reversing. */
    reachesMainline(from){
        const open = [from];
        const visited = new Set();

        while(open.length){
            const at = open.pop();
            if(visited.has(at)) continue;
            visited.add(at);

            for(const exit of this.exitsOf(at)){
                const onward = this.links.get(exit);
                if(onward.mainline) return true;
                if(onward.to != null) open.push(onward.to);
            }
        }

        return false;
    }

    judge(sw, link){
        // Numbered tracks and service areas have their signals where exits() puts them.
        if(link.yardTrack != null) return [false, 'served by the signal on its lead'];
        if(link.category == 'Spur') return [false, 'spur'];
        if(link.category == 'Abandoned') return [false, 'abandoned track'];
        if(link.category == 'Service' && !link.mainline) return [false, 'inside a service area'];
        if(this.isThroughLink(link) && link.to != null) return [true, 'through track'];
        if(this.handThrown.has(sw)) return [false, 'switch inside a hand-thrown yard'];
        if(link.to == null) return [false, 'dead end that is not a yard track'];

        const runTrack = Math.max(this.variables.runTrackLength, this.variables.trainLength);
        if(link.inStation && !link.mainline){
            return link.length >= runTrack ? [true, 'run track through a station'] : [false, 'inside a station, off its mainline'];
        }

        // Inside a station only a road long enough to be a run track is signalled, the rest belongs to the interlockings.
        return link.length >= (link.inStation ? runTrack : this.variables.trainLength)
            ? [true, 'track between switches that holds a train']
            : [false, 'track shorter than a train, part of an interlocking'];
    }

    buildLinks(){
        this.layout.switches.forEach((sw, s) => {
            sw.ports.forEach((port, p) => this.links.set(side(s, p), this.walk(port.track, port.start)));
        });
    }

    /** Notes on each link how far from its switch the rail crossings on it are. */
    findCrossings(){
        const byTrack = new Map();
        for(const c of findCrossings(this.layout)){
            if(!byTrack.has(c.track)) byTrack.set(c.track, []);
            byTrack.get(c.track).push(c);
        }

        for(const link of this.links.values()){
            let before = 0;
            for(const [track, forward] of link.parts){
                const length = this.layout.tracks[track].length;
                for(const c of byTrack.get(track) ?? []){
                    link.crossings.push({at: before + (forward ? c.distance : length-c.distance), other: c.other});
                }
                before += length;
            }
            link.crossings.sort((a, b) => a.at-b.at || a.other-b.other);
        }
    }

    /** Follows the track away from a switch until the next switch or the end of the line. */
    walk(track, fromStart){
        const link = {
            parts: [], to: null, length: 0, name: '', yardTrack: null, governs: '', category: 'Mainline',
            mainline: false, inStation: false, ordinary: false, crossings: [],
        };
        const visited = new Set();
        let longest = -1;

        while(!visited.has(track)){
            visited.add(track);
            const current = this.layout.tracks[track];
            link.parts.push([track, fromStart]);

            let length = current.length;
            link.length += length;

            const info = this.map.tracks[track];
            link.mainline ||= info.mainline;

            // The pieces inside a switch say nothing about what the track is, unless there is nothing else.
            if(current.name.startsWith('[track')) length = 0;
            if(length > longest){
                longest = length;
                link.name = current.name;
                link.category = info.category;
                link.inStation = StationMap.inStation(info);
            }

            if(numberedTrack.test(current.name)) link.yardTrack ??= current.name;

            const next = fromStart ? current.end : current.start;
            if(!next) break;
            if(next.sw !== undefined){
                link.to = side(next.sw, next.port);
                break;
            }
            track = next.track;
            fromStart = next.trackStart;
        }

        link.governs = link.yardTrack ?? link.name;
        return link;
    }

    /** Marks the switches that are only reached over one track, when there are few of them. */
    findHandThrown(){
        for(const [key, link] of this.links){
            const from = switchOf(key);
            const to = link.to;
            if(to == null) continue;

            const switches = new Set([switchOf(to)]);
            const open = [...switches];
            let bridge = from != switchOf(to);

            for(let i=0; bridge && i<open.length && switches.size<=this.variables.handThrownSwitches; i++){
                const current = open[i];
                for(let p=0; p<this.ports(current); p++){
                    if(side(current, p) == to) continue;
                    const next = this.links.get(side(current, p)).to;
                    if(next == null) continue;
                    if(switchOf(next) == from) bridge = false;
                    else if(!switches.has(switchOf(next))){
                        switches.add(switchOf(next));
                        open.push(switchOf(next));
                    }
                }
            }

            if(bridge && switches.size <= this.variables.handThrownSwitches){
                for(const s of switches) this.handThrown.add(s);
            }
        }
    }

    hasDivergingRoute(key, signalled){
        const open = [key];
        const visited = new Set();

        while(open.length){
            const at = open.pop();
            if(visited.has(at)) continue;
            visited.add(at);

            for(const exit of this.exitsOf(at)){
                // A route into a spur only ever shows stop.
                if(this.links.get(exit).category == 'Spur') continue;

                const leg = portOf(at) == 0 ? portOf(exit) : portOf(at);
                if(leg != this.layout.switches[switchOf(at)].through) return true;

                const next = this.links.get(exit).to;
                if(next != null && !signalled.has(next)) open.push(next);
            }
        }

        return false;
    }

    buildGrid(){
        this.grid = new Map();
        this.layout.tracks.forEach((track, t) => {
            for(const point of track.points){
                const x = Math.floor(point.x/cellSize), z = Math.floor(point.z/cellSize);
                const key = x*100000 + z;
                if(!this.grid.has(key)) this.grid.set(key, []);
                this.grid.get(key).push([t, point]);
            }
        });
    }

    /** Whether any track other than the signal's own comes this close. */
    trackWithin(p, reach, own){
        const x = Math.floor(p.x/cellSize), z = Math.floor(p.z/cellSize);
        for(let i=x-1; i<=x+1; i++){
            for(let j=z-1; j<=z+1; j++){
                const list = this.grid.get(i*100000 + j);
                if(!list) continue;

                for(const [track, other] of list){
                    const dx = other.x-p.x, dz = other.z-p.z;
                    // Tracks on a bridge or in a tunnel underneath do not count.
                    if(dx*dx + dz*dz < reach*reach && Math.abs(other.y-p.y) < 4 && !own.has(track)) return true;
                }
            }
        }
        return false;
    }

    /** The first place next to the track, going away from the switch, that is clear of all other tracks. */
    stand(link, port, mastBecause = null){
        const v = this.variables;
        // No signal faces into a closed yard, so one on its lead may stand past the middle.
        const whole = link.yardTrack == null && this.isClosed(link);
        const dwarf = this.find(link, port, v.trackClearance, v.dwarfClearance, true, whole)
            ?? this.find(link, port, v.tightTrackClearance, v.dwarfClearance, true, whole)
            ?? this.find(link, port, v.squeezedTrackClearance, v.dwarfClearance, true, whole);
        // A numbered track, a lead and a siding are not passthrough, so they get dwarfs.
        const mainline = link.mainline && link.yardTrack == null;
        const through = this.isThroughLink(link);
        if(!mainline && !through && mastBecause == null) return dwarf && {...dwarf, reason: 'not a passthrough track or the mainline'};

        const mast = this.find(link, port, v.trackClearance, v.mastClearance, false)
            ?? this.find(link, port, v.tightTrackClearance, v.mastClearance, false);

        if(mastBecause != null && mast) return {...mast, reason: mastBecause};

        // In a yard, a mast that would have to stand much farther back than a dwarf counts as having limited space.
        if(link.inStation && !link.mainline && dwarf && (!mast || mast.distance > dwarf.distance + v.mastExtraDistance)){
            return {...dwarf, reason: 'limited space for a mast'};
        }

        if(mast) return {...mast, reason: link.mainline ? 'mainline' : 'passthrough track with room'};

        return dwarf && {...dwarf, reason: 'no room for a mast anywhere, last resort', lastResort: true};
    }

    squeeze(link, port){
        const spot = this.find(link, port, 0, this.variables.dwarfClearance, true, true);
        return spot && {...spot, reason: 'a short single line, too close to clear the tracks beside it', lastResort: true};
    }

    /**
     * Where tracks are too close for a signal at its usual distance anywhere, a dwarf stands nearer its own track, in the
     * middle of the gap to the next one.
     */
    between(link, port){
        const v = this.variables;
        const spot = this.find(link, port, v.squeezedTrackClearance, v.squeezedSignalOffset, true, false, v.squeezedSignalOffset);
        return spot && {...spot, reason: 'no room at the usual distance, in the middle between the tracks', lastResort: true};
    }

    find(link, port, fouling, clearance, dwarf, whole = false, offset = null){
        const v = this.variables;
        const sideways = offset ?? v.signalOffset;
        // With a switch at both ends, a signal past the middle would belong to the other end.
        let limit = link.to == null || whole ? link.length : link.length/2;
        let first = port == 0 ? v.facingSwitchGap : v.trailingSwitchGap;
        const own = new Set(link.parts.map(([t]) => t));

        // A train held here must not stand on a crossing, so the signal goes behind all that are close.
        let held = 0;
        for(const {at} of link.crossings){
            if(at <= Math.max(held, first) + v.crossingReach) held = at;
        }
        if(held > 0){
            first = Math.max(first, held + v.trackClearance);
            limit = link.length;
        }

        let walked = 0;
        let previous = null;
        for(const [track, forward] of link.parts){
            const points = this.layout.tracks[track].points;
            for(let n=0; n<points.length; n++){
                const i = forward ? n : points.length-1-n;
                const p = points[i];
                if(previous) walked += distance(previous, p);
                previous = p;

                if(walked < first) continue;
                if(walked > Math.min(first + v.signalSearchLength, limit)) return null;

                const before = points[Math.max(i-1, 0)];
                const after = points[Math.min(i+1, points.length-1)];
                const ax = forward ? after.x-before.x : before.x-after.x;
                const az = forward ? after.z-before.z : before.z-after.z;
                const size = Math.sqrt(ax*ax + az*az);
                if(size < 1e-6) continue;

                // The signal faces away from the switch, towards the train, and stands on the train's right.
                const signal = {x: p.x - az/size*sideways, y: p.y, z: p.z + ax/size*sideways};
                if(!this.trackWithin(p, fouling, own) && !this.trackWithin(signal, clearance, own)){
                    return {track, point: i, forward, dwarf, distance: walked, offset, reason: '', lastResort: false};
                }
            }
        }

        return null;
    }
}

function yardName(name){
    return numberedTrack.exec(name).groups.yard;
}
