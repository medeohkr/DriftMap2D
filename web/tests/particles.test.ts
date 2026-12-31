import assert from "node:assert/strict";
import test from "node:test";
import { ParticleLayer, projectParticles } from "../src/lib/map/layers/particleLayer.ts";
import { exportSnapshot, importSnapshot } from "../src/lib/scenario/io/snapshots.ts";

test("projection keeps antimeridian particles together and skips invalid positions", () => {
    const positions = new Float32Array([179.9, 0, -179.9, 0, NaN, 45]);
    const output = new Float32Array(positions.length);
    const result = projectParticles(positions, output);
    assert.equal(result.count, 2);
    assert.ok(result.maxX - result.minX < 0.001);
    assert.equal(result.originY, 0.5);
    assert.ok(Math.abs(output[2] - (result.maxX - result.minX)) < 1e-9);
});

test("projection retains submeter offsets at high zoom", () => {
    const positions = new Float32Array([5, 60, 5.000001, 60.000004]);
    const output = new Float32Array(positions.length);
    const { originX, originY } = projectParticles(positions, output);
    const lon = (originX + output[2]) * 360 - 180;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (originY + output[3])))) * 180 / Math.PI;
    assert.ok(Math.abs(lon - positions[2]) < 1e-10);
    assert.ok(Math.abs(lat - positions[3]) < 1e-10);
});

test("snapshot roundtrip preserves individual masses and excludes heatmaps", () => {
    const snapshot = {
        day: 2, dateStr: "2026-11-06 00:00:00",
        activePositions: new Float32Array([179.9, 60, -179.9, 61]),
        strandedPositions: new Float32Array([5, 60]),
        activeMasses: new Float32Array([0.125, 0.875]),
        strandedMasses: new Float32Array([0.5]),
        activeIds: new Uint32Array([0, 2]),
        strandedIds: new Uint32Array([1]),
        activeBirthDays: new Float32Array([0, 0.5]),
        strandedBirthDays: new Float32Array([0.25]),
        stats: { activeParticles: "2", stranded: "33.3", emulsified: "0", evaporated: "0", totalMass: "1" },
    };
    const file = JSON.parse(JSON.stringify(exportSnapshot(snapshot)));
    assert.equal(file.geometry.geometries[0].type, "MultiPoint");
    assert.equal(file.geometry.geometries[1].coordinates.length, 1);
    assert.deepEqual(importSnapshot(file), snapshot);
    assert.equal("heatmap" in file.properties, false);
    file.geometry.geometries[0].coordinates = [];
    file.properties.activeMasses = [];
    file.properties.activeIds = [];
    file.properties.activeBirthDays = [];
    assert.equal(importSnapshot(file).activePositions.length, 0);
});

test("legacy snapshots estimate masses and discard stored heatmaps", () => {
    const feature: any = {
        properties: { day: 0, date: "", stats: { totalMass: "1" }, heatmap: { legacy: true } },
        geometry: { geometries: [{ coordinates: [[5, 60], [6, 61]] }, { coordinates: [[7, 62]] }] },
    };
    const snapshot = importSnapshot(feature, 0.75);
    assert.deepEqual([...snapshot.activeMasses], [0.5, 0.5]);
    assert.deepEqual([...snapshot.strandedMasses], [0.75]);
    assert.equal("heatmapGeojson" in snapshot, false);
    assert.equal(snapshot.activeIds, null);
    assert.equal(snapshot.strandedIds, null);
    assert.deepEqual([...importSnapshot(feature, 1, true).activeMasses], [1, 1]);
});

test("snapshot import rejects mismatched, negative and invalid masses", () => {
    for (const masses of [[], [-1], [NaN], [Infinity], [1e40], [null], ["1"]]) {
        assert.throws(() => importSnapshot({
            properties: { activeMasses: masses, strandedMasses: [] },
            geometry: { geometries: [{ coordinates: [[5, 60]] }, { coordinates: [] }] },
        } as any), /Invalid particle masses/);
    }
});

test("snapshot import rejects invalid coordinates", () => {
    assert.throws(() => importSnapshot({
        properties: {}, geometry: { geometries: [{ coordinates: [[null, 60]] }, { coordinates: [] }] },
    } as any), /Invalid particle coordinates/);
});

