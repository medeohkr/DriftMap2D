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
import ModuleSelection from '${root}/src/components/config/ModuleSelection.svelte';
import {config,releaseConfig,oilOverrides,objectOverrides,genericOverrides,simulation,simulationTimeState,visualization} from '$lib/stores/index.svelte';
import {createDefaultScenario,readScenarioSettings,scenarioDefaults} from '$lib/scenarioSettings';
import {getCurrentConfig} from '$lib/io/exportScenario';
import {applyConfig} from '$lib/io/importScenario';
mount(UtilityBar,{target:document.body});mount(AdvancedConfig,{target:document.body});mount(ModuleSelection,{target:document.body});
const checks=[];
function check(value,message){if(!value)throw new Error(message);checks.push(message);}
function same(a,b){
    const normalize=value=>Array.isArray(value)?value.map(normalize):value && typeof value==='object'
        ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalize(value[key])])):value;
    return JSON.stringify(normalize(a))===JSON.stringify(normalize(b));
}
try {
    flushSync();
    check(same(readScenarioSettings(getCurrentConfig()),createDefaultScenario()),'startup uses shared scenario defaults');
    flushSync(()=>{visualization.maxTrajectoryLines=123;config.diffusionCoeffs=[99,0.7];oilOverrides.id='custom';
        oilOverrides.windDeflection=null;genericOverrides.windFactor=10;objectOverrides.jibeProbability=40;
        releaseConfig.addRelease({});releaseConfig.activeRelease.schedule[0].amount=999;});
    const reset=[...document.querySelectorAll('button')].find(button=>button.textContent==='Reset Config');
    const version=simulationTimeState.version;
    reset.click();flushSync();
    check(same(readScenarioSettings(getCurrentConfig()),createDefaultScenario()),'Reset Config restores all scenario defaults');
    check(simulationTimeState.version===version+1,'reset refreshes simulation-time availability exactly once');
    check(visualization.maxTrajectoryLines===123,'Reset Config preserves display preferences');
    check(releaseConfig.releases.length===1 && releaseConfig.activeReleaseIndex===0,'reset restores release selection');
    check(typeof releaseConfig.addInterval==='function','reset preserves release-store actions');
    flushSync(()=>{simulation.simulationActive=true;});
    check(reset.disabled,'Reset Config is disabled during a simulation');
    flushSync(()=>{simulation.simulationActive=false;});
    flushSync(()=>applyConfig({...createDefaultScenario(),tracerType:'oil',diffusionCoeffs:[43,0.28]}));
    check(config.diffusionCoeffs[0]===43 && config.diffusionCoeffs[1]===0.28,'imported coefficients survive Physics-panel effects');
    flushSync(()=>{releaseConfig.releases[0].schedule=[{amount:0,duration:12},{amount:250,duration:6}];});
    const geometry=releaseConfig.releases[0];
    const selector=document.getElementById('model-selector-basic');
    selector.value='sar';selector.dispatchEvent(new Event('change',{bubbles:true}));flushSync();
    check(config.tracerType==='sar' && config.diffusionCoeffs.every(value=>value===0),'selecting SAR applies its shared diffusion defaults');
    check(releaseConfig.releases[0]===geometry && releaseConfig.releases[0].schedule[0].duration===0,'SAR swaps schedules while retaining shared release geometry');
    flushSync(()=>{config.diffusionCoeffs=[7,0.3];releaseConfig.releases[0].schedule[0].amount=3;});
    selector.value='generic';selector.dispatchEvent(new Event('change',{bubbles:true}));flushSync();
    check(JSON.stringify(config.diffusionCoeffs)===JSON.stringify([43,0.28]),'returning to drift restores configured diffusion');
    check(same(releaseConfig.releases[0].schedule,[{amount:0,duration:12},{amount:250,duration:6}]),'returning to drift restores its scheduled releases');
    const coefficients=config.diffusionCoeffs,schedule=releaseConfig.releases[0].schedule;
    selector.value='oil';selector.dispatchEvent(new Event('change',{bubbles:true}));flushSync();
    check(config.diffusionCoeffs===coefficients && releaseConfig.releases[0].schedule===schedule,'Generic and Oil share the same live settings');
    selector.value='sar';selector.dispatchEvent(new Event('change',{bubbles:true}));flushSync();
    check(same(config.diffusionCoeffs,[7,0.3]) && releaseConfig.releases[0].schedule[0].amount===3,'SAR profile survives switching away and back');
    releaseConfig.addRelease({});flushSync();
    check(releaseConfig.activeRelease.schedule[0].duration===0,'new SAR releases start instantaneously');
    releaseConfig.removeRelease(1);flushSync();
    selector.value='generic';selector.dispatchEvent(new Event('change',{bubbles:true}));flushSync();
    const exported=JSON.parse(JSON.stringify(getCurrentConfig()));
    flushSync(()=>{config.particleCount=99;config.startDate='2020-01-01';});
    flushSync(()=>applyConfig(exported));
    check(JSON.stringify(getCurrentConfig())===JSON.stringify(exported),'serialized scenario restores configured values in real Svelte stores');
    selector.value='sar';selector.dispatchEvent(new Event('change',{bubbles:true}));flushSync();
    check(same(config.diffusionCoeffs,[7,0.3]) && releaseConfig.releases[0].schedule[0].amount===3,'scenario import restores the inactive SAR profile too');
    document.body.innerHTML='<pre id="results">'+JSON.stringify({passed:true,checks})+'</pre>';
}catch(error){document.body.innerHTML='<pre id="results">'+JSON.stringify({passed:false,error:String(error),checks})+'</pre>';}
`;
const output=await build({root,configFile:false,logLevel:'error',resolve:{alias:{$lib:root+'/src/lib'}},plugins:[{
    name:'scenario-fixture',enforce:'pre',resolveId(id){if(id==='scenario-fixture')return '\0scenario-fixture';},
    load(id){
        if(id==='\0scenario-fixture')return entry;
        const normalized=id.replaceAll('\\','/');
        if(normalized===root+'/src/lib/map.ts')return 'export function zoom() {} export function updateReleaseFootprints() {}';
        if(normalized===root+'/src/lib/simulation.ts')return 'export async function resetSimulation() {}';
        if(normalized===root+'/src/lib/visualization.ts')return 'export function updateConcentrationLayer() {}';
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
