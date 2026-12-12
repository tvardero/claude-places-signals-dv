'use strict';
import {minBlockLength, maxBlockLength} from './stationmap.js';
import * as Bezier from './bezierlib.js';

/** Meters on each side of a crossing that belong to the crossing's own circuit */
const crossingReach = 1.5;
/** Meters of height difference up to which two tracks that cross are on the same level */
const crossingHeight = 3;
/** Meters a circuit end may move to line up with the end on a parallel track, and the same for tracks of yards */
const alignDistance = 20;
const alignYardDistance = 5;
/** Meters between the middles of two tracks, and degrees between their ways, up to which they run parallel */
const parallelDistance = 10;
const parallelAngle = 15;
/** Meters of a circuit that has to be left on a track when its end moves */
const alignMinPiece = 5;
/** Meters under which a circuit on a plain track is too short, and is merged with a nearby circuit */
const minStraightLength = 5;

/**
 * Signal circuits.
 * 1. Every switch (the through and the diverging track, sharing a stem) is one circuit.
 * 2. Two plain tracks that cross without a switch, near the same height (3 m), make a crossing: a cross that goes 1.5 m in each
 *    direction from the crossing point on both tracks, and it is one circuit. The tracks are cut there.
 *    Crossings that still overlap on a track are merged into one circuit.
 * 3. Every plain track is a circuit (what the crossings leave of it is, if it is crossed).
 * 5. A circuit on a plain track that is longer than the maximum block length (1000 m) is split in as few equal parts as it takes
 *    to have each at most that long. A part is never shorter than the minimum block length (600 m): a circuit under twice that
 *    stays whole, even when it is longer than the maximum.
 * 6. The length of a circuit is: for a plain track circuit its own length, for a switch the shortest of its branches,
 *    for a crossing the shortest of its two track segments.
 * 7. A circuit on a plain track (a straight circuit) shorter than 5 m is merged with a circuit next to it, the shorter one of its neighbours,
 *    the shortest straight circuit first. The merged circuit adds the lengths; if it is a plain track circuit still and under 5 m, it goes on.
 *    Neighbours are circuits that follow each other on a track, or that have a track end at the same point.
 * 8. Align the ends on parallel tracks. Tracks run parallel where they are less than 10 m apart and within 15 degrees of each other's way.
 *    An end that is the start of a switch circuit on a plain track, or a cut between two parts of a split circuit (a free cut), may move
 *    at most 20 m (5 m when a yard track is involved) to line up with a switch circuit end on the parallel track:
 *    a) a free cut moves to the switch circuit end, b) a switch circuit end grows over the plain track after it, never the other way round,
 *    towards a switch circuit end that is further on, c) two free cuts meet at the first one. At least 5 m of a circuit is left.
 *    Tracks of one yard line up along the whole yard, not only with the track next to them: the ends are compared on the line across
 *    the track, whatever the distance between the tracks.
 * Turntables are in no circuit.
 * @param {Array} railTracks
 * @param {Object} [stationMap] Result of StationMap.evaluate, its yards decide which tracks line up along a yard
 * @returns {Map} railTrack -> [{from, to, circuit}]: the circuits on it, meters from the start of the track, circuit is a number
 */
/**
 * Places where two tracks cross on the same level, apart from where they just meet at their ends.
 * @returns {Array<{point, parts: [{railTrack, from, to}, {railTrack, from, to}]}>} parts in meters from the start of each track
 */
