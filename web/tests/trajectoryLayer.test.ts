import assert from "node:assert/strict";
import test from "node:test";
import { TrajectorySegments } from "../src/lib/visualization/trajectory.ts";
import { TrajectoryLayer } from "../src/lib/map/layers/trajectoryLayer.ts";

function fixture() {
    const listeners = new Map<string, () => void>();
    const calls = { allocations: 0, uploads: [] as { offset: number; count: number }[], draws: 0, deleted: 0 };
    let lost = false;
    const gl: any = {
        drawingBufferWidth: 256, drawingBufferHeight: 256,
        createShader: () => ({}), shaderSource() {}, compileShader() {}, getShaderParameter: () => true,
        deleteShader() {}, createProgram: () => ({}), attachShader() {}, linkProgram() {},
        getProgramParameter: () => true, getUniformLocation: (_p: unknown, name: string) => name,
        createBuffer: () => ({}), bindBuffer() {}, bufferData: () => calls.allocations++,
        bufferSubData: (_target: unknown, offset: number, _data: unknown, _from: number, count: number) => calls.uploads.push({offset,count}),
        createVertexArray: () => ({}), bindVertexArray() {}, enableVertexAttribArray() {}, vertexAttribPointer() {}, vertexAttribDivisor() {},
        isContextLost: () => lost, useProgram() {}, uniform1f() {}, uniform2f() {}, uniform3f() {}, uniformMatrix4fv() {},
        enable() {}, blendEquation() {}, blendFunc() {}, drawArraysInstanced: () => calls.draws++,
        deleteBuffer: () => calls.deleted++, deleteVertexArray: () => calls.deleted++, deleteProgram: () => calls.deleted++,
    };
    const map: any = {
        triggerRepaint() {}, getBounds: () => ({getWest: () => -180,getEast: () => 180}),
        getZoom: () => 0, getPitch: () => 0, getRenderWorldCopies: () => true,
        getCanvas: () => ({clientWidth: 256}), getLayer: () => undefined, isStyleLoaded: () => true,
        on: (event: string, listener: () => void) => listeners.set(event,listener),
        off: (event: string) => listeners.delete(event), addLayer: (layer: TrajectoryLayer) => layer.onAdd(map,gl),
    };
    const input = { defaultProjectionData: {mainMatrix: new Float32Array([2,0,0,0,0,-2,0,0,0,0,1,0,-1,1,0,1])} };
    const segments = new TrajectorySegments(), tips = new TrajectorySegments(false);
    segments.reset(0.5,0.5); tips.reset(0.5,0.5);
    segments.append([0,0],[1,0],0,1,0);
    const layer = new TrajectoryLayer();
    layer.onAdd(map,gl); layer.setVisible(true); layer.setData(segments,tips,1);
    return { layer, segments, tips, map, gl, input, calls, listeners, lose() { lost=true; }, restore() { lost=false; } };
}

test("playback, camera and palette changes reuse GPU storage; appends upload only new segments", () => {
    const f=fixture();
    f.layer.render(f.gl,f.input);
    assert.deepEqual(f.calls.uploads,[{offset:0,count:13}]);
    const allocations=f.calls.allocations;
    for (const time of [0,0.5,1,0.25]) {
        f.layer.setData(f.segments,f.tips,time); f.layer.render(f.gl,f.input);
    }
    f.layer.setAppearance(["rgb(255,255,255)","rgb(200,200,255)","rgb(100,100,255)","rgb(0,0,255)"],3,0.5,2);
    f.layer.render(f.gl,f.input);
    assert.equal(f.calls.uploads.length,1);
    assert.equal(f.calls.allocations,allocations);
    f.segments.append([1,0],[2,0],1,2,0);
    f.layer.setData(f.segments,f.tips,2); f.layer.render(f.gl,f.input);
    assert.deepEqual(f.calls.uploads[1],{offset:52,count:13});
    assert.equal(f.calls.allocations,allocations);
});

test("live tips replace only their small buffer and hidden layers coalesce updates", () => {
    const f=fixture(); f.layer.render(f.gl,f.input);
    const mainUploads=f.calls.uploads.length;
    f.layer.setVisible(false);
    f.tips.append([1,0],[1.5,0],1,1.5,0);
    f.layer.setData(f.segments,f.tips,1.5); f.layer.render(f.gl,f.input);
    assert.equal(f.calls.uploads.length,mainUploads);
    f.tips.reset(0.5,0.5); f.tips.append([1,0],[2,0],1,2,0);
    f.layer.setVisible(true); f.layer.setData(f.segments,f.tips,2); f.layer.render(f.gl,f.input);
    assert.equal(f.calls.uploads.length,mainUploads+1);
    assert.deepEqual(f.calls.uploads.at(-1),{offset:0,count:13});
    f.layer.clear(); const draws=f.calls.draws; f.layer.render(f.gl,f.input);
    assert.equal(f.calls.draws,draws);
});

test("connecting an appended segment uploads its existing neighbor as well", () => {
    const f=fixture(); f.layer.render(f.gl,f.input);
    const next=f.segments.append([1,0],[2,1],1,2,0)!;
    f.segments.connect(0,next);
    f.layer.setData(f.segments,f.tips,2); f.layer.render(f.gl,f.input);
    assert.deepEqual(f.calls.uploads.at(-1),{offset:0,count:26});
    const uploads=f.calls.uploads.length;
    f.layer.setData(f.segments,f.tips,0.5); f.layer.render(f.gl,f.input);
    assert.equal(f.calls.uploads.length,uploads,"scrubbing connected geometry requires no uploads");
});

test("style reattachment and context restoration recreate buffers and removal releases resources", () => {
    const f=fixture(); f.layer.render(f.gl,f.input);
    f.layer.onRemove(f.map,f.gl);
    assert.equal(f.calls.deleted,6);
    assert.equal(f.listeners.size,0);
    f.layer.onAdd(f.map,f.gl); f.layer.render(f.gl,f.input);
    assert.equal(f.calls.uploads.length,2);
    f.lose(); f.listeners.get("webglcontextlost")!(); f.layer.onRemove(f.map,f.gl);
    f.restore(); f.listeners.get("webglcontextrestored")!(); f.layer.render(f.gl,f.input);
    assert.equal(f.calls.uploads.length,3);
    f.layer.onRemove(f.map,f.gl);
    assert.equal(f.listeners.size,0);
});
