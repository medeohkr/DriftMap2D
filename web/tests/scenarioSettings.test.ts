import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { createDefaultScenario, createDefaultRelease, createDefaultSchedule, readScenarioSettings,
    scenarioDefaults, releaseLocations, createModuleProfiles, moduleGroup } from "../src/lib/scenario/settings.ts";
import { DISPLAY_STORAGE_KEY, displayDefaults, readDisplayPreferences, pickDisplayPreferences } from "../src/lib/visualization/displaySettings.ts";
import { getReleaseColor, resetReleaseColors } from "../src/lib/map/releaseColors.ts";
import { exportSnapshot, importSnapshot } from "../src/lib/scenario/io/snapshots.ts";

const today = new Date("2026-11-29T23:59:00Z");

function load(path: string, dependencies: Record<string, unknown>, names: string[]) {
    const source = stripTypeScriptTypes(readFileSync(new URL(path, import.meta.url), "utf8"))
        .replace(/^import\s[\s\S]*?from\s+["'][^"']+["'];\s*/gm, "").replace(/^export /gm, "");
    return new Function(...Object.keys(dependencies), source + `\nreturn {${names.join(",")}};`)(...Object.values(dependencies));
}

function fixture() {
    const defaults = { $state: (v: unknown) => v, createDefaultScenario: (date = today) => createDefaultScenario(date),
        createDefaultRelease, createDefaultSchedule, createModuleProfiles, moduleGroup };
    const initialConfig = load("../src/lib/stores/config.svelte.ts", defaults, ["config", "simulationTimeState"]);
    const stores = {
        ...initialConfig,
        ...load("../src/lib/stores/releases.svelte.ts", { ...defaults, config: initialConfig.config }, ["releaseConfig"]),
        ...load("../src/lib/stores/oil-overrides.svelte.ts", defaults, ["oilOverrides"]),
        ...load("../src/lib/stores/object-overrides.svelte.ts", defaults, ["objectOverrides"]),
        ...load("../src/lib/stores/generic-overrides.svelte.ts", defaults, ["genericOverrides"]),
        simulation: { simulationActive: false }, visualization: { ...displayDefaults, visualizationMode: "particles" },
        history: { simulationHistory: [] }, timeline: { playbackMode: false },
    };
    const state = load("../src/lib/scenario/state.ts", { ...stores, ...defaults, resetReleaseColors },
        ["resetScenarioConfig", "applyScenarioSettings", "switchScenarioModule", "getModuleProfiles"]);
    const { getCurrentConfig } = load("../src/lib/scenario/io/exportScenario.ts", { ...stores, ...state, pickDisplayPreferences,
        getTotalDays: () => (Date.parse(`${stores.config.endDate}T${stores.config.endTime}Z`) -
            Date.parse(`${stores.config.startDate}T${stores.config.startTime}Z`)) / 86400000,
    }, ["getCurrentConfig"]);
    const toasts: string[] = [];
    let resets = 0;
    const imported = load("../src/lib/scenario/io/importScenario.ts", { ...stores, ...state, readScenarioSettings, readDisplayPreferences, importSnapshot,
        showToast: (message: string) => toasts.push(message),
        resetSimulation: async () => { resets++; stores.simulation.simulationActive = false; },
        zoom() {}, updateReleaseFootprints() {}, updateConcentrationLayer() {}, console: { error() {} },
    }, ["applyConfig", "importScenario", "loadSnapshots"]);
    return { ...stores, ...state, ...imported, getCurrentConfig, toasts, get resets() { return resets; } };
}

test("saved release membership and statistics survive playback import, including legacy files", () => {
    const app = fixture();
    app.releaseConfig.addRelease({});
    const active = { activeParticles: "1", stranded: "0.0", evaporated: "0.0", emulsified: "0.0", totalMass: "1.0" };
    const stranded = { ...active, activeParticles: "0", stranded: "100.0", totalMass: "0.0" };
    const feature = exportSnapshot({
        day: 0, dateStr: "", stats: active, releaseStats: [active, stranded],
        activePositions: new Float32Array([5, 60]), strandedPositions: new Float32Array([6, 61]),
        activeMasses: new Float32Array([1]), strandedMasses: new Float32Array([1]),
        activeIds: new Uint32Array([0]), strandedIds: new Uint32Array([1]),
        activeBirthDays: null, strandedBirthDays: null,
    });
    app.loadSnapshots(JSON.parse(JSON.stringify({ properties: { particleReleaseIndices: [0, 1] }, features: [feature] })));
    assert.deepEqual(app.history.particleReleaseIndices, new Uint32Array([0, 1]));
    assert.deepEqual(app.history.simulationHistory[0].releaseStats, [active, stranded]);
    assert.throws(() => app.loadSnapshots({ properties: { particleReleaseIndices: [0] }, features: [feature] }), /release information/);
    app.loadSnapshots({ properties: {}, features: [feature] });
    assert.equal(app.history.particleReleaseIndices, undefined);
    assert.equal(app.history.simulationHistory.length, 1);
});