test("snapshot import rejects invalid or future particle release times", () => {
    for (const births of [[-1], [3], [NaN], [null], []]) {
        assert.throws(() => importSnapshot({
            properties: { day: 2, activeBirthDays: births },
            geometry: { geometries: [{ coordinates: [[5, 60]] }, { coordinates: [] }] },
        } as any), /Invalid particle birth times/);
    }
});

test("snapshot import rejects duplicate, unsorted, incomplete or invalid IDs", () => {
    for (const ids of [[0, 0], [2, 1], [-1, 2], [0.5, 2], [0, 0x100000000], [0], ["0", 2]]) {
        assert.throws(() => importSnapshot({
            properties: { activeIds: ids, strandedIds: [] },
            geometry: { geometries: [{ coordinates: [[5, 60], [6, 61]] }, { coordinates: [] }] },
        } as any), /Invalid particle IDs/);
    }
    const feature: any = {
        properties: { activeIds: [0], strandedIds: [0] },
        geometry: { geometries: [{ coordinates: [[5, 60]] }, { coordinates: [[6, 61]] }] },
    };
    assert.throws(() => importSnapshot(feature), /Duplicate particle IDs/);
    delete feature.properties.strandedIds;
    assert.throws(() => importSnapshot(feature), /Incomplete particle IDs/);
});

// real shader compilation and pixel placement are checked in the browser harness
function environment() {
    const calls = { allocations: 0, uploads: 0, draws: 0, instances: 0, deleted: 0, opacity: 0 };
    const listeners = new Map<string, () => void>();
    let west = -180;
    let east = 540;
    let repeats = true;
    const gl: any = {
        drawingBufferWidth: 1200, drawingBufferHeight: 800,
        createShader: () => ({}), shaderSource() {}, compileShader() {},
        getShaderParameter: () => true, deleteShader() {},
        createProgram: () => ({}), attachShader() {}, linkProgram() {},
        getProgramParameter: () => true, getUniformLocation: (_program: unknown, name: string) => name,
        createBuffer: () => ({}), bindBuffer() {},
        bufferData: () => calls.allocations++, bufferSubData: () => calls.uploads++,
        createVertexArray: () => ({}), bindVertexArray() {},
        enableVertexAttribArray() {}, vertexAttribPointer() {}, vertexAttribDivisor() {},
        isContextLost: () => false, useProgram() {},
        uniform1f(name: string, value: number) { if (name === "u_opacity") calls.opacity = value; },
        uniform2f() {}, uniform3f() {}, uniformMatrix4fv() {},
        enable() {}, blendEquation() {}, blendFunc() {},
        drawArraysInstanced: (_mode: number, _first: number, _vertices: number, count: number) => {
            calls.draws++;
            calls.instances += count;
        },
        deleteBuffer: () => calls.deleted++, deleteVertexArray: () => calls.deleted++,
        deleteProgram: () => calls.deleted++,
    };
    const map: any = {
        triggerRepaint() {},
        getBounds: () => ({ getWest: () => west, getEast: () => east }),
        getZoom: () => 1, getPitch: () => 0, getRenderWorldCopies: () => repeats,
        getCanvas: () => ({ clientWidth: 1200 }),
        getLayer: () => ({}), isStyleLoaded: () => true, addLayer() {},
        on: (event: string, listener: () => void) => listeners.set(event, listener),
        off: (event: string) => listeners.delete(event),
    };
    return { gl, map, calls, listeners, view: (w: number, e: number, r = true) => {
        west = w; east = e; repeats = r;
    } };
}

const input = { defaultProjectionData: { mainMatrix: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) } };

test("auto opacity follows total particle count consistently when a frame is revisited", () => {
    const { gl, map, calls } = environment();
    const layer = new ParticleLayer();
    const small = new Float32Array(20_000);
    const large = new Float32Array(180_000);
    const empty = new Float32Array();
    layer.onAdd(map, gl);
    layer.setAppearance("#ffffff", "#ff3b14", "auto");
    layer.setPositions(small, empty);
    layer.render(gl, input);
    assert.equal(calls.opacity, 0.7);
    layer.setPositions(large, small);
    layer.render(gl, input);
    const denseOpacity = calls.opacity;
    assert.ok(denseOpacity > 0.2 && denseOpacity < 0.25);
    layer.setPositions(small, large);
    layer.render(gl, input);
    assert.equal(calls.opacity, denseOpacity);
    layer.setAppearance("#ffffff", "#ff3b14", 45);
    layer.render(gl, input);
    assert.equal(calls.opacity, 0.45);
});

