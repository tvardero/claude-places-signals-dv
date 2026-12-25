'use strict';

import * as SignalIcons from './signalicons.js';
import * as Vector from './vectorlib.js';
import * as Bezier from './bezierlib.js';
import * as Utils from './utillib.js';
import {Color} from './colorlib.js';
import * as Config from './../config.js';
import * as StationMap from './stationmap.js';
import * as Options from './options.js';
import * as SignalCircuits from './signalcircuits.js';
import * as SignalPlacement from './signalplacement.js';

export let railTracks = [];
/** Name of the loaded track data file */

/** Result of the last signal logic evaluation: {yards, serviceTracks, extraYardTracks, stationTracks, postTracks} */
export let stationMap = {yards: [], abandonedTracks: [], spurTracks: [], serviceTracks: [], extraYardTracks: [], stationTracks: [], postTracks: [], shuntingLimitSigns: [], shuntingLimitRanges: new Map()};
export let markers = [];
export let dynamicMarkers = [];

let visibleMarkers = [];

let uniqueTrackNames = {};

export let testPoint = {x:0,y:0};

let locationData = null;
export let playerMarker = {
    type: 'player',
    position: {x:8192, y:200, z:8192},
    rotation: 0.0,
    minZoom: 0.0,
    hidden: true,
};
let locationUpdateRate = 500;

export let Shops = {
    Common:[]
}

export let matrix = {
    minX: 1200,
    minY: 1200,
    minAlt: 0,
    maxX: 16000,
    maxY: 16000,
    maxAlt: 100,
    width: 14800,
    height: 14800,
    initialize: () => {
        matrix.minX = Infinity;
        matrix.minY = Infinity;
        matrix.minAlt = Infinity;
        matrix.maxX = -Infinity;
        matrix.maxY = -Infinity;
        matrix.maxAlt = -Infinity;

        for(const railTrack of railTracks){
            for(const curve of railTrack.curves){
                matrix.minX = Math.min(matrix.minX, curve.start.x, curve.h1.x, curve.h2.x, curve.end.x);
                matrix.minY = Math.min(matrix.minY, curve.start.z, curve.h1.z, curve.h2.z, curve.end.z);
                matrix.minAlt = Math.min(matrix.minAlt, curve.start.y, curve.h1.y, curve.h2.y, curve.end.y);
                matrix.maxX = Math.max(matrix.maxX, curve.start.x, curve.h1.x, curve.h2.x, curve.end.x);
                matrix.maxY = Math.max(matrix.maxY, curve.start.z, curve.h1.z, curve.h2.z, curve.end.z);
                matrix.maxAlt = Math.max(matrix.maxAlt, curve.start.y, curve.h1.y, curve.h2.y, curve.end.y);
            }
        }
        matrix.width = matrix.maxX-matrix.minX;
        matrix.height = matrix.maxY-matrix.minY;

        console.log(`(${matrix.minX}, ${matrix.minY}) to (${matrix.maxX}, ${matrix.maxY}). Altitude from ${matrix.minAlt} to ${matrix.maxAlt}`);
    }
};

export let view = {
    initialize: () => {
        const mapContainer = document.getElementById('mapContainer');
        let isLandscape = mapContainer.clientWidth > mapContainer.clientHeight;
        view.scale = Math.min(mapContainer.clientWidth/(matrix.width + Config.defaultMapPadding*2), mapContainer.clientHeight/(matrix.height + Config.defaultMapPadding*2));
        view.pixelRatio = window.devicePixelRatio;
        if(isLandscape){
            view.x = (mapContainer.clientWidth*0.6 - (matrix.width * 0.5 + matrix.minX)*view.scale);
            view.y = (matrix.minY - Config.defaultMapPadding) * view.scale;
        }else{
            view.x = -(matrix.minX - Config.defaultMapPadding) * view.scale;
            view.y = -(mapContainer.clientHeight*0.5 - (matrix.height * 0.5 + matrix.minY)*view.scale);
        }
        view.dirty = false;
        view.dynDirty = false;

        view.convertX = x => {
            return x * view.scale * view.pixelRatio + view.x * view.pixelRatio;
        }
        view.convertY = y => {
            return (matrix.minY+matrix.maxY-y) * view.scale * view.pixelRatio - view.y * view.pixelRatio;
        }

        view.unconvertX = x => {
            return (x - view.x) / view.scale;
        }
        view.unconvertY = y => {
            return -((y + view.y) / view.scale - (matrix.minY + matrix.maxY));
        }
    }
}

export let layers = {};

export function reset(){
    railTracks = [];
    uniqueTrackNames = {}; // the numbers of the tracks start from 0 again, they identify a track
    markers = [];
    Shops = {Common:[]};
}

export function sortTracks(){
    railTracks.sort((a,b) => {
        if(a.curves && b.curves)
            return a.curves[0].start.y-b.curves[b.curves.length-1].end.y;
        return 0;
    });
}

export function sortMarkers(){
    markers.sort(markerSortFunction);
}

function markerSortFunction(a, b){
    if(a.type == 'player') return 1;
    if(b.type == 'player') return -1;
    if(a.type == b.type){
        switch(a.type){
            case 'speed':
                return b.value-a.value;
            default:
                return 0;
        }
    }
    if(a.type == 'station') return 1;
    if(b.type == 'station') return -1;
    if(a.type == 'speed') return 1;
    if(b.type == 'speed') return -1;
    if(a.type == 'dummy_polyline') return 1;
    if(b.type == 'dummy_polyline') return -1;
    if(a.type == 'junction') return 1;
    if(b.type == 'junction') return -1;
    if(a.type == 'service') return 1;
    if(b.type == 'service') return -1;

    if(a.type == 'demonstratorSpawnHint') return -1;
    if(b.type == 'demonstratorSpawnHint') return 1;
    return 0;
}

export function sortShops(){
    for(let shop in Shops){
        Shops[shop].sort((a,b) => {
            return a.name.localeCompare(b.name);
        });
    }
}

export function filterToTrack(trackName, trackNum = 0){
    if(typeof(trackName) == 'string'){
        for(let railTrack of railTracks){
            if(railTrack.name == trackName && railTrack.number == trackNum){
                railTracks = [railTrack];
                break;
            }
        }
    }else if(typeof(trackName) == 'object'){
        let newRailTracks = [];
        for(let railTrack of railTracks){
            for(let filter of trackName){
                if(railTrack.name == filter.name && railTrack.number == (filter.number ?? 0)){
                    newRailTracks.push(railTrack);
                }
            }
        }
        railTracks = newRailTracks;
    }
}

