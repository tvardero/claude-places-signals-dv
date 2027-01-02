'use strict';

/*
 * Draws the signals of the US Signals mod over the map: the signals, the places that got none, and which station, yard
 * or post every track belongs to. They come from a SignalDump.json or from the simulation in js/sim/.
 */

import * as MapData from './mapdata.js';
import {compare} from './compare.js';
import {simulate} from './sim/simulate.js';
import {variables} from './sim/variables.js';

const storageKey = 'signalDump';
const modeKey = 'signalDumpMode';
const passengerJobsKey = 'simulationPassengerJobs';

const categories = {
    Mainline: {label: 'Mainline', color: '#d0d0d0'},
    Post: {label: 'Post', color: '#e050e0'},
    Station: {label: 'Station road', color: '#3f8cff'},
    Yard: {label: 'Yard', color: '#38c85a'},
    ExtraYard: {label: 'Extra yard (A)', color: '#2fc8c0'},
    Service: {label: 'Service', color: '#f0d020'},
    Spur: {label: 'Spur', color: '#c08040'},
    Abandoned: {label: 'Abandoned', color: '#e04030'},
};

/** Below this zoom signals are drawn as dots. */
const iconZoom = 0.45;
/** Below this zoom the places without a signal are not drawn. */
const skippedZoom = 0.25;
const problemRadius = 12;
/** Colours of the signals when a dump is compared with the simulation. */
const sourceColors = {simulation: '#ffe000', dump: '#ff40ff'};
/** Screen pixels around the cursor that still count as pointing at something. */
const hoverPixels = 10;

/** Of the mainline highlight when it is shown on its own. */
const mainlineColor = '#00e676';
const variableLabels = {
    trainLength: 'Train length, m',
    locoLength: 'Loco length, m',
    visibilityRange: 'Visibility range, m',
    visibilityAngle: 'Visibility angle, deg',
    distantMinDistance: 'Distant min distance, m',
    distantMaxDistance: 'Distant max distance, m',
    minBlockLength: 'Minimal block length, m',
    maxBlockLength: 'Maximal block length, m',
    minJunctionClearance: 'Minimal junction clearance, m',
    trainWidth: 'Train width, m',
    passthroughLength: '"--" track length to be passthrough, m',
    mastOffset: 'Mast offset from train width, m',
    dwarfOffset: 'Dwarf offset from train width, m',
};
const layers = {signals: true, simulated: true, uploaded: true, distants: true, problems: true, skipped: false, map: true, mainline: true};

let dump = null;
let mode = localStorage.getItem(modeKey) ?? 'dump';
let passengerJobs = localStorage.getItem(passengerJobsKey) != 'false';
/** The track data file of the layout that is shown. */
let trackFile = null;
let started = false;
/** Counts the requests to show something, so that only the last one is shown. */
let request = 0;

