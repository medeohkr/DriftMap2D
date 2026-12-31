import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {build} from '../../web/node_modules/vite/dist/node/index.js';

const root=fileURLToPath(new URL('../../web',import.meta.url)).replaceAll('\\','/');
const entry=`
import {TrajectoryLayer} from '${root}/src/lib/map/layers/trajectoryLayer.ts';
import {TrajectorySegments,TrajectoryBufferCache,TrajectoryCache} from '${root}/src/lib/visualization/trajectory.ts';
import {ParticleLayer} from '${root}/src/lib/map/layers/particleLayer.ts';
import {paletteColors} from '${root}/src/lib/visualization/displaySettings.ts';
const checks=[];
function check(value,message) {if(!value) throw new Error(message); checks.push(message);}
try {
    const canvas=document.createElement('canvas'); canvas.width=256;canvas.height=256;
    canvas.style.width='256px';canvas.style.height='256px';document.body.append(canvas);
    const gl=canvas.getContext('webgl2',{antialias:false,preserveDrawingBuffer:true});
    check(!!gl,'WebGL2 initializes');
    let uploads=0;
    const upload=gl.bufferSubData.bind(gl);
    gl.bufferSubData=(...args)=>{uploads++;return upload(...args);};
    const map={triggerRepaint(){},getBounds:()=>({getWest:()=>-180,getEast:()=>180}),
        getZoom:()=>0,getPitch:()=>0,getRenderWorldCopies:()=>true,getCanvas:()=>canvas,
        getLayer:()=>undefined,isStyleLoaded:()=>true,on(){},off(){},addLayer(){}};
    const input={defaultProjectionData:{mainMatrix:new Float32Array([2,0,0,0,0,-2,0,0,0,0,1,0,-1,1,0,1])}};
    const clear=()=>{gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);};
    const pixel=(x,y=128)=>{const p=new Uint8Array(4);gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);return [...p];};
    const main=new TrajectorySegments(),tips=new TrajectorySegments(false);
    main.reset(0.5,0.5);tips.reset(0.5,0.5);main.append([-60,0],[60,0],0,2,0);
    const layer=new TrajectoryLayer();layer.onAdd(map,gl);layer.setVisible(true);
    layer.setAppearance(paletteColors('orange',4),6,1,2);layer.setData(main,tips,2);
    clear();layer.render(gl,input);
    check(gl.getError()===gl.NO_ERROR,'trajectory shader compiles, links and draws');
    const middle=pixel(128),young=pixel(94),old=pixel(160);
    check(middle[3]>200 && middle[0]>200,'trajectory covers the expected screen position');
    check(young[2]>old[2]+50,'age colors progress from light to saturated along the line');
    check(pixel(128,135)[3]===0,'line width is in CSS pixels');
    const savedUploads=uploads;
    layer.setData(main,tips,1);clear();layer.render(gl,input);
    check(pixel(112)[3]>200 && pixel(150)[3]===0,'playback time clips future trajectory vertices');
    layer.setData(main,tips,0);clear();layer.render(gl,input);
    check(pixel(100)[3]===0,'release frame hides future segments');
    layer.setAppearance(paletteColors('blue',4),6,1,2);layer.setData(main,tips,2);clear();layer.render(gl,input);
    check(pixel(160)[2]>pixel(160)[0],'palette changes reach the shader');
    check(uploads===savedUploads,'playback and palette changes perform zero geometry uploads');
    const readAlpha=()=>{
        const image=new Uint8Array(256*256*4);gl.readPixels(0,0,256,256,gl.RGBA,gl.UNSIGNED_BYTE,image);
        return Array.from({length:256*256},(_,i)=>image[i*4+3]);
    };
    const screen=([lon,lat])=>[(lon+180)/360*256,
        (0.5+Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))/(2*Math.PI))*256];
    const distanceTo=(point,a,b)=>{
        const dx=b[0]-a[0],dy=b[1]-a[1];
        const t=Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/(dx*dx+dy*dy)));
        return Math.hypot(point[0]-a[0]-t*dx,point[1]-a[1]-t*dy);
    };
    for(const end of [[60,0],[0,60],[45,45],[-55,10],[0.1,0.1]]) {
        const joined=new TrajectorySegments();joined.reset(0.5,0.5);
        const first=joined.append([-60,0],[0,0],0,1,0);
        const second=joined.append([0,0],end,1,2,0);joined.connect(first,second);
        layer.setAppearance(paletteColors('orange',4),12,0.5,2);layer.setData(joined,tips,2);
        clear();layer.render(gl,input);
        check(Math.max(...readAlpha())<=129 && pixel(127)[3]>=126,
            'connected transparent segments have uniform opacity at '+JSON.stringify(end));
        const alpha=readAlpha(),a=screen([-60,0]),b=screen([0,0]),c=screen(end);
        let maxError=0;
        for(let y=0;y<256;y++)for(let x=0;x<256;x++) {
            const distance=Math.min(distanceTo([x+0.5,y+0.5],a,b),distanceTo([x+0.5,y+0.5],b,c));
            const t=Math.max(0,Math.min(1,(distance-5)/2));
            const expected=127.5*(1-t*t*(3-2*t));
            maxError=Math.max(maxError,Math.abs(alpha[y*256+x]-expected));
        }
        check(maxError<2,'round join has no gaps or antialias seams at '+JSON.stringify(end));
        // Scrubbing exactly to the join retains the rounded end; future geometry cannot cut it off.
        layer.setData(joined,tips,1);clear();layer.render(gl,input);
        check(pixel(130)[3]>=126,'playback retains the round cap before the next segment appears at '+JSON.stringify(end));
    }
    const joinFrames=[{day:0,activePositions:new Float32Array([-60,0]),activeIds:new Uint32Array([0]),
        strandedPositions:new Float32Array(),strandedIds:new Uint32Array()},
        {day:1,activePositions:new Float32Array([0,0]),activeIds:new Uint32Array([0]),
        strandedPositions:new Float32Array(),strandedIds:new Uint32Array()}];
    const joinCache=new TrajectoryBufferCache();
    const drawJoin=(data)=>{layer.setData(data.segments,data.tips,data.time);clear();layer.render(gl,input);};
    drawJoin(joinCache.update(joinFrames,1,1,1,{...joinFrames[1],day:2,activePositions:new Float32Array([0,60])}));
    check(Math.max(...readAlpha())<=129 && pixel(127)[3]>=126,'live tips join saved history without increasing opacity');
    drawJoin(joinCache.update(joinFrames,1,1));
    check(pixel(130)[3]>=126 && pixel(128,150)[3]===0,'removing a live tip restores the saved round cap');
    const paused=new TrajectorySegments();paused.reset(0.5,0.5);
    paused.append([-60,0],[0,0],0,1,0);paused.append([0,0],[0,60],2,3,0);paused.connect(0,1);
    layer.setData(paused,tips,1.5);clear();layer.render(gl,input);
    check(pixel(130)[3]>=126 && pixel(128,150)[3]===0,'stationary intervals retain the round cap until movement resumes');
    const independent=new TrajectorySegments();independent.reset(0.5,0.5);
    independent.append([-60,0],[60,0],0,2,0);independent.append([0,-60],[0,60],0,2,0);
    layer.setData(independent,tips,2);clear();layer.render(gl,input);
    check(pixel(128)[3]>=190,'independent trajectory crossings still blend normally');
    layer.setAppearance(paletteColors('blue',4),6,1,2);
    const crossing=new TrajectorySegments();crossing.reset(179/360+0.5,0.5);
    crossing.append([179,0],[-179,0],0,2,0);layer.setData(crossing,tips,2);clear();layer.render(gl,input);
    check(pixel(128)[3]===0 && pixel(0)[3]>100 && pixel(255)[3]>100,'dateline paths stay at the map edges instead of spanning the world');
    const close=new TrajectorySegments();
    const originX=(5+180)/360,originY=(1-Math.log(Math.tan(Math.PI/4+60*Math.PI/360))/Math.PI)/2;
    close.reset(originX,originY);close.append([5,60],[5.00001,60],0,2,0);
    const scale=2**23;
    const zoomed={defaultProjectionData:{mainMatrix:[scale,0,0,0,0,-scale,0,0,0,0,1,0,-((5.000005+180)/360)*scale,originY*scale,0,1]}};
    layer.setData(close,tips,2);clear();layer.render(gl,zoomed);
    check(pixel(128)[3]>200 && pixel(160)[3]===0,'relative projection preserves submeter paths at high zoom');
    layer.onRemove(map,gl);
    const dots=new ParticleLayer('test-dots');dots.onAdd(map,gl);dots.setRadius(6);
    dots.setPositions(new Float32Array([0,0]),new Float32Array());
    dots.setAppearance('#000000','#ff0000',100);clear();dots.render(gl,input);
    check(pixel(128)[0]<10 && pixel(128)[3]>240 && pixel(133)[0]===0 && pixel(135)[3]===0,'black particles have no border');
    dots.setAppearance('#ffffff','#ff0000',100);clear();dots.render(gl,input);
    check(pixel(128)[0]>240 && pixel(133)[0]>100 && pixel(135)[3]===0,'white particles have no border');
    dots.setAppearance('#ff0000','#ff0000',100);clear();dots.render(gl,input);
    check(pixel(133)[0]>100 && pixel(133)[1]===0 && pixel(133)[2]===0 && pixel(135)[3]===0,'red particles retain their fill color through the edge');
    dots.setPositions(new Float32Array(),new Float32Array([0,0]));dots.setAppearance('#ff0000','#0000ff',100);
    clear();dots.render(gl,input);
    check(pixel(128)[2]>240 && pixel(133)[0]===0 && pixel(133)[1]===0 && pixel(135)[3]===0,'stranded particles have no border');
    dots.onRemove(map,gl);
    const heads=new ParticleLayer('trajectory-heads',1);heads.onAdd(map,gl);heads.setRadius(6);
    heads.setPositions(new Float32Array([0,0]),new Float32Array());
    heads.setAppearance('#000000','#0000ff',100);clear();heads.render(gl,input);
    check(pixel(128)[0]<10 && pixel(134)[0]>130,'trajectory black dots retain white borders');
    heads.setAppearance('#ffffff','#0000ff',100);clear();heads.render(gl,input);
    check(pixel(128)[0]>240 && pixel(134)[0]<50 && pixel(134)[3]>130,'trajectory white dots retain black borders');
    heads.setPositions(new Float32Array(),new Float32Array([0,0]));clear();heads.render(gl,input);
    check(pixel(128)[2]>240 && pixel(134)[0]>130 && pixel(134)[1]>130 && pixel(134)[2]<50,'stranded trajectory dots retain inverted borders');
    heads.onRemove(map,gl);
    const frames=Array.from({length:300},(_,t)=>({day:t/150,
        activeIds:Uint32Array.from({length:100},(_,i)=>i),strandedIds:new Uint32Array(),
        activePositions:Float32Array.from(Array.from({length:100},(_,i)=>[-60+t/10, i/10]).flat()),strandedPositions:new Float32Array()}));
    const binary=new TrajectoryBufferCache();const init=performance.now();binary.update(frames,100,100);const buildMs=performance.now()-init;
    let start=performance.now();for(let t=0;t<60;t++)binary.update(frames,100,100,t*4);const binarySeekMs=performance.now()-start;
    const geojson=new TrajectoryCache();geojson.getDisplay(frames,100,100);
    start=performance.now();for(let t=0;t<60;t++)geojson.getDisplay(frames,100,100,t*4);const geojsonSeekMs=performance.now()-start;
    document.body.innerHTML='<pre id="results">'+JSON.stringify({passed:true,checks,benchmark:{plots:100,frames:300,buildMs,binarySeekMs,geojsonSeekMs}})+'</pre>';
} catch(error) {document.body.innerHTML='<pre id="results">'+JSON.stringify({passed:false,error:String(error),checks})+'</pre>';}
`;
const output=await build({root,configFile:false,logLevel:'error',plugins:[{
    name:'trajectory-fixture',resolveId(id){if(id==='trajectory-fixture')return '\0trajectory-fixture';},
    load(id){if(id==='\0trajectory-fixture')return entry;},
}],build:{write:false,minify:true,rollupOptions:{input:'trajectory-fixture',output:{format:'iife'}}}});
const javascript=output.output.find(item=>item.type==='chunk').code;
const directory=await mkdtemp(path.join(tmpdir(),'driftmap-trajectory-'));
try {
    const html=path.join(directory,'test.html');
    await writeFile(html,'<!doctype html><body><script>'+javascript.replaceAll('</script','<\\/script')+'</script>');
    const browser=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
    const result=spawnSync(browser,['--headless=new','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
        '--no-first-run', '--user-data-dir='+path.join(directory,'profile'),'--dump-dom','--virtual-time-budget=10000',
        pathToFileURL(html).href],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});
    if(result.error)throw result.error;
    const match=result.stdout.match(/<pre id="results">(.*?)<\/pre>/s);
    assert.ok(match,'browser did not return trajectory results '+result.stderr.slice(-1000));
    const report=JSON.parse(match[1].replaceAll('&quot;','"').replaceAll('&amp;','&'));
    console.log(JSON.stringify(report,null,2));assert.equal(report.passed,true,report.error);
} finally {
    assert.equal(path.dirname(directory),path.resolve(tmpdir()));assert.ok(path.basename(directory).startsWith('driftmap-trajectory-'));
    await rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
