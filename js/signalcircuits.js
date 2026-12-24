'use strict';
import {minBlockLength, maxBlockLength, trainWidth} from './options.js';
import * as Bezier from './bezierlib.js';
import {deadEndTracks} from './stationmap.js';

/** Meters on each side of a crossing that belong to the crossing's own circuit when the tracks cross at 90 degrees, the sharper
 * the angle the longer it is: reach / sin(angle), but the sine is taken as no less than crossingMinSine */
const crossingReach = 1.5;
const crossingMinSine = 0.1;
/** Meters of height difference up to which two tracks that cross are on the same level */
const crossingHeight = 3;
/** Meters under which a circuit on a plain track is too short, and is merged with a nearby circuit */
const minStraightLength = 10;
/** Meters from the middle of a track to the edge of the area a train takes: half of the train width setting (see options.js) */
const trainHalfWidth = () => trainWidth/2;
/** How far a circuit grows at the most to keep clear, in meters */
const growReach = 100;
/** Meters added to a growth that was needed to get clear, so the end of the circuit is not exactly at the edge of the clearance */
const clearanceMargin = 1;

/**
 * Signal circuits.
 * 1. Every switch (the through and the diverging track, sharing a toe) is one circuit.
 * 2. Two plain tracks that cross without a switch, near the same height (3 m), make a crossing: a cross that goes 1.5 m / sin(angle)
 *    in each direction from the crossing point on both tracks (1.5 m at 90 degrees, longer the sharper the angle, the sine is taken
 *    as 0.1 at the least), and it is one circuit. The tracks are cut there. Crossings that still overlap on a track are merged into one circuit.
 * 3. Clearance: a circuit takes an area half of the train width on each side of its track (1.75 m, 3.5 m wide, by default). Switch circuits and crossing circuits grow over the plain tracks next to
 *    them (along chains of plain tracks that join end to end) until the edge across the track where they end (as wide as a train) is half the train width (1.75 m) or more from
 *    every other track at about the same height (3 m), up to 100 m. Each growth that was needed gets 1 m more, as a margin.
 *    Crossings grow first, then switches from their heels (a switch does not grow from its toe). When
 *    two circuits meet before both are clear:
 *    a) crossing and crossing, or crossing and switch heel: they stop at the middle point of the gap. At a 90 degree crossing that is 2 m
 *       on each side, 7.5 m at 30 degrees,
 *    b) switch heel and switch heel: they stop at the middle point of the gap,
 *    c) switch heel going into the toe of another switch, which does not grow: nothing is met, so the heel grows its full
 *       need (to get clear, and the margin), not cut short.
 * Pieces that a switch or a crossing grew by rule 3 also have `overlaps` [{track, circuit, from, to, kind}]: the pieces of other circuits
 *    that the area of the piece overlaps (middle lines closer than the train width, near the same height): the track (id name#number), the
 *    circuit, and the piece (meters from the start of the track, and its kind). The heels of a switch have its grown pieces on plain track.
 * Every piece has a `kind` (for the debug drawing): 'branch' (a switch, with what it grew over plain track), 'crossing' (a crossing, with what
 *    it grew), 'plain' (a circuit of plain track).
 * 4. Every plain track is a circuit (what the circuits of rules 1 to 3 leave of it is).
 * 5. Shunting limits cut circuits: a circuit on a plain track is cut where a shunting limit ends (not on spurs and dead end tracks;
 *    a limit that ends on a switch is cut where the switch circuit starts anyway; a limit inside what rule 3 grew is not cut).
 *    The block length does not matter for these cuts.
 * 6. A circuit on a plain track that is longer than the maximum block length (1000 m) is split in as few equal parts as it takes
 *    to have each at most that long. A part is never shorter than the minimum block length (600 m): a circuit under twice that
 *    stays whole, even when it is longer than the maximum. It is done for each part the earlier rules left.
 * 7. The length of a circuit is: for a plain track circuit its own length, for a switch the shorter of its through and diverging tracks,
 *    for a crossing the shortest of its two track segments.
 * 8. A circuit on a plain track (a straight circuit) shorter than 10 m is merged with a circuit next to it, the shorter one of its neighbours
 *    (a switch circuit too), the shortest straight circuit first. The merged circuit adds the lengths; if it is a plain track circuit still
 *    and under 10 m, it goes on. Neighbours are circuits that follow each other on a track, or that have a track end at the same point.
 * Turntables are in no circuit.
 * @param {Array} railTracks
 * @param {Object} [stationMap] Result of StationMap.evaluate: its shunting limit signs cut circuits
 * @returns {Map} railTrack -> [{from, to, circuit}]: the circuits on it, meters from the start of the track, circuit is a number
 */