export function initialize(){
    const file = document.getElementById('dumpFile');
    file.addEventListener('change', async () => {
        if(file.files.length) await openFile(file.files[0]);
        file.value = '';
    });
    document.getElementById('dumpClear').addEventListener('click', () => {
        localStorage.removeItem(storageKey);
        if(mode == 'compare') show();
        else setDump(null);
    });

    for(const radio of document.querySelectorAll('input[name="dumpMode"]')){
        radio.checked = radio.value == mode;
        radio.addEventListener('change', () => setMode(radio.value));
    }
    const checkbox = document.getElementById('simulationPassengerJobs');
    checkbox.checked = passengerJobs;
    checkbox.addEventListener('change', () => {
        passengerJobs = checkbox.checked;
        localStorage.setItem(passengerJobsKey, passengerJobs);
        show();
    });
    const inputs = document.getElementById('simulationVariables');
    for(const [name, label] of Object.entries(variableLabels)){
        inputs.insertAdjacentHTML('beforeend', `<div><label>${label} <input id="simulation_${name}" type="number" min="0" step="any"></label></div>`);
        const input = document.getElementById('simulation_'+name);
        const key = 'dvmap_simulation_'+name;
        const accepted = text => text !== null && text !== '' && Number(text) >= 0;
        const stored = localStorage.getItem(key);
        if(accepted(stored)) variables[name] = Number(stored);
        input.value = variables[name];
        input.addEventListener('change', () => {
            if(!accepted(input.value)){
                input.value = variables[name];
                return;
            }
            variables[name] = Number(input.value);
            localStorage.setItem(key, input.value);
            show();
        });
    }
    const states = document.getElementById('simulationAbsStates');
    const statesKey = 'dvmap_simulation_absStates';
    const storedStates = localStorage.getItem(statesKey);
    if(storedStates == '3' || storedStates == '4') variables.absStates = Number(storedStates);
    states.value = variables.absStates;
    states.addEventListener('change', () => {
        variables.absStates = Number(states.value);
        localStorage.setItem(statesKey, states.value);
        show();
    });
    document.getElementById('simulationRun').addEventListener('click', show);

    const container = document.getElementById('mapContainer');
    container.addEventListener('dragover', event => event.preventDefault());
    container.addEventListener('drop', async event => {
        event.preventDefault();
        if(event.dataTransfer.files.length) await openFile(event.dataTransfer.files[0]);
    });

    for(const name in layers){
        const input = document.getElementById('dumpLayer_'+name);
        input.checked = layers[name];
        input.addEventListener('change', () => {
            layers[name] = input.checked;
            MapData.view.dirty = true;
        });
    }

    const key = document.getElementById('dumpKey');
    for(const {label, color} of Object.values(categories)){
        key.insertAdjacentHTML('beforeend', `<div><span class="dumpSwatch" style="background:${color}"></span> ${label}</div>`);
    }

    started = true;
    setMode(mode);
}

/** Called when the map loads a track layout. */
export function setTrackData(file){
    trackFile = file;
    if(started && mode == 'simulation') show();
}

function setMode(value){
    mode = value;
    localStorage.setItem(modeKey, mode);
    document.getElementById('dumpControls').style.display = mode == 'simulation' ? 'none' : '';
    document.getElementById('simulationControls').style.display = mode == 'dump' ? 'none' : '';
    document.getElementById('compareKey').style.display = mode == 'compare' ? '' : 'none';
    show();
}

/** Shows what the mode asks for. */
async function show(){
    const current = ++request;
    if(mode == 'dump'){
        try{
            const stored = localStorage.getItem(storageKey);
            setDump(stored ? parse(stored) : null);
        }catch(error){
            console.log('Could not restore the signal dump', error);
            setDump(null);
        }
        return;
    }

    if(!trackFile) return;
    setDump(null);
    setStatus('Mapping stations...');
    try{
        const load = async file => (await fetch(file, {cache: 'no-cache'})).json();
        const [trackData, pois] = await Promise.all([load(trackFile), load('poi_dv.json')]);
        // Let the status be painted before the page is busy.
        await new Promise(resolve => setTimeout(resolve, 30));
        if(current != request) return;
        const result = simulate(trackData, passengerJobs, pois);
        if(mode == 'compare') showComparison(result);
        else setDump(prepare(result));
    }catch(error){
        console.error(error);
        setStatus(`The simulation failed: ${error.message}`);
    }
}

/** The simulation's map and conflicts, with its signals and those of the loaded dump. */
function showComparison(result){
    const stored = localStorage.getItem(storageKey);
    if(!stored){
        setDump(prepare(result));
        setStatus('Choose a SignalDump.json to compare with.');
        return;
    }

    const {signals, paired, simulationOnly, dumpOnly} = compare(result.signals, parse(stored).signals);
    setDump(prepare({...result, signals}));
    setStatus(`${paired} in both, ${simulationOnly} only simulated, ${dumpOnly} only uploaded.`);
}

function setStatus(text){
    document.getElementById('dumpStatus').textContent = text;
}

async function openFile(file){
    if(mode == 'simulation'){
        document.querySelector('input[name="dumpMode"][value="dump"]').checked = true;
        setMode('dump');
    }
    try{
        const text = await file.text();
        const parsed = parse(text);
        if(mode == 'dump') setDump(parsed);
        try{
            localStorage.setItem(storageKey, text);
        }catch(error){
            localStorage.removeItem(storageKey);
            console.log('The signal dump is too large to keep for the next visit', error);
            if(mode == 'compare') throw new Error('it is too large to keep for comparing');
        }
        if(mode == 'compare') show();
    }catch(error){
        setStatus(`Could not read ${file.name}: ${error.message}`);
    }
}

