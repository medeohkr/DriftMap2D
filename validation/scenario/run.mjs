import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {build} from '../../web/node_modules/vite/dist/node/index.js';
import {svelte} from '../../web/node_modules/@sveltejs/vite-plugin-svelte/src/index.js';

const root=fileURLToPath(new URL('../../web',import.meta.url)).replaceAll('\\','/');
const entry=`
import {mount,flushSync} from 'svelte';
import UtilityBar from '${root}/src/components/UtilityBar.svelte';
import AdvancedConfig from '${root}/src/components/config/AdvancedConfig.svelte';
import TracerConfig from '${root}/src/components/config/TracerConfig.svelte';
import SimulationTime from '${root}/src/components/config/SimulationTime.svelte';
import ModuleSelection from '${root}/src/components/config/ModuleSelection.svelte';
import {config,releaseConfig,oilOverrides,objectOverrides,genericOverrides,simulation,simulationTimeState,visualization} from '$lib/stores/index.svelte';
import {createDefaultScenario,readScenarioSettings,scenarioDefaults} from '$lib/scenario/settings';
import {getCurrentConfig} from '$lib/scenario/io/exportScenario';
import {applyConfig} from '$lib/scenario/io/importScenario';
import {getReleaseColor} from '$lib/map/releaseColors';
mount(UtilityBar,{target:document.body});mount(AdvancedConfig,{target:document.body});mount(ModuleSelection,{target:document.body});
mount(TracerConfig,{target:document.body});
mount(SimulationTime,{target:document.body});
const checks=[];
function check(value,message){if(!value)throw new Error(message);checks.push(message);}
function key(input, key) {
    input.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles:true, cancelable:true}));
    flushSync();
}
function choose(input, value) {
    input.click(); flushSync();
    const menu = document.getElementById(input.getAttribute('aria-controls'));
    menu.querySelectorAll('[role="option"]').forEach(option => {
        if (option.value === value) option.click();
    });
    flushSync();
}
function checkCaption(input) {
    input.closest('.floating-container').querySelector(':scope > span').click();
    flushSync();
    check(document.activeElement !== input && input.getAttribute('aria-expanded') === 'false',
        input.getAttribute('aria-label') + ' caption does not focus or open the selector');
}
function rowLabel(row) {
    return (row.querySelector('.parameter-label > span') ?? row.querySelector(':scope > span'))?.textContent;
}
function same(a,b){
    const normalize=value=>Array.isArray(value)?value.map(normalize):value && typeof value==='object'
        ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalize(value[key])])):value;
    return JSON.stringify(normalize(a))===JSON.stringify(normalize(b));
}
try {
    flushSync();
    const direction=document.querySelector('[role="combobox"][aria-label="Direction"]');
    check(direction.value==='forward','existing scenarios default to forward direction');
    direction.focus();
    key(direction,'ArrowDown');
    const directionMenu = document.getElementById(direction.getAttribute('aria-controls'));
    check(directionMenu.matches(':popover-open') && direction.getAttribute('aria-activedescendant'), 'keyboard opens the shared direction list');
    key(direction,'ArrowDown');
    key(direction,'Enter');
    check(direction.getAttribute('aria-expanded')==='false', 'Enter selects and closes the dropdown');
    key(direction,'ArrowDown');
    key(direction,'ArrowUp');
    key(direction,'Escape');
    check(direction.value==='backward' && !directionMenu.matches(':popover-open'), 'Escape dismisses without changing direction');
    const dateInputs=()=>[...document.querySelectorAll('.time-picker input[type="date"]')].map(input=>input.value);
    const timeLabels=()=>[...document.querySelectorAll('.time-picker .inline-container > .inline-label')].map(node=>node.textContent);
    check(config.direction==='backward' && timeLabels().join(',')==='Start,End' && dateInputs().join(',')===[config.endDate,config.startDate].join(','),
        'backward Start shows the later endpoint above the earlier End');
    const model=document.getElementById('model-selector-basic');
    checkCaption(model);
    function selectModel(value){choose(model,value);}
    model.click(); flushSync();
    const modelMenu=document.getElementById(model.getAttribute('aria-controls'));
    check([...modelMenu.querySelectorAll('[role="option"]')].map(option=>option.value).join(',')==='generic,oil,sar',
        'backward mode supports every tracer module');
    document.body.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true})); flushSync();
    check(!modelMenu.matches(':popover-open'), 'outside pointer closes the dropdown');
    flushSync(()=>{objectOverrides.capsizing=true;});selectModel('sar');
    const capsize=()=>[...document.querySelectorAll('.container-secondary')].find(node=>rowLabel(node)==='Object Can Capsize').querySelector('[role="combobox"]');
    check(capsize().disabled&&capsize().value==='false'&&objectOverrides.capsizing,
        'backward SAR disables capsizing while preserving its forward preference');
    selectModel('oil');
    checkCaption(document.getElementById('oil-search'));
    const weathering=[...document.querySelectorAll('.container-secondary')].find(node=>rowLabel(node)==='Emulsification Onset').querySelector('[role="combobox"]');
    check(weathering.disabled&&direction.value==='backward','backward Oil freezes weathering controls');
    selectModel('sar');
    flushSync(()=>{simulation.simulationActive=true;});
    check(direction.disabled,'direction is locked during a run');
    flushSync(()=>{simulation.simulationActive=false;});
    choose(direction,'forward');
    check(!capsize().disabled&&capsize().value==='true','forward SAR restores its configured capsizing setting');
    check(timeLabels().join(',')==='Start,End'&&dateInputs().join(',')===[config.startDate,config.endDate].join(','),
        'forward mode restores chronological Start and End without changing dates');
    const objectSearch=document.getElementById('object-search');
    checkCaption(objectSearch);
    objectSearch.focus(); flushSync();
    objectSearch.value='person in water';
    objectSearch.dispatchEvent(new Event('input',{bubbles:true})); flushSync();
    const objectMenu=document.getElementById(objectSearch.getAttribute('aria-controls'));
    check(objectMenu.matches(':popover-open') && objectMenu.querySelectorAll('[role="option"]').length>1,
        'SAR search shows filtered results in the shared dropdown');
    key(objectSearch,'ArrowDown');
    key(objectSearch,'Enter');
    check(objectOverrides.id.toLowerCase().startsWith('person in water') && !objectMenu.matches(':popover-open'),
        'keyboard selection updates the SAR catalog choice');
    selectModel('generic');flushSync(()=>{objectOverrides.capsizing=false;});
    const field=label=>[...document.querySelectorAll('.container-secondary')].find(node=>rowLabel(node)===label)?.querySelector('input');
    const commit=(input,value)=>{input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}));flushSync();};
    const count=field('Particle Count'),timeStep=field('Time Step (minutes)');
    for(const invalid of ['1.5','0','100001','']) commit(count,invalid);
    check(config.particleCount===10000 && count.value==='10000','invalid particle counts never enter the configuration');
    commit(count,'25');check(config.particleCount===25,'integer particle counts are accepted');
    for(const invalid of ['0','1441','1e-300','']) commit(timeStep,invalid);
    check(config.timeStepMin===15 && timeStep.value==='15','zero, oversized, empty and underflowing time steps are rejected');
    commit(timeStep,'0.5');check(config.timeStepMin===0.5,'positive fractional time steps are accepted');
    commit(timeStep,'1440');check(config.timeStepMin===1440,'time step upper limit agrees with scenario imports');
    const deflection=field('Deflection Angle (°)');
    check(deflection.min==='-90' && deflection.max==='90','deflection angles expose the supported signed range');
    deflection.value='-30';deflection.dispatchEvent(new Event('input',{bubbles:true}));flushSync();
    check(genericOverrides.windDeflection===-30 && deflection.checkValidity(),'negative deflection angles are accepted');
    flushSync(()=>{config.particleCount=10000;config.timeStepMin=15;genericOverrides.windDeflection=0;});
    const snapshotInput=document.querySelector('[aria-label="Snapshot interval in steps"]');
    const settingLabels=[...snapshotInput.parentElement.parentElement.querySelectorAll('.container-secondary')].map(rowLabel);
    check(settingLabels.indexOf('Snapshot Interval (steps)')===settingLabels.indexOf('Time Step (minutes)')+1,
        'snapshot interval appears directly below Time Step');
    snapshotInput.value='7';snapshotInput.dispatchEvent(new Event('change',{bubbles:true}));flushSync();
    check(config.snapshotInterval===7,'snapshot interval updates the scenario configuration');
    snapshotInput.value='1.5';snapshotInput.dispatchEvent(new Event('change',{bubbles:true}));flushSync();
    check(config.snapshotInterval===7 && snapshotInput.value==='7','fractional snapshot intervals leave the recording configuration intact');
    flushSync(()=>{simulation.simulationActive=true;});
    check(snapshotInput.disabled,'snapshot interval is locked during simulation');
    flushSync(()=>{simulation.simulationActive=false;config.snapshotInterval=2;});
    check(same(readScenarioSettings(getCurrentConfig()),createDefaultScenario()),'startup uses shared scenario defaults');
    flushSync(()=>{visualization.maxTrajectoryLines=123;config.diffusionCoeffs=[99,0.7];oilOverrides.id='custom';
        oilOverrides.windDeflection=null;genericOverrides.windFactor=10;objectOverrides.jibeProbability=40;
        releaseConfig.addRelease({});releaseConfig.activeRelease.schedule[0].amount=999;});
    check(releaseConfig.releases.map(getReleaseColor).join(',')==='hsl(220 40% 35%),hsl(270 40% 35%)',
        'release colors follow the restored palette');
    const reset=[...document.querySelectorAll('button')].find(button=>button.textContent==='Reset Config');
    const version=simulationTimeState.version;
    reset.click();flushSync();
    check(same(readScenarioSettings(getCurrentConfig()),createDefaultScenario()),'Reset Config restores all scenario defaults');
    check(simulationTimeState.version===version+1,'reset refreshes simulation-time availability exactly once');
    check(visualization.maxTrajectoryLines===123,'Reset Config preserves display preferences');
    check(releaseConfig.releases.length===1 && releaseConfig.activeReleaseIndex===0,'reset restores release selection');
    check(getReleaseColor(releaseConfig.activeRelease)==='hsl(220 40% 35%)','reset starts the release palette over');
    check(typeof releaseConfig.addInterval==='function','reset preserves release-store actions');
    flushSync(()=>{simulation.simulationActive=true;});
    check(reset.disabled,'Reset Config is disabled during a simulation');
    flushSync(()=>{simulation.simulationActive=false;});
    flushSync(()=>applyConfig({...createDefaultScenario(),tracerType:'oil',diffusionCoeffs:[43,0.28]}));
    check(config.diffusionCoeffs[0]===43 && config.diffusionCoeffs[1]===0.28,'imported coefficients survive Parameters-panel effects');
    flushSync(()=>{releaseConfig.releases[0].schedule=[{amount:0,duration:12},{amount:250,duration:6}];});
    const geometry=releaseConfig.releases[0];
    const selector=document.getElementById('model-selector-basic');
    choose(selector,'sar');
    check(config.tracerType==='sar' && config.diffusionCoeffs.every(value=>value===0),'selecting SAR applies its shared diffusion defaults');
    check(releaseConfig.releases[0]===geometry && releaseConfig.releases[0].schedule[0].duration===0,'SAR swaps schedules while retaining shared release geometry');
    flushSync(()=>{config.diffusionCoeffs=[7,0.3];releaseConfig.releases[0].schedule[0].amount=3;});
    choose(selector,'generic');
    check(JSON.stringify(config.diffusionCoeffs)===JSON.stringify([43,0.28]),'returning to drift restores configured diffusion');
    check(same(releaseConfig.releases[0].schedule,[{amount:0,duration:12},{amount:250,duration:6}]),'returning to drift restores its scheduled releases');
    const coefficients=config.diffusionCoeffs,schedule=releaseConfig.releases[0].schedule;
    choose(selector,'oil');
    check(config.diffusionCoeffs===coefficients && releaseConfig.releases[0].schedule===schedule,'Generic and Oil share the same live settings');
    choose(selector,'sar');
    check(same(config.diffusionCoeffs,[7,0.3]) && releaseConfig.releases[0].schedule[0].amount===3,'SAR profile survives switching away and back');
    releaseConfig.addRelease({});flushSync();
    check(releaseConfig.activeRelease.schedule[0].duration===0,'new SAR releases start instantaneously');
    releaseConfig.removeRelease(1);flushSync();
    choose(selector,'generic');
    const exported=JSON.parse(JSON.stringify(getCurrentConfig()));
    flushSync(()=>{config.particleCount=99;config.startDate='2020-01-01';});
    flushSync(()=>applyConfig(exported));
    check(JSON.stringify(getCurrentConfig())===JSON.stringify(exported),'serialized scenario restores configured values in real Svelte stores');
    choose(selector,'sar');
    check(same(config.diffusionCoeffs,[7,0.3]) && releaseConfig.releases[0].schedule[0].amount===3,'scenario import restores the inactive SAR profile too');
    document.body.innerHTML='<pre id="results">'+JSON.stringify({passed:true,checks})+'</pre>';
}catch(error){document.body.innerHTML='<pre id="results">'+JSON.stringify({passed:false,error:String(error),checks})+'</pre>';}
`;
const output=await build({root,configFile:false,logLevel:'error',resolve:{alias:{$lib:root+'/src/lib'}},plugins:[{
    name:'scenario-fixture',enforce:'pre',resolveId(id){if(id==='scenario-fixture')return '\0scenario-fixture';},
    load(id){
        if(id==='\0scenario-fixture')return entry;
        const normalized=id.replaceAll('\\','/');
        if(normalized===root+'/src/lib/map/index.ts')return 'export function zoom() {} export function updateReleaseFootprints() {}';
        if(normalized===root+'/src/lib/simulation/index.ts')return 'export async function resetSimulation() {}';
        if(normalized===root+'/src/lib/visualization/index.ts')return 'export function updateConcentrationLayer() {}';
    },
},svelte()],build:{write:false,minify:true,rollupOptions:{input:'scenario-fixture',output:{format:'iife'}}}});
const javascript=output.output.find(item=>item.type==='chunk').code;
const directory=await mkdtemp(path.join(tmpdir(),'driftmap-scenario-'));
try {
    const html=path.join(directory,'test.html');
    await writeFile(html,'<!doctype html><body><script>'+javascript.replaceAll('</script','<\\/script')+'</script>');
    const browser=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
    const result=spawnSync(browser,['--headless=new','--disable-gpu','--no-first-run',
        '--user-data-dir='+path.join(directory,'profile'),'--dump-dom','--virtual-time-budget=3000',pathToFileURL(html).href],
        {encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});
    if(result.error)throw result.error;
    const match=result.stdout.match(/<pre id="results">(.*?)<\/pre>/s);
    assert.ok(match,'browser did not return scenario results '+result.stderr.slice(-1000));
    const report=JSON.parse(match[1].replaceAll('&quot;','"').replaceAll('&amp;','&'));
    console.log(JSON.stringify(report,null,2));assert.equal(report.passed,true,report.error);
}finally{
    assert.equal(path.dirname(directory),path.resolve(tmpdir()));assert.ok(path.basename(directory).startsWith('driftmap-scenario-'));
    await rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