test("renderer draws 100k particles per world copy without uploading again on camera movement", () => {
    const { gl, map, calls, view } = environment();
    const layer = new ParticleLayer();
    const active = new Float32Array(200000);
    const empty = new Float32Array();
    layer.onAdd(map, gl);
    layer.setPositions(active, empty);
    layer.render(gl, input);
    assert.equal(calls.instances, 200000);
    assert.equal(calls.uploads, 1);
    const allocations = calls.allocations;
    view(180, 540);
    layer.render(gl, input);
    assert.equal(calls.uploads, 1);
    layer.setPositions(active.slice(), empty);
    layer.render(gl, input);
    assert.equal(calls.uploads, 2);
    assert.equal(calls.allocations, allocations);
    const draws = calls.draws;
    view(180, 540, false);
    layer.render(gl, input);
    assert.equal(calls.draws, draws);
});

test("hidden updates coalesce and reset removes all particle draws", () => {
    const { gl, map, calls } = environment();
    const layer = new ParticleLayer();
    layer.onAdd(map, gl);
    layer.setVisible(false);
    layer.setPositions(new Float32Array([0, 0]), new Float32Array());
    layer.render(gl, input);
    assert.equal(calls.uploads, 0);
    layer.setPositions(new Float32Array([10, 10, 11, 11]), new Float32Array());
    layer.setVisible(true);
    layer.render(gl, input);
    assert.equal(calls.uploads, 1);
    assert.equal(calls.instances, 4);
    const draws = calls.draws;
    layer.clear();
    layer.render(gl, input);
    assert.equal(calls.draws, draws);
});

test("reattaching after a style replacement allocates fresh buffers for playback and new runs", () => {
    const { gl, map, calls } = environment();
    const layer = new ParticleLayer();
    const empty = new Float32Array();
    layer.onAdd(map, gl);
    layer.setPositions(new Float32Array([0, 0, 1, 1]), empty);
    layer.render(gl, input);

    // Whole-style replacement can attach the layer without calling onRemove.
    layer.onAdd(map, gl);
    const allocations = calls.allocations;
    const instances = calls.instances;
    layer.render(gl, input);
    assert.equal(calls.allocations, allocations + 1);
    assert.equal(calls.instances, instances + 4);

    layer.clear();
    layer.render(gl, input);
    assert.equal(calls.instances, instances + 4);
    layer.setPositions(new Float32Array([2, 2]), empty);
    layer.render(gl, input);
    assert.equal(calls.instances, instances + 6);
});

test("context recovery reuploads particles and removal releases resources and listeners", () => {
    const { gl, map, calls, listeners } = environment();
    const layer = new ParticleLayer();
    layer.onAdd(map, gl);
    layer.setPositions(new Float32Array([0, 0]), new Float32Array([10, 10]));
    layer.render(gl, input);
    assert.equal(calls.uploads, 2);
    listeners.get("webglcontextlost")!();
    listeners.get("webglcontextrestored")!();
    layer.render(gl, input);
    assert.equal(calls.uploads, 4);
    layer.onRemove(map, gl);
    assert.equal(listeners.size, 0);
    assert.equal(calls.deleted, 6);
});

test("appearance controls update GPU colors and opacity without uploading positions again", () => {
    const { gl, map, calls } = environment();
    const colors: number[][] = [];
    const uniforms: Record<string, number> = {};
    gl.getUniformLocation = (_program: unknown, name: string) => name;
    gl.uniform1f = (name: string, value: number) => { uniforms[name] = value; };
    gl.uniform3f = (_name: string, r: number, g: number, b: number) => colors.push([r, g, b]);
    const layer = new ParticleLayer();
    layer.onAdd(map, gl);
    layer.setPositions(new Float32Array([0, 0]), new Float32Array([1, 1]));
    layer.render(gl, input);
    const uploads = calls.uploads;
    layer.setAppearance("#00ff00", "#0000ff", 25);
    layer.render(gl, input);
    assert.deepEqual(colors.slice(-2), [[0, 1, 0], [0, 0, 1]]);
    assert.equal(uniforms.u_opacity, 0.25);
    assert.equal(calls.uploads, uploads);
    layer.onRemove(map, gl);
    layer.onAdd(map, gl);
    const before = calls.draws;
    layer.render(gl, input);
    assert.ok(calls.draws > before, "basemap reload keeps particle positions");
});
