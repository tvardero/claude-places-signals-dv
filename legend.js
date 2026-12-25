'use strict';

import * as Utils from './js/utillib.js';
import * as Config from './config.js';
import { Color } from './js/colorlib.js';
import { createSettingEntries } from './js/settings.js';

const settingsVersion = 1;

/** The settings panel entries, from js/settings.js */
const settingEntries = createSettingEntries({resetSettingEntry, updateAllTabs: () => updateAllTabs()});

const legendKey = document.getElementById('legendKey');

export function initialize(){
    const settingsPanel = document.getElementById('settingsPanel');
    const oldSettingVersion = loadSetting('version');
    for(let thisSetting of settingEntries){
        if(oldSettingVersion != settingsVersion){
            resetSetting(thisSetting.id);
            addSettingEntry(thisSetting, settingsPanel);
            resetSettingEntry(thisSetting);
        }else{
            addSettingEntry(thisSetting, settingsPanel);
        }
    }
    saveSetting('version', settingsVersion);
    const legend = document.getElementById('legend');
    const legendContents = document.getElementById('legendContents');
    const legendButton = document.getElementById('legendButton');
    populateKey();
    setLastUpdateData();
    initTabs();
    document.getElementById('sidepanel').style.visibility = '';
};

function addSettingEntry(thisSetting, parent, indent=0){
    thisSetting.divContainer = document.createElement('div');
    thisSetting.labelElement = document.createElement('label');
    thisSetting.divContainer.appendChild(thisSetting.labelElement);

    thisSetting.settingType = thisSetting.id.split('_')[0];
    thisSetting.default = thisSetting.state;
    const defaultState = thisSetting.state;
    if(thisSetting.saveState) thisSetting.state = loadSetting(thisSetting.id, thisSetting.state);
    // A stored option that has been removed since falls back to the default
    if(thisSetting.settingType == 'dropdown' && !thisSetting.options.some(option => (Array.isArray(option) ? option[0] : option) == thisSetting.state)) thisSetting.state = defaultState;
    switch(thisSetting.settingType){
        case 'toggle':
            thisSetting.inputElement = document.createElement('input');
            thisSetting.inputElement.type = 'checkbox';
            thisSetting.inputElement.checked = thisSetting.state;

            if(thisSetting.func){
                thisSetting.inputElement.addEventListener('input', e =>{
                    thisSetting.func(e.target.checked);
                    if(thisSetting.saveState) saveSetting(thisSetting.id, e.target.checked);
                    if(thisSetting.children){
                        for(const child of thisSetting.children){
                            document.getElementById(child.id).parentElement.style.display = e.target.checked ? '' : 'none';
                        }
                    }
                });
                thisSetting.func(thisSetting.state);
            }
            break;
        case 'dropdown':
            thisSetting.inputElement = document.createElement('select');
            for(let inputEntry of thisSetting.options){
                let optionElement = document.createElement('option');
                if(typeof(inputEntry) == 'object'){
                    optionElement.value = inputEntry[0];
                    optionElement.innerHTML = inputEntry[1];
                }else{
                    optionElement.value = inputEntry;
                    optionElement.innerHTML = inputEntry;
                }
                if(inputEntry == thisSetting.state) optionElement.selected = true;
                thisSetting.inputElement.appendChild(optionElement);
            }
            if(thisSetting.state) thisSetting.inputElement.value = thisSetting.state;
            if(thisSetting.func){
                thisSetting.inputElement.addEventListener('change', e =>{
                    thisSetting.func(e.target.value);
                    if(thisSetting.saveState) saveSetting(thisSetting.id, e.target.value);
                });
                thisSetting.func(thisSetting.state);
            }
            break;
        case 'radio':
            // One radio box per entry, the entries with the same radioGroup are the choices of one setting
            thisSetting.inputElement = document.createElement('input');
            thisSetting.inputElement.type = 'radio';
            thisSetting.inputElement.name = thisSetting.radioGroup;
            thisSetting.inputElement.checked = thisSetting.state;
            if(thisSetting.func){
                thisSetting.inputElement.addEventListener('change', e =>{
                    // The browser unchecks the others without an event of their own: this one tells what is chosen now
                    if(e.target.checked) for(const other of settingEntries){
                        if(other.radioGroup == thisSetting.radioGroup) other.state = other == thisSetting;
                    }
                    thisSetting.func(e.target.checked);
                    if(thisSetting.saveState) saveSetting(thisSetting.id, e.target.checked);
                });
                thisSetting.func(thisSetting.state);
            }
            break;
        case 'slider':
            thisSetting.inputElement = document.createElement('input');
            thisSetting.inputElement.type = 'range';
            thisSetting.inputElement.min = thisSetting.min ?? 0;
            thisSetting.inputElement.max = thisSetting.max ?? 100;
            thisSetting.inputElement.step = thisSetting.step ?? 1;
            thisSetting.inputElement.value = thisSetting.state ?? 0;
            if(thisSetting.func){
                thisSetting.inputElement.addEventListener('input', e => {
                    thisSetting.func(e.target.value);
                    if(thisSetting.saveState) saveSetting(thisSetting.id, e.target.value);
                });
                thisSetting.func(thisSetting.state);
            }
            break;
        case 'integer':
        case 'decimal': {
            // A decimal entry is a number input too, but it takes fractions (step 0.1 unless the entry says otherwise)
            const whole = thisSetting.settingType == 'integer';
            thisSetting.inputElement = document.createElement('input');
            thisSetting.inputElement.type = 'number';
            thisSetting.inputElement.step = whole ? 1 : (thisSetting.step ?? 0.1);
            thisSetting.inputElement.min = thisSetting.min ?? (whole ? 1 : 0);
            if(thisSetting.max != null) thisSetting.inputElement.max = thisSetting.max;
            thisSetting.inputElement.value = thisSetting.state;
            thisSetting.inputElement.style.width = '6em';
            if(thisSetting.func){
                // Applied when the entry is done, not at every key
                thisSetting.inputElement.addEventListener('change', e => {
                    const value = Number(e.target.value);
                    if(e.target.value === '' || !Number.isFinite(value) || (whole && !Number.isInteger(value)) || value < Number(e.target.min) || (e.target.max !== '' && value > Number(e.target.max))){
                        e.target.value = thisSetting.state; // not a whole number: the old one stays
                        return;
                    }
                    if(thisSetting.func(value) === false){
                        e.target.value = thisSetting.state; // not accepted: the old one stays
                        return;
                    }
                    thisSetting.state = value;
                    if(thisSetting.saveState) saveSetting(thisSetting.id, value);
                });
                thisSetting.func(thisSetting.state);
            }
            break;
        }
        case 'field':
            thisSetting.inputElement = document.createElement('input');
            thisSetting.inputElement.type = 'text';
            thisSetting.inputElement.value = thisSetting.state;
            if(thisSetting.placeholder) thisSetting.inputElement.placeholder = thisSetting.placeholder;
            if(thisSetting.button){
                thisSetting.buttonElement = document.createElement('input');
                thisSetting.buttonElement.type = 'button';
                thisSetting.buttonElement.value = thisSetting.button;
                if(thisSetting.func){
                    thisSetting.buttonElement.addEventListener('click', e => {
                        thisSetting.func(thisSetting.inputElement.value);
                        if(thisSetting.saveState) saveSetting(thisSetting.id, thisSetting.inputElement.value);
                    });
                }
            }
            if(thisSetting.saveState){
                thisSetting.inputElement.addEventListener('input', e => {
                    saveSetting(thisSetting.id, e.target.value);
                });
            }
            break;
        case 'button':
            thisSetting.inputElement = document.createElement('input');
            thisSetting.inputElement.type = 'button';
            thisSetting.inputElement.value = thisSetting.label;
            if(thisSetting.func){
                thisSetting.inputElement.addEventListener('click', e => {
                    thisSetting.func(0);
                });
            }
            break;
        case 'header':
            break;
        default:
            thisSetting.divContainer.remove();
            return;
    }
    parent.appendChild(thisSetting.divContainer);
    if(thisSetting.settingType != 'button'){
        thisSetting.labelElement.innerHTML = thisSetting.label;
        thisSetting.labelElement.htmlFor = thisSetting.id;
        if(thisSetting.tooltip) thisSetting.labelElement.title = thisSetting.tooltip;
    }

    if(thisSetting.settingType == 'field'){
        thisSetting.buttonElement.style.margin = `0 0.5em 0 ${indent}em`;
        thisSetting.buttonElement.style.padding = `0 0.2em`;
        thisSetting.divContainer.prepend(thisSetting.buttonElement);
    }
    if(thisSetting.inputElement){
        thisSetting.inputElement.id = thisSetting.id;
        thisSetting.inputElement.style.margin = `0 0.5em 0 ${indent}em`;
        thisSetting.divContainer.prepend(thisSetting.inputElement);
    }

    if(thisSetting.children){
        for(let child of thisSetting.children){
            addSettingEntry(child, parent, indent+1);
        }
    }
}