function findCrossings(tracks){
    const cell = 10;
    const segments = [];
    const grid = new Map();
    for(const railTrack of tracks){
        let offset = 0;
        const total = railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
        for(const curve of railTrack.curves){
            const count = Math.max(4, Math.ceil(curve.length/4));
            const points = [];
            let chord = 0;
            for(let i=0; i<=count; i++){
                const p = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, i/count);
                if(i) chord += Math.hypot(p.x - points[i-1].p.x, p.z - points[i-1].p.z);
                points.push({p, chord});
            }
            const scale = chord > 0 ? curve.length/chord : 1;
            for(let i=0; i<count; i++){
                const segment = {railTrack, total, a: points[i].p, b: points[i+1].p, sa: offset + points[i].chord*scale, sb: offset + points[i+1].chord*scale};
                segments.push(segment);
                const x0 = Math.floor(Math.min(segment.a.x, segment.b.x)/cell), x1 = Math.floor(Math.max(segment.a.x, segment.b.x)/cell);
                const z0 = Math.floor(Math.min(segment.a.z, segment.b.z)/cell), z1 = Math.floor(Math.max(segment.a.z, segment.b.z)/cell);
                for(let x=x0; x<=x1; x++) for(let z=z0; z<=z1; z++){
                    const k = x + '|' + z;
                    (grid.get(k) ?? grid.set(k, []).get(k)).push(segment);
                }
            }
            offset += curve.length;
        }
    }
    const crossings = [];
    const tested = new Set();
    const ids = new Map(segments.map((segment, i) => [segment, i]));
    for(const list of grid.values()){
        for(let i=0; i<list.length; i++) for(let j=i+1; j<list.length; j++){
            const u = list[i], v = list[j];
            if(u.railTrack == v.railTrack) continue;
            const pair = ids.get(u) < ids.get(v) ? ids.get(u) + '|' + ids.get(v) : ids.get(v) + '|' + ids.get(u);
            if(tested.has(pair)) continue;
            tested.add(pair);
            const dx = u.b.x - u.a.x, dz = u.b.z - u.a.z, ex = v.b.x - v.a.x, ez = v.b.z - v.a.z;
            const denominator = dx*ez - dz*ex;
            if(Math.abs(denominator) < 1e-9) continue;
            const tu = ((v.a.x - u.a.x)*ez - (v.a.z - u.a.z)*ex)/denominator;
            const tv = ((v.a.x - u.a.x)*dz - (v.a.z - u.a.z)*dx)/denominator;
            if(tu < 0 || tu > 1 || tv < 0 || tv > 1) continue;
            const point = {x: u.a.x + dx*tu, y: u.a.y + (u.b.y - u.a.y)*tu, z: u.a.z + dz*tu};
            if(Math.abs(point.y - (v.a.y + (v.b.y - v.a.y)*tv)) > crossingHeight) continue;
            const su = u.sa + (u.sb - u.sa)*tu, sv = v.sa + (v.sb - v.sa)*tv;
            // Tracks that meet at their ends are connected, not crossing
            if(su < 1 || su > u.total - 1 || sv < 1 || sv > v.total - 1) continue;
            crossings.push({point, parts: [{railTrack: u.railTrack, at: su}, {railTrack: v.railTrack, at: sv}]});
        }
    }
    // The same crossing is found in more than one cell or segment pair, keep one
    const kept = [];
    for(const crossing of crossings){
        const [a, b] = crossing.parts;
        if(kept.some(other => other.parts.some(x => x.railTrack == a.railTrack && Math.abs(x.at - a.at) < 3) && other.parts.some(x => x.railTrack == b.railTrack && Math.abs(x.at - b.at) < 3))) continue;
        kept.push(crossing);
    }
    return kept.map(crossing => ({point: crossing.point, parts: crossing.parts.map(part => ({railTrack: part.railTrack, from: Math.max(0, part.at - crossingReach), to: Math.min(part.railTrack.curves.reduce((sum, curve) => sum + curve.length, 0), part.at + crossingReach)}))}));
}