test("release colors follow the original palette and reset when a scenario is replaced", () => {
    const app = fixture();
    app.resetScenarioConfig(today);
    const first = app.releaseConfig.activeRelease;
    app.releaseConfig.addRelease({});
    const second = app.releaseConfig.activeRelease;
    assert.equal(getReleaseColor(first), "hsl(220 40% 35%)");
    assert.equal(getReleaseColor(second), "hsl(270 40% 35%)");
    const scenario = app.getCurrentConfig();
    app.releaseConfig.removeRelease(0);
    assert.equal(getReleaseColor(second), "hsl(270 40% 35%)");
    app.releaseConfig.addRelease({});
    assert.equal(getReleaseColor(app.releaseConfig.activeRelease), "hsl(320 40% 35%)");

    app.applyConfig(scenario);
    assert.deepEqual(app.releaseConfig.releases.map(getReleaseColor), ["hsl(220 40% 35%)", "hsl(270 40% 35%)"]);
    app.resetScenarioConfig(today);
    assert.equal(getReleaseColor(app.releaseConfig.activeRelease), "hsl(220 40% 35%)");
});

test("default scenarios use fresh nested values and calculate dates at creation time", () => {
    const original = structuredClone(scenarioDefaults);
    const first = createDefaultScenario(today);
    first.diffusionCoeffs[0] = 99;
    first.releases[0].schedule[0].amount = 999;
    first.oil.id = "changed";
    const next = createDefaultScenario(new Date("2026-11-30T00:01:00Z"));
    assert.equal(next.startDate, "2026-11-30");
    assert.equal(next.endDate, "2026-12-02");
    assert.deepEqual(next.diffusionCoeffs, scenarioDefaults.diffusionCoeffs);
    assert.deepEqual(scenarioDefaults, original);
    assert.notEqual(first.releases[0].schedule, next.releases[0].schedule);
});

test("partial older configs get missing fields while retaining explicit dates and settings", () => {
    assert.deepEqual(readScenarioSettings(undefined, today), createDefaultScenario(today));
    const sar = readScenarioSettings({ tracerType: "sar", forcingModel: "norkyst" }, today);
    assert.deepEqual(sar.diffusionCoeffs, [0, 0]);
    assert.equal(sar.releases[0].schedule[0].duration, 0);
    assert.equal(sar.releases[0].lat, releaseLocations.norkyst.lat);
    const dated = readScenarioSettings({ startDate: "2024-02-28", startTime: "12:30" }, today);
    assert.equal(dated.endDate, "2024-03-01");
    assert.equal(dated.endTime, "12:30");
    const explicit = readScenarioSettings({ startDate: "2024-01-01", endDate: "2024-01-05", totalDays: 2,
        oil: { id: "custom", windDeflection: null, deflectionScheme: "samuels" }, sar: { id: "custom object" } }, today);
    assert.equal(explicit.totalDays, 4, "dates determine the interval when the cached duration is stale");
    assert.equal(explicit.sar.query, "custom object");
    assert.equal(explicit.oil.windDeflection, null);
    const profileOnly = readScenarioSettings({ tracerType: "sar", moduleProfiles: {
        sar: { diffusionCoeffs: [3, 0.2], schedules: [[{ amount: 5, duration: 0 }]] },
    } }, today);
    assert.deepEqual(profileOnly.diffusionCoeffs, [3, 0.2]);
    assert.equal(profileOnly.releases[0].schedule[0].amount, 5);
});

test("invalid provided settings are rejected instead of silently replaced", () => {
    for (const value of [null, [], { particleCount: 0 }, { particleCount: 1.5 }, { timeStepMin: 0 },
        { timeStepMin: NaN }, { snapshotInterval: 0 }, { snapshotInterval: 1.5 }, { snapshotInterval: 1001 },
        { snapshotInterval: null }, { forcingModel: "unknown" }, { advectionScheme: "unknown" },
        { startDate: "2026-02-30" }, { startTime: "24:00" }, { endDate: "2020-01-01" },
        { diffusionCoeffs: [1] }, { diffusionCoeffs: [-1, 0] }, { generic: { windFactor: 101 } },
        { oil: { emulOnset: "unknown" } }, { sar: { capsizing: "false" } }, { releases: [] },
        { releases: [{ lat: 91 }] }, { releases: [{ radius: -1 }] }, { releases: [{ schedule: null }] },
        { releases: [{ schedule: [] }] }, { releases: [{ schedule: [{ duration: -1 }] }] }]) {
        assert.throws(() => readScenarioSettings(value, today), /Invalid scenario setting/);
    }
});

