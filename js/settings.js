'use strict';

/** The entries of the settings panel and the legend (see legend.js for how they are built and drawn). */

import * as MapData from './mapdata.js';
import * as Index from '../index.js';

/** Loads the map again after a signal group is turned on or off, several changes at once (settings applied together) make one load */
let reloadTimer = null;
function reloadSignalGroups(){
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(async () => {
        if(!MapData.railTracks.length) return; // not loaded yet, the first load uses the switches as they are
        const layout = document.getElementById('dropdown_track_layout');
        const files = {'Double Tracked Valley': 'trackdata_dv_dt.json', 'Double Tracked Valley (Hard)': 'trackdata_dv_dt_hard.json'};
        await Index.LoadMap('shop_items.json', files[layout?.value] ?? 'trackdata_dv.json', 'poi_dv.json');
        Index.redrawMap();
        MapData.setTrackColorMode(document.getElementById('dropdown_trackColor').value);
    }, 50);
}

/** Applies a block length from the settings and loads the map again when it changed, false (not accepted) for a value that is no whole number */
function setBlockLengthSetting(which, meters){
    const changed = MapData.setBlockLength(which, meters);
    if(changed === null) return false;
    if(changed) reloadSignalGroups();
    return true;
}

/** Applies the shunting limit length from the settings, the map is loaded again when it changed */
function setShuntingLimitSetting(meters){
    const changed = MapData.setShuntingLimitLength(meters);
    if(changed === null) return false;
    if(changed) reloadSignalGroups();
    return true;
}

/**
 * The setting entries, in the order of the panel. Their types are told by the start of their id (toggle, dropdown, slider, integer, field, button, radio, header).
 * @param {object} hooks Things that live in legend.js
 * @param {Function} hooks.resetSettingEntry Puts one entry back to its default
 * @param {Function} hooks.updateAllTabs Moves the tabs to where they belong
 * @returns {Array} The entries
 */