/**
 * Moves a point along a line (a track, or a chain of tracks) until it stops colliding, never sideways.
 * @param {number} start Where the point is, meters along the line
 * @param {number} direction 1 to move to larger values, -1 to smaller ones
 * @param {Function} collides distance -> true when a point at that distance collides
 * @param {{min?: number, max?: number, reach?: number, step?: number}} [limits] The ends of the line, how far it may move, the size of the search step
 * @returns {number|null} The nearest distance that does not collide (found to a few centimeters), or null when there is none within the limits
 */
export function resolveCollision(start, direction, collides, {min = -Infinity, max = Infinity, reach = growReach, step = 1} = {}){
    if(!collides(start)) return start;
    let bad = start;
    for(let moved=step; ; moved+=step){
        const clamped = Math.min(moved, reach);
        const at = Math.max(min, Math.min(max, start + direction*clamped));
        if(!collides(at)){
            let good = at;
            for(let i=0; i<6; i++){
                const middle = (bad + good)/2;
                if(collides(middle)) bad = middle; else good = middle;
            }
            return good;
        }
        bad = at;
        if(clamped >= reach || at <= min || at >= max) return null;
    }
}

/**
 * The area a circuit piece takes on a track: the track line from `from` to `to` (meters) with half the train width on each side, for drawing.
 * @returns {{left: Array<{x, z}>, right: Array<{x, z}>}} Two polylines along the piece, the same number of points each
 */
export function pieceArea(railTrack, from, to, step = 2){
    const left = [], right = [];
    let offset = 0;
    const add = (curve, distance) => {
        const t = Bezier.distanceToT(curve.start, curve.h1, curve.h2, curve.end, distance, curve.length);
        const p = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, t);
        const v = Bezier.evaluateVelocity(curve.start, curve.h1, curve.h2, curve.end, t);
        const speed = Math.hypot(v.x, v.z) || 1;
        left.push({x: p.x - v.z/speed*trainHalfWidth(), z: p.z + v.x/speed*trainHalfWidth()});
        right.push({x: p.x + v.z/speed*trainHalfWidth(), z: p.z - v.x/speed*trainHalfWidth()});
    };
    for(const curve of railTrack.curves){
        const low = Math.max(from, offset), high = Math.min(to, offset + curve.length);
        if(high > low){
            const count = Math.max(1, Math.ceil((high - low)/step));
            for(let i=0; i<=count; i++) add(curve, low - offset + (high - low)*i/count);
        }
        offset += curve.length;
    }
    return {left, right};
}

/**
 * Rule 3: how far the circuits of switches and crossings grow over the plain tracks next to them to keep clear of the other circuits.
 * A circuit takes an area half of the train width on each side of its track (1.75 m, 3.5 m wide, by default). The edge where a circuit ends must be that far or more from
 * every other track (at about the same height), or a train standing at the end would foul it. Growing is done along chains of plain tracks
 * (plain tracks that join end to end). Crossings grow first, then switches from their heels, not from their toe.
 * Two circuits that grow towards each other and run out of room stop at the middle of the gap. A switch heel that grows towards the toe of
 * another switch (which does not grow) has nothing to meet: it grows its full need (what it needs to get clear, and the margin), not cut short.
 * @returns {Map} railTrack -> [{from, to, circuit}] the grown parts, and `stats` {capped, midpoint, grown}
 */
