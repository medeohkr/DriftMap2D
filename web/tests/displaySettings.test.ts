import assert from "node:assert/strict";
import test from "node:test";
import { activeParticleColor, displayDefaults, readDisplayPreferences, pickDisplayPreferences, concentrationLevels, paletteColors, contourColorStops } from "../src/lib/displaySettings.ts";

test("old scenarios gain defaults and malformed preferences cannot reach the renderer", () => {
    const old = readDisplayPreferences({ particleRadius: 3, gridSize: 0.02, autoZoom: false });
    assert.equal(old.particleRadius, 3);
    assert.equal(old.autoZoom, false);
    assert.equal(old.particleOpacity, 70);
    const invalid = readDisplayPreferences({ particleColor: "red", particleOpacity: NaN, gridSize: -1,
        colorBands: 100, snapshotInterval: 0, concentrationMin: 5, concentrationMax: 1,
        probabilityLevels: [0, 0.5], mapStyle: "unknown" });
    assert.equal(invalid.particleColor, "#ffffff");
    assert.equal(invalid.particleOpacity, 70);
    assert.equal(invalid.gridSize, 0.0001);
    assert.equal(invalid.colorBands, 9);
    assert.equal(invalid.snapshotInterval, 1);
    assert.ok(invalid.concentrationMax > invalid.linearStep * (invalid.colorBands - 1));
    assert.deepEqual(invalid.probabilityLevels, displayDefaults.probabilityLevels);
    assert.equal(invalid.mapStyle, "dark");
});

test("linear and logarithmic bands use equal differences and ratios with positive thresholds", () => {
    const settings = { ...displayDefaults, linearStep: 333, logFactor: 10, concentrationMax: 1000 };
    const log = concentrationLevels(settings);
    log.forEach((level, i) => assert.ok(Math.abs(level - 10 ** i) < 1e-9));
    assert.deepEqual(concentrationLevels({ ...settings, colorScale: "linear" }), [1, 334, 667, 1000]);
    const automatic = concentrationLevels(displayDefaults);
    automatic.forEach((level, i) => assert.ok(Math.abs(level - [0.008, 0.04, 0.2, 1][i]) < 1e-12));
    assert.ok(concentrationLevels(displayDefaults).every(level => Number.isFinite(level) && level > 0));
});

test("storage and scenario preferences round trip without engine or transient UI state", () => {
    const state = { ...displayDefaults, mapStyle: "light" as const, particleColorMode: "custom" as const, particleColor: "#22d3ee", colorBands: 7,
        probabilityLevels: [0.9, 0.25, 0.5], currentMarker: { element: "not serializable" }, lastGridUpdate: 123 };
    const serialized = JSON.stringify(pickDisplayPreferences(state));
    assert.ok(!serialized.includes("currentMarker") && !serialized.includes("lastGridUpdate"));
    const restored = readDisplayPreferences(JSON.parse(serialized));
    assert.equal(restored.mapStyle, "light");
    assert.equal(restored.particleColor, "#22d3ee");
    assert.equal(activeParticleColor(restored), "#22d3ee");
    assert.equal(restored.colorBands, 7);
    assert.deepEqual(restored.probabilityLevels, [0.25, 0.5, 0.9]);
});

test("automatic colors follow the basemap and saved palette choices survive", () => {
    assert.equal(displayDefaults.palette, "orange");
    const light = readDisplayPreferences({ mapStyle: "light", particleColor: "#ffffff", palette: "blue" });
    assert.equal(light.palette, "blue");
    assert.equal(activeParticleColor(light), "#000000");
    assert.equal(activeParticleColor({ ...light, mapStyle: "satellite" }), "#ffffff");
    assert.equal(activeParticleColor(displayDefaults), "#ffffff");
    assert.equal(activeParticleColor(readDisplayPreferences({ ...light, particleColorMode: "custom" })), "#ffffff");
    assert.equal(activeParticleColor(readDisplayPreferences({ mapStyle: "light", particleColor: "#22d3ee" })), "#22d3ee");
});

test("all palettes produce the requested number of valid colors", () => {
    for (const palette of ["blue", "green", "orange", "purple"] as const) {
        for (const count of [3, 4, 9]) {
            const colors = paletteColors(palette, count);
            assert.equal(colors.length, count);
            colors.forEach(color => assert.match(color, /^rgb\(\d+, \d+, \d+\)$/));
            assert.equal(new Set(colors).size, count);
        }
    }
});

test("removed palettes migrate and old range endpoints convert to steps", () => {
    assert.equal(readDisplayPreferences({ mapStyle: "voyager" }).mapStyle, "light");
    assert.equal(readDisplayPreferences({ palette: "viridis" }).palette, "orange");
    assert.equal(readDisplayPreferences({ palette: "green-dark" }).palette, "green");
    const migrated = readDisplayPreferences({ concentrationMin: 1, concentrationMax: 1000, colorBands: 4 });
    assert.equal(migrated.linearStep, 333);
    assert.ok(Math.abs(migrated.logFactor - 10) < 1e-10);
    const settings = readDisplayPreferences({ concentrationMax: 0.1, linearStep: 1, colorBands: 9 });
    assert.ok(concentrationLevels({ ...settings, colorScale: "linear" }).every(level => level > 0));
    assert.equal(readDisplayPreferences({ logFactor: 0 }).logFactor, 1.01);
});

test("WASM contours retain their exact color band after float32 serialization", () => {
    for (const latitude of [0, 48.4, 60, 80]) {
        for (const cellSize of [0.001, 0.01, 0.1]) {
            const area = 111.12 ** 2 * Math.cos(latitude * Math.PI / 180) * cellSize ** 2;
            for (const levels of [concentrationLevels(displayDefaults).map(value => value * area), [0.1, 0.25, 0.6, 0.95]]) {
                const colors = paletteColors("orange", levels.length);
                const stops = contourColorStops(levels, colors);
                const wasmThresholds = new Float32Array(levels);
                for (let i = 0; i < wasmThresholds.length; i++) {
                    let renderedColor = "transparent";
                    for (let j = 0; j < stops.length; j += 2)
                        if (wasmThresholds[i] >= (stops[j] as number)) renderedColor = stops[j + 1] as string;
                    assert.equal(renderedColor, colors[i], `band ${i}, latitude ${latitude}, grid ${cellSize}`);
                }
                assert.ok((stops[0] as number) > 0, "zero stays below the first visible band");
            }
        }
    }
});