function resetSettingEntry(entry){
    resetSetting(entry.id);
    entry.state = entry.default;
    switch(entry.settingType){
        case 'toggle':
            entry.inputElement.checked = entry.state;
            if(entry.children){
                for(const child of entry.children){
                    document.getElementById(child.id).parentElement.style.display = entry.state ? '' : 'none';
                }
            }
            break;
        case 'radio':
            entry.inputElement.checked = entry.state;
            break;
        case 'dropdown':
        case 'slider':
        case 'field':
        case 'integer':
        case 'decimal':
            entry.inputElement.value = entry.state;
            break;
    }
    switch(entry.settingType){
        case 'radio':
            if(entry.state && entry.func) entry.func(true);
            break;
        case 'toggle':
        case 'dropdown':
        case 'slider':
        case 'integer':
        case 'decimal':
            if(entry.func) entry.func(entry.state);
    }
    if(entry.children){
        for(const child of entry.children){
            resetSettingEntry(child);
        }
    }
}

function saveSetting(name, value){
    //console.trace(`saving 'setting_${name}=${encodeURIComponent(value)};'`);
    if(value == null){
        resetSetting(name);
    }else{
        document.cookie = `setting_${name}=${encodeURIComponent(value)};max-age=5000000`;
    }
}

function loadSetting(name, defaultValue){
    const cookies = document.cookie.split(/\s*;\s*/);
    for(let cookie of cookies){
        if(cookie.startsWith('setting_'+name+'=')){
            let result = cookie.split('=');
            //console.log(`Loading setting_${name}=${decodeURIComponent(result[1])}`);
            if(result[1] == '') return defaultValue;
            return autocast(decodeURIComponent(result[1]));
        }
    }
    //console.log(`Loading default setting_${name}=${defaultValue}`);
    return defaultValue;
}