test("snapshot interval belongs to the scenario and imports from its legacy display location", () => {
    const app = fixture();
    app.applyConfig({ visualization: { snapshotInterval: 7 } });
    assert.equal(app.config.snapshotInterval, 7);
    const exported = app.getCurrentConfig();
    assert.equal(exported.snapshotInterval, 7);
    assert.equal("snapshotInterval" in exported.visualization, false);
    app.applyConfig({ snapshotInterval: 3, visualization: { snapshotInterval: 7 } });
    assert.equal(app.config.snapshotInterval, 3);
    app.resetScenarioConfig(today);
    assert.equal(app.config.snapshotInterval, 2);
});

test("backward direction persists, defaults forward for older scenarios, and supports every module", () => {
    const app=fixture();
    assert.equal(readScenarioSettings({},today).direction,"forward");
    app.applyConfig({direction:"backward"});
    assert.equal(app.getCurrentConfig().direction,"backward");
    const clocks=load("../src/lib/utils/datetime.ts",{config:app.config},["startDateTime","getTotalDays"]);
    assert.equal(clocks.startDateTime(),`${app.config.endDate} ${app.config.endTime}`);
    assert.equal(clocks.getTotalDays(),2);
    const exported=JSON.parse(JSON.stringify(app.getCurrentConfig()));
    app.resetScenarioConfig(today);app.applyConfig(exported);
    assert.equal(app.config.direction,"backward");
    assert.equal(app.switchScenarioModule("oil"),true);
    assert.equal(app.switchScenarioModule("sar"),true);
    for(const tracerType of ["oil","sar"])
        assert.equal(readScenarioSettings({direction:"backward",tracerType},today).direction,"backward");
    assert.throws(()=>readScenarioSettings({direction:"invalid"},today),/direction/);
    app.config.direction="forward";
    assert.equal(clocks.startDateTime(),`${app.config.startDate} ${app.config.startTime}`);
    assert.equal(app.switchScenarioModule("oil"),true);
});

test("startup and reset share defaults, preserve store methods and leave display preferences intact", () => {
    const app = fixture();
    assert.deepEqual(readScenarioSettings(app.getCurrentConfig(), today), createDefaultScenario(today));
    const config = app.config, releases = app.releaseConfig, oil = app.oilOverrides;
    app.config.diffusionCoeffs[0] = 50;
    app.releaseConfig.releases[0].schedule[0].amount = 999;
    app.oilOverrides.windDeflection = null;
    app.visualization.maxTrajectoryLines = 123;
    const resetDate = new Date("2026-12-01T10:00:00Z");
    assert.equal(app.resetScenarioConfig(resetDate), true);
    assert.equal(app.config, config);
    assert.equal(app.releaseConfig, releases);
    assert.equal(app.oilOverrides, oil);
    assert.equal(app.simulationTimeState.version, 1);
    assert.equal(app.visualization.maxTrajectoryLines, 123);
    assert.deepEqual(readScenarioSettings(app.getCurrentConfig(), resetDate), createDefaultScenario(resetDate));
    app.releaseConfig.addRelease({});
    app.releaseConfig.addInterval({});
    assert.equal(app.releaseConfig.releases.length, 2);
    assert.equal(app.releaseConfig.activeRelease.schedule.length, 2);
    assert.equal(app.releaseConfig.releases[0].schedule.length, 1);
    app.simulation.simulationActive = true;
    const before = app.getCurrentConfig();
    assert.equal(app.resetScenarioConfig(resetDate), false);
    assert.deepEqual(app.getCurrentConfig(), before);
});

