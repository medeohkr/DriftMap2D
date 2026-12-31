import assert from "node:assert/strict";
import test from "node:test";
import { TrajectoryCache, TrajectoryBufferCache, splitTrajectory, type TrajectoryFrame } from "../src/lib/visualization/trajectory.ts";

function frame(active: [number, number, number][], stranded: [number, number, number][] = []): TrajectoryFrame {
    return {
        activeIds: new Uint32Array(active.map(p => p[0])),
        activePositions: new Float32Array(active.flatMap(p => p.slice(1))),
        strandedIds: new Uint32Array(stranded.map(p => p[0])),
        strandedPositions: new Float32Array(stranded.flatMap(p => p.slice(1))),
    };
}

function history() {
    return [
        frame([[0, 0, 0], [1, 10, 10]]),
        frame([[1, 11, 10], [2, 20, 20]], [[0, 1, 0]]),
        frame([[1, 12, 10], [2, 21, 20]], [[0, 1, 0]]),
    ];
}

test("IDs join the correct particles through stranding and delayed releases", () => {
    const output = new TrajectoryCache().get(history(), 500, 3);
    assert.deepEqual(output.features.map(f => [f.properties.particleId, f.geometry.coordinates]), [
        [0, [[[0, 0], [1, 0]]]],
        [1, [[[10, 10], [11, 10], [12, 10]]]],
        [2, [[[20, 20], [21, 20]]]],
    ]);
});

test("playback clips to the selected snapshot and reverse scrubbing never shows future points", () => {
    const cache = new TrajectoryCache();
    const frames = history();
    cache.get(frames, 500, 3);
    const earlier = cache.get(frames, 500, 3, 1);
    assert.equal(earlier.features.length, 2);
    assert.deepEqual(earlier.features[1].geometry.coordinates, [[[10, 10], [11, 10]]]);
    assert.equal(cache.get(frames, 500, 3, 0).features.length, 0);
    assert.equal(cache.get(frames, 500, 3, 2).features.length, 3);
});

test("live tips extend saved paths without mutating snapshots or persisting transient positions", () => {
    const frames = history();
    const saved = frames.map(f => [...f.activePositions]);
    const cache = new TrajectoryCache();
    const tip = frame([[2, 22, 20]], [[0, 1, 0], [1, 13, 10]]);
    const live = cache.get(frames, 500, 3, 2, tip);
    assert.deepEqual(live.features[1].geometry.coordinates, [[[10, 10], [11, 10], [12, 10], [13, 10]]]);
    assert.deepEqual(cache.get(frames, 500, 3).features[1].geometry.coordinates, [[[10, 10], [11, 10], [12, 10]]]);
    assert.deepEqual(frames.map(f => [...f.activePositions]), saved);
    const before = cache.get(frames, 500, 3);
    assert.equal(cache.get(frames, 500, 3, 2, frames[2]), before);
});

test("a stable sample respects the line cap and includes later particle IDs", () => {
    const groups = Array.from({ length: 1000 }, (_, i): [number, number, number] => [i, i / 10, 10]);
    const frames = [frame(groups), frame(groups.map(([id, lon, lat]) => [id, lon, lat + 1]))];
    const cache = new TrajectoryCache();
    const output = cache.get(frames, 500, 1000);
    assert.equal(output.features.length, 500);
    assert.deepEqual(output.features.map(f => f.properties.particleId), Array.from({ length: 500 }, (_, i) => i * 2));
    assert.equal(cache.get(frames, 500, 1000), output);
    assert.deepEqual(cache.get(frames, 2, 1000).features.map(f => f.properties.particleId), [0, 500]);
});

test("new snapshots are indexed incrementally and resets clear old tracks", () => {
    const cache = new TrajectoryCache();
    const all = history();
    const frames = [all[0]];
    assert.equal(cache.get(frames, 500, 3).features.length, 0);
    frames.push(all[1]);
    assert.equal(cache.get(frames, 500, 3).features.length, 2);
    frames.push(all[2]);
    assert.equal(cache.get(frames, 500, 3).features.length, 3);
    cache.clear();
    assert.equal(cache.get([all[0]], 500, 3).features.length, 0);
});

test("missing identities never invent tracks or connect gaps", () => {
    const cache = new TrajectoryCache();
    const frames = [frame([[0, 0, 0]]), frame([]), frame([[0, 2, 0]]), frame([[0, 3, 0]])];
    assert.deepEqual(cache.get(frames, 500, 1).features[0].geometry.coordinates, [[[2, 0], [3, 0]]]);
    const legacy = frames.map(f => ({ ...f, activeIds: null, strandedIds: null }));
    assert.equal(cache.get(legacy, 500, 1).features.length, 0);
});

test("antimeridian crossings split in both directions and interpolate the boundary latitude", () => {
    assert.deepEqual(splitTrajectory([[179, 10], [-179, 12]]), [
        [[179, 10], [180, 11]], [[-180, 11], [-179, 12]],
    ]);
    assert.deepEqual(splitTrajectory([[-179, 10], [179, 12]]), [
        [[-179, 10], [-180, 11]], [[180, 11], [179, 12]],
    ]);
    assert.deepEqual(splitTrajectory([[180, 10], [-179, 12]]), [[[-180, 10], [-179, 12]]]);
    assert.deepEqual(splitTrajectory([[180, 10], [-180, 12]]), [[[-180, 10], [-180, 12]]]);
    assert.deepEqual(splitTrajectory([[-180, 10], [180, 12]]), [[[180, 10], [180, 12]]]);
    assert.deepEqual(splitTrajectory([[5, 60], [5, 60]]), []);
});

