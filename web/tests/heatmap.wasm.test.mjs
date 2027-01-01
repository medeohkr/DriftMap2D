import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import init, { ParticleHeatmap, Proteus } from "../src/pkg/proteus_wasm.js";

await init({ module_or_path: readFileSync(new URL("../src/pkg/proteus_wasm_bg.wasm", import.meta.url)) });

test("WASM advances by exact minutes and finishes on the clipped last step", async () => {
    for (const backward of [false, true]) {
        const engine = new Proteus(
            "generic", '{"wind_factor":0,"wind_deflection":0}', "2026-12-31 23:50",
            "[]", 0, 17, "euler", "none", new Float32Array([0, 0]), "global", backward, 1,
        );
        try {
            // An empty ensemble exercises the real engine clock without downloading forcing tiles.
            await engine.step(0);
            assert.equal(engine.has_finished(), false);
            await engine.step(1);
            assert.equal(engine.current_time_str(), backward ? "2026-12-31 23:33" : "2027-01-01 00:07");
            for (let step = 2; step <= 84; step++) await engine.step(step);
            assert.equal(engine.has_finished(), false);
            assert.equal(engine.current_time_str(), backward ? "2026-12-31 00:02" : "2027-01-01 23:38");
            await engine.step(85);
            assert.equal(engine.has_finished(), true);
            const end = backward ? "2026-12-30 23:50" : "2027-01-01 23:50";
            assert.equal(engine.current_time_str(), end);
            await engine.step(86);
            assert.equal(engine.current_time_str(), end);
        } finally {
            engine.free();
        }
    }
});

test("backward WASM seeds the complete ensemble for every tracer module", async () => {
    const releases=JSON.stringify([{lon:5,lat:60,radius:0,schedule:[{amount:0,duration:12},{amount:2,duration:6}]}]);
    const properties={
        generic:{wind_factor:0,wind_deflection:0},
        sar:{downwind:[1,0,0],right:[0,0,0],left:[0,0,0],jibe_probability:0,capsizing:true,capsize_threshold:0,capsize_fraction:0.4,capsize_sigma:1},
        oil:{wind_factor:0,wind_deflection:0,product_type:'test',api:30,density_kgm3:[[900,15]],dynamic_viscosity_cp:[[9,15]],
            interfacial_tension_n_m:[[0.03,15]],sara_mass_fractions:{asphaltenes:0.03},boiling_points_c:[100,400],
            molecular_weights_kg_mol:[0.1,0.3],component_mass_fractions:[0.5,0.5],bullwinkle_fraction:0.05,bulltime:0},
    };
    const create=kind=>new Proteus(kind,JSON.stringify(properties[kind]),
        "2027-01-01 00:10",releases,8,15,"rk4","constant",new Float32Array([0,0]),"global",true,20/1440);
    for(const kind of ['generic','sar','oil']) {
        const engine=create(kind);
        try {
        await engine.step(0);
        const frame=engine.get_particle_frame();
        assert.equal(frame.activeIds.length,8);
        assert.ok(frame.activeBirthDays.every(day=>day===0));
        assert.equal(engine.current_day(),0);
        assert.equal(engine.current_time_str(),"2027-01-01 00:10");
        } finally {engine.free();}
    }
});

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
