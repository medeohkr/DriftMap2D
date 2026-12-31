// heatmap.test.ts checks on-demand contour generation and bounded caching

import assert from "node:assert/strict";
import test from "node:test";
import { HeatmapCache } from "../src/lib/visualization/heatmap.ts";

function source() {
    return {
        activePositions: new Float32Array([5, 60, 6, 61]),
        activeMasses: new Float32Array([0.125, 0.875]),
    };
}

test("generation receives individual masses and reuses immutable snapshots", () => {
    let calls = 0;
    const frame = source();
    const cache = new HeatmapCache((positions, masses, probability, cell, smoothing, levels) => {
        calls++;
        assert.equal(positions, frame.activePositions);
        assert.equal(masses, frame.activeMasses);
        assert.equal(probability, false);
        return JSON.stringify({ cell, smoothing, levels: [...levels] });
    });
    const result = cache.get(frame, 0.01, 2, [0.25, 0.5]);
    assert.equal(cache.get(frame, 0.01, 2, [0.25, 0.5]), result);
    assert.equal(calls, 1);
    assert.equal("heatmapGeojson" in frame, false);
});

test("grid, smoothing, levels, probability mode and frame changes regenerate contours", () => {
    let calls = 0;
    const cache = new HeatmapCache(() => { calls++; return "{}"; });
    const frame = source();
    cache.get(frame, 0.01, 2, [0.25]);
    cache.get(frame, 0.02, 2, [0.25]);
    cache.get(frame, 0.02, 3, [0.25]);
    cache.get(frame, 0.02, 3, [0.5]);
    cache.get(frame, 0.02, 3, [0.5], true);
    assert.equal(calls, 5);
    const next = source();
    cache.get(next, 0.02, 3, [0.5]);
    assert.equal(calls, 6);
    cache.clear();
    cache.get(next, 0.02, 3, [0.5]);
    assert.equal(calls, 7);
});

test("recently viewed snapshots are reused and older contours are evicted", () => {
    let calls = 0;
    const cache = new HeatmapCache(() => { calls++; return "{}"; }, 2);
    const [first, second, third] = [source(), source(), source()];
    const result = cache.get(first, 0.01, 2, [0.25]);
    cache.get(second, 0.01, 2, [0.25]);
    assert.equal(cache.get(first, 0.01, 2, [0.25]), result);
    cache.get(third, 0.01, 2, [0.25]);
    assert.equal(cache.get(first, 0.01, 2, [0.25]), result);
    assert.equal(calls, 3);
    cache.get(second, 0.01, 2, [0.25]);
    assert.equal(calls, 4);
});

test("failed generations do not replace the last valid cached result", () => {
    let fail = false;
    const cache = new HeatmapCache(() => {
        if (fail) throw new Error("generation failed");
        return "{}";
    });
    const frame = source();
    const valid = cache.get(frame, 0.01, 2, [0.25]);
    fail = true;
    assert.throws(() => cache.get(frame, 0.02, 2, [0.25]), /generation failed/);
    assert.equal(cache.get(frame, 0.01, 2, [0.25]), valid);
});