test("complete scenario serialization round trips physics, releases, overrides and display settings", () => {
    const app = fixture();
    const configured = { ...createDefaultScenario(today), tracerType: "oil", forcingModel: "norkyst",
        moduleProfiles: undefined,
        particleCount: 12345, timeStepMin: 30, advectionScheme: "rk4", diffusionScheme: "smagorinsky",
        diffusionCoeffs: [43, 0.28], startDate: "2026-11-01", endDate: "2026-11-05",
        releases: [{ lon: 179, lat: 60, radius: 20, schedule: [{ amount: 0, duration: 12 }, { amount: 10, duration: 0 }] },
            { lon: -179, lat: 61, radius: 0, schedule: [{ amount: 20, duration: 6 }] }],
        oil: { ...scenarioDefaults.oil, windFactor: 4.5, windDeflection: null, deflectionScheme: "samuels" },
        sar: { ...scenarioDefaults.sar, jibeProbability: 7, capsizing: true },
        generic: { windFactor: 1.2, windDeflection: -30 },
        visualization: { ...displayDefaults, trajectoryPalette: "purple", visualizationMode: "trajectory" },
    };
    app.applyConfig(configured);
    const exported = JSON.parse(JSON.stringify(app.getCurrentConfig()));
    app.resetScenarioConfig(today);
    app.applyConfig(exported);
    assert.deepEqual(app.getCurrentConfig(), exported);
    assert.deepEqual(app.config.diffusionCoeffs, [43, 0.28]);
    assert.equal(app.config.totalDays, 4);
    assert.equal(app.oilOverrides.windDeflection, null);
    assert.equal(app.visualization.visualizationMode, "trajectory");
    exported.releases[0].schedule[0].amount = 1000;
    assert.equal(app.releaseConfig.releases[0].schedule[0].amount, 0);
});

test("bad imports leave the current setup untouched and legacy radii migrate before validation", async () => {
    const app = fixture(), before = app.getCurrentConfig();
    const file = (config: unknown, version = "0.5") => ({ text: async () => JSON.stringify({
        type: "FeatureCollection", properties: { model: "DriftMap2D", version, config }, features: [],
    }) });
    await app.importScenario(file({ particleCount: -1 }));
    assert.equal(app.resets, 0);
    assert.deepEqual(app.getCurrentConfig(), before);
    await app.importScenario(file({ releases: [{ radius: 0.5 }, {}] }, "0.1"));
    assert.equal(app.resets, 1);
    assert.deepEqual(app.releaseConfig.releases.map((release: { radius: number }) => release.radius), [500, 500]);
    assert.equal(app.visualization.visualizationMode, "particles");
});

test("trajectory opacity migrates from old scenario fractions without changing new percentages", async () => {
    const app = fixture();
    for (const [version, opacity, expected] of [["0.6", 0.3, 30], ["0.6", 1, 100], ["0.7", 1, 1], ["0.7", 30, 30]] as const) {
        await app.importScenario({ text: async () => JSON.stringify({
            properties: { model: "DriftMap2D", version, config: { visualization: { trajectoryOpacity: opacity } } }, features: [],
        }) });
        assert.equal(app.visualization.trajectoryOpacity, expected);
        assert.equal(app.getCurrentConfig().visualization.trajectoryOpacity, expected);
    }
});

test("stored trajectory opacity migrates once and new low percentages remain unchanged", () => {
    const saved = new Map<string, string>();
    const read = () => load("../src/lib/stores/visualization.svelte.ts", {
        $state: (value: unknown) => value, DISPLAY_STORAGE_KEY, readDisplayPreferences,
        localStorage: { getItem: (key: string) => saved.get(key) ?? null },
    }, ["visualization"]).visualization;
    saved.set("driftmap2d.display.v1", JSON.stringify({ trajectoryOpacity: 0.3, particleOpacity: 45 }));
    assert.equal(read().trajectoryOpacity, 30);
    assert.equal(read().particleOpacity, 45);
    saved.set(DISPLAY_STORAGE_KEY, JSON.stringify(pickDisplayPreferences(read())));
    assert.equal(read().trajectoryOpacity, 30);
    saved.set(DISPLAY_STORAGE_KEY, JSON.stringify({ trajectoryOpacity: 1 }));
    assert.equal(read().trajectoryOpacity, 1);
    saved.set(DISPLAY_STORAGE_KEY, "invalid json");
    assert.equal(read().trajectoryOpacity, 30);
});

