'use strict';

/**
 * Signal blocks, from the other groups, before any signal is placed.
 * Mainline is every track nothing above has claimed. The parts inside shunting limits are not in any block (they belong to the station).
 * What is left is plain road or post (whole post tracks, and the post segments of tracks that are partly post).
 * A block is a set of pieces of the same kind that touch at track ends, so a switch joins everything around it,
 * and plain road and post are always different blocks: a signal stands where they meet.
 * @param {Object} stationMap Result of StationMap.evaluate
 * @returns {Map} railTrack -> [{from, to, block}], meters from the start of the track
 */
export function evaluate(railTracks, stationMap){
    const claimed = new Set([...stationMap.abandonedTracks, ...stationMap.spurTracks, ...stationMap.serviceTracks, ...stationMap.extraYardTracks, ...stationMap.stationTracks]);
    for(const yard of stationMap.yards) for(const railTrack of yard.tracks) claimed.add(railTrack);
    const {shuntingLimits, postTracks, postSegments} = stationMap;
    const postSet = new Set(postTracks);
    const key = p => `${p.x.toFixed(1)}|${p.z.toFixed(1)}`;
    const parent = [];
    const find = i => parent[i] == i ? i : (parent[i] = find(parent[i]));
    const all = new Map();
    const atPoint = new Map();
    for(const railTrack of railTracks){
        if(claimed.has(railTrack) || railTrack.isTurntable || !railTrack.curves.length) continue;
        // Parts with their kind: 'limit', 'post' or 'road'
        const marks = []; // [from, to, kind]
        let offset = 0;
        for(const curve of railTrack.curves){
            for(const range of shuntingLimits.get(curve) ?? []) marks.push([offset + range.from, offset + range.to, 'limit']);
            for(const range of postSegments.get(curve) ?? []) marks.push([offset + range.from, offset + range.to, 'post']);
            offset += curve.length;
        }
        const length = offset;
        const points = [...new Set([0, length, ...marks.flatMap(mark => [mark[0], mark[1]])])].sort((a, b) => a - b);
        const pieces = [];
        for(let i=0; i<points.length-1; i++){
            const from = points[i], to = points[i+1];
            if(to - from < 0.5) continue;
            const middle = (from + to)/2;
            const inside = kind => marks.some(mark => mark[2] == kind && mark[0] <= middle && middle <= mark[1]);
            if(inside('limit')) continue;
            const kind = postSet.has(railTrack) || inside('post') ? 'post' : 'road';
            const last = pieces[pieces.length-1];
            if(last && last.kind == kind && last.to == from) last.to = to;
            else pieces.push({from, to, kind, id: parent.length}), parent.push(parent.length);
        }
        // Pieces of the same track that were merged keep one id; the others are separate
        if(!pieces.length) continue;
        all.set(railTrack, pieces);
        const ends = [[key(railTrack.curves[0].start), pieces[0], pieces[0].from == 0], [key(railTrack.curves[railTrack.curves.length-1].end), pieces[pieces.length-1], pieces[pieces.length-1].to == length]];
        for(const [point, piece, touches] of ends){
            if(!touches) continue;
            for(const other of atPoint.get(point) ?? []){
                if(other.kind == piece.kind) parent[find(piece.id)] = find(other.id);
            }
            (atPoint.get(point) ?? atPoint.set(point, []).get(point)).push(piece);
        }
    }
    const numbers = new Map();
    const result = new Map();
    for(const [railTrack, pieces] of all){
        result.set(railTrack, pieces.map(piece => {
            const root = find(piece.id);
            if(!numbers.has(root)) numbers.set(root, numbers.size);
            return {from: piece.from, to: piece.to, block: numbers.get(root)};
        }));
    }
    return result;
}
