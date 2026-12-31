import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {zstdCompressSync} from 'node:zlib';
import {build} from '../../web/node_modules/vite/dist/node/index.js';

const root=fileURLToPath(new URL('../../web',import.meta.url)).replaceAll('\\','/');
const wasm=await readFile(new URL('../../web/src/pkg/proteus_wasm_bg.wasm',import.meta.url));
const polygons=zstdCompressSync(Buffer.from('LMP1'+JSON.stringify({version:1,tile_index:[18,9],cell_size:0.25,cells:Array.from({length:1600},()=>[])})));
const entry=`
import init,{Proteus,clear_preloads} from '${root}/src/pkg/proteus_wasm.js';
(async()=>{
const checks=[],requests=[];
const check=(value,message)=>{if(!value)throw new Error(message);checks.push(message);};
const decode=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
function tile(speed) {
    // PRT3: constant 1m/s eastward flow (or 2m/s on the preceding day).
    const data=new Uint8Array(40+25*2*4*2+12+5*3*4*2),view=new DataView(data.buffer);
    data.set(new TextEncoder().encode('PRT3'));
    let offset=4;
    for(const value of [5,5,5,5]){view.setFloat32(offset,value,true);offset+=4;}
    for(const value of [25,2,2,1]){view.setUint32(offset,value,true);offset+=4;}
    view.setFloat32(offset,0,true);offset+=4;
    for(let t=0;t<25;t++)for(const value of [speed===1?0x3c00:0x4000,0])for(let i=0;i<4;i++){
        view.setUint16(offset,value,true);offset+=2;
    }
    for(const value of [2,2,5]){view.setUint32(offset,value,true);offset+=4;}
    for(let t=0;t<5;t++)for(const value of [0,0,0x5c60])for(let i=0;i<4;i++){
        view.setUint16(offset,value,true);offset+=2;
    }
    return data;
}
window.fetch=async request=>{
    const url=String(request.url??request);requests.push(url);
    if(url.includes('/polygons/'))return new Response(decode('${polygons.toString('base64')}'));
    if(url.includes('/roaring_landmask/')) {
        // Empty portable Roaring bitmap: no land in this synthetic experiment.
        const data=new Uint8Array(16),view=new DataView(data.buffer);
        view.setUint32(0,2400,true);view.setUint32(4,2400,true);view.setUint32(8,12346,true);
        return new Response(data);
    }
    return new Response(tile(url.includes('/2026/12/31/')?2:1));
};
function engine(start,backward,duration=20/1440,scheme='rk4',kind='generic',
    releases=[{lon:5.04,lat:5.04,radius:0,schedule:[{amount:1,duration:6}]}]) {
    const properties={
        generic:{wind_factor:0,wind_deflection:0},
        sar:{downwind:[1,0,0],right:[0,0,0],left:[0,0,0],jibe_probability:1,capsizing:true,capsize_threshold:0,capsize_fraction:0.4,capsize_sigma:1},
        oil:{wind_factor:0,wind_deflection:0,product_type:'test',api:30,density_kgm3:[[900,15]],dynamic_viscosity_cp:[[9,15]],
            interfacial_tension_n_m:[[0.03,15]],sara_mass_fractions:{asphaltenes:0.03},boiling_points_c:[100,400],
            molecular_weights_kg_mol:[0.1,0.3],component_mass_fractions:[0.5,0.5],bullwinkle_fraction:0.05,bulltime:0},
    };
    return new Proteus(kind,JSON.stringify(properties[kind]),start,JSON.stringify(releases),
        8,15,scheme,'constant',new Float32Array([0,0]),'global',backward,duration);
}
try {
    await init({module_or_path:decode('${wasm.toString('base64')}')});
    for(const scheme of ['euler','rk2','rk4']) {
        clear_preloads();
        const backward=engine('2027-01-01 00:10',true,20/1440,scheme);
        await backward.step(0);
        check(backward.get_particle_frame().activeIds.length===8,'backward '+scheme+' seeds every scheduled particle at the observation');
        await backward.step(1);
        check(backward.current_time_str()==='2026-12-31 23:55','backward '+scheme+' clock crosses midnight and year');
        check(backward.get_current_date_int()===20261231,'backward '+scheme+' date getter follows physical time');
        const middle=backward.get_particle_frame().activePositions[0];
        check(Number.isFinite(middle)&&middle<5.04,'backward '+scheme+' advection moves west through real WASM and forcing loaders');
        await backward.step(2);
        check(backward.current_time_str()==='2026-12-31 23:50','backward '+scheme+' final partial step ends exactly at the earlier bound');
        const end=backward.get_particle_frame().activePositions[0];
        // Last five minutes are entirely in Dec 31's 2m/s current.
        const expectedDelta=600/(111120*Math.cos(5.04*Math.PI/180));
        check(Math.abs((middle-end)-expectedDelta)<0.00001,'backward '+scheme+' loads the preceding day instead of reusing future currents');
        check(Math.abs(backward.current_day()-20/1440)<1e-7,'backward '+scheme+' elapsed days stay positive for snapshots and trajectory ages');
        await backward.step(3);
        check(backward.get_particle_frame().activePositions[0]===end,'backward '+scheme+' never advances beyond the selected interval');
        backward.free();
    }
    clear_preloads();
    for(const kind of ['sar','oil']) {
        const backward=engine('2027-01-01 00:10',true,20/1440,'rk4',kind);
        await backward.step(0);
        const initial=backward.get_particle_frame();
        await backward.step(1);await backward.step(2);
        const frame=backward.get_particle_frame();
        check(frame.activePositions.every(Number.isFinite)&&frame.activePositions[0]<initial.activePositions[0],
            kind+' moves backward with finite positions, including calm winds');
        check(backward.current_time_str()==='2026-12-31 23:50',kind+' stops at the selected earlier time');
        if(kind==='oil')check(frame.activeMasses.every((mass,i)=>mass===initial.activeMasses[i])&&frame.summary[2]===0&&frame.summary[3]===0,
            'backward oil retains mass and has no evaporation or emulsification');
        backward.free();clear_preloads();
    }
    const forward=engine('2027-01-01 00:10',false);
    await forward.step(0);await forward.step(1);await forward.step(2);
    check(forward.current_time_str()==='2027-01-01 00:30','forward partial-step clock remains correct');
    check(forward.get_particle_frame().activePositions[0]>5.04,'forward advection remains eastward');
    forward.free();clear_preloads();
    const ensemble=engine('2027-01-01 00:10',false,20/1440,'euler','sar',[
        {lon:5.04,lat:5.04,radius:0,schedule:[{amount:1,duration:0}]},
        {lon:5.05,lat:5.04,radius:0,schedule:[{amount:0,duration:0.5},{amount:1,duration:0}]},
    ]);
    await ensemble.step(0);
    check(ensemble.particle_release_indices().join(',')==='0,0,0,0', 'only seeded particles have release IDs');
    check(ensemble.get_particle_frame().releaseSummaries[5]===0, 'scheduled release starts with zero active particles');
    await ensemble.step(1);
    check(ensemble.particle_release_indices().join(',')==='0,0,0,0,1,1,1,1', 'scheduled particles retain their original release IDs');
    check(ensemble.get_particle_frame().releaseSummaries[5]===4, 'frame reports the second release statistics separately');
    ensemble.free();clear_preloads();
    check(requests.some(url=>url.includes('/2026/12/31/')),'historical tiles are requested across the date boundary');
    document.body.innerHTML='<pre id="results">'+JSON.stringify({passed:true,checks})+'</pre>';
}catch(error){document.body.innerHTML='<pre id="results">'+JSON.stringify({passed:false,error:String(error),checks})+'</pre>';}
})();`;
const output=await build({root,configFile:false,logLevel:'error',plugins:[{
    name:'backtrack-fixture',resolveId(id){if(id==='backtrack-fixture')return '\0backtrack-fixture';},
    load(id){if(id==='\0backtrack-fixture')return entry;},
}],build:{write:false,minify:true,rollupOptions:{input:'backtrack-fixture',output:{format:'iife'}}}});
const directory=await mkdtemp(path.join(tmpdir(),'driftmap-backtrack-'));
try {
    const html=path.join(directory,'test.html');
    const javascript=output.output.find(item=>item.type==='chunk').code;
    await writeFile(html,'<!doctype html><body><script>'+javascript.replaceAll('</script','<\\/script')+'</script>');
    const result=spawnSync(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
        '--headless=new','--disable-gpu','--no-first-run','--disable-background-networking',
        '--user-data-dir='+path.join(directory,'profile'),'--dump-dom','--virtual-time-budget=15000',pathToFileURL(html).href,
    ],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});
    if(result.error)throw result.error;
    const match=result.stdout.match(/<pre id="results">(.*?)<\/pre>/s);
    assert.ok(match,'browser did not return backtracking results '+result.stderr.slice(-1000));
    const report=JSON.parse(match[1].replaceAll('&quot;','"').replaceAll('&amp;','&'));
    console.log(JSON.stringify(report,null,2));assert.equal(report.passed,true,report.error);
}finally{
    assert.equal(path.dirname(directory),path.resolve(tmpdir()));assert.ok(path.basename(directory).startsWith('driftmap-backtrack-'));
    await rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