test("Generic and Oil share diffusion and schedules while SAR restores its separate profile", () => {
    const app = fixture(), release = app.releaseConfig.releases[0];
    app.config.diffusionScheme = "smagorinsky";
    app.config.diffusionCoeffs = [21, 0.4];
    release.schedule = [{ amount: 0, duration: 12 }, { amount: 250, duration: 6 }];
    const coefficients = app.config.diffusionCoeffs, schedule = release.schedule;
    assert.equal(app.switchScenarioModule("oil"), true);
    assert.equal(app.config.diffusionCoeffs, coefficients);
    assert.equal(release.schedule, schedule);
    app.config.diffusionCoeffs[0] = 30;
    release.schedule[1].amount = 300;
    assert.equal(app.switchScenarioModule("sar"), true);
    assert.deepEqual(app.config.diffusionCoeffs, [0, 0]);
    assert.equal(app.config.diffusionScheme, "constant");
    assert.deepEqual(release.schedule, [{ amount: 100, duration: 0 }]);
    assert.equal(app.releaseConfig.releases[0], release, "release geometry stays shared");
    app.config.diffusionCoeffs = [5, 0.7];
    release.schedule[0].amount = 4;
    app.switchScenarioModule("generic");
    assert.deepEqual(app.config.diffusionCoeffs, [30, 0.4]);
    assert.equal(app.config.diffusionScheme, "smagorinsky");
    assert.deepEqual(release.schedule, [{ amount: 0, duration: 12 }, { amount: 300, duration: 6 }]);
    app.switchScenarioModule("sar");
    assert.deepEqual(app.config.diffusionCoeffs, [5, 0.7]);
    assert.deepEqual(release.schedule, [{ amount: 4, duration: 0 }]);
    app.simulation.simulationActive = true;
    assert.equal(app.switchScenarioModule("oil"), false);
    assert.equal(app.config.tracerType, "sar");
});

test("adding and removing releases keeps each remaining release's schedules attached to its geometry", () => {
    const app = fixture();
    app.releaseConfig.addRelease({ lon: 4, lat: 61, schedule: [{ amount: 200, duration: 10 }] });
    const second = app.releaseConfig.releases[1];
    app.switchScenarioModule("sar");
    app.releaseConfig.removeRelease(0);
    app.releaseConfig.addRelease({ lon: 5, lat: 62 });
    const third = app.releaseConfig.releases[1];
    assert.equal(third.schedule[0].duration, 0, "new SAR releases start instantaneously");
    third.schedule[0].amount = 3;
    app.switchScenarioModule("oil");
    assert.equal(app.releaseConfig.releases[0], second);
    assert.equal(app.releaseConfig.releases[1], third);
    assert.deepEqual(second.schedule, [{ amount: 200, duration: 10 }]);
    assert.deepEqual(third.schedule, [{ amount: 100, duration: 6 }]);
    app.switchScenarioModule("sar");
    assert.deepEqual(third.schedule, [{ amount: 3, duration: 0 }]);
    assert.equal(app.getCurrentConfig().moduleProfiles.drift.schedules.length, 2);
});

test("exports preserve both profiles and reset clears previously remembered module settings", () => {
    const app = fixture();
    app.config.diffusionCoeffs = [42, 0.25];
    app.releaseConfig.releases[0].schedule = [{ amount: 200, duration: 12 }];
    app.switchScenarioModule("sar");
    app.config.diffusionCoeffs = [7, 0.5];
    app.releaseConfig.releases[0].schedule[0].amount = 5;
    const exported = JSON.parse(JSON.stringify(app.getCurrentConfig()));
    app.resetScenarioConfig(today);
    app.switchScenarioModule("sar");
    assert.deepEqual(app.config.diffusionCoeffs, [0, 0]);
    assert.deepEqual(app.releaseConfig.releases[0].schedule, [{ amount: 100, duration: 0 }]);
    app.applyConfig(exported);
    assert.deepEqual(app.config.diffusionCoeffs, [7, 0.5]);
    app.switchScenarioModule("generic");
    assert.deepEqual(app.config.diffusionCoeffs, [42, 0.25]);
    assert.deepEqual(app.releaseConfig.releases[0].schedule, [{ amount: 200, duration: 12 }]);
    assert.deepEqual(app.getModuleProfiles(), exported.moduleProfiles);
    app.switchScenarioModule("sar");
    assert.deepEqual(app.releaseConfig.releases[0].schedule, [{ amount: 5, duration: 0 }]);
});

test("invalid inactive profiles are rejected without modifying the active scenario", () => {
    const app = fixture(), before = app.getCurrentConfig();
    for (const profile of [{ diffusionCoeffs: [-1, 0] }, { diffusionScheme: "invalid" },
        { schedules: [] }, { schedules: [[]] }, { schedules: [[{ amount: -1, duration: 0 }]] }]) {
        assert.throws(() => app.applyConfig({ moduleProfiles: { sar: profile } }), /Invalid scenario setting/);
        assert.deepEqual(app.getCurrentConfig(), before);
    }
});