/** Reads the text of a dump and works out what drawing needs. Dumps of older mod builds have no tracks. */
function parse(text){
    const data = JSON.parse(text);
    if(!Array.isArray(data.signals)) throw new Error('not a signal dump');
    return prepare(data);
}

function prepare(data){
    const tracks = (data.tracks ?? []).filter(track => track.points?.length > 1);
    const stations = {};
    const posts = {};
    for(const track of tracks){
        const xs = track.points.map(point => point[0]);
        const zs = track.points.map(point => point[1]);
        track.bounds = {minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs)};

        if(track.station) accumulate(stations, track.station, track);
        if(track.post >= 0) accumulate(posts, `P${track.post+1}`, track);
    }

    // The mod writes distants and intermediate signals apart, without the way they face.
    const signals = [...data.signals, ...data.blockSignals ?? []];

    return {signals, skipped: data.skipped ?? [], problems: data.problems ?? [], tracks, labels: [...centers(stations), ...centers(posts)]};
}

function accumulate(groups, name, track){
    const group = groups[name] ??= {x: 0, z: 0, count: 0};
    for(const [x, z] of track.points){
        group.x += x;
        group.z += z;
        group.count++;
    }
}

function centers(groups){
    return Object.entries(groups).map(([name, group]) => ({name, x: group.x/group.count, z: group.z/group.count}));
}

function setDump(value){
    dump = value;
    let status = 'No dump loaded. Choose a file or drop it on the map.';
    if(dump){
        status = `${dump.signals.length} signals, ${dump.skipped.length} places without one, ${dump.tracks.length} tracks.`;
        if(!dump.tracks.length) status += ' This dump has no station and post map: make a new one with a newer build of the mod.';
    }
    setStatus(status);
    MapData.view.dirty = true;
}

/** Station and post map, drawn over the tracks. */
export function drawTracks(ctx, trackWidth){
    if(!dump || (!layers.map && !layers.mainline)) return;

    const view = MapData.view;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for(const track of dump.tracks){
        // Without the station and post map, only the mainline is marked, the open line too.
        if(!layers.map && !track.mainline) continue;
        ctx.beginPath();
        for(const [x, z] of track.points) ctx.lineTo(view.convertX(x), view.convertY(z));
        ctx.globalAlpha = 0.75;
        ctx.lineWidth = Math.max(trackWidth*1.6, 4*view.pixelRatio);
        ctx.strokeStyle = layers.map ? categories[track.category]?.color ?? '#fff' : mainlineColor;
        ctx.stroke();

        // The mainline through a station or to a platform.
        if(layers.map && layers.mainline && track.mainline && track.category != 'Mainline' && track.category != 'Post'){
            ctx.globalAlpha = 1;
            ctx.lineWidth = Math.max(trackWidth*0.4, view.pixelRatio);
            ctx.strokeStyle = '#fff';
            ctx.stroke();
        }
    }
    ctx.restore();
}