export function createSettingEntries({resetSettingEntry, updateAllTabs}){
    const settingEntries = [
        {
            label: 'Reset All',
            id: 'button_resetSettings',
            func: () =>{
                for(let entry of settingEntries){
                    resetSettingEntry(entry);
                }
            }
        },
        {
            label: 'Color Mode',
            id: 'dropdown_trackColor',
            saveState: true,
            options: [
                'None',
                'Grade',
                'Altitude',
                'Speed',
                'Track Type',
                'Track Random',
                'Curve Random',
                'Stations and posts',
                'Signal circuits random',
            ],
            state: 'Grade',
            func: state =>{
                MapData.setTrackColorMode(state);
                updateAllTabs();
            }
        },
        {
            label: 'Signage',
            id: 'toggle_signage',
            saveState: true,
            state: true,
            func: state =>{
                MapData.layers.signage = state;
                MapData.view.dirty = true;
            },
            children: [
                {
                    label: 'Speed Signage',
                    id: 'toggle_speedSigns',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.speedSigns = state;
                        MapData.view.dirty = true;
                    },
                },
                {
                    label: 'Grade Arrows',
                    id: 'toggle_gradeSigns',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.gradeArrows = state;
                        MapData.view.dirty = true;
                    },
                },
                {
                    label: 'Yard Signage',
                    id: 'toggle_yardSigns',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.yardSigns = state;
                        MapData.view.dirty = true;
                    },
                },
                {
                    label: 'Main Signals',
                    id: 'toggle_mainSignals',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.mainSignals = state;
                        MapData.view.dirty = true;
                    },
                },
                {
                    label: 'ABS Signals',
                    id: 'toggle_absSignals',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.absSignals = state;
                        MapData.view.dirty = true;
                    },
                },
                {
                    label: 'Distant and Repeater Signals',
                    id: 'toggle_distantSignals',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.distantSignals = state;
                        MapData.view.dirty = true;
                    },
                },
                {
                    label: 'Shunting Signals',
                    id: 'toggle_shuntingSignals',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.shuntingSignals = state;
                        MapData.view.dirty = true;
                    },
                },
                {
                    label: 'Junctions',
                    id: 'toggle_junctions',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.junctions = state;
                        MapData.view.dirty = true;
                    },
                }
            ],
        },
        {
            label: 'Points of Interest',
            id: 'toggle_poi',
            saveState: true,
            state: true,
            func: state => {
                MapData.layers.poi = state;
                MapData.view.dirty = true;
            },
            children: [
                {
                    label: 'Stations',
                    id: 'toggle_stations',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.stations = state;
                        MapData.view.dirty = true;
                    }
                },
                {
                    label: 'Services',
                    id: 'toggle_services',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.services = state;
                        MapData.view.dirty = true;
                    },
                },
                {
                    label: 'Landmarks',
                    id: 'toggle_landmarks',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.landmarks = state;
                        MapData.view.dirty = true;
                    },
                },
                {
                    label: 'Demonstrator Spawns',
                    id: 'dropdown_demonstrators',
                    saveState: true,
                    options: [
                        'None',
                        'Hint',
                        'Exact',
                    ],
                    state: 'None',
                    func: state =>{
                        MapData.layers.demonstratorExact = state == 'Exact';
                        MapData.layers.demonstratorHint = state == 'Hint';
                        MapData.view.dirty = true;
                    },
                }
            ]
        },
        {
            label: 'Grade Arrow Direction',
            id: 'dropdown_gradeArrowDirection',
            saveState: true,
            options: [
                'Uphill',
                'Downhill',
            ],
            state: 'Uphill',
            func: state =>{
                MapData.layers.gradeDirection = state == 'Downhill' ? 'Down' : '';
                MapData.view.dirty = true;
            }
        },
        {
            label: 'Terrain',
            id: 'dropdown_terrain',
            saveState: true,
            options: [
                'None',
                'Simple',
                'DVRT',
            ],
            state: 'None',
            func: state =>{
                console.log(state);
                let mapTerrain = document.getElementById('mapTerrain');
                if(state == 'None'){
                    MapData.layers.terrain = false;
                    MapData.view.dirty = true;
                }else{
                    mapTerrain.onload = () => {
                        MapData.layers.terrain = true;
                        MapData.view.dirty = true;
                    }
                    if(state == 'Simple'){
                        document.getElementById('mapTerrain').src = 'terrains/simple.jpg';
                    }else if(state == 'DVRT'){
                        document.getElementById('mapTerrain').src = 'terrains/dvrt.jpg';
                    }
                }
            }
        },
        {
            label: '<hr><div class="quiet">Signal placement rules</div>',
            id: 'header_signalPlacementRules',
        },
        {
            label: 'Shunting limit length (train length) (m)',
            tooltip: 'Meters from the end of a station where its shunting limit (W5 sign) is. Whole meters',
            id: 'integer_shuntingLimitLength',
            saveState: true,
            state: 300,
            func: state => setShuntingLimitSetting(state),
        },
        {
            label: 'Minimal block length (braking distance) (m)',
            tooltip: 'Meters of track the shortest signal block needs: shorter roads are posts, shorter blocks are not signaled. Whole meters',
            id: 'integer_minBlockLength',
            saveState: true,
            state: 600,
            func: state => setBlockLengthSetting('min', state),
        },
        {
            label: 'Maximal block length (m)',
            tooltip: 'Meters of track the longest signal block has: longer plain tracks are split. Whole meters, not shorter than the minimal block length',
            id: 'integer_maxBlockLength',
            saveState: true,
            state: 1500,
            func: state => setBlockLengthSetting('max', state),
        },
        {
            label: 'Recompile signals',
            tooltip: 'The signal logic is worked out once and kept in the local storage. This works it out again, which also happens by itself when nothing is stored',
            id: 'button_recompileSignals',
            func: () =>{
                MapData.clearCompiledSignals();
                reloadSignalGroups();
            },
        },
        {
            label: '<hr><div class="quiet">Debug</div>',
            id: 'header_debug',
        },
        ...[
            ['stations', 'Evaluate only stations and posts', 'Debug: only the station map is worked out (track categories, shunting limits), no circuits and no signals'],
            ['circuits', 'Evaluate stations, posts and circuits', 'Debug: the station map and the signal circuits are worked out, no signals are placed'],
            ['signals', 'Evaluate stations, posts, circuits and signals', 'Debug: the whole signal logic is worked out'],
        ].map(([depth, label, tooltip]) => ({
            label,
            tooltip,
            id: `radio_evaluationDepth_${depth}`,
            radioGroup: 'evaluationDepth',
            value: depth,
            state: depth == 'signals',
            func: state =>{
                if(state && MapData.setEvaluationDepth(depth)) reloadSignalGroups(); // not at start-up, nothing changed then
            },
        })),
        ...[
            ['Plain', 'plain tracks', 'circuits of plain track'],
            ['Crossings', 'crossings', 'crossing circuits, with what they grew over plain track'],
            ['Branches', 'branches', 'switch circuits, with what they grew over plain track'],
            ['Others', 'others', 'circuit pieces of no other kind'],
        ].map(([layer, label, what]) => ({
            label: `Circuit areas: ${label}`,
            tooltip: `Debug: draws the area (4 m wide, curved with the track) that the ${what} take, to see where circuits end and touch`,
            id: `toggle_circuitAreas${layer}`,
            state: false,
            func: state =>{
                MapData.layers[`circuitArea${layer}`] = state;
                MapData.view.dirty = true;
            },
        })),
        {
            label: 'Track Layout',
            id: 'dropdown_track_layout',
            saveState: true,
            options: [
                'Vanilla',
                'Double Tracked Valley',
                'Double Tracked Valley (Hard)',
            ],
            state: 'Vanilla',
            func: async state => {
                switch(state){
                    case 'Double Tracked Valley':
                        await Index.LoadMap('shop_items.json', 'trackdata_dv_dt.json', 'poi_dv.json');
                        Index.redrawMap();
                        break;
                    case 'Double Tracked Valley (Hard)':
                        await Index.LoadMap('shop_items.json', 'trackdata_dv_dt_hard.json', 'poi_dv.json');
                        Index.redrawMap();
                        break;
                    default:
                        await Index.LoadMap('shop_items.json', 'trackdata_dv.json', 'poi_dv.json');
                        Index.redrawMap();
                        break;
                }
                MapData.setTrackColorMode(document.getElementById('dropdown_trackColor').value);
            }
        },
        {
            label: '<hr><div class="quiet">Community Map Location Mod</div>',
            id: 'header_cmlm',
        },
        {
            label: 'Location Host',
            id: 'field_locationHost',
            state: 'localhost:9090',
            placeholder: 'localhost:9090',
            saveState: true,
            button: 'Connect',
            func: state =>{
                if(state == '') state = 'localhost:9090';
                document.getElementById('field_locationHost').value = state;
                let button = document.getElementById('field_locationHost').nextSibling;
                if(button.value.startsWith('Connect')){
                    MapData.connectPlayerLocation(state, button);
                }else if(button.value.startsWith('Disconnect')){
                    button.value = 'Disconnect';
                    MapData.disconnectPlayerLocation();
                }else if(!button.value.startsWith('Fetch')){
                    button.value = 'Connect';
                    MapData.disconnectPlayerLocation();
                }else{
                    MapData.disconnectPlayerLocation();
                }
            }
        },
        {
            label: 'Location Update Rate (seconds)',
            id: 'dropdown_locationFrequency',
            tooltip: 'Lower update intervals may cause poor performance',
            saveState: true,
            state: '0.2',
            options: [
                '0.05',
                '0.1',
                '0.2',
                '0.25',
                '0.5',
                '1',
                '2',
                '5',
                '10',
                '30',
            ],
            func: state =>{
                MapData.setLocationUpdateRate(Number(state) * 1000);
            }
        },
        {
            label: 'Dynamic Objects',
            id: 'toggle_dynamic',
            saveState: true,
            state: true,
            func: state => {
                MapData.layers.dynamic = state;
                MapData.view.dynDirty = true;
            },
            children: [
                {
                    label: 'Player',
                    id: 'toggle_player',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.player = state;
                        MapData.view.dynDirty = true;
                    },
                    children: [
                        {
                            label: 'Follow Player',
                            tooltip: 'Keep View centered on player',
                            id: 'toggle_gps',
                            saveState: true,
                            state: true,
                            func: state =>{
                                MapData.layers.gps = state;
                                MapData.view.dynDirty = true;
                            }
                        }
                    ]
                },
                {
                    label: 'Train Cars',
                    id: 'toggle_cars',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.cars = state;
                        MapData.view.dynDirty = true;
                    },
                    children:[
                        {
                            label: 'Non-Player Trains',
                            tooltip: 'Other trains with active locomotives',
                            id: 'toggle_otherCars',
                            saveState: true,
                            state: true,
                            func: state =>{
                                MapData.layers.otherCars = state;
                                MapData.view.dynDirty = true;
                            },
                        }
                    ]
                },
            ]
        },
    ];
    return settingEntries;
}