export function addTrack(trackData){
    let newTrack = {
        name: trackData.name,
        curves: [],
        bounds: {min:{x:Infinity,y:Infinity,z:Infinity},max:{x:-Infinity,y:-Infinity,z:-Infinity}},
    };
    if(uniqueTrackNames[trackData.name] == null){
        uniqueTrackNames[trackData.name] = 0;
    }else{
        uniqueTrackNames[trackData.name]++;
    }
    newTrack.number = uniqueTrackNames[trackData.name];

    let yardData = /\[(#)\]|\[(Y)\][_-]\[(.*?)\][_-]\[((.*?)[_-](.*?)[_-](.*?)|.*)\]/.exec(trackData.name);
    if(yardData){
        if(yardData[1]){ // track is [#], thus in yard limits, but not a specific designated yard.
            newTrack.isYard = true;
        }else if(yardData[2]){ // track is [Y], and is a specific yard.
            newTrack.isYard = true;
            newTrack.yardStation = yardData[3]; // Which station the track belongs to
            newTrack.yardDesignation = yardData[4]; // Full yard designation, used on signs
            newTrack.yardName = yardData[5]; // A yard, B yard, C yard, etc.
            newTrack.yardSidingNumber = yardData[6]; // Which siding within the yard
            newTrack.yardUsage = yardData[7]; // Outbound? Parking? Inbound? Loading? That's this.
        }
    }else if(/Turntable Track/.test(newTrack.name)){
        newTrack.isTurntable = true;
    }else if(/\[track (diverging|through)\]/.test(newTrack.name)){
        newTrack.isJunction = true;
    }
    newTrack.randomColor = Color.random();

    for(let i=0; i+1<trackData.points.length; i++){
        const curveStart = trackData.points[i].position;
        const curveHandle1 = trackData.points[i].h2;
        const curveHandle2 = trackData.points[i+1].h1;
        const curveEnd = trackData.points[i+1].position;

        newTrack.curves[i] = {
            start: curveStart,
            h1: curveHandle1,
            h2: curveHandle2,
            end: curveEnd,
            grade: Bezier.estimateGrade(curveStart, curveHandle1, curveHandle2, curveEnd, Config.bezierGradeResolution),
            length: Bezier.estimateLength(curveStart, curveHandle1, curveHandle2, curveEnd, Config.bezierLengthResolution),
            curvature: Bezier.estimateCurvature(curveStart, curveHandle1, curveHandle2, curveEnd, Config.bezierCurvatureResolution),
            randomColor: Color.random(),
            color: '#fff',
            averageHeight: (curveStart.y+curveEnd.y) * 0.5,
            bounds: Bezier.getBounds(curveStart, curveHandle1, curveHandle2, curveEnd),
        }
        newTrack.curves[i].gradeClass = Utils.gradeToClass(newTrack.curves[i].grade);
        newTrack.curves[i].postedSpeed = Utils.radiusToSpeed(1/newTrack.curves[i].curvature);
        if(newTrack.isYard || newTrack.isTurntable) newTrack.curves[i].postedSpeed = Math.min(newTrack.curves[i].postedSpeed, 50);
        if(newTrack.isYard && newTrack.yardName == 'Abandoned') newTrack.curves[i].postedSpeed = 0;

        newTrack.curves[i].tooltip = [
            `<h2>Rail</h2>"${trackData.name}"${uniqueTrackNames[trackData.name] > 0 ? ' #'+uniqueTrackNames[trackData.name] : ''} Sec${i}`,
            `Max Grade: ${Math.round(newTrack.curves[i].grade*1000)/10}%`,
            `Min Radius: ${Math.round(1/newTrack.curves[i].curvature)} meters`,
            `Top Speed: ${Utils.radiusToSpeed(1/newTrack.curves[i].curvature)} km/h`,
            `Length: ${Math.round(newTrack.curves[i].length*10)/10} meters`,
            `Altitude (ASL): ${Math.round(newTrack.curves[i].averageHeight)-110} meters`,
        ].join('\n');

        newTrack.bounds.min.x = Math.min(newTrack.bounds.min.x, newTrack.curves[i].bounds.min.x);
        newTrack.bounds.max.x = Math.max(newTrack.bounds.max.x, newTrack.curves[i].bounds.max.x);
        newTrack.bounds.min.y = Math.min(newTrack.bounds.min.y, newTrack.curves[i].bounds.min.y);
        newTrack.bounds.max.y = Math.max(newTrack.bounds.max.y, newTrack.curves[i].bounds.max.y);
        newTrack.bounds.min.z = Math.min(newTrack.bounds.min.z, newTrack.curves[i].bounds.min.z);
        newTrack.bounds.max.z = Math.max(newTrack.bounds.max.z, newTrack.curves[i].bounds.max.z);
    }

    railTracks.push(newTrack);
}

export function addJunction(junctionData){
    if(!junctionData.isValid) return;
    if(junctionData.name.startsWith('S-') || junctionData.excludeFromJunctionMap)
        junctionData.minZoom = 1;
    else if(junctionData.name.startsWith('W-'))
        junctionData.minZoom = 0.05;
    junctionData.tooltip = `<h2>Junction</h2>"${junctionData.name}" - #${junctionData.index}\n${junctionData.excludeFromJunctionMap ? 'Inv' : 'V'}isible On Map\nLinked Junctions:\n- ${junctionData.linkedJunctions.join('\n- ')}`;
    junctionData.tooltipHitzone = Config.tooltipHitzone.junction;
    markers.push(junctionData);
}

export function addPoi(poiData, level = 0){
    let newPoi = {
        type: poiData.type,
        name: poiData.name,
        color: poiData.color,
        position: poiData.position,
    };
    if(level > 0) newPoi.minZoom = 0.3;

    switch(poiData.type){
        case 'service':
            newPoi.serviceTypes = [];
            if(poiData.repair) newPoi.serviceTypes.push('Repair');
            if(poiData.diesel) newPoi.serviceTypes.push('Diesel');
            if(poiData.charger) newPoi.serviceTypes.push('Charger');
            if(newPoi.serviceTypes.length == 0){
                newPoi.tooltip = '<h1>Service</h1><hr>?';
            }else{
                newPoi.tooltip = '<h1>Service</h1><hr>- '+newPoi.serviceTypes.join('\n- ');
            }
            break;
        case 'station':
            newPoi.maxZoom = 1;
            newPoi.nickname = poiData.nickname;
            newPoi.shorthand = poiData.shorthand;
            newPoi.color = poiData.color;
            newPoi.tooltip = `<h1>${poiData.name}</h1>`;
            break;
        case 'shop':
            newPoi.tooltip = '<h1>Shop</h1><hr><div class="smol" style="columns:2">';
            if(poiData.shopId){
                for(let item of Shops[poiData.shopId]){
                    newPoi.tooltip += `<div>${item.name}${item.count > 1 ? ` (x${item.count})` : ''} - $${item.price}</div>`;
                }
                for(let item of Shops.Common){
                    newPoi.tooltip += `<div class="quiet">${item.name}${item.count > 1 ? ` (x${item.count})` : ''} - $${item.price}</div>`;
                }
            }
            newPoi.tooltip += '</div>';
            break;
        case 'water':
            newPoi.tooltip = '<h1>Water Tower</h1>';
            break;
        case 'coal':
            newPoi.tooltip = '<h1>Coal Tower</h1>';
            break;
        case 'office':
            if(poiData.museum) newPoi.tooltip = '<h1>Museum Office</h1>';
            else if(poiData.military) newPoi.tooltip = '<h1>Military Office</h1>';
            else newPoi.tooltip = '<h1>Office</h1>';
            break;
        case 'demonstratorSpawn':
            newPoi.name = newPoi.name.replace('spawn anchor ', '');
            newPoi.tooltip = `<h2>Demonstrator Spawnpoint</h2>${newPoi.name ?? ''}`;
            break;
        case 'demonstratorSpawnHint':
            newPoi.tooltip = `<h2>Demonstrator Spawn Hint</h2>${newPoi.name ?? ''}`;
            newPoi.radius = poiData.radius;
            break;
        default:
            if(poiData.type.startsWith('dummy_')){
                newPoi.ignoreCulling = true;
                break;
            }
            newPoi.tooltip = `<h1>${newPoi.name}</h1>${poiData.description ? '<hr>'+poiData.description : ''}`;
            newPoi.minZoom = 0.07;
            break;
    }

    if(poiData.type != 'dummy')
        markers.push(newPoi);

    if(poiData.children){
        for(let child of poiData.children){
            addPoi(child, level+(poiData.type == 'dummy' ? 0 : 1));
        }
    }
}

export function addShopItem(itemData){
    let newItem = {
        name: itemData.name,
        price: itemData.price,
        count: itemData.count,
    };
    if(itemData.soldOnlyAt.length == 0){
        for(let item of Shops.Common){
            if(item.name == newItem.name && item.price == newItem.price){
                item.count += newItem.count;
                return;
            }
        }
        Shops.Common.push(newItem);
    }else{
        for(let shop of itemData.soldOnlyAt){
            if(!Shops[shop]) Shops[shop] = [];

            for(let item of Shops[shop]){
                if(item.name == newItem.name && item.price == newItem.price){
                    item.count += newItem.count;
                    return;
                }
            }
            Shops[shop].push(newItem);
        }
    }
}

/** Preview: every signal icon in a row north of Steel Mill, until real placement exists. Needs the POIs loaded. */
export function addSignalPreview(){
    const smStation = markers.find(marker => marker.type == 'station' && marker.shorthand == 'SM');
    if(smStation){
        let previewIndex = 0;
        for(const [signalType, signalName] of Object.entries(SignalIcons.signalTypes)){
            for(const state of SignalIcons.signalStates[signalType] ?? [undefined]){
                markers.push({
                    type: 'signal',
                    signalType: signalType,
                    state: state,
                    position: {x: smStation.position.x + (previewIndex - 5)*90, y: smStation.position.y, z: smStation.position.z - 80},
                    minZoom: 0.3,
                    tooltip: `<h2>${signalName}</h2>${state ? "State: "+state : ""}`,
                    tooltipHitzone: {radius: 14},
                });
                previewIndex++;
            }
        }
    }
}

/** Sets the minimal or the maximal block length, in meters (see Options.setBlockLengths), the map is loaded again by the caller
 * @param {'min'|'max'} which
 * @returns {boolean|null} Whether anything changed, null for a value that is not a whole number of 1 or more */
export function setBlockLength(which, meters){
    if(!Number.isInteger(meters) || meters < 1) return null;
    const min = which == 'min' ? meters : Options.minBlockLength;
    const max = which == 'max' ? meters : Options.maxBlockLength;
    if(min == Options.minBlockLength && max == Options.maxBlockLength) return false;
    Options.setBlockLengths(min, max);
    return true;
}

/** Sets the length of the shunting limit around a station, in meters, the map is loaded again by the caller
 * @returns {boolean|null} Whether it changed, null for a value that is not a whole number of 1 or more */
export function setShuntingLimitLength(meters){
    if(!Number.isInteger(meters) || meters < 1) return null;
    if(meters == Options.shuntingLimitDistance) return false;
    Options.setShuntingLimitDistance(meters);
    return true;
}

/** Sets how far a signal is seen, in meters (see Options.setVisibilityRange), the map is loaded again by the caller
 * @returns {boolean|null} Whether it changed, null for a value that is not a whole number of 1 or more */
export function setVisibilityRange(meters){
    if(!Number.isInteger(meters) || meters < 1) return null;
    if(meters == Options.visibilityRange) return false;
    Options.setVisibilityRange(meters);
    return true;
}

/** Sets the angle a signal is seen in, in degrees (see Options.setVisibilityAngle), the map is loaded again by the caller
 * @returns {boolean|null} Whether it changed, null for a value that is not a whole number from 1 to 180 */
export function setVisibilityAngle(degrees){
    if(!Number.isInteger(degrees) || degrees < 1 || degrees > 180) return null;
    if(degrees == Options.visibilityAngle) return false;
    Options.setVisibilityAngle(degrees);
    return true;
}

/** Sets the distance of a repeater signal from its signal, in meters (see Options.setRepeaterDistance), the map is loaded again by the caller
 * @returns {boolean|null} Whether it changed, null for a value that is not a whole number of 1 or more */
export function setRepeaterDistance(meters){
    if(!Number.isInteger(meters) || meters < 1) return null;
    if(meters == Options.repeaterDistance) return false;
    Options.setRepeaterDistance(meters);
    return true;
}

/** Sets the number of repeater signals of a signal (see Options.setRepeaterCount), the map is loaded again by the caller
 * @returns {boolean|null} Whether it changed, null for a value that is not a whole number from 0 to 3 */
export function setRepeaterCount(count){
    if(!Number.isInteger(count) || count < 0 || count > 3) return null;
    if(count == Options.repeaterCount) return false;
    Options.setRepeaterCount(count);
    return true;
}

/** Sets whether the storage tracks get exit signals instead of big shunting signals (see Options.setExitSignalsOnStorage), the map is loaded again by the caller
 * @returns {boolean|null} Whether it changed, null for a value that is not true or false */
export function setExitSignalsOnStorage(flag){
    if(typeof flag != 'boolean') return null;
    if(flag == Options.exitSignalsOnStorage) return false;
    Options.setExitSignalsOnStorage(flag);
    return true;
}

/** Sets the length of a shunting block, in meters (see Options.setShuntingBlockLength), the map is loaded again by the caller
 * @returns {boolean|null} Whether it changed, null for a value that is not a whole number of 1 or more */
export function setShuntingBlockLength(meters){
    if(!Number.isInteger(meters) || meters < 1) return null;
    if(meters == Options.shuntingBlockLength) return false;
    Options.setShuntingBlockLength(meters);
    return true;
}

/** Sets when a signal shows a speed indication (see Options.setSpeedIndication), the map is loaded again by the caller
 * @returns {boolean|null} Whether it changed, null for a value that is not one of the rules */
export function setSpeedIndication(rule){
    if(!['diverging', 'slowerThanInbound', 'slowestBranch'].includes(rule)) return null;
    if(rule == Options.speedIndication) return false;
    Options.setSpeedIndication(rule);
    return true;
}

/** Sets the width of a train, in meters (see Options.setTrainWidth), the map is loaded again by the caller
 * @returns {boolean|null} Whether it changed, null for a value that is not a number from 1 to 10 */
export function setTrainWidth(meters){
    if(!Number.isFinite(meters) || meters < 1 || meters > 10) return null;
    if(meters == Options.trainWidth) return false;
    Options.setTrainWidth(meters);
    return true;
}

// ---- Compiled signal data, kept in the local storage ----

/** Bump when the signal logic changes, so what an older version stored is not used. The "Recompile" button in the settings does the same by hand. */
const compiledVersion = 113;
const compiledStorageKey = 'dvmap_compiled';
let compiled = null; // {key, tracks, stationMap, circuits, markers}, what the last compile or load gave, for the tracks `tracks` (the array of railTracks then)

/** What the compiled data depends on: the tracks (their number and total length), the settings of the logic and the version */
function compiledKey(){
    const length = railTracks.reduce((sum, railTrack) => sum + railTrack.curves.reduce((inner, curve) => inner + curve.length, 0), 0);
    return JSON.stringify({
        version: compiledVersion, tracks: railTracks.length, length: Math.round(length),
        blocks: [Options.minBlockLength, Options.maxBlockLength], shuntingLimit: Options.shuntingLimitDistance, shuntingBlock: Options.shuntingBlockLength, trainWidth: Options.trainWidth,
        visibility: [Options.visibilityRange, Options.visibilityAngle], repeater: [Options.repeaterDistance, Options.repeaterCount], storageExit: Options.exitSignalsOnStorage, speedIndication: Options.speedIndication,
    });
}

const trackId = railTrack => `${railTrack.name}#${railTrack.number}`;

/** The result of the logic as plain data (tracks by id), to store */
function serializeCompiled(key, stationMap, circuits, markers){
    const ids = tracks => tracks.map(trackId);
    return {
        key,
        stationMap: {
            yards: stationMap.yards.map(yard => ({...yard, tracks: ids(yard.tracks)})),
            abandonedTracks: ids(stationMap.abandonedTracks), spurTracks: ids(stationMap.spurTracks), serviceTracks: ids(stationMap.serviceTracks),
            extraYardTracks: ids(stationMap.extraYardTracks), stationTracks: ids(stationMap.stationTracks), postTracks: ids(stationMap.postTracks),
            stationNames: [...stationMap.stationNames].map(([railTrack, name]) => [trackId(railTrack), name]),
            shuntingLimitSigns: stationMap.shuntingLimitSigns.map(sign => ({...sign, railTrack: trackId(sign.railTrack)})),
            shuntingLimitRanges: [...stationMap.shuntingLimitRanges].map(([railTrack, ranges]) => [trackId(railTrack), ranges]),
        },
        circuits: [...circuits].map(([railTrack, pieces]) => [trackId(railTrack), pieces]),
        markers,
    };
}

/** The other way, null when a track of the data is not on the map */
function deserializeCompiled(data){
    const byId = new Map(railTracks.map(railTrack => [trackId(railTrack), railTrack]));
    let missing = false;
    const track = id => {
        const railTrack = byId.get(id);
        if(!railTrack) missing = true;
        return railTrack;
    };
    const tracks = ids => ids.map(track);
    const stored = data.stationMap;
    const stationMap = {
        yards: stored.yards.map(yard => ({...yard, tracks: tracks(yard.tracks)})),
        abandonedTracks: tracks(stored.abandonedTracks), spurTracks: tracks(stored.spurTracks), serviceTracks: tracks(stored.serviceTracks),
        extraYardTracks: tracks(stored.extraYardTracks), stationTracks: tracks(stored.stationTracks), postTracks: tracks(stored.postTracks),
        stationNames: new Map(stored.stationNames.map(([id, name]) => [track(id), name])),
        shuntingLimitSigns: stored.shuntingLimitSigns.map(sign => ({...sign, railTrack: track(sign.railTrack)})),
        shuntingLimitRanges: new Map(stored.shuntingLimitRanges.map(([id, ranges]) => [track(id), ranges])),
    };
    const circuits = new Map(data.circuits.map(([id, pieces]) => [track(id), pieces]));
    return missing ? null : {key: data.key, tracks: railTracks, stationMap, circuits, markers: data.markers};
}

/**
 * Evaluates the station map and the circuits together: the station map without posts, then the circuits, then the posts, which are
 * measured by the circuits and are set on the station map.
 * @returns {{stationMap: Object, circuits: Map}}
 */
function evaluateStationMapAndCircuits(railTracks){
    const stationMap = StationMap.evaluate(railTracks);
    const circuits = SignalCircuits.evaluate(railTracks, stationMap);
    stationMap.postTracks = StationMap.evaluatePostTracks(railTracks, stationMap, circuits);
    return {stationMap, circuits};
}

/**
 * The compiled signal data: the station map, the circuits, the markers of the placed signs.
 * From the local storage when it holds data of the same tracks, settings and version, otherwise worked out and stored.
 */
export function compileSignals(){
    // No tracks loaded yet (a color mode asked for at start-up): nothing to compile, and nothing to store
    if(!railTracks.length) return {key: null, tracks: railTracks, stationMap: {yards: [], abandonedTracks: [], spurTracks: [], serviceTracks: [], extraYardTracks: [], stationTracks: [], postTracks: [], stationNames: new Map(), shuntingLimitSigns: [], shuntingLimitRanges: new Map()}, circuits: new Map(), markers: []};
    const key = compiledKey();
    // The compiled data refers to track objects: only the ones of the tracks that are loaded now are right (the map may have been loaded again)
    if(compiled?.key == key && compiled.tracks == railTracks) return compiled;
    try{
        const stored = JSON.parse(localStorage.getItem(compiledStorageKey));
        if(stored?.key == key){
            compiled = deserializeCompiled(stored);
            if(compiled) return compiled;
        }
    }catch(error){
        // Nothing or unreadable data in the storage: compile
    }
    const {stationMap, circuits} = evaluateStationMapAndCircuits(railTracks);
    const markers = SignalPlacement.evaluate(stationMap, circuits, railTracks);
    compiled = {key, tracks: railTracks, stationMap, circuits, markers};
    try{
        localStorage.setItem(compiledStorageKey, JSON.stringify(serializeCompiled(key, stationMap, circuits, markers)));
    }catch(error){
        console.warn('Compiled signal data could not be stored', error);
    }
    return compiled;
}

/** Throws away the compiled data, in memory and in the local storage: the next compileSignals works everything out again */
export function clearCompiledSignals(){
    compiled = null;
    try{
        localStorage.removeItem(compiledStorageKey);
    }catch(error){
        // No storage, nothing to remove
    }
}

export function generateTrackSignage(){
    const compiledData = compileSignals();
    stationMap = compiledData.stationMap;
    const circuits = compiledData.circuits;
    markers.push(...compiledData.markers);
    // Debug: the area (as wide as a train, following the track) of every circuit piece, to see where the circuits end and touch
    for(const [railTrack, pieces] of circuits){
        for(const piece of pieces){
            const {left, right} = SignalCircuits.pieceArea(railTrack, piece.from, piece.to);
            if(left.length < 2) continue;
            const points = [...left, ...right.reverse()];
            const xs = points.map(point => point.x), zs = points.map(point => point.z);
            markers.push({
                type: 'circuitArea', points, color: randomPieceColor(piece.circuit), ignoreCulling: true, minZoom: 0.3,
                bounds: {minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs)},
                position: points[0],
            });
        }
    }
    let yardMarkers = {};
    for(const railTrack of railTracks){
        let trackZoneData = {};
        let lastCurve = false;

        let resetTzdGrade = (i=0) => {
            trackZoneData.gradeClass = railTrack.curves[i].gradeClass;
            trackZoneData.gradeDirection = Math.sign(railTrack.curves[i].grade);
            trackZoneData.gradeZoneStart = i;
            trackZoneData.gradeZoneLength = 0;
        };
        let resetTzdSpeed = (i=0) => {
            trackZoneData.postedSpeed = railTrack.curves[i].postedSpeed;
            trackZoneData.speedZoneStart = i;
            trackZoneData.speedZoneLength = 0;
        };

        resetTzdGrade();
        resetTzdSpeed();

        for(let i=0; i<railTrack.curves.length; i++){
            let nextIndex = i+1;
            if(nextIndex == railTrack.curves.length){
                lastCurve = true;
                nextIndex = i;
            }
            //Grade Markers
            trackZoneData.gradeZoneLength += railTrack.curves[i].length;
            if(railTrack.curves[nextIndex].gradeClass != trackZoneData.gradeClass
                || Math.sign(railTrack.curves[nextIndex].grade) != trackZoneData.gradeDirection
                || trackZoneData.gradeZoneLength > Config.maxZoneLength
                || lastCurve){
                if(railTrack.curves[i].gradeClass != 'flat'){
                    let markerIndex = Math.ceil((trackZoneData.gradeZoneStart + i)/2);
                    let markerOffset = (trackZoneData.gradeZoneStart + i) % 2 ? 0.1 : 0.6;
                    let b1 = railTrack.curves[markerIndex].start;
                    let b2 = railTrack.curves[markerIndex].h1;
                    let b3 = railTrack.curves[markerIndex].h2;
                    let b4 = railTrack.curves[markerIndex].end;

                    let newMarker = {
                        type: 'grade',
                        value: railTrack.curves[markerIndex].grade,
                        position: Bezier.evaluatePoint(b1, b2, b3, b4, markerOffset),
                        gradeClass: railTrack.curves[markerIndex].gradeClass,
                        minZoom: Math.max(0.02, Math.min(1.0, 20/trackZoneData.gradeZoneLength)),
                        zoneLength: trackZoneData.gradeZoneLength,
                        zoneCount: i - trackZoneData.gradeZoneStart + 1,
                        tooltipHitzone: {radius:16},
                    }
                    let tangent = newMarker.value > 0
                        ? Bezier.evaluateVelocity(b1, b2, b3, b4, markerOffset)
                        : Bezier.evaluateVelocity(b4, b3, b2, b1, markerOffset);
                    let tangentLength = Math.sqrt(tangent.x * tangent.x + tangent.z * tangent.z) * Math.sign(tangent.y);
                    newMarker.rotation = Math.atan2(tangent.x/tangentLength, tangent.z/tangentLength);
                    newMarker.tooltip = `<h2>Grade</h2>${Math.round(newMarker.value*1000)/10}% Grade\nUphill bearing ${Utils.mod(newMarker.rotation/(Math.PI*2)*360, 360).toFixed(0)}, ${Utils.angleToCardinalDirection(newMarker.rotation)}\nSection Length: ${newMarker.zoneLength.toFixed(1)} meters\nCovers ${newMarker.zoneCount} track sections`;
                    markers.push(newMarker);
                }
                resetTzdGrade(nextIndex);
            }
            //Speed Markers
            trackZoneData.speedZoneLength += railTrack.curves[i].length;
            if(railTrack.curves[nextIndex].postedSpeed != trackZoneData.postedSpeed
                || trackZoneData.speedZoneLength > Config.maxZoneLength
                || lastCurve){
                let markerIndex = Math.ceil((trackZoneData.speedZoneStart + i)/2);
                let markerOffset = (trackZoneData.speedZoneStart + i) % 2 ? 0.2 : 0.7;
                let b1 = railTrack.curves[markerIndex].start;
                let b2 = railTrack.curves[markerIndex].h1;
                let b3 = railTrack.curves[markerIndex].h2;
                let b4 = railTrack.curves[markerIndex].end;

                let newMarker = {
                    type: 'speed',
                    value: railTrack.curves[markerIndex].postedSpeed,
                    position: Bezier.evaluatePoint(b1, b2, b3, b4, markerOffset),
                    zoneLength: trackZoneData.speedZoneLength,
                    zoneCount: i - trackZoneData.speedZoneStart + 1,
                    minZoom: 0.05,
                }
                if((railTrack.isYard || railTrack.isJunction) && newMarker.value > 30){
                    if(newMarker.value > 40) newMarker.minZoom = 5;
                    else newMarker.minZoom = 0.5;
                }
                if(newMarker.value > 80) newMarker.minZoom *= 6.5;
                else if(newMarker.value > 60) newMarker.minZoom *= 5;
                else if(newMarker.value > 40) newMarker.minZoom *= 3;

                if(newMarker.zoneLength > 500) newMarker.minZoom *= 0.15;

                if(newMarker.zoneLength < 35 && newMarker.value > 40) newMarker.minZoom *= 6; 

                if(newMarker.value == 0) newMarker.scale = 0.7;

                newMarker.tooltip = `<h2>Speed</h2>${Math.round(newMarker.value)} km/h\nSection Length: ${newMarker.zoneLength.toFixed(1)} meters\nCovers ${newMarker.zoneCount} track sections`;
                markers.push(newMarker);
                resetTzdSpeed(nextIndex);
            }
        }

        if(railTrack.yardDesignation && railTrack.yardDesignation != '--' && railTrack.yardName != 'Abandoned'){
            if(!yardMarkers[railTrack.yardStation]) yardMarkers[railTrack.yardStation] = {};
            let centerIndex = Math.floor(railTrack.curves.length/2);
            let yardSignPos = railTrack.curves[centerIndex].start;
            if(railTrack.curves.length % 2 == 1){
                let curve = railTrack.curves[centerIndex];
                yardSignPos = Bezier.evaluatePoint(curve.start, curve.h1, curve.h2, curve.end, 0.5);
            }
            if(railTrack.yardName){
                if(!yardMarkers[railTrack.yardStation][railTrack.yardName])
                    yardMarkers[railTrack.yardStation][railTrack.yardName] = {accCenter:{x:0,y:0,z:0},accCount:0};
                yardMarkers[railTrack.yardStation][railTrack.yardName].accCenter.x += yardSignPos.x;
                yardMarkers[railTrack.yardStation][railTrack.yardName].accCenter.y += yardSignPos.y;
                yardMarkers[railTrack.yardStation][railTrack.yardName].accCenter.z += yardSignPos.z;
                yardMarkers[railTrack.yardStation][railTrack.yardName].accCount++;
            }
            let newMarker = {
                type: 'yardSiding',
                name: railTrack.yardDesignation,
                position: yardSignPos,
                minZoom: 2.5,
            };
            if(railTrack.yardName && railTrack.yardSidingNumber && railTrack.yardUsage){
                if(!Config.sidingUsageMeanings[railTrack.yardUsage]) console.log(`Unknown siding usage for ${railTrack.yardDesignation} at ${railTrack.yardStation}: (${yardSignPos.x}, ${yardSignPos.y}, ${yardSignPos.z})`);
                newMarker.tooltip = `<h2>Siding</h2>${railTrack.yardDesignation}\n${Config.sidingUsageMeanings[railTrack.yardUsage]}`;
            }else{
                newMarker.tooltip = `<h2>Siding</h2>${railTrack.yardDesignation}`;
            }
            markers.push(newMarker);
        }
    }

    for(let station in yardMarkers){
        for(let yard in yardMarkers[station]){
            markers.push({
                type: 'yard',
                name: `${yard} Yard`,
                position: {
                    x: yardMarkers[station][yard].accCenter.x/yardMarkers[station][yard].accCount,
                    y: yardMarkers[station][yard].accCenter.y/yardMarkers[station][yard].accCount,
                    z: yardMarkers[station][yard].accCenter.z/yardMarkers[station][yard].accCount,
                },
                tooltip: `<h1>${yard} Yard</h1>`,
                maxZoom: 2.5,
                minZoom: 0.25,
            });
        }
    }
}

/**
 * Finds the relevant tooltip for where the cursor is (if possible)
 * Returns "" if there is none.
 * @param {Number} cursorX 
 * @param {Number} cursorY 
 * @returns {String}
 */
export function testTooltip(cursorX, cursorY){
    cursorX = view.unconvertX(cursorX);
    cursorY = view.unconvertY(cursorY);

    let finalTooltip = '';
    let radius = 0;
    let width = 0;
    let height = 0;
    for(const marker of dynamicMarkers){
        if(!marker.visible) continue;
        if(marker.boundsCheck != null){
            if(marker.boundsCheck(cursorX, cursorY))
                finalTooltip = marker.tooltip ?? finalTooltip;
        }else if(marker.tooltipHitzone && marker.tooltipHitzone.width && marker.tooltipHitzone.height){
            width = marker.tooltipHitzone.width * 0.5/view.scale;
            height = marker.tooltipHitzone.height * 0.5/view.scale;
            if(    marker.position.x - cursorX + (marker.tooltipHitzone.offsetX ?? 0)/view.scale <= width
                && marker.position.x - cursorX + (marker.tooltipHitzone.offsetX ?? 0)/view.scale >= -width
                && marker.position.z - cursorY + (marker.tooltipHitzone.offsetY ?? 0)/view.scale <= height
                && marker.position.z - cursorY + (marker.tooltipHitzone.offsetY ?? 0)/view.scale >= -height){
                finalTooltip = marker.tooltip ?? finalTooltip;
            }
        }else{
            if(marker.tooltipHitzone)
                radius = (marker.tooltipHitzone.radius ?? Config.tooltipHitzone.default.radius) / view.scale;
            else
                radius = Config.tooltipHitzone.default.radius / view.scale;
            if(Math.pow(marker.position.x - cursorX, 2) + Math.pow(marker.position.z - cursorY, 2) <= radius * radius){
                finalTooltip = marker.tooltip ?? finalTooltip;
            }
        }
    }
    if(finalTooltip != '') return finalTooltip;

    for(const marker of markers){
        if(!marker.visible) continue;
        if(marker.boundsCheck != null){
            if(marker.boundsCheck(cursorX, cursorY))
                finalTooltip = marker.tooltip ?? finalTooltip;
        }else if(marker.tooltipHitzone && marker.tooltipHitzone.width && marker.tooltipHitzone.height){
            width = marker.tooltipHitzone.width * 0.5/view.scale;
            height = marker.tooltipHitzone.height * 0.5/view.scale;
            if(    marker.position.x - cursorX + (marker.tooltipHitzone.offsetX ?? 0)/view.scale <= width
                && marker.position.x - cursorX + (marker.tooltipHitzone.offsetX ?? 0)/view.scale >= -width
                && marker.position.z - cursorY + (marker.tooltipHitzone.offsetY ?? 0)/view.scale <= height
                && marker.position.z - cursorY + (marker.tooltipHitzone.offsetY ?? 0)/view.scale >= -height){
                finalTooltip = marker.tooltip ?? finalTooltip;
            }
        }else{
            if(marker.tooltipHitzone)
                radius = (marker.tooltipHitzone.radius ?? Config.tooltipHitzone.default.radius) / view.scale;
            else
                radius = Config.tooltipHitzone.default.radius / view.scale;
            if(Math.pow(marker.position.x - cursorX, 2) + Math.pow(marker.position.z - cursorY, 2) <= radius * radius){
                finalTooltip = marker.tooltip ?? finalTooltip;
            }
        }
    }
    if(finalTooltip != '') return finalTooltip;

    let bestDistance = Infinity;
    let bestTrack = null, bestAlong = 0; // the track of the nearest curve, and meters from its start to the nearest point
    let test = {};
    let boundsPadding = 40/view.scale;
    for(const railTrack of railTracks){
        if(cursorX >= railTrack.bounds.min.x - boundsPadding && cursorX <= railTrack.bounds.max.x + boundsPadding && cursorY >= railTrack.bounds.min.z - boundsPadding && cursorY <= railTrack.bounds.max.z + boundsPadding){
            for(const curve of railTrack.curves){
                if(cursorX >= curve.bounds.min.x - boundsPadding && cursorX <= curve.bounds.max.x + boundsPadding && cursorY >= curve.bounds.min.z - boundsPadding && cursorY <= curve.bounds.max.z + boundsPadding){
                    test = Bezier.getNearestPoint2D(curve.start, curve.h1, curve.h2, curve.end, {x:cursorX, y:cursorY}, Math.floor(curve.length*2));
                    if(test.distance < bestDistance){
                        bestDistance = test.distance;
                        finalTooltip = curve.tooltip;
                        testPoint = test.point;
                        bestTrack = railTrack;
                        bestAlong = railTrack.curves.slice(0, railTrack.curves.indexOf(curve)).reduce((sum, other) => sum + other.length, 0) + test.t*curve.length;
                    }
                }
            }
        }
    }

    if(bestDistance > Math.min(Math.max(0.9, 12/view.scale), 120)) return '';
    // In the circuit color mode the tooltip is the circuit's own, not the rail's
    if(trackColorMode == 'Signal circuits random' && bestTrack) return circuitTooltip(bestTrack, bestAlong);
    return finalTooltip;
}

/** What a circuit piece is, by its kind (see SignalCircuits.evaluate) */
const circuitKindNames = {plain: 'Plain track', crossing: 'Crossing, with what it grew', branch: 'Switch, with what it grew'};

const trackLabel = railTrack => `"${railTrack.name}"${railTrack.number > 0 ? ' #' + railTrack.number : ''}`;

/** The label of a track from its id (name#number, see SignalCircuits.evaluate) */
const trackIdLabel = id => {
    const at = id.lastIndexOf('#');
    return `"${id.slice(0, at)}" #${id.slice(at + 1)}`; // always with the number, a name alone can be any of the tracks of that name
};

const meters = (from, to) => `${from.toFixed(1)} to ${to.toFixed(1)} m`;

/**
 * The tooltip of the circuit at `along` meters from the start of a track: its number, kind, length, the piece under the cursor, and the
 * overlaps of that piece (see SignalCircuits.evaluate, `overlaps`): for each, the track of this circuit and its piece, and the track and
 * piece it overlaps, with that circuit.
 * A track in no circuit (a turntable) says so.
 */
function circuitTooltip(railTrack, along){
    const circuits = compileSignals().circuits;
    const pieces = circuits.get(railTrack) ?? [];
    const piece = pieces.find(item => along >= item.from && along <= item.to)
        ?? pieces.reduce((best, item) => !best || Math.abs((item.from + item.to)/2 - along) < Math.abs((best.from + best.to)/2 - along) ? item : best, null);
    if(!piece) return `<h2>No circuit</h2>${trackLabel(railTrack)}${railTrack.isTurntable ? '\nTurntables are in no circuit' : ''}`;
    let length = 0, count = 0;
    const kinds = new Set();
    for(const [, others] of circuits) for(const other of others){
        if(other.circuit != piece.circuit) continue;
        length += other.to - other.from;
        count++;
        kinds.add(circuitKindNames[other.kind] ?? 'Other');
    }
    // The overlaps of this piece: which track of this circuit, at what piece, overlaps which track of which circuit, at what piece
    const overlaps = (piece.overlaps ?? []).map(overlap => [
        `- ${trackIdLabel(`${railTrack.name}#${railTrack.number ?? 0}`)}, ${meters(piece.from, piece.to)}`,
        `  overlaps ${trackIdLabel(overlap.track)}, ${meters(overlap.from, overlap.to)}`,
        `  (circuit c${overlap.circuit}, ${circuitKindNames[overlap.kind]?.split(',')[0].toLowerCase() ?? 'other'})`,
    ].join('\n'));
    return [
        `<h2>Signal circuit c${piece.circuit}</h2>Kind: ${[...kinds].join(', ')}`,
        `Length: ${length.toFixed(1)} meters in ${count} piece${count == 1 ? '' : 's'}`,
        `This piece: ${trackLabel(railTrack)}, ${meters(piece.from, piece.to)}`,
        `Overlaps: ${overlaps.length ? '\n' + overlaps.join('\n') : 'none'}`,
    ].join('\n');
}


/**
 * Paint a part of a curve a different color, without splitting the curve or changing its data.
 * The part is stored on the curve as `curve.segments`, a list of {start, h1, h2, end, color} that is drawn over it.
 * @param {Object} curve Curve of a rail track
 * @param {number} from Meters from the start of the curve
 * @param {number} to Meters from the start of the curve
 * @param {string} color
 */
export function paintCurveRange(curve, from, to, color){
    const t0 = Bezier.distanceToT(curve.start, curve.h1, curve.h2, curve.end, from, curve.length);
    const t1 = Bezier.distanceToT(curve.start, curve.h1, curve.h2, curve.end, to, curve.length);
    if(t1 <= t0) return;
    (curve.segments ??= []).push({...Bezier.subCurve(curve.start, curve.h1, curve.h2, curve.end, t0, t1), color});
}

/** One color per number, spread around the hue circle so neighbours differ */
function randomPieceColor(number){
    const hue = (number * 137.508) % 360;
    const lightness = 50 + (number % 3) * 8;
    const a = 0.8 * Math.min(lightness/100, 1 - lightness/100);
    const channel = n => {
        const k = (n + hue/30) % 12;
        return Math.round(255 * (lightness/100 - a * Math.max(-1, Math.min(k-3, 9-k, 1)))).toString(16).padStart(2, '0');
    };
    return '#' + channel(0) + channel(8) + channel(4);
}

/** The color mode in use, the tooltips of some modes are their own */
let trackColorMode = null;

export function setTrackColorMode(mode){
    trackColorMode = mode;
    let modeFunction;
    const keyElement = document.getElementById('legendKeyColors');
    let gradientString = '';
    keyElement.innerHTML = '';
    const tweakCol = col => {
        return Color.blendSrgb(new Color(col), new Color(0.5,0,0.1), 0.7).hex;
    };
    switch(mode){
        case 'Track Type':
            modeFunction = (curve, railTrack) => {
                let finalColor = '#aaa';
                if(railTrack.yardName == 'Abandoned') finalColor = '#e31';
                else if(railTrack.isYard && railTrack.yardDesignation) finalColor = '#4bf';
                else if(railTrack.isYard) finalColor = '#4fb';
                else if(railTrack.isJunction) finalColor = '#fb4';
                else if(railTrack.isTurntable) finalColor = '#b4f';

                curve.color = finalColor;
            };
            keyElement.innerHTML = `
            <span class="colorKey"><span style="background:#4bf"></span> Designated Yard</span>
            <span class="colorKey"><span style="background:#4fb"></span> Other Yard</span>
            <span class="colorKey"><span style="background:#fb4"></span> Point</span>
            <span class="colorKey"><span style="background:#b4f"></span> Turntable</span>
            <span class="colorKey"><span style="background:#aaa"></span> Other Tracks</span>`;
            break;
        case 'Grade':
            modeFunction = curve => {
                curve.color = Config.gradeColors['grade_'+curve.gradeClass];
                if(curve.postedSpeed == 0)
                    curve.color = tweakCol(curve.color);
            };
            for(let grade in Config.gradeColors){
                keyElement.innerHTML += `<span class="colorKey" style="${grade.replace('grade_','') < 6 || grade == 'grade_flat' ? 'color:#000;' : ''}padding:0px 3px;background:${Config.gradeColors[grade]}">${(Utils.classToGrade(grade.replace('grade_',''))*100).toFixed(1)}%</span>`;
            }
            break;
        case 'Altitude':
            modeFunction = (curve, railTrack) => {
                curve.color = Color.blendGradient(Config.altitudeGradient, (curve.averageHeight-matrix.minAlt)/(matrix.maxAlt-matrix.minAlt)).hex;
                if(curve.postedSpeed == 0)
                    curve.color = tweakCol(curve.color);
            }
            gradientString = 'linear-gradient(to right';
            for(let col of Config.altitudeGradient) gradientString += ', '+col.hex;
            gradientString += ')';
            
            keyElement.innerHTML = `
            <div style="display:flex">
                <div>${Math.floor(matrix.minAlt)}m</div>
                <div class="gradientKey" style="flex-grow:1;background:${gradientString}"></div>
                <div>${Math.ceil(matrix.maxAlt)}m</div>
            </div>
            `;
            break;
        case 'Speed':
            modeFunction = curve => {
                curve.color = Color.blendGradient(Config.speedGradient, (curve.postedSpeed+10)/110).hex;
            };
            
            gradientString = 'linear-gradient(to right';
            for(let col of Config.speedGradient) gradientString += ', '+col.hex;
            gradientString += ')';
            keyElement.innerHTML = `
            <div style="display:flex">
                <div>10 kmh</div>
                <div class="gradientKey" style="flex-grow:1;background:${gradientString}"></div>
                <div>120 kmh</div>
            </div>
            `;
            break;
        case 'Track Random':
            modeFunction = (curve, railTrack) => {
                curve.color = railTrack.randomColor.hex;
            };
            keyElement.innerHTML = 'Random per continuous track section';
            break;
        case 'Curve Random':
            modeFunction = curve => {
                curve.color = curve.randomColor.hex;
            };
            keyElement.innerHTML = 'Random per individual track bezier curve';
            break;
        case 'Signal circuits random':
            stationMap = compileSignals().stationMap;
            const circuitPieces = compileSignals().circuits;
            modeFunction = (curve, railTrack) => {
                curve.color = '#444'; // Turntables are in no circuit
                const pieces = circuitPieces.get(railTrack);
                if(!pieces) return;
                let offset = 0;
                for(const other of railTrack.curves){
                    if(other == curve) break;
                    offset += other.length;
                }
                const overlapping = pieces.filter(piece => piece.to > offset && piece.from < offset + curve.length);
                if(!overlapping.length) return;
                curve.color = randomPieceColor(overlapping[0].circuit);
                if(overlapping.length > 1){
                    for(const piece of overlapping) paintCurveRange(curve, Math.max(0, piece.from - offset), Math.min(curve.length, piece.to - offset), randomPieceColor(piece.circuit));
                }
            };
            keyElement.innerHTML = 'Random per signal circuit: one per switch, one per plain track (split in parts of at most the maximum block length when longer), and a small one at each level crossing. Dark: turntables';
            break;
        case 'Stations and posts':
            // Everything is evaluated first and stored in stationMap, the coloring below only reads it
            stationMap = compileSignals().stationMap;
            const yardByTrack = new Map();
            for(let yard of stationMap.yards){
                for(let railTrack of yard.tracks) yardByTrack.set(railTrack, yard);
            }
            const abandonedTracks = new Set(stationMap.abandonedTracks);
            const spurTracks = new Set(stationMap.spurTracks);
            const serviceTracks = new Set(stationMap.serviceTracks);
            const extraYardTracks = new Set(stationMap.extraYardTracks);
            const stationTracks = new Set(stationMap.stationTracks);
            const postTracks = new Set(stationMap.postTracks);
            // Each named yard (B, C, D, ...) gets a slightly different shade of the yard blue,
            // derived from its name so it stays the same between reloads.
            const yardColors = {};
            const yardColor = group => {
                if(group.endsWith('|*')) return '#48f';
                if(yardColors[group]) return yardColors[group];
                let hash = 0;
                for(let i=0; i<group.length; i++) hash = (hash*31 + group.charCodeAt(i)) >>> 0;
                hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
                hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
                hash = (hash ^ (hash >>> 16)) >>> 0;
                const channel = (min, max, shift) => {
                    const value = min + ((hash >>> shift) & 0xff)/255 * (max-min);
                    return Math.round(value*255).toString(16).padStart(2, '0');
                };
                return yardColors[group] = '#' + channel(0.1, 0.4, 0) + channel(0.4, 0.7, 8) + channel(0.9, 1, 16);
            };
            modeFunction = (curve, railTrack) => {
                if(abandonedTracks.has(railTrack)) curve.color = '#000';
                else if(spurTracks.has(railTrack)) curve.color = '#e8a';
                else if(serviceTracks.has(railTrack)) curve.color = '#82c';
                else if(yardByTrack.has(railTrack)) curve.color = yardColor(yardByTrack.get(railTrack).id);
                else if(extraYardTracks.has(railTrack)) curve.color = '#2cb';
                else if(stationTracks.has(railTrack)) curve.color = '#fe0';
                else if(postTracks.has(railTrack)) curve.color = '#f22';
                else curve.color = '#aaa';
            };
            keyElement.innerHTML = `
            <span class="colorKey"><span style="background:#000"></span> Abandoned</span>
            <span class="colorKey"><span style="background:#e8a"></span> Spur</span>
            <span class="colorKey"><span style="background:#82c"></span> Service</span>
            <span class="colorKey"><span style="background:#48f"></span> Yard</span>
            <span class="colorKey"><span style="background:#2cb"></span> Extra Yard Tracks</span>
            <span class="colorKey"><span style="background:#fe0"></span> Station Track</span>
            <span class="colorKey"><span style="background:#f22"></span> Post</span>
            <span class="colorKey"><span style="background:#aaa"></span> Mainline</span>`;
            break;
        default:
            modeFunction = curve => {
                curve.color = '#fff';
                if(curve.postedSpeed == 0)
                    curve.color = tweakCol(curve.color);
            };
            break;
    }
    if(modeFunction != null){
        for(let railTrack of railTracks){
            for(let curve of railTrack.curves){
                curve.segments = null; // Painted parts of the last color mode
                modeFunction(curve, railTrack);
            }
        }
    }
    view.dirty = true;
}

export function setLocationUpdateRate(rate){
    locationUpdateRate = rate;
}

export function connectPlayerLocation(address, status){
    if(!address.startsWith('http://')){
        address.replaceAll(/.*:\/\//g, '');
        address = 'http://' + address;
    }
    address += '/location';
    console.log(`Connecting to game at ${address}`);
    let started = false;
    const endConnect = () => {
        locationData = null;
        dynamicMarkers = [];
        status.value = 'Connect';
        playerMarker.hidden = true;
        view.dynDirty = true;
    }
    const pingLocation = async () => {
        if(locationData == null && started){
            endConnect();
            return;
        }
        status.value = 'Disconnect...';
        try {
            const fetchRequest = await fetch(new Request(address), {signal: AbortSignal.timeout(5000)});
            if(!fetchRequest.ok || (locationData == null && started)){
                endConnect();
                return;
            }
            status.value = 'Disconnect   ';
            locationData = await (fetchRequest).json();
            playerMarker.position = {
                x: locationData.x,
                y: locationData.y,
                z: locationData.z,
            };
            playerMarker.rotation = locationData.rotation;
            playerMarker.tooltip = `<h1>Player</h1>X: ${playerMarker.position.x.toFixed(2)}\nY: ${playerMarker.position.y.toFixed(2)}\nZ: ${playerMarker.position.z.toFixed(2)}\nBearing ${(playerMarker.rotation * (180/Math.PI)).toFixed(1)} (${Utils.angleToCardinalDirection(playerMarker.rotation)})`;
            playerMarker.hidden = false;

            dynamicMarkers = [];
            if(!locationData.cars) locationData.cars = [];
            for(let car of locationData.cars){
                car.name = car.name.replaceAll('(Clone)', '').replaceAll('_',' ').replaceAll(/(Car|Loco)/g, '');
                dynamicMarkers.push({
                    type: 'car',
                    name: 'car.id',
                    position: {
                        x: car.x,
                        y: car.y,
                        z: car.z
                    },
                    length: car.length - 0.5,
                    width: 2.0,
                    rotation: car.rotation,
                    guid: car.carGuid,
                    isLoco: car.isLoco,
                    tooltip: `<h1>${car.id}</h1>Type: ${car.name}\nLength: ${car.length.toFixed(1)}m${car.speed >= 0.1 ? `\nSpeed: ${(car.speed * 3.6).toFixed(1)} km/h` : '' }${car.derailed ? '\nDerailed!' : ''}`,
                    derailed: car.derailed,
                    isPlayer: car.isPlayer,
                    isActive: car.isActive,
                });
            }
            dynamicMarkers.push(playerMarker);

            started = true;
            view.dynDirty = true;
            setTimeout(pingLocation, locationUpdateRate);
        }catch(e){
            endConnect();
            console.log(e);
        }
    }
    pingLocation();
}

export function disconnectPlayerLocation(){
    console.log('Disconnecting');
    locationData = null;
}