/** Labels, places without a signal and the signals, drawn over the map's markers. */
export function drawMarkers(ctx){
    if(!dump) return;

    const view = MapData.view;
    const onScreen = (x, y) => x > -50 && y > -50 && x < ctx.canvas.width+50 && y < ctx.canvas.height+50;
    ctx.save();

    if(layers.map){
        ctx.font = `bold ${14*view.pixelRatio}px "Noto Sans"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3*view.pixelRatio;
        ctx.strokeStyle = '#000';
        ctx.fillStyle = '#fff';
        for(const label of dump.labels){
            const x = view.convertX(label.x);
            const y = view.convertY(label.z);
            ctx.strokeText(label.name, x, y);
            ctx.fillText(label.name, x, y);
        }
    }

    if(layers.skipped && view.scale >= skippedZoom){
        ctx.strokeStyle = '#ff6060';
        ctx.lineWidth = 2*view.pixelRatio;
        const size = 4*view.pixelRatio;
        for(const skipped of dump.skipped){
            const x = view.convertX(skipped.x);
            const y = view.convertY(skipped.z);
            if(!onScreen(x, y)) continue;
            ctx.beginPath();
            ctx.moveTo(x-size, y-size);
            ctx.lineTo(x+size, y+size);
            ctx.moveTo(x+size, y-size);
            ctx.lineTo(x-size, y+size);
            ctx.stroke();
        }
    }

    {
        for(const signal of shownSignals()){
            const x = view.convertX(signal.x);
            const y = view.convertY(signal.z);
            if(onScreen(x, y)) drawSignal(ctx, signal, x, y);
        }
    }

    if(layers.problems){
        ctx.strokeStyle = '#ff2020';
        ctx.lineWidth = 3*view.pixelRatio;
        for(const problem of dump.problems){
            const x = view.convertX(problem.x);
            const y = view.convertY(problem.z);
            if(!onScreen(x, y)) continue;
            ctx.beginPath();
            ctx.arc(x, y, problemRadius*view.pixelRatio, 0, Math.PI*2);
            ctx.stroke();
        }
    }

    ctx.restore();
}

function shownSignals(){
    return dump.signals.filter(signal => layers[signal.kind == 'distant' ? 'distants' : 'signals']
        && (signal.source === undefined || layers[signal.source == 'dump' ? 'uploaded' : 'simulated']));
}

/**
 * A diagram symbol: the foot at the signal's place, the heads pointing the way its trains run. Masts stand on a
 * stem, dwarfs do not.
 */
function drawSignal(ctx, signal, x, y){
    const view = MapData.view;
    const color = sourceColors[signal.source] ?? {dwarf: '#40e0ff', distant: '#ff70c0', intermediate: '#a0ff60'}[signal.kind] ?? '#ffb020';

    ctx.save();
    ctx.translate(x, y);
    // In a comparison both show through where they stand on the same spot.
    if(signal.source !== undefined) ctx.globalAlpha = 0.4;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#000';

    // Without a heading there is no way to turn the symbol.
    if(view.scale < iconZoom || signal.heading === undefined){
        ctx.lineWidth = view.pixelRatio;
        ctx.beginPath();
        ctx.arc(0, 0, 3*view.pixelRatio, 0, Math.PI*2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        return;
    }

    // Up on the canvas is north, so after this the signal's trains run towards positive y.
    ctx.rotate((signal.heading+180)*Math.PI/180);
    const unit = Math.min(Math.max(view.scale*2, 4), 7)*view.pixelRatio;
    ctx.scale(unit, unit);

    const stem = signal.kind == 'dwarf' ? 0.4 : 1.6;
    const heads = Math.max(signal.heads ?? 1, 1);
    for(const [width, style] of [[0.9, '#000'], [0.4, color]]){
        ctx.lineWidth = width;
        ctx.strokeStyle = style;
        ctx.beginPath();
        ctx.moveTo(-0.8, 0);
        ctx.lineTo(0.8, 0);
        ctx.moveTo(0, 0);
        ctx.lineTo(0, stem);
        ctx.stroke();
    }

    ctx.strokeStyle = '#000';
    ctx.lineWidth = 0.25;
    for(let i=0; i<heads; i++){
        ctx.beginPath();
        ctx.arc(0, stem + 0.7 + i*1.4, 0.7, 0, Math.PI*2);
        ctx.fill();
        ctx.stroke();
    }
    ctx.restore();
}

/** HTML about what is under the cursor, given in screen pixels, or '' if the dump has nothing there. */
export function tooltip(cursorX, cursorY){
    if(!dump) return '';

    const view = MapData.view;
    const x = view.unconvertX(cursorX);
    const z = view.unconvertY(cursorY);
    const radius = hoverPixels/view.scale;

    const nearest = items => {
        let best = null;
        let bestDistance = radius;
        for(const item of items){
            const distance = Math.hypot(item.x-x, item.z-z);
            if(distance <= bestDistance){
                best = item;
                bestDistance = distance;
            }
        }
        return best;
    };

    const problem = layers.problems ? problemsAt(x, z, Math.max(radius, problemRadius*view.pixelRatio/view.scale)) : [];
    if(problem.length) return `<h2>Rule conflict</h2>${problem.map(p => escape(p.text)).join('\n')}`;

    const signal = nearest(shownSignals());
    if(signal?.kind == 'distant' || signal?.kind == 'intermediate') return blockText(signal) + sourceText(signal);
    if(signal) return [
        `<h2>${escape(signal.name)}</h2>${signal.kind == 'dwarf' ? 'Dwarf' : 'Mast'}, ${signal.heads} head${signal.heads == 1 ? '' : 's'}${signal.restricting ? ', restricting' : ''}`,
        `Track: ${escape(signal.track)}`,
        signal.standsBy === undefined ? null : `Stands by: ${escape(signal.standsBy)}`,
        signal.junction === undefined ? null : `Junction: ${escape(signal.junction)}, port ${signal.port}`,
        `Rule: ${escape(signal.rule)}`,
        signal.kindReason === undefined ? null : `Kind because: ${escape(signal.kindReason)}${signal.lastResort ? ' (last resort)' : ''}`,
        signal.trackBefore === undefined ? null : `Track before it: ${signal.trackBefore} m`,
        signal.note === undefined ? null : `Note: ${escape(signal.note)}`,
        signal.gameName === undefined ? null : `DV Signals name: ${escape(signal.gameName ?? '?')}`,
    ].filter(line => line).join('\n') + movedText(signal) + sourceText(signal);

    const skipped = layers.skipped && view.scale >= skippedZoom ? nearest(dump.skipped) : null;
    if(skipped) return `<h2>No signal</h2>${escape(skipped.reason)}\nTrack: ${escape(skipped.track)}${skipped.junction === undefined ? '' : `\nJunction: ${escape(skipped.junction)}, port ${skipped.port}`}`;

    const track = layers.map ? nearestTrack(x, z, radius) : null;
    if(!track) return '';

    return [
        `<h2>${escape(categories[track.category]?.label ?? track.category)}</h2>"${escape(track.name)}"`,
        track.station ? `Station: ${escape(track.station)}${track.yard ? `, ${escape(track.yard)} yard` : ''}` : null,
        track.post >= 0 ? `Post: P${track.post+1}` : null,
        `Mainline: ${track.mainline ? 'yes' : 'no'}`,
    ].filter(line => line).join('\n');
}

/** About a distant or an intermediate signal. */
function blockText(signal){
    const distant = signal.kind == 'distant';
    // A dump has only the kind and the name, whose last part is the number plate.
    const number = signal.number ?? (distant ? undefined : String(signal.name).split(' ').pop());
    return [
        `<h2>${escape(signal.name)}</h2>${distant ? 'Distant' : 'Intermediate signal (ABS)'}`,
        number === undefined ? null : `Number plate: ${escape(number)}`,
        signal.track === undefined ? null : `Track: ${escape(signal.track)}`,
        signal.rule === undefined ? null : `Rule: ${escape(signal.rule)}`,
    ].filter(line => line).join('\n') + movedText(signal);
}

function sourceText(signal){
    if(signal.source === undefined) return '';
    return signal.source == 'dump' ? '\nUploaded' : '\nSimulated';
}

function problemsAt(x, z, radius){
    return dump.problems.filter(problem => Math.hypot(problem.x-x, problem.z-z) <= radius);
}

function movedText(signal){
    return signal.moved ? `\nMoved ${signal.moved} m by DV Signals, as it is near a rail crossing` : '';
}

function nearestTrack(x, z, radius){
    let best = null;
    let bestDistance = radius;
    for(const track of dump.tracks){
        const bounds = track.bounds;
        if(x < bounds.minX-radius || x > bounds.maxX+radius || z < bounds.minZ-radius || z > bounds.maxZ+radius) continue;

        for(let i=1; i<track.points.length; i++){
            const [ax, az] = track.points[i-1];
            const [bx, bz] = track.points[i];
            const dx = bx-ax;
            const dz = bz-az;
            const along = Math.min(Math.max(((x-ax)*dx + (z-az)*dz)/(dx*dx + dz*dz || 1), 0), 1);
            const distance = Math.hypot(ax + dx*along - x, az + dz*along - z);
            if(distance <= bestDistance){
                best = track;
                bestDistance = distance;
            }
        }
    }
    return best;
}

function escape(value){
    return String(value ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]));
}
