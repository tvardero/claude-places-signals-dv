'use strict';

/*
 * Runs the station map and gives it in the shape of a signal dump. Signal placement is archived on the branch
 * archive/us-signal-placement, so the result has no signals.
 */

import {buildLayout, distance} from './layout.js';
import {placeSignals} from './signals.js';
import {StationMap} from './stationmap.js';
import {variables, passengerJobsPlatforms} from './variables.js';

/** Metres between the points a track is drawn with. */
const pointSpacing = 10;
/** How far from its track the place of a rural platform may be. */
const platformReach = 15;
const trackId = /^(?<station>\w+)-(?<yard>[A-Z])(?<number>\d+)(?<use>[A-Z]+)$/;

/** The tracks of the platforms in a list of track ids and places "x,y,z", separated by semicolons. */
function findPlatforms(layout, list){
    const found = new Set();
    for(const platform of list.split(';').filter(p => p)){
        const id = trackId.exec(platform);
        if(id){
            const {station, yard, number, use} = id.groups;
            const name = `[Y]_[${station}]_[${yard}-${String(Number(number)).padStart(2, '0')}-${use}]`;
            layout.tracks.forEach((track, t) => {
                if(track.name == name) found.add(t);
            });
            continue;
        }

        const xyz = platform.split(',');
        if(xyz.length != 3) continue;
        const at = {x: Number(xyz[0]), y: Number(xyz[1]), z: Number(xyz[2])};

        let nearest = -1;
        let best = platformReach;
        layout.tracks.forEach((track, t) => {
            for(const point of track.points){
                const d = distance(point, at);
                if(d < best){
                    nearest = t;
                    best = d;
                }
            }
        });
        if(nearest >= 0) found.add(nearest);
    }
    return found;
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
 * @param {object[]} pois - The content of poi_dv.json.
 * @returns {object} The result in the shape of a SignalDump.json.
 */
export function simulate(trackData, passengerJobs, pois){
    const layout = buildLayout(trackData);
    const platforms = findPlatforms(layout, passengerJobs ? passengerJobsPlatforms : '');
    const map = StationMap.build(layout, variables, platforms, servicePoints(pois));

    const {signals, skipped, problems} = placeSignals(map);

    return {
        signals,
        problems,
        skipped,
        tracks: layout.tracks.map((track, i) => ({
            name: track.name,
            category: map.tracks[i].category,
            station: map.tracks[i].station,
            yard: map.tracks[i].yard,
            post: map.tracks[i].post,
            mainline: map.tracks[i].mainline,
            points: thin(track.points),
        })),
    };
}