test("current-position dots include newborn particles, use the cursor position, and respect sampling", () => {
    const first = { ...frame([[0, 0, 0]]), day: 0, activeBirthDays: new Float32Array([0]) };
    const second = { ...frame([[0, 1, 0], [1, 10, 10]]), day: 1,
        activeBirthDays: new Float32Array([0, 0.75]) };
    const cache = new TrajectoryCache();
    const frames = [first, second];
    const atRelease = cache.getDisplay(frames, 100, 2, 0);
    assert.equal(atRelease.lines.features.length, 0);
    assert.equal(atRelease.points.features.length, 1);
    assert.deepEqual(atRelease.points.features[0].geometry.coordinates, [0, 0]);
    assert.equal(atRelease.points.features[0].properties.ageDays, 0);
    const current = cache.getDisplay(frames, 100, 2);
    assert.deepEqual(current.points.features.map(p => p.properties.ageDays), [1, 0.25]);
    assert.equal(current.lines.features[0].properties.ageDays, 1);
    const sampled = cache.getDisplay(frames, 1, 2);
    assert.deepEqual(sampled.points.features.map(p => p.properties.particleId), [0]);
});

test("live and stranded dots age from release while historical segment ages stay fixed", () => {
    const frames = [
        { ...frame([[0, 0, 0]]), day: 0, activeBirthDays: new Float32Array([0]) },
        { ...frame([], [[0, 1, 0]]), day: 0.5, strandedBirthDays: new Float32Array([0]) },
    ];
    const live = { ...frame([[1, 10, 10]], [[0, 1, 0]]), day: 2,
        activeBirthDays: new Float32Array([1.5]), strandedBirthDays: new Float32Array([0]) };
    const display = new TrajectoryCache().getDisplay(frames, 100, 2, 1, live);
    assert.deepEqual(display.points.features.map(p => p.properties.ageDays), [2, 0.5]);
    assert.equal(display.points.features[0].properties.stranded, true);
    assert.equal(display.lines.features[0].properties.ageDays, 0.5);
});

test("age-colored line segments split at the dateline without creating extra position dots", () => {
    const frames = [
        { ...frame([[0, 179, 10]]), day: 0 },
        { ...frame([[0, -179, 12]]), day: 2 },
    ];
    const display = new TrajectoryCache().getDisplay(frames, 100, 1);
    assert.equal(display.lines.features.length, 2);
    assert.deepEqual(display.lines.features.map(f => f.properties.ageDays), [2, 2]);
    assert.equal(display.points.features.length, 1);
    assert.deepEqual(display.points.features[0].geometry.coordinates, [-179, 12]);
});

test("WebGL buffers append saved segments once and reuse them across reverse playback", () => {
    const frames = history().map((f, day) => ({ ...f, day }));
    const cache = new TrajectoryBufferCache();
    const full = cache.update(frames, 100, 3);
    assert.equal(full.segments.count, 4);
    const data = full.segments.data, version = full.segments.version;
    const earlier = cache.update(frames, 100, 3, 0);
    assert.equal(earlier.segments, full.segments);
    assert.equal(earlier.segments.data, data);
    assert.equal(earlier.segments.version, version);
    assert.equal(earlier.time, 0);
    assert.deepEqual([...earlier.activePositions], [0, 0, 10, 10]);
    assert.equal(cache.update(frames, 100, 3, 0), earlier);
    frames.push({ ...frame([[1, 13, 10], [2, 22, 20]], [[0, 1, 0]]), day: 3 });
    const extended = cache.update(frames, 100, 3);
    assert.equal(extended.segments, full.segments);
    assert.equal(extended.segments.count, 6);
    assert.equal(extended.segments.data, data, "small appends reuse allocated CPU storage");
});

test("live WebGL tips stay separate from saved geometry and retain exact release times", () => {
    const frames = [
        { ...frame([[0, 0, 0]]), day: 0, activeBirthDays: new Float32Array([0]) },
        { ...frame([[0, 1, 0], [1, 10, 0]]), day: 1, activeBirthDays: new Float32Array([0, 0.75]) },
    ];
    const cache = new TrajectoryBufferCache();
    const saved = cache.update(frames, 100, 2);
    const version = saved.segments.version;
    const live = { ...frame([[0, 2, 0], [1, 11, 0]]), day: 2 };
    const current = cache.update(frames, 100, 2, 1, live);
    assert.equal(current.segments.count, 1);
    assert.ok(current.segments.version > version, "saved endpoint links to the live tip");
    assert.equal(current.tips.count, 2);
    assert.deepEqual([...current.tips.data.slice(4, 7)], [1, 2, 0]);
    assert.deepEqual([...current.tips.data.slice(17, 20)], [1, 2, 0.75]);
    assert.deepEqual([...current.activePositions], [2, 0, 11, 0]);
    assert.equal(cache.update(frames, 100, 2).tips.count, 0);
});

test("WebGL projection preserves short dateline segments and stops paths at stranding or gaps", () => {
    const frames = [
        { ...frame([[0, 179, 10]]), day: 0 },
        { ...frame([], [[0, -179, 12]]), day: 1 },
        { ...frame([], [[0, -179, 12]]), day: 2 },
    ];
    const output = new TrajectoryBufferCache().update(frames, 100, 1);
    assert.equal(output.segments.count, 1);
    assert.ok(Math.abs(output.segments.data[2]-output.segments.data[0]) < 0.01);
    assert.deepEqual([...output.strandedPositions], [-179, 12]);
    assert.equal(output.activePositions.length, 0);
    const gaps = [frame([[0, 0, 0]]), frame([]), frame([[0, 2, 0]])].map((f, day) => ({ ...f, day }));
    assert.equal(new TrajectoryBufferCache().update(gaps, 100, 1).segments.count, 0);
});