function resetSetting(name){
    document.cookie = `setting_${name}=;expires=${new Date(0).toUTCString()};`;
}

function autocast(value){
    if(value == 'true' || value == 'True'){
        return true;
    }else if(value == 'false' || value == 'False'){
        return false;
    }else if(!isNaN(value)){
        return Number(value);
    }else{
        return value;
    }
}

let pageLoadUpdateDate = null;
async function setLastUpdateData(){
    if(!window.location.host.includes('github')) return;
    let commits = await (await fetch(new Request('https://api.github.com/repos/PyroNicampt/DV-Community-Map/commits'))).json();
    let lastUpdateElement = document.getElementById('lastUpdate');
    if(!commits){
        lastUpdateElement.innerHTML = '<a href="https://github.com/PyroNicampt/DV-Community-Map/commits/main/" title="Could not fetch commit history">Fetch Error</a>';
        return;
    };
    let updateDate = new Date(commits[0].commit.author.date);
    lastUpdateElement.innerHTML = `<a href="https://github.com/PyroNicampt/DV-Community-Map/commits/main/" title="${updateDate.toString()}">${Utils.formattedTimeBetweenDates(new Date(), updateDate)} ${new Date() >= updateDate ? 'ago' : 'from now'}</a>`;
    document.getElementById('changelog').innerHTML = commits[0].commit.message.replaceAll(/\n+/g, '\n').replaceAll('\n','<br>');
    if(pageLoadUpdateDate == null){
        pageLoadUpdateDate = updateDate;
    }else{
        if(updateDate.valueOf() != pageLoadUpdateDate.valueOf()){
            lastUpdateElement.innerHTML += ' Reload page to see changes!';
        }
    }

    setTimeout(() => {setLastUpdateData()}, 600000);
}