export function evaluate(railTracks, stationMap = null){
    const key = p => `${p.x.toFixed(1)}|${p.z.toFixed(1)}`;
    const trackLength = railTrack => railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
    const tracks = railTracks.filter(railTrack => railTrack.curves.length && !railTrack.isTurntable);
    const result = new Map();
    const add = (railTrack, piece) => (result.get(railTrack) ?? result.set(railTrack, []).get(railTrack)).push(piece);
    let number = 0;
    const lengths = new Map(); // circuit -> length by rule 6
    const straight = new Set(); // circuits on plain tracks

    // 1. Switches: junction tracks that share a stem are one circuit, a junction track alone is one too
    const touching = new Map();
    for(const railTrack of tracks){
        if(!railTrack.isJunction) continue;
        for(const point of [key(railTrack.curves[0].start), key(railTrack.curves[railTrack.curves.length-1].end)]){
            (touching.get(point) ?? touching.set(point, []).get(point)).push(railTrack);
        }
    }
    const inSwitch = new Set();
    for(const [stem, group] of touching){
        const switchTracks = group.filter(railTrack => !inSwitch.has(railTrack));
        if(switchTracks.length < 2) continue;
        for(const railTrack of switchTracks){
            inSwitch.add(railTrack);
            add(railTrack, {from: 0, to: trackLength(railTrack), circuit: number});
        }
        lengths.set(number, Math.min(...switchTracks.map(trackLength)));
        number++;
    }
    for(const railTrack of tracks) if(railTrack.isJunction && !inSwitch.has(railTrack)){
        lengths.set(number, trackLength(railTrack));
        add(railTrack, {from: 0, to: trackLength(railTrack), circuit: number++});
    }

    // 2. Crossings, between plain tracks
    const plainTracks = tracks.filter(railTrack => !railTrack.isJunction);
    const crossingParts = new Map(); // railTrack -> [{from, to, circuit}]
    for(const crossing of findCrossings(plainTracks)){
        for(const part of crossing.parts) (crossingParts.get(part.railTrack) ?? crossingParts.set(part.railTrack, []).get(part.railTrack)).push({from: part.from, to: part.to, circuit: number});
        lengths.set(number, Math.min(...crossing.parts.map(part => part.to - part.from)));
        number++;
    }
    // Crossings whose parts still overlap on a track are one crossing: their circuits are merged
    const crossingRoot = new Map();
    const findCrossing = circuit => crossingRoot.has(circuit) && crossingRoot.get(circuit) != circuit ? findCrossing(crossingRoot.get(circuit)) : circuit;
    for(const [railTrack, parts] of crossingParts){
        parts.sort((x, y) => x.from - y.from);
        for(let i=0; i<parts.length-1; i++){
            if(parts[i+1].from < parts[i].to){
                crossingRoot.set(findCrossing(parts[i+1].circuit), findCrossing(parts[i].circuit));
                parts[i+1].from = parts[i].from;
                parts[i+1].to = Math.max(parts[i].to, parts[i+1].to);
                parts[i+1].circuit = parts[i].circuit;
                parts.splice(i, 1);
                i--;
            // A gap of less than 2 m between two crossings is too small for a circuit, the first crossing takes it
            }else if(parts[i+1].from - parts[i].to < 2){
                parts[i].to = parts[i+1].from;
            }
        }
    }
    const crossingLengths = new Map();
    for(const [railTrack, parts] of crossingParts){
        for(const part of parts){
            part.circuit = findCrossing(part.circuit);
            add(railTrack, {...part});
            crossingLengths.set(part.circuit, Math.min(crossingLengths.get(part.circuit) ?? Infinity, part.to - part.from));
        }
    }
    for(const [circuit, length] of crossingLengths) lengths.set(circuit, length);

    // 3. and 5. Every plain track is a circuit, what a crossing leaves of it on each side is one, long ones are split
    for(const railTrack of plainTracks){
        const total = trackLength(railTrack);
        const taken = (crossingParts.get(railTrack) ?? []).map(part => [part.from, part.to]);
        const stretches = [];
        let position = 0;
        for(const [from, to] of taken){
            if(from > position) stretches.push([position, from]);
            position = Math.max(position, to);
        }
        if(position < total) stretches.push([position, total]);
        for(const [begin, end] of stretches){
            const length = end - begin;
            if(length < 0.01) continue;
            const count = Math.max(1, Math.min(Math.ceil(length/maxBlockLength), Math.floor(length/minBlockLength)));
            for(let k=0; k<count; k++, number++){
                add(railTrack, {from: begin + k*length/count, to: begin + (k+1)*length/count, circuit: number});
                lengths.set(number, length/count);
                straight.add(number);
            }
        }
    }
    for(const pieces of result.values()) pieces.sort((x, y) => x.from - y.from);
    mergeShortStraights(result, lengths, straight, key);
    alignEnds(result, tracks, straight, key, stationMap);
    return result;
}

/**
 * Rule 7: merges the straight circuits shorter than minStraightLength into a neighbour, in place.
 * The shortest one goes first, into its shorter neighbour; the merged circuit is as long as both together
 * and is straight only if the neighbour was.
 */
function mergeShortStraights(result, lengths, straight, key){
    const length = new Map(lengths);
    const neighbours = new Map([...length.keys()].map(circuit => [circuit, new Set()]));
    const link = (a, b) => {
        if(a == b) return;
        neighbours.get(a).add(b);
        neighbours.get(b).add(a);
    };
    const atPoint = new Map();
    for(const [railTrack, pieces] of result){
        const total = railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
        pieces.forEach((piece, i) => {
            if(i && piece.from - pieces[i-1].to < 0.5) link(piece.circuit, pieces[i-1].circuit);
            const points = [];
            if(piece.from < 0.5) points.push(key(railTrack.curves[0].start));
            if(piece.to > total - 0.5) points.push(key(railTrack.curves[railTrack.curves.length-1].end));
            for(const point of points) (atPoint.get(point) ?? atPoint.set(point, new Set()).get(point)).add(piece.circuit);
        });
    }
    for(const circuits of atPoint.values()) for(const a of circuits) for(const b of circuits) link(a, b);

    const mergedInto = new Map();
    const root = circuit => mergedInto.has(circuit) ? (mergedInto.set(circuit, root(mergedInto.get(circuit))), mergedInto.get(circuit)) : circuit;
    while(true){
        let shortest = null;
        for(const [circuit, size] of length){
            if(straight.has(circuit) && size < minStraightLength && neighbours.get(circuit).size && (shortest === null || size < length.get(shortest))) shortest = circuit;
        }
        if(shortest === null) break;
        let target = null;
        for(const other of neighbours.get(shortest)) if(target === null || length.get(other) < length.get(target)) target = other;
        length.set(target, length.get(target) + length.get(shortest));
        length.delete(shortest);
        for(const other of neighbours.get(shortest)){
            neighbours.get(other).delete(shortest);
            if(other != target){
                neighbours.get(other).add(target);
                neighbours.get(target).add(other);
            }
        }
        neighbours.delete(shortest);
        mergedInto.set(shortest, target);
    }
    for(const pieces of result.values()) for(const piece of pieces) piece.circuit = root(piece.circuit);
}

/**
 * Rule 8: lines up circuit ends on parallel tracks, in place.
 */
