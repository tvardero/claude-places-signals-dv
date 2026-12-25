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

/** Applies the visibility range from the settings, the map is loaded again when it changed */
function setVisibilityRangeSetting(meters){
    const changed = MapData.setVisibilityRange(meters);
    if(changed === null) return false;
    if(changed) reloadSignalGroups();
    return true;
}

/** Applies the visibility angle from the settings, the map is loaded again when it changed */
function setVisibilityAngleSetting(degrees){
    const changed = MapData.setVisibilityAngle(degrees);
    if(changed === null) return false;
    if(changed) reloadSignalGroups();
    return true;
}

/** Applies the repeater signal distance from the settings, the map is loaded again when it changed */
function setRepeaterDistanceSetting(meters){
    const changed = MapData.setRepeaterDistance(meters);
    if(changed === null) return false;
    if(changed) reloadSignalGroups();
    return true;
}

/** Applies the repeater signal count from the settings, the map is loaded again when it changed */
function setRepeaterCountSetting(count){
    const changed = MapData.setRepeaterCount(count);
    if(changed === null) return false;
    if(changed) reloadSignalGroups();
    return true;
}

/** Applies the storage track signal choice from the settings, the map is loaded again when it changed */
function setExitSignalsOnStorageSetting(flag){
    const changed = MapData.setExitSignalsOnStorage(flag);
    if(changed === null) return false;
    if(changed) reloadSignalGroups();
    return true;
}

/** Applies the shunting block length from the settings, the map is loaded again when it changed */
function setShuntingBlockLengthSetting(meters){
    const changed = MapData.setShuntingBlockLength(meters);
    if(changed === null) return false;
    if(changed) reloadSignalGroups();
    return true;
}

/** Applies the speed indication rule from the settings, the map is loaded again when it changed */
function setSpeedIndicationSetting(rule){
    if(MapData.setSpeedIndication(rule)) reloadSignalGroups();
}

/** Applies the train width from the settings, the map is loaded again when it changed */
function setTrainWidthSetting(meters){
    const changed = MapData.setTrainWidth(meters);
    if(changed === null) return false;
    if(changed) reloadSignalGroups();
    return true;
}

/**
 * The setting entries, in the order of the panel. Their types are told by the start of their id (toggle, dropdown, slider, integer, decimal, field, button, radio, header).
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
                    label: 'ABS and Distant Signals',
                    id: 'toggle_absSignals',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.absSignals = state;
                        MapData.view.dirty = true;
                    },
                },
                {
                    label: 'Repeater Signals',
                    id: 'toggle_repeaterSignals',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.repeaterSignals = state;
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
                    label: 'Track End',
                    id: 'toggle_trackEndSigns',
                    saveState: true,
                    state: true,
                    func: state =>{
                        MapData.layers.trackEndSigns = state;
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
            label: '<hr><div class="quiet">Signals</div>',
            id: 'header_signals',
        },
        {
            label: 'Signal pack',
            id: 'dropdown_signalPack',
            saveState: true,
            options: [
                'Serbian',
                'Polish',
                'Russian',
                'German',
            ],
            state: 'Polish',
            func: () => {}, // No logic yet. The panel only saves a dropdown that has a func
        },
        {
            label: '<hr><div class="quiet">Signal placement rules</div>',
            id: 'header_signalPlacementRules',
        },
        {
            label: 'Place exit signals on storage tracks',
            tooltip: 'Decides which signal the storage and passenger car storage tracks of the yards get: checked, an exit signal, unchecked, a big shunting signal',
            id: 'toggle_exitSignalsOnStorage',
            saveState: true,
            state: false,
            func: state => setExitSignalsOnStorageSetting(state),
        },
        {
            label: 'Show speed indication',
            tooltip: 'When an entry or exit signal shows a speed indication (speed bars): what on the routes to the next signal counts as a reduced speed',
            id: 'dropdown_speedIndication',
            saveState: true,
            options: [
                ['diverging', 'If the track is diverging by map data'],
                ['slowerThanInbound', 'If the route has a lower speed than the inbound track'],
                ['slowestBranch', 'If the branch has the lowest speed of the switch'],
            ],
            state: 'diverging',
            func: state => setSpeedIndicationSetting(state),
        },
        {
            label: 'Train width (m)',
            tooltip: 'Meters wide a train is. A signal circuit takes an area of this width around its track, and where it ends it must be half of it from every other track. From 1 to 10, one decimal',
            id: 'decimal_trainWidth',
            saveState: true,
            min: 1,
            max: 10,
            state: 3.5,
            func: state => setTrainWidthSetting(state),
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
            label: 'Shunting block length (locomotive length) (m)',
            tooltip: 'Meters of track a shunting block has: the length of a locomotive. The default is the longest locomotive of the game (the S282 with its tender, about 22 m) rounded up to a multiple of 5 (25 m). Whole meters',
            id: 'integer_shuntingBlockLength',
            saveState: true,
            state: 25,
            func: state => setShuntingBlockLengthSetting(state),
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
            label: 'Visibility range (m)',
            tooltip: 'Meters from which a driver sees a signal. Whole meters',
            id: 'integer_visibilityRange',
            saveState: true,
            state: 300,
            func: state => setVisibilityRangeSetting(state),
        },
        {
            label: 'Visibility angle (deg)',
            tooltip: 'Degrees of the cone around the way the train goes in which a driver sees a signal. Whole degrees, 1 to 180',
            id: 'integer_visibilityAngle',
            saveState: true,
            state: 15,
            func: state => setVisibilityAngleSetting(state),
        },
        {
            label: 'Repeater signal distance (m)',
            tooltip: 'Meters from a signal to its repeater signal. Whole meters',
            id: 'integer_repeaterDistance',
            saveState: true,
            state: 100,
            func: state => setRepeaterDistanceSetting(state),
        },
        {
            label: 'Repeater signal count',
            tooltip: 'How many repeater signals a signal has. Whole number from 0 to 3',
            id: 'integer_repeaterCount',
            saveState: true,
            state: 3,
            func: state => setRepeaterCountSetting(state),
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
        {
            label: 'Circuit areas',
            tooltip: 'Debug: draws the area (as wide as a train, 3.5 m by default, curved with the track) that every circuit piece takes, to see where circuits end and touch',
            id: 'toggle_circuitAreas',
            state: false,
            func: state =>{
                MapData.layers.circuitAreas = state;
                MapData.view.dirty = true;
            },
        },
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