function growForClearance(tracks, plainTracks, key, crossingParts, junctionAt){
    const cell = 8;
    const length = railTrack => railTrack.curves.reduce((sum, curve) => sum + curve.length, 0);
    const stats = {capped: 0, midpoint: 0, grown: 0};
    // Every track as short segments (about 1 m), in a grid
    const grid = new Map();
    const cellKey = (x, z) => Math.floor(x/cell) + '|' + Math.floor(z/cell);
    for(const railTrack of tracks){
        let previous = null;
        let before = 0; // meters of the track before the curve
        for(const curve of railTrack.curves){
            const count = Math.max(1, Math.ceil(curve.length));
            for(let i=0; i<=count; i++){
                const p = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, i/count);
                if(previous && i){
                    // `s`: meters from the start of the track to the middle of the segment
                    const segment = {railTrack, ax: previous.x, az: previous.z, bx: p.x, bz: p.z, y: (previous.y + p.y)/2, s: before + (i - 0.5)/count*curve.length};
                    const k1 = cellKey(segment.ax, segment.az), k2 = cellKey(segment.bx, segment.bz);
                    (grid.get(k1) ?? grid.set(k1, []).get(k1)).push(segment);
                    if(k2 != k1) (grid.get(k2) ?? grid.set(k2, []).get(k2)).push(segment);
                }
                previous = p;
            }
            before += curve.length;
        }
    }
    const touching = new Map();
    for(const railTrack of tracks) for(const point of [key(railTrack.curves[0].start), key(railTrack.curves[railTrack.curves.length-1].end)]){
        (touching.get(point) ?? touching.set(point, []).get(point)).push(railTrack);
    }
    const plainSet = new Set(plainTracks);
    const startKey = ({railTrack, forward}) => key(forward ? railTrack.curves[0].start : railTrack.curves[railTrack.curves.length-1].end);
    const endKey = ({railTrack, forward}) => key(forward ? railTrack.curves[railTrack.curves.length-1].end : railTrack.curves[0].start);
    const jointAt = new Map(); // point -> the two plain tracks that join there and nothing else
    for(const [point, list] of touching) if(list.length == 2 && list[0] != list[1] && list.every(railTrack => plainSet.has(railTrack))) jointAt.set(point, list);

    // Chains of plain tracks
    const visited = new Set();
    const chains = [];
    for(const railTrack of plainTracks){
        if(visited.has(railTrack)) continue;
        let first = {railTrack, forward: true};
        for(let guard=0; jointAt.has(startKey(first)) && guard<1000; guard++){
            const other = jointAt.get(startKey(first)).find(x => x != first.railTrack);
            if(other == railTrack) break;
            first = {railTrack: other, forward: key(other.curves[other.curves.length-1].end) == startKey(first)};
        }
        const segments = [];
        let current = first, offset = 0;
        for(let guard=0; guard<1000; guard++){
            if(visited.has(current.railTrack)) break;
            visited.add(current.railTrack);
            const size = length(current.railTrack);
            segments.push({...current, offset, length: size});
            offset += size;
            if(!jointAt.has(endKey(current))) break;
            const other = jointAt.get(endKey(current)).find(x => x != current.railTrack);
            current = {railTrack: other, forward: key(other.curves[0].start) == endKey(current)};
        }
        chains.push({segments, total: offset, startKey: startKey(segments[0]), endKey: endKey(segments[segments.length-1]), tracks: new Set(segments.map(segment => segment.railTrack))});
    }

    /** Point on the chain at `at` meters and the unit direction along the chain there */
    const pointOn = (chain, at) => {
        const segment = chain.segments.find(item => at <= item.offset + item.length) ?? chain.segments[chain.segments.length-1];
        let left = Math.max(0, Math.min(segment.length, segment.forward ? at - segment.offset : segment.offset + segment.length - at));
        for(let i=0; i<segment.railTrack.curves.length; i++){
            const curve = segment.railTrack.curves[i];
            if(left > curve.length && i < segment.railTrack.curves.length - 1){
                left -= curve.length;
                continue;
            }
            const t = Bezier.distanceToT(curve.start, curve.h1, curve.h2, curve.end, Math.min(left, curve.length), curve.length);
            const p = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, t);
            const v = Bezier.evaluateVelocity(curve.start, curve.h1, curve.h2, curve.end, t);
            const speed = Math.hypot(v.x, v.z) || 1;
            const sign = segment.forward ? 1 : -1;
            return {x: p.x, y: p.y, z: p.z, dx: sign*v.x/speed, dz: sign*v.z/speed};
        }
    };
    /** True when the edge of the area across the chain at `at` comes closer than half the train width to another track */
    const collides = (chain, at) => {
        const point = pointOn(chain, at);
        // The tracks that continue the chain at its ends are not in the way near those ends
        const ignored = new Set(chain.tracks);
        if(at < 6) (touching.get(chain.startKey) ?? []).forEach(railTrack => ignored.add(railTrack));
        if(at > chain.total - 6) (touching.get(chain.endKey) ?? []).forEach(railTrack => ignored.add(railTrack));
        const across = Math.ceil(2*trainHalfWidth()/0.5);
        for(let n=0; n<=across; n++){
            const offset = -trainHalfWidth() + 2*trainHalfWidth()*n/across; // from one edge of the area to the other, both included
            const x = point.x - point.dz*offset, z = point.z + point.dx*offset;
            const cx = Math.floor(x/cell), cz = Math.floor(z/cell);
            for(let i=cx-1; i<=cx+1; i++) for(let j=cz-1; j<=cz+1; j++) for(const segment of grid.get(i + '|' + j) ?? []){
                if(ignored.has(segment.railTrack) || Math.abs(segment.y - point.y) > crossingHeight) continue;
                const sx = segment.bx - segment.ax, sz = segment.bz - segment.az;
                const along = Math.max(0, Math.min(1, ((x - segment.ax)*sx + (z - segment.az)*sz)/(sx*sx + sz*sz || 1)));
                if(Math.hypot(x - (segment.ax + sx*along), z - (segment.az + sz*along)) < trainHalfWidth() - 1e-6) return true;
            }
        }
        return false;
    };
    /**
     * The places where the area of the chain (half the train width on each side) from `from` to `to` meters overlaps the area of another track: tracks whose
     * middle line is closer than the train width, near the same height. Tracks that continue the chain at its ends are not counted near those ends.
     * @returns {Array<{railTrack, s}>} The other track and meters from its start, once for every segment of it (about 1 m) that is that close
     */
    const areaOverlaps = (chain, from, to) => {
        const found = [];
        const seen = new Set();
        for(let at=from; at<=to + 1e-6; at+=1){
            const point = pointOn(chain, Math.min(at, to));
            const ignored = new Set(chain.tracks);
            if(at < 6) (touching.get(chain.startKey) ?? []).forEach(railTrack => ignored.add(railTrack));
            if(at > chain.total - 6) (touching.get(chain.endKey) ?? []).forEach(railTrack => ignored.add(railTrack));
            const cx = Math.floor(point.x/cell), cz = Math.floor(point.z/cell);
            for(let i=cx-1; i<=cx+1; i++) for(let j=cz-1; j<=cz+1; j++) for(const segment of grid.get(i + '|' + j) ?? []){
                if(ignored.has(segment.railTrack) || Math.abs(segment.y - point.y) > crossingHeight) continue;
                const sx = segment.bx - segment.ax, sz = segment.bz - segment.az;
                const along = Math.max(0, Math.min(1, ((point.x - segment.ax)*sx + (point.z - segment.az)*sz)/(sx*sx + sz*sz || 1)));
                if(Math.hypot(point.x - (segment.ax + sx*along), point.z - (segment.az + sz*along)) >= 2*trainHalfWidth() - 1e-6) continue;
                if(!seen.has(segment)){
                    seen.add(segment);
                    found.push({railTrack: segment.railTrack, s: segment.s});
                }
            }
        }
        return found;
    };
    /** Meters the circuit must grow from `from` in `direction` inside [low, high] to be clear; Infinity when it never is within the reach */
    const need = (chain, from, direction, low, high) => {
        const at = resolveCollision(from, direction, at => collides(chain, at), {min: low, max: high});
        if(at == null) return Infinity;
        const grown = Math.abs(at - from);
        return grown > 0 ? grown + clearanceMargin : 0; // a circuit that is clear already does not grow
    };

    const growth = new Map();
    /** Grown part of a circuit from `from` to `to` on the chain. The tracks that its area overlaps (see areaOverlaps) are kept on it as
     * `overlaps` [{track, s}] (the track, and meters from its start), the pieces they are in are found by evaluate once the circuits are final */
    const addGrowth = (chain, from, to, circuit) => {
        if(to - from < 0.01) return;
        stats.grown++;
        for(const segment of chain.segments){
            const low = Math.max(from, segment.offset), high = Math.min(to, segment.offset + segment.length);
            if(high - low < 0.01) continue;
            const part = segment.forward ? {from: low - segment.offset, to: high - segment.offset} : {from: segment.offset + segment.length - high, to: segment.offset + segment.length - low};
            const overlaps = areaOverlaps(chain, low, high).map(hit => ({track: hit.railTrack, s: hit.s}));
            (growth.get(segment.railTrack) ?? growth.set(segment.railTrack, []).get(segment.railTrack)).push({...part, circuit, ...(overlaps.length ? {overlaps} : {})});
        }
    };
    for(const chain of chains){
        // Occupied stretches of the chain: the crossings on it
        const occupied = [];
        for(const segment of chain.segments) for(const part of crossingParts.get(segment.railTrack) ?? []){
            occupied.push(segment.forward
                ? {from: segment.offset + part.from, to: segment.offset + part.to, circuit: part.circuit}
                : {from: segment.offset + segment.length - part.to, to: segment.offset + segment.length - part.from, circuit: part.circuit});
        }
        occupied.sort((x, y) => x.from - y.from);
        const startCircuit = junctionAt.get(chain.startKey), endCircuit = junctionAt.get(chain.endKey);
        const gaps = [];
        let cursor = 0, left = startCircuit != null ? startCircuit : null;
        for(const item of occupied){
            gaps.push({from: cursor, to: item.from, left, right: item.circuit});
            cursor = Math.max(cursor, item.to);
            left = item.circuit;
        }
        gaps.push({from: cursor, to: chain.total, left, right: endCircuit != null ? endCircuit : null});
        for(const gap of gaps){
            const size = gap.to - gap.from;
            if(size < 0.01 || (gap.left == null && gap.right == null)) continue;
            const needLeft = gap.left == null ? 0 : need(chain, gap.from, 1, gap.from, gap.to);
            const needRight = gap.right == null ? 0 : need(chain, gap.to, -1, gap.from, gap.to);
            const capped = Math.min(growReach, size);
            const l = Math.min(needLeft, capped), r = Math.min(needRight, capped);
            if(needLeft == Infinity || needRight == Infinity) stats.capped++;
            if(gap.left != null && gap.right != null && l + r > size){
                stats.midpoint++;
                addGrowth(chain, gap.from, gap.from + size/2, gap.left);
                addGrowth(chain, gap.from + size/2, gap.to, gap.right);
            }else{
                if(gap.left != null) addGrowth(chain, gap.from, gap.from + l, gap.left);
                if(gap.right != null) addGrowth(chain, gap.to - r, gap.to, gap.right);
            }
        }
    }
    growth.stats = stats;
    return growth;
}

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
            const sine = Math.abs(denominator)/(Math.hypot(dx, dz)*Math.hypot(ex, ez));
            crossings.push({point, reach: crossingReach/Math.max(sine, crossingMinSine), parts: [{railTrack: u.railTrack, at: su}, {railTrack: v.railTrack, at: sv}]});
        }
    }
    // The same crossing is found in more than one cell or segment pair, keep one
    const kept = [];
    for(const crossing of crossings){
        const [a, b] = crossing.parts;
        if(kept.some(other => other.parts.some(x => x.railTrack == a.railTrack && Math.abs(x.at - a.at) < 3) && other.parts.some(x => x.railTrack == b.railTrack && Math.abs(x.at - b.at) < 3))) continue;
        kept.push(crossing);
    }
    return kept.map(crossing => ({point: crossing.point, parts: crossing.parts.map(part => ({railTrack: part.railTrack, from: Math.max(0, part.at - crossing.reach), to: Math.min(part.railTrack.curves.reduce((sum, curve) => sum + curve.length, 0), part.at + crossing.reach)}))}));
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
    const stemOf = new Map(); // switch circuit -> the point of its toe, where it does not grow

    // 1. Switches: junction tracks that share a toe are one circuit, a junction track alone is one too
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
            add(railTrack, {from: 0, to: trackLength(railTrack), circuit: number, kind: 'branch'});
        }
        lengths.set(number, Math.min(...switchTracks.map(trackLength)));
        stemOf.set(number, stem);
        number++;
    }
    for(const railTrack of tracks) if(railTrack.isJunction && !inSwitch.has(railTrack)){
        lengths.set(number, trackLength(railTrack));
        add(railTrack, {from: 0, to: trackLength(railTrack), circuit: number++, kind: 'branch'});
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
            add(railTrack, {...part, kind: 'crossing'});
            crossingLengths.set(part.circuit, Math.min(crossingLengths.get(part.circuit) ?? Infinity, part.to - part.from));
        }
    }
    for(const [circuit, length] of crossingLengths) lengths.set(circuit, length);

    // 3. The circuits of switches and crossings grow over the plain tracks next to them until a train standing at the end is clear
    // of the other circuits. The growth is kept apart from the crossing parts (those decide the crossing circuit length)
    const junctionAt = new Map(); // point -> the circuit of the switch that ends there
    for(const [railTrack, pieces] of result) if(railTrack.isJunction){
        for(const point of [key(railTrack.curves[0].start), key(railTrack.curves[railTrack.curves.length-1].end)]) if(!junctionAt.has(point) && stemOf.get(pieces[0].circuit) != point) junctionAt.set(point, pieces[0].circuit);
    }
    const growth = growForClearance(tracks, plainTracks, key, crossingParts, junctionAt);
    evaluate.lastGrowth = growth.stats;
    for(const [railTrack, parts] of growth) for(const part of parts) add(railTrack, {...part, kind: crossingLengths.has(part.circuit) ? 'crossing' : 'branch'}); // what grew is the kind of the circuit it grew from

    // 5. Shunting limits: a circuit is cut where a shunting limit ends, on a plain track (not a spur or dead end, a sign that would stand
    // on a junction is before it, where the circuit ends anyway). The block length does not matter here.
    const limitCuts = new Map(); // railTrack -> meters from its start
    {
        const skipped = new Set([...(stationMap?.spurTracks ?? []), ...deadEndTracks(railTracks)]);
        for(const sign of stationMap?.shuntingLimitSigns ?? []){
            const railTrack = sign.railTrack;
            if(railTrack.isJunction || railTrack.isTurntable || skipped.has(railTrack) || !railTrack.curves.length) continue;
            const at = sign.fromStart ? sign.distance : trackLength(railTrack) - sign.distance;
            (limitCuts.get(railTrack) ?? limitCuts.set(railTrack, []).get(railTrack)).push(at);
        }
    }

    // 4., 5. and 6. Every plain track is a circuit (what a crossing leaves of it on each side is one), cut at the shunting limits,
    // and what is longer than the block length is split
    for(const railTrack of plainTracks){
        const total = trackLength(railTrack);
        const taken = [...(crossingParts.get(railTrack) ?? []), ...(growth.get(railTrack) ?? [])].map(part => [part.from, part.to]).sort((x, y) => x[0] - y[0]);
        const stretches = [];
        let position = 0;
        for(const [from, to] of taken){
            if(from > position) stretches.push([position, from]);
            position = Math.max(position, to);
        }
        if(position < total) stretches.push([position, total]);
        const cuts = (limitCuts.get(railTrack) ?? []).sort((x, y) => x - y);
        const parts = [];
        for(const [begin, end] of stretches){
            let from = begin;
            for(const cut of cuts) if(cut > from + 0.01 && cut < end - 0.01){
                parts.push([from, cut]);
                from = cut;
            }
            parts.push([from, end]);
        }
        for(const [begin, end] of parts){
            const length = end - begin;
            if(length < 0.01) continue;
            const count = Math.max(1, Math.min(Math.ceil(length/maxBlockLength), Math.floor(length/minBlockLength)));
            for(let k=0; k<count; k++, number++){
                add(railTrack, {from: begin + k*length/count, to: begin + (k+1)*length/count, circuit: number, kind: 'plain'});
                lengths.set(number, length/count);
                straight.add(number);
            }
        }
    }
    for(const pieces of result.values()) pieces.sort((x, y) => x.from - y.from);
    mergeShortStraights(result, lengths, straight, key);
    // The overlaps were found with the growth, as a track and a place on it. Now that the circuits are final, each one gets the circuit that has
    // the place, as the piece of it: {track: id of the track, circuit, from, to, kind} (meters of the track). Pieces of its own circuit are left
    // out, and so are places in no circuit.
    const trackIdOf = railTrack => `${railTrack.name}#${railTrack.number ?? 0}`;
    for(const pieces of result.values()) for(const piece of pieces){
        if(!piece.overlaps) continue;
        const found = [];
        for(const {track, s} of piece.overlaps){
            const other = (result.get(track) ?? []).find(item => s >= item.from - 0.01 && s <= item.to + 0.01);
            if(!other || other.circuit == piece.circuit) continue;
            if(!found.some(item => item.track == trackIdOf(track) && item.from == other.from)) found.push({track: trackIdOf(track), circuit: other.circuit, from: other.from, to: other.to, kind: other.kind});
        }
        if(found.length) piece.overlaps = found;
        else delete piece.overlaps;
    }
    return result;
}

/**
 * Rule 8: merges the straight circuits shorter than minStraightLength into a neighbour, in place.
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