function alignEnds(result, tracks, straight, key, stationMap){
    const step = 2;
    const cell = parallelDistance;
    const minCos = Math.cos(parallelAngle*Math.PI/180);
    const trackLength = railTrack => railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
    // Points along every track with the way it goes
    const samples = new Map();
    const grid = new Map();
    for(const railTrack of result.keys()){
        const points = [];
        let offset = 0;
        for(const curve of railTrack.curves){
            const count = Math.max(2, Math.ceil(curve.length/step));
            for(let i=(points.length ? 1 : 0); i<=count; i++){
                const p = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, i/count);
                points.push({x: p.x, z: p.z, s: offset + curve.length*i/count});
            }
            offset += curve.length;
        }
        points.forEach((point, i) => {
            const a = points[Math.max(0, i-1)], b = points[Math.min(points.length-1, i+1)];
            const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
            point.dx = (b.x - a.x)/length;
            point.dz = (b.z - a.z)/length;
            point.railTrack = railTrack;
            const k = Math.floor(point.x/cell) + '|' + Math.floor(point.z/cell);
            (grid.get(k) ?? grid.set(k, []).get(k)).push(point);
        });
        samples.set(railTrack, points);
    }
    const sampleAt = (railTrack, s) => {
        const points = samples.get(railTrack);
        let best = points[0];
        for(const point of points) if(Math.abs(point.s - s) < Math.abs(best.s - s)) best = point;
        return best;
    };
    /** The yard a track belongs to by its name, tracks of one yard line up along all of the yard and not only with the next one */
    // The yards of the station map, with all their tracks (unnamed and grown ones too), or by the names of the tracks without it
    const yardIds = new Map();
    for(const yard of stationMap?.yards ?? []) for(const railTrack of yard.tracks) yardIds.set(railTrack, yard.id);
    const yardOf = railTrack => yardIds.get(railTrack) ?? (!stationMap && railTrack.isYard && railTrack.yardStation && railTrack.yardName ? railTrack.yardStation + '|' + railTrack.yardName : null);
    const yardTracks = new Map();
    for(const railTrack of result.keys()){
        const yard = yardOf(railTrack);
        if(yard) (yardTracks.get(yard) ?? yardTracks.set(yard, []).get(yard)).push(railTrack);
    }
    /** The point of `railTrack` that is on the line across the given point, going parallel to it, or null: for tracks of one yard */
    const projectAcross = (railTrack, from) => {
        let best = null, bestAcross = Infinity;
        for(const point of samples.get(railTrack)){
            if(Math.abs(point.dx*from.dx + point.dz*from.dz) < minCos) continue;
            const across = Math.abs((point.x - from.x)*from.dx + (point.z - from.z)*from.dz);
            if(across < bestAcross){
                best = point;
                bestAcross = across;
            }
        }
        return best;
    };
    /** The point of `railTrack` next to the given point that runs parallel to it, or null */
    const project = (railTrack, from) => {
        const yard = yardOf(railTrack);
        if(yard && yard == yardOf(from.railTrack)) return projectAcross(railTrack, from);
        let best = null, bestDistance = Infinity;
        const cx = Math.floor(from.x/cell), cz = Math.floor(from.z/cell);
        for(let x=cx-1; x<=cx+1; x++) for(let z=cz-1; z<=cz+1; z++){
            for(const point of grid.get(x + '|' + z) ?? []){
                if(point.railTrack != railTrack) continue;
                const distance = Math.hypot(point.x - from.x, point.z - from.z);
                if(distance > parallelDistance || distance >= bestDistance) continue;
                if(Math.abs(point.dx*from.dx + point.dz*from.dz) < minCos) continue;
                best = point;
                bestDistance = distance;
            }
        }
        return best;
    };
    const neighbouring = from => {
        const found = new Set(yardTracks.get(yardOf(from.railTrack)) ?? []);
        found.delete(from.railTrack);
        const cx = Math.floor(from.x/cell), cz = Math.floor(from.z/cell);
        for(let x=cx-1; x<=cx+1; x++) for(let z=cz-1; z<=cz+1; z++) for(const point of grid.get(x + '|' + z) ?? []) if(point.railTrack != from.railTrack) found.add(point.railTrack);
        return found;
    };

    // The ends that can be aligned: free cuts, and the ends of switch circuits on plain tracks
    const atPoint = new Map();
    for(const railTrack of tracks){
        if(!result.has(railTrack)) continue;
        for(const point of [key(railTrack.curves[0].start), key(railTrack.curves[railTrack.curves.length-1].end)]) (atPoint.get(point) ?? atPoint.set(point, []).get(point)).push(railTrack);
    }
    const frees = [];
    const switchEnds = [];
    for(const [railTrack, pieces] of result){
        if(railTrack.isJunction) continue;
        const length = trackLength(railTrack);
        for(let i=0; i<pieces.length-1; i++){
            const p = pieces[i], q = pieces[i+1];
            if(q.from - p.to < 0.01 && p.circuit != q.circuit && straight.has(p.circuit) && straight.has(q.circuit)) frees.push({railTrack, p, q});
        }
        [0, 1].forEach(side => {
            const piece = side == 0 ? pieces[0] : pieces[pieces.length-1];
            if(side == 0 ? piece.from > 0.01 : piece.to < length - 0.01) return;
            const point = key(side == 0 ? railTrack.curves[0].start : railTrack.curves[railTrack.curves.length-1].end);
            const junction = (atPoint.get(point) ?? []).find(other => other.isJunction);
            if(!junction) return;
            const circuit = result.get(junction)[0].circuit;
            if(circuit == piece.circuit) return;
            switchEnds.push({railTrack, side, circuit, length});
        });
    }
    const limitFor = (a, b) => a.isYard || b.isYard ? alignYardDistance : alignDistance;
    const freeAt = free => free.p.to;
    const freeSample = free => sampleAt(free.railTrack, freeAt(free));
    const switchSample = end => sampleAt(end.railTrack, end.side == 0 ? 0 : end.length);
    const moved = new Set();

    // a) A free cut moves to the switch circuit end on the parallel track
    for(const free of frees){
        const here = freeSample(free);
        let best = null;
        for(const other of switchEnds){
            if(other.railTrack == free.railTrack || !neighbouring(here).has(other.railTrack)) continue;
            const there = project(free.railTrack, switchSample(other));
            if(!there) continue;
            const gap = Math.abs(there.s - freeAt(free));
            if(gap > limitFor(free.railTrack, other.railTrack)) continue;
            if(best == null || gap < best.gap) best = {gap, to: there.s};
        }
        if(best && best.to - free.p.from >= alignMinPiece && free.q.to - best.to >= alignMinPiece){
            free.p.to = free.q.from = best.to;
            moved.add(free);
        }
    }
    // b) A switch circuit end grows over the plain track after it, up to the switch circuit end on the parallel track that is further on
    for(const end of switchEnds){
        const here = switchSample(end);
        let best = null;
        for(const other of switchEnds){
            if(other.railTrack == end.railTrack || !neighbouring(here).has(other.railTrack)) continue;
            const there = project(end.railTrack, switchSample(other));
            if(!there) continue;
            const inward = end.side == 0 ? there.s : end.length - there.s;
            if(inward < 0.5 || inward > limitFor(end.railTrack, other.railTrack)) continue;
            if(best == null || inward < best) best = inward;
        }
        if(best == null) continue;
        const pieces = result.get(end.railTrack);
        if(end.side == 0 && pieces[0].to - best >= alignMinPiece){
            pieces[0].from = best;
            pieces.unshift({from: 0, to: best, circuit: end.circuit});
        }else if(end.side == 1 && pieces[pieces.length-1].from + alignMinPiece <= end.length - best){
            pieces[pieces.length-1].to = end.length - best;
            pieces.push({from: end.length - best, to: end.length, circuit: end.circuit});
        }
    }
    // c) Two free cuts on parallel tracks meet at the first one
    for(const free of frees){
        if(moved.has(free)) continue;
        const here = freeSample(free);
        for(const other of frees){
            if(other == free || moved.has(other) || other.railTrack == free.railTrack || !neighbouring(here).has(other.railTrack)) continue;
            const there = project(other.railTrack, here);
            if(!there || Math.abs(there.s - freeAt(other)) > limitFor(free.railTrack, other.railTrack)) continue;
            if(there.s - other.p.from < alignMinPiece || other.q.to - there.s < alignMinPiece) continue;
            other.p.to = other.q.from = there.s;
            moved.add(other);
            moved.add(free);
        }
    }
    for(const pieces of result.values()) pieces.sort((x, y) => x.from - y.from);
}
