import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { EngineWork } from "../src/lib/simulation/engineWork.ts";
import { HeatmapCache } from "../src/lib/visualization/heatmap.ts";
import { ParticleFrameCache } from "../src/lib/visualization/particleFrame.ts";
import { activeParticleColor, displayDefaults, concentrationLevels, paletteColors, contourColorStops, trajectoryColorExpression } from "../src/lib/visualization/displaySettings.ts";
import { SimulationLoop } from "../src/lib/simulation/loop.ts";
import { TrajectoryBufferCache } from "../src/lib/visualization/trajectory.ts";
import { TrajectoryLayer } from "../src/lib/map/layers/trajectoryLayer.ts";

function deferred() {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

// Execute the actual start/reset and validation functions with a deferred WASM
// engine. Only browser, map and network dependencies are replaced.
function loadFunctions(path: string, dependencies: Record<string, unknown>, exports: string[]) {
    const source = stripTypeScriptTypes(readFileSync(new URL(path, import.meta.url), "utf8"))
        .replace(/^import\s[\s\S]*?from\s+["'][^"']+["'];\s*/gm, "")
        .replace(/^export /gm, "");
    return new Function(...Object.keys(dependencies), source + `\nreturn {${exports.join(",")}};`)(...Object.values(dependencies));
}

function fixture(options: { frames?: { active: number; stranded: number }[]; days?: number; finalStep?: number } = {}) {
    const engineWork = new EngineWork();
    const step = deferred();
    let constructions = 0;
    let constructionArgs: unknown[] = [];
    let landReads = 0;
    class Proteus {
        constructor(...args: unknown[]) { constructions++; constructionArgs=args; }
        lastStep = 0;
        async step(index: number) {
            await step.promise;
            this.lastStep = index;
        }
        has_finished() { return this.lastStep >= (options.finalStep ?? 0); }
        computation_time_ms() { return 12; }
        current_day() { return 0; }
        current_time_str() { return "2026-11-29 00:00:00"; }
        is_on_land() {
            assert.equal(engineWork.isBusy(this), false, "Rust must not be read while borrowed");
            landReads++;
            return false;
        }
    }
    const simulation = {
        proteus: new Proteus(), simulationVersion: 0, simulationActive: false,
        simulationRunning: false, stepInFlight: false, stepCount: 0, computationTimeMs: null as number | null,
    };
    const config = { forcingModel: "global", diffusionCoeffs: [10, 0.1], timeStepMin: 15, particleCount: 10, snapshotInterval: 1 };
    const releaseConfig = { releases: [{ lon: 4.5, lat: 60 }] };
    const visualization = { particleRadius: 1.5, visualizationMode: "particles" };
    const timeline = { playbackMode: false };
    const noop = () => {};
    const toasts: string[] = [];
    const snapshots: number[] = [];
    const showToast = (message: string) => { toasts.push(message); };
    class TestLoop extends SimulationLoop {
        constructor(options: ConstructorParameters<typeof SimulationLoop>[0]) {
            super({ ...options, yieldTask: async () => {} });
        }
    }
    const network = { load: async () => ({}) };
    const { validateSimulationStart } = loadFunctions("../src/lib/simulation/validation.ts", {
        simulation, config, releaseConfig, engineWork, showToast,
        awaitLandmaskPreload: async () => {},
        loadForcingWindow: () => network.load(), getReleasesOutsideDomain: async () => [],
        normalizeLongitude: (lon: number) => lon, utcInputTimestamp: () => 0, validateForcingWindow: noop,
    }, ["validateSimulationStart"]);
    const api = loadFunctions("../src/lib/simulation/controller.ts", {
        simulation, config, visualization, timeline, stats: {}, history: { simulationHistory: [] },
        engineWork, Proteus, SimulationLoop: TestLoop, showToast, validateSimulationStart,
        map: null, zoom: noop, updateReleaseFootprints: noop, cancelMarkerPreloads: noop,
        updateHeatmapVisualization: noop, updateParticleVisualization: noop, updateTrajectoryVisualization: noop,
        updateBoundingBox: noop, updateConcentrationLayer: noop,
        captureSnapshot: () => { snapshots.push(simulation.stepCount); },
        particleLayer: { setRadius: noop, clear: noop }, resetVisualizationCaches: noop,
        getParticleFrame: () => {
            const frame = options.frames?.[simulation.stepCount - 1];
            return frame ? {
                activePositions: new Float32Array(frame.active * 2),
                strandedPositions: new Float32Array(frame.stranded * 2), stats: {},
            } : null;
        },
        clear_preloads: noop, getTotalDays: () => options.days ?? 0,
        startDateTime: () => "", releasesToJson: () => "[]", getTracerJson: () => "{}",
        getCentroidPosition: () => null,
    }, ["startSimulation", "resetSimulation", "simulationStep", "createProteus"]);
    return { ...api, simulation, config, visualization, timeline, toasts, snapshots, engineWork, step, network,
        get constructions() { return constructions; }, get landReads() { return landReads; },
        get constructionArgs() { return constructionArgs; } };
}

test("computation time is cleared before loading and retained after completion until reset", async () => {
    const app = fixture();
    app.simulation.computationTimeMs = 999;
    const starting = app.startSimulation();
    assert.equal(app.simulation.computationTimeMs, null);
    assert.equal(await starting, true);
    const finished = app.simulationStep(app.simulation.simulationVersion);
    app.step.resolve();
    await finished;
    assert.equal(app.timeline.playbackMode, true);
    assert.equal(app.simulation.computationTimeMs, 12);
    await app.resetSimulation();
    assert.equal(app.simulation.computationTimeMs, null);
});

test("engine construction passes backward direction and the positive selected duration", () => {
    const app=fixture({days:2});
    for(const tracerType of ["generic","oil","sar"]) {
        Object.assign(app.config,{direction:"backward",tracerType});
        app.createProteus();
        assert.equal(app.constructionArgs[0],tracerType);
        assert.equal(app.constructionArgs[10],true);
        assert.equal(app.constructionArgs[11],2);
    }
    Object.assign(app.config,{direction:"forward"});
    app.createProteus();
    assert.equal(app.constructionArgs[10],false);
});

test("snapshots store masses without contours and settings regenerate during a borrowed step and playback", () => {
    let busy = false;
    let reads = 0;
    let generations = 0;
    const engine = {
        current_day: () => 0,
        current_time_str: () => "2026-11-29 00:00",
        get_particle_frame() {
            assert.equal(busy, false, "never read a borrowed simulation engine");
            reads++;
            return {
                activePositions: new Float32Array([5, 60, 5.01, 60]),
                strandedPositions: new Float32Array([6, 61]),
                activeMasses: new Float32Array([0.125, 0.875]),
                strandedMasses: new Float32Array([0.5]),
                activeIds: new Uint32Array([0, 2]),
                strandedIds: new Uint32Array([1]),
                summary: new Float64Array([2, 33.3, 0, 0, 1]),
            };
        },
    };
    class ParticleHeatmap {
        generate(_positions: Float32Array, masses: Float32Array, probability: boolean,
            cell: number, smoothing: number, levels: Float32Array) {
            generations++;
            return JSON.stringify({ masses: [...masses], probability, cell, smoothing, levels: [...levels] });
        }
    }
    const visualization = { ...displayDefaults };
    const history = { simulationHistory: [] as any[] };
    const timeline = { playbackMode: false, timelineDay: 0 };
    const api = loadFunctions("../src/lib/visualization/renderer.ts", {
        config: { tracerType: "oil" }, visualization, history, timeline, stats: {},
        simulation: { proteus: engine, stepInFlight: false },
        engineWork: { isBusy: () => busy }, HeatmapCache, ParticleFrameCache, ParticleHeatmap, TrajectoryBufferCache, TrajectoryLayer,
        ParticleLayer: class {}, getAverageReleasePosition: () => [5, 60], concentrationLevels,
    }, ["captureSnapshot", "getHeatmapGeojson"]);
    api.captureSnapshot(0);
    assert.equal(generations, 0, "capturing particles must not generate contours");
    const snapshot = history.simulationHistory[0];
    assert.deepEqual([...snapshot.activeMasses], [0.125, 0.875]);
    assert.deepEqual([...snapshot.strandedMasses], [0.5]);
    assert.deepEqual([...snapshot.activeIds], [0, 2]);
    assert.deepEqual([...snapshot.strandedIds], [1]);
    assert.equal("heatmapGeojson" in snapshot, false);

    busy = true;
    visualization.gridSize = 0.02;
    const live = api.getHeatmapGeojson();
    assert.equal(reads, 1, "use the immutable cached frame while the engine is borrowed");
    assert.equal(live.cell, 0.02);
    assert.deepEqual(live.masses, [0.125, 0.875]);

    timeline.playbackMode = true;
    assert.deepEqual(api.getHeatmapGeojson(), live);
    visualization.smoothLevel = 4;
    visualization.concentrationMax = 2;
    const adjusted = api.getHeatmapGeojson();
    assert.equal(adjusted.smoothing, 4);
    assert.notDeepEqual(adjusted.levels, live.levels);
    assert.equal(api.getHeatmapGeojson(), adjusted, "unchanged playback settings reuse contours");
    assert.equal(reads, 1);
    assert.equal(generations, 3);
    assert.deepEqual([...snapshot.activeMasses], [0.125, 0.875]);
});

test("early completion saves the final step, enables playback and shows one toast", async () => {
    const app = fixture({ days: 2, finalStep: 192, frames: [{ active: 10, stranded: 0 }, { active: 0, stranded: 10 }] });
    app.config.snapshotInterval = 10;
    assert.equal(await app.startSimulation(), true);
    const pending = app.simulationStep(app.simulation.simulationVersion);
    app.step.resolve();
    await pending;
    assert.equal(app.simulation.stepCount, 2);
    assert.equal(app.simulation.simulationRunning, false);
    assert.equal(app.timeline.playbackMode, true);
    assert.deepEqual(app.snapshots, [1, 2]);
    assert.deepEqual(app.toasts, ["Simulation finished early: no active particles or pending releases."]);
});

test("zero active particles during a release gap does not finish the simulation", async () => {
    const app = fixture({ days: 2, finalStep: 192, frames: [
        { active: 0, stranded: 0 },
        { active: 0, stranded: 5 },
        { active: 5, stranded: 5 },
        { active: 0, stranded: 10 },
    ] });
    assert.equal(await app.startSimulation(), true);
    const pending = app.simulationStep(app.simulation.simulationVersion);
    app.step.resolve();
    await pending;
    assert.equal(app.simulation.stepCount, 4);
    assert.equal(app.toasts.length, 1);
    assert.equal(app.timeline.playbackMode, true);
});

test("completion at the selected end time does not show the early completion toast", async () => {
    const app = fixture({ frames: [{ active: 0, stranded: 10 }] });
    assert.equal(await app.startSimulation(), true);
    const pending = app.simulationStep(app.simulation.simulationVersion);
    app.step.resolve();
    await pending;
    assert.equal(app.simulation.stepCount, 1);
    assert.equal(app.timeline.playbackMode, true);
    assert.deepEqual(app.toasts, []);
});

test("the browser waits for the engine's partial final step and saves that snapshot", async () => {
    const app = fixture({ days: 1, finalStep: 85 });
    app.config.timeStepMin = 17;
    app.config.snapshotInterval = 10;
    assert.equal(await app.startSimulation(), true);
    const pending = app.simulationStep(app.simulation.simulationVersion);
    app.step.resolve();
    await pending;
    assert.equal(app.simulation.stepCount, 86); // Includes the initial step-zero frame.
    assert.deepEqual(app.snapshots.slice(-2), [81, 86]);
    assert.equal(app.timeline.playbackMode, true);
    assert.deepEqual(app.toasts, []);
});

test("reset during an old tile-loading step keeps startup blocked until the borrow ends", async () => {
    const app = fixture();
    assert.equal(await app.startSimulation(), true);
    const pending = app.simulationStep(app.simulation.simulationVersion);
    const oldEngine = app.simulation.proteus;
    await app.resetSimulation();
    assert.equal(app.simulation.stepInFlight, true);
    assert.equal(await app.startSimulation(), false);
    assert.equal(app.simulation.proteus, oldEngine);
    assert.equal(app.landReads, 1);
    app.step.resolve();
    await pending;
    assert.equal(app.simulation.stepInFlight, false);
    assert.equal(app.engineWork.busy, false);
    assert.equal(await app.startSimulation(), true);
    assert.notEqual(app.simulation.proteus, oldEngine);
    await app.resetSimulation();
});

test("landmask loading blocks startup without reading or replacing the engine", async () => {
    const app = fixture();
    const gate = deferred();
    const loading = app.engineWork.run(app.simulation.proteus, () => gate.promise);
    const before = app.constructions;
    assert.equal(await app.startSimulation(), false);
    assert.equal(app.constructions, before);
    assert.equal(app.landReads, 0);
    gate.resolve();
    await loading;
});

test("a preload starting during network validation is caught before is_on_land", async () => {
    const app = fixture();
    const network = deferred();
    app.network.load = async () => { await network.promise; return {}; };
    const starting = app.startSimulation();
    const tiles = deferred();
    const loading = app.engineWork.run(app.simulation.proteus, () => tiles.promise);
    network.resolve();
    assert.equal(await starting, false);
    assert.equal(app.landReads, 0);
    tiles.resolve();
    await loading;
});

test("failed old requests release waiters and cannot leave startup permanently blocked", async () => {
    const work = new EngineWork();
    const engine = {};
    const gate = deferred();
    const loading = work.run(engine, () => gate.promise);
    const failure = assert.rejects(loading, /tile failed/);
    let idle = false;
    const waiting = work.waitForIdle(engine).then(() => { idle = true; });
    assert.equal(idle, false);
    let overlapped = false;
    await assert.rejects(work.run(engine, async () => { overlapped = true; }), /still loading/);
    assert.equal(overlapped, false);
    gate.reject(new Error("tile failed"));
    await failure;
    await waiting;
    assert.equal(work.busy, false);
    assert.equal(idle, true);
    assert.equal(await work.run(engine, async () => 42), 42);
});

test("reset discards a marker preload already waiting for an old simulation step", async () => {
    const engineWork = new EngineWork();
    const step = deferred();
    const calls: number[][] = [];
    const engine = { load_landmask_tiles: async (positions: Float32Array) => { calls.push([...positions]); } };
    const pending = engineWork.run(engine, () => step.promise);
    const api = loadFunctions("../src/lib/map/controller.ts", {
        engineWork, simulation: { proteus: engine, simulationActive: false },
        cancel_marker_preloads: () => {},
    }, ["queueLandmaskPreload", "cancelMarkerPreloads", "get busy() { return landmaskPreloadInFlight; }"]);
    api.queueLandmaskPreload(new Float32Array([4.5, 60]));
    api.cancelMarkerPreloads();
    step.resolve();
    await pending;
    for (let i = 0; i < 10; i++) await Promise.resolve();
    assert.equal(api.busy, false);
    assert.deepEqual(calls, []);
});

test("rapid marker changes preload only the latest queued location after an engine borrow", async () => {
    const engineWork = new EngineWork();
    const step = deferred();
    const calls: number[][] = [];
    const engine = { load_landmask_tiles: async (positions: Float32Array) => { calls.push([...positions]); } };
    const pending = engineWork.run(engine, () => step.promise);
    const api = loadFunctions("../src/lib/map/controller.ts", {
        engineWork, simulation: { proteus: engine, simulationActive: false },
        cancel_marker_preloads: () => {},
    }, ["queueLandmaskPreload", "cancelMarkerPreloads", "get busy() { return landmaskPreloadInFlight; }"]);
    for (const longitude of [1, 2, 3]) {
        api.cancelMarkerPreloads();
        api.queueLandmaskPreload(new Float32Array([longitude, 60]));
    }
    step.resolve();
    await pending;
    for (let i = 0; i < 10; i++) await Promise.resolve();
    assert.equal(api.busy, false);
    assert.deepEqual(calls, [[3, 60]]);
});

test("validation after reset reloads the current landmask even while cancellation is settling", async () => {
    const engineWork = new EngineWork();
    const step = deferred();
    const calls: number[][] = [];
    const engine = { load_landmask_tiles: async (positions: Float32Array) => { calls.push([...positions]); } };
    const pending = engineWork.run(engine, () => step.promise);
    const api = loadFunctions("../src/lib/map/controller.ts", {
        engineWork, simulation: { proteus: engine, simulationActive: false },
        cancel_marker_preloads: () => {}, getReleasePositions: () => [-125, 48],
    }, ["queueLandmaskPreload", "cancelMarkerPreloads", "awaitLandmaskPreload"]);
    api.queueLandmaskPreload(new Float32Array([4.5, 60]));
    api.cancelMarkerPreloads();
    const validating = api.awaitLandmaskPreload();
    step.resolve();
    await pending;
    await validating;
    assert.deepEqual(calls, [[-125, 48]]);
});

test("a style reload after reset does not read particles from the old engine", () => {
    let styleLoaded: () => void = () => {};
    let engineReads = 0;
    const drawn: number[][] = [];
    const noop = () => {};
    const simulation = {
        simulationActive: false,
        proteus: {
            current_day: () => 0,
            get_particle_frame() {
                engineReads++;
                return {
                    activePositions: new Float32Array([10, 20]),
                    strandedPositions: new Float32Array(),
                    activeMasses: new Float32Array([1]),
                    strandedMasses: new Float32Array(),
                    boundingBox: new Float32Array(),
                    summary: new Float64Array(5),
                };
            },
        },
    };
    class ParticleLayer {
        setRadius = noop;
        setAppearance = noop;
        setVisible = noop;
        setPositions(positions: Float32Array) { drawn.push([...positions]); }
    }
    const particleLayer = new ParticleLayer();
    const { initGridLayer } = loadFunctions("../src/lib/visualization/renderer.ts", {
        map: {
            on: (_event: string, callback: () => void) => { styleLoaded = callback; },
            getSource: () => undefined, getLayer: () => true,
            addSource: noop, addLayer: noop, setPaintProperty: noop, setLayoutProperty: noop,
        },
        config: { tracerType: "sar" }, timeline: { playbackMode: false }, simulation, stats: {},
        visualization: { ...displayDefaults, visualizationMode: "particles", probabilityLevels: [0.5, 0.95] },
        activeParticleColor, paletteColors, contourColorStops: () => [],
        trajectoryColorExpression, getTotalDays: () => 2,
        ParticleLayer, particleLayer, HeatmapCache, ParticleFrameCache, TrajectoryBufferCache, TrajectoryLayer, engineWork: new EngineWork(),
    }, ["initGridLayer"]);
    initGridLayer();
    styleLoaded();
    assert.equal(engineReads, 0);
    assert.deepEqual(drawn, []);

    simulation.simulationActive = true;
    styleLoaded();
    assert.equal(engineReads, 1);
    assert.deepEqual(drawn, [[10, 20]]);
});

test("custom trajectory layers follow playback, appearance, style reload and reset without GeoJSON", () => {
    const layers = new Map<string, any>(), sources = new Map<string, any>();
    let styleLoaded = () => {};
    class ParticleLayer {
        id: string;
        visible = true;
        positions = new Float32Array();
        appearance: unknown[] = [];
        constructor(id = "particles") { this.id = id; }
        radius = 0;
        setRadius(value: number) { this.radius = value; }
        setAppearance(...args: unknown[]) { this.appearance = args; }
        setPositions(active: Float32Array) { this.positions = active; }
        setVisible(value: boolean) { this.visible = value; }
        clear() { this.positions = new Float32Array(); }
    }
    class TestTrajectoryLayer {
        id = "trajectory-lines";
        type = "custom";
        visible = false;
        segments: any = null;
        time = 0;
        appearance: unknown[] = [];
        setData(segments: unknown, _tips: unknown, time: number) { this.segments = segments; this.time = time; }
        setVisible(value: boolean) { this.visible = value; }
        setAppearance(...args: unknown[]) { this.appearance = args; }
        clear() { this.segments = null; }
    }
    const particleLayer = new ParticleLayer();
    const visualization = { ...displayDefaults, visualizationMode: "particles", releaseFilter: null as number | null,
        activeProbabilityShare: null as number | null };
    const timeline = { playbackMode: true, timelineDay: 1 };
    const stats = { activeParticles: "" };
    const config = { tracerType: "generic", particleCount: 2 };
    const history = { particleReleaseIndices: new Uint32Array([0, 1, 1]), simulationHistory: [0, 1].map(x => ({ day: x,
        activeIds: new Uint32Array([0, 1]), strandedIds: new Uint32Array([2]),
        activePositions: new Float32Array([x, 0, 10+x, 0]), strandedPositions: new Float32Array([11, 0]),
        activeMasses: new Float32Array([1, 1]), strandedMasses: new Float32Array([1]),
        stats: { activeParticles: "2" }, releaseStats: [{ activeParticles: "1" }, { activeParticles: "1" }],
    })) };
    let heatmapPositions: number[] = [];
    let heatmapLevels: number[] = [];
    class ParticleHeatmap {
        free() {}
        generate(positions: Float32Array, _masses: Float32Array, _probability: boolean,
            _cell: number, _smoothing: number, levels: Float32Array) {
            heatmapPositions = [...positions];
            heatmapLevels = [...levels];
            return '{"type":"FeatureCollection","features":[]}';
        }
    }
    const api = loadFunctions("../src/lib/visualization/renderer.ts", {
        map: {
            on: (_event: string, callback: () => void) => { styleLoaded = callback; },
            getSource: (id: string) => sources.get(id), getLayer: (id: string) => layers.get(id),
            addSource: (id: string, source: any) => sources.set(id, { ...source, setData(data: any) { this.data = data; } }),
            addLayer: (layer: any) => layers.set(layer.id, layer),
            setPaintProperty: (id: string, name: string, value: unknown) => { layers.get(id).paint[name] = value; },
            setLayoutProperty: (id: string, name: string, value: unknown) => {
                const layer = layers.get(id); layer.layout ??= {}; layer.layout[name] = value;
            },
        },
        simulation: { simulationActive: true, proteus: null }, config, releaseConfig: { releases: [{lat: 0}, {lat: 0}] },
        visualization, timeline, history, stats, ParticleLayer, particleLayer, HeatmapCache, ParticleFrameCache, ParticleHeatmap,
        TrajectoryBufferCache, TrajectoryLayer: TestTrajectoryLayer,
        activeParticleColor, concentrationLevels, paletteColors, contourColorStops,
        getTotalDays: () => 2, getAverageReleasePosition: () => [5, 60],
    }, ["initGridLayer", "toggleTrajectoryMode", "toggleParticleMode", "toggleVisualizationMode",
        "updateTrajectoryVisualization", "updateParticleAppearance", "updateSnapshotVisualization",
        "resetVisualizationCaches", "particleLayer", "trajectoryLayer", "trajectoryDots"]);
    api.initGridLayer(); styleLoaded(); api.toggleTrajectoryMode();
    const lines = api.trajectoryLayer, dots = api.trajectoryDots;
    assert.equal(lines.type, "custom");
    assert.equal(lines.visible, true);
    assert.equal(dots.visible, true);
    assert.equal(sources.has("trajectories"), false);
    assert.equal(sources.has("trajectory-positions"), false);
    assert.equal(lines.segments.count, 2);
    assert.deepEqual([...dots.positions], [1, 0, 11, 0]);
    assert.equal(api.particleLayer.visible, false);
    const geometry = lines.segments;
    visualization.trajectoryPalette = "purple";
    visualization.trajectoryThickness = 4;
    visualization.trajectoryOpacity = 40;
    api.updateTrajectoryVisualization();
    assert.equal(lines.segments, geometry);
    assert.deepEqual(lines.appearance, [paletteColors("purple", 4), 4, 0.4, 2]);
    assert.equal(dots.radius, 3);
    visualization.particleColorMode = "custom";
    visualization.particleColor = "#22d3ee";
    visualization.strandedColor = "#ffcc00";
    api.updateParticleAppearance();
    assert.deepEqual(dots.appearance, ["#22d3ee", "#ffcc00", 100]);
    visualization.particleColorMode = "auto";
    visualization.mapStyle = "light";
    api.updateParticleAppearance();
    assert.deepEqual(dots.appearance, ["#000000", "#ffcc00", 100]);
    timeline.timelineDay = 0; api.updateSnapshotVisualization();
    assert.equal(lines.segments, geometry, "seeking retains GPU geometry");
    assert.equal(lines.time, 0);
    assert.deepEqual([...dots.positions], [0, 0, 10, 0]);
    visualization.releaseFilter = 1;
    api.updateSnapshotVisualization();
    assert.deepEqual([...dots.positions], [10, 0], "trajectory mode uses the selected release");
    assert.equal(lines.segments.count, 1);
    assert.equal(stats.activeParticles, "1");
    api.toggleParticleMode();
    assert.deepEqual([...api.particleLayer.positions], [10, 0], "particle mode uses the selected release");
    visualization.visualizationMode = "heatmap";
    api.updateSnapshotVisualization();
    assert.deepEqual(heatmapPositions, [10, 0], "heatmap generation uses the selected release");
    config.tracerType = "sar";
    api.updateSnapshotVisualization();
    assert.equal(visualization.activeProbabilityShare, 0.5, "the isolated release is only 50% active");
    assert.deepEqual(heatmapLevels, displayDefaults.probabilityLevels.map(Math.fround),
        "the reference scales the labels while retaining all contour bands");
    config.tracerType = "generic";
    visualization.releaseFilter = null;
    api.toggleTrajectoryMode();
    api.updateSnapshotVisualization();
    assert.equal(stats.activeParticles, "2");
    visualization.maxTrajectoryLines = 1; api.updateTrajectoryVisualization();
    assert.equal(lines.segments.count, 1);
    layers.clear(); sources.clear(); styleLoaded();
    assert.equal(lines.visible, true);
    assert.equal(layers.get("trajectory-dots"), dots);
    api.resetVisualizationCaches();
    assert.equal(lines.segments, null);
    assert.equal(dots.positions.length, 0);
    api.toggleParticleMode();
    assert.equal(api.particleLayer.visible, true);
    assert.equal(lines.visible, false);
    assert.equal(dots.visible, false);
    visualization.visualizationMode = "heatmap"; api.toggleVisualizationMode();
    assert.equal(layers.get("concentration-fill").layout.visibility, "visible");
    assert.equal(lines.visible, false);
});
