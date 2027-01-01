'use strict';

/*
 * Simulation of the US Signals mod's placement (mod master 066c2a5), a throwaway copy for trying out rules.
 * This file builds the mod's TrackLayout from the map's track data.
 * A track: {name, points: [{x,y,z}], start, end, length}. A connection is null at a dead end, {sw, port} at a
 * switch, or {track, trackStart} where two tracks join. A switch: {name, ports: [{track, start}], through}.
 */

export const distance = (a, b) => Math.sqrt((a.x-b.x)**2 + (a.y-b.y)**2 + (a.z-b.z)**2);
const flat = (a, b) => Math.sqrt((a.x-b.x)**2 + (a.z-b.z)**2);

export const isThrough = name => name.startsWith('[track through]');

/** Points about a metre apart along a bezier track. */
function sample(controls){
    const points = [controls[0].position];
    for(let k=0; k+1<controls.length; k++){
        const q = [controls[k].position, controls[k].h2, controls[k+1].h1, controls[k+1].position];
        const n = Math.max(4, Math.trunc(flat(q[0], q[1]) + flat(q[1], q[2]) + flat(q[2], q[3])));
        for(let i=1; i<=n; i++){
            const u = i/n;
            const v = 1-u;
            const w = [v*v*v, 3*u*v*v, 3*u*u*v, u*u*u];
            const point = {x: 0, y: 0, z: 0};
            for(let j=0; j<4; j++){
                point.x += q[j].x*w[j];
                point.y += q[j].y*w[j];
                point.z += q[j].z*w[j];
            }
            points.push(point);
        }
    }
    return points;
}

export function buildLayout(trackData){
    const tracks = trackData.filter(item => item.type == 'bezier').map(item => {
        const points = sample(item.points);
        let length = 0;
        for(let i=1; i<points.length; i++) length += distance(points[i-1], points[i]);
        return {name: item.name, points, length, start: null, end: null};
    });
    const switches = [];

    const ends = [];
    tracks.forEach((track, i) => {
        ends.push({i, start: true, p: track.points[0]});
        ends.push({i, start: false, p: track.points[track.points.length-1]});
    });
    // Only to find ends near a place quickly, the order of `ends` is kept.
    const cells = new Map();
    const cell = p => `${Math.floor(p.x/4)},${Math.floor(p.z/4)}`;
    ends.forEach((end, order) => {
        end.order = order;
        const key = cell(end.p);
        if(!cells.has(key)) cells.set(key, []);
        cells.get(key).push(end);
    });
    const near = p => {
        const found = [];
        for(let i=-1; i<=1; i++){
            for(let j=-1; j<=1; j++){
                for(const end of cells.get(cell({x: p.x+i*4, z: p.z+j*4})) ?? []){
                    if(flat(end.p, p) < 1) found.push(end);
                }
            }
        }
        return found.sort((a, b) => a.order-b.order);
    };

    // The double track export has wrong positions for its own junctions, so they are found from their legs instead.
    const named = trackData.filter(item => item.type == 'junction').map(item => ({name: item.name, at: item.position}));
    const seen = [];
    for(const track of tracks.filter(t => t.name.startsWith('[track through]'))){
        for(const e of [track.points[0], track.points[track.points.length-1]]){
            if(near(e).filter(x => tracks[x.i].name.startsWith('[track')).length < 2 || seen.some(x => flat(x.at, e) < 1)) continue;
            const match = named.find(n => flat(n.at, e) < 1);
            seen.push({name: match?.name ?? `DT-unnamed-${seen.length}`, at: e});
        }
    }

    const used = new Set();
    for(const junction of seen){
        const at = near(junction.at).filter(e => !used.has(e.order));
        const stem = at.filter(e => !tracks[e.i].name.startsWith('[track'));
        const legs = at.filter(e => tracks[e.i].name.startsWith('[track'));
        if(!stem.length && legs.length == 3) stem.push(legs.shift());
        if(stem.length != 1 || legs.length != 2){
            console.log(`Odd junction ${junction.name}`);
            continue;
        }
        const ordered = [stem[0], legs[0], legs[1]];
        const index = switches.length;
        const added = {name: junction.name, ports: ordered.map(e => ({track: e.i, start: e.start})), through: 1};
        for(let port=1; port<3; port++){
            if(isThrough(tracks[ordered[port].i].name)) added.through = port;
        }
        ordered.forEach((e, port) => {
            used.add(e.order);
            tracks[e.i][e.start ? 'start' : 'end'] = {sw: index, port};
        });
        switches.push(added);
    }

    for(const a of ends){
        if(used.has(a.order)) continue;
        const b = near(a.p).find(e => e.i != a.i && !used.has(e.order) && Math.abs(e.p.y - a.p.y) < 1);
        if(b) tracks[a.i][a.start ? 'start' : 'end'] = {track: b.i, trackStart: b.start};
    }

    return {tracks, switches};
}