let updateAllTabs = () => {};

async function initTabs(){
    const tabContents = document.getElementById('tabContents');
    let tabs = [];
    let totalOffset = 5;
    let maxButtonWidth = 0;
    const updateTabPosition = tabData => {
        //tabData.element.style.zIndex = tabData.visible ? 10 : '';
        tabData.element.style.transform = `translateX(${tabData.visible ? maxButtonWidth : -(tabData.content.clientWidth + 10)}px)`;
    };
    /** The settings panel is as high as the room under its top edge (px, 10 is its margin and the room at the bottom), what does not fit scrolls */
    const bottomRoom = 15;
    const fitSettingsPanel = () => {
        const panel = document.getElementById('settingsPanel');
        if(!panel) return;
        panel.style.maxHeight = '';
        const room = window.innerHeight - panel.getBoundingClientRect().top - bottomRoom;
        panel.style.maxHeight = `${Math.max(room, 100)}px`;
    };
    updateAllTabs = () => {
        fitSettingsPanel();
        for(let tab of tabs){
            updateTabPosition(tab);
        }
    };
    window.addEventListener('resize', fitSettingsPanel);
    for(let tabButton of document.querySelectorAll('#tabContents .tabButton')){
        maxButtonWidth = Math.max(maxButtonWidth, tabButton.clientWidth);
    }
    for(let tabElement of tabContents.children){
        let newTab = {
            element: tabElement,
            button: tabElement.getElementsByClassName('tabButton')[0],
            content: tabElement.getElementsByClassName('tabContent')[0],
            visible: tabElement.dataset.tab,
        };
        newTab.button.style.transform = `translateY(${totalOffset}px)`;
        totalOffset += newTab.button.clientHeight + 6;
        updateTabPosition(newTab);
        tabs.push(newTab);

        newTab.button.addEventListener('click', () => {
            for(let tab of tabs){
                if(tab == newTab)
                    tab.visible = !tab.visible;
                else
                    tab.visible = false;

                if(tab.visible)
                    tab.element.dataset.tab = 'open';
                else
                    delete tab.element.dataset.tab;
                
                updateTabPosition(tab);
            }
        });
    }
    fitSettingsPanel();
    await new Promise(requestAnimationFrame);
    tabContents.classList.add('active');
}

function populateKey(){
    addKeyEntry('gradeArrow', 'Grade Indication')
    addKeyEntry('speed_5', 'Speed Limit');
    addKeyEntry('junction', 'Junction/Switch');
    addKeyEntry('office', 'Station Office');
    addKeyEntry('shop', 'Shop');
    addKeyEntry('service_repair', 'Repair Service');
    addKeyEntry('service_diesel', 'Diesel Refuel');
    addKeyEntry('service_charger', 'Electric Charger');
    addKeyEntry('coal', 'Coal Tower');
    addKeyEntry('water', 'Water Tower');
    addKeyEntry('landmark', 'Landmark');
    addKeyEntry('garage', 'Garage');
    addKeyEntry('demonstrator', 'Demonstrator Spawn');
    addKeyEntry('player', 'Player');
    //Add empty entries to make entries align right in the columns.
    /*for(let i=0; i<1; i++){
        addKeyEntry();
    }*/
}

/**
 * Add an entry to the map key.
 * @param {string} keyImageHTML
 * @param {string} keyLabel
 */
function addKeyEntry(keySprite, keyLabel){
    if(!keyLabel) keyLabel = '&nbsp;';
    let keyDiv = document.createElement('div');
    if(keySprite && Config.spriteBounds[keySprite]){
        let keyImage = document.createElement('span');
        let spriteBounds = Config.spriteBounds[keySprite];
        keyImage.classList.add('inlineSvg');
        keyImage.style.background = `url('mapSprites.svg') -${spriteBounds.x/spriteBounds.width}em -${spriteBounds.y/spriteBounds.height}em`;
        keyImage.style.backgroundSize = '1000%';
        keyDiv.appendChild(keyImage);
        keyLabel = ' '+keyLabel;
    }
    keyDiv.innerHTML += keyLabel;
    legendKey.appendChild(keyDiv);
}