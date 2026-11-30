import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import init, { ParticleHeatmap, Proteus } from "../src/pkg/proteus_wasm.js";

await init({ module_or_path: readFileSync(new URL("../src/pkg/proteus_wasm_bg.wasm", import.meta.url)) });

test("WASM frames export owned masses and saved particles reproduce live heatmaps", async () => {
    const engine = new Proteus("generic", '{"wind_factor":0,"wind_deflection":0}',
        "2026-11-29 00:00", JSON.stringify([{ lon: 5, lat: 60, radius: 0, schedule: [{ amount: 2, duration: 0 }] }]),
        4, 15, "euler", "none", new Float32Array([0, 0]), "global");
    const heatmap = new ParticleHeatmap();
    try {
        await engine.step(0); // Initial seeding requires no network requests.
        const frame = engine.get_particle_frame();
        assert.deepEqual([...frame.activeMasses], [0.5, 0.5, 0.5, 0.5]);
        assert.deepEqual([...frame.activeIds], [0, 1, 2, 3]);
        assert.deepEqual([...frame.activeBirthDays], [0, 0, 0, 0]);
        assert.equal(frame.strandedBirthDays.length, 0);
        assert.equal(frame.strandedIds.length, 0);
        assert.equal(frame.strandedMasses.length, 0);
        const levels = new Float32Array([0.1, 0.5]);
        assert.equal(heatmap.generate(frame.activePositions, frame.activeMasses, false, 0.01, 2, levels),
            engine.generate_heatmap(0.01, 2, levels));
        frame.activeMasses[0] = 0;
        frame.activeIds[0] = 999;
        frame.activeBirthDays[0] = 999;
        assert.equal(engine.get_particle_frame().activeMasses[0], 0.5);
        assert.equal(engine.get_particle_frame().activeIds[0], 0);
        assert.equal(engine.get_particle_frame().activeBirthDays[0], 0);
    } finally {
        heatmap.free();
        engine.free();
    }
});

test("WASM contours react to individual mass, grid, smoothing and levels", () => {
    const heatmap = new ParticleHeatmap();
    const positions = new Float32Array([5, 60, 5.04, 60.03]);
    const masses = new Float32Array([0.1, 2]);
    const levels = new Float32Array([0.05, 0.1]);
    try {
        const original = heatmap.generate(positions, masses, false, 0.01, 1, levels);
        assert.ok(JSON.parse(original).features.length > 0);
        assert.notEqual(heatmap.generate(positions, new Float32Array([2, 0.1]), false, 0.01, 1, levels), original);
        assert.notEqual(heatmap.generate(positions, masses, false, 0.02, 1, levels), original);
        assert.notEqual(heatmap.generate(positions, masses, false, 0.01, 2, levels), original);
        assert.notEqual(heatmap.generate(positions, masses, false, 0.01, 1, new Float32Array([0.2])), original);
        assert.deepEqual(JSON.parse(heatmap.generate(new Float32Array(), new Float32Array(), false, 0.01, 2, levels)).features, []);
    } finally {
        heatmap.free();
    }
});

test("WASM rejects invalid particle data and grid settings", () => {
    const heatmap = new ParticleHeatmap();
    const positions = new Float32Array([5, 60]);
    const levels = new Float32Array([0.1]);
    try {
        for (const masses of [new Float32Array(), new Float32Array([-1]), new Float32Array([NaN])]) {
            assert.throws(() => heatmap.generate(positions, masses, false, 0.01, 2, levels), /Invalid heatmap particle/);
        }
        assert.throws(() => heatmap.generate(positions, new Float32Array([1]), false, 0, 2, levels), /Invalid heatmap grid/);
    } finally {
        heatmap.free();
    }
});
