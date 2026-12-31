import assert from "node:assert/strict";
import test from "node:test";
import { createReleaseFootprints, renderReleaseFootprints } from "../src/lib/map/releaseFootprints.ts";

const release = { lon: 4.5, lat: 60, radius: 500, color: "hsl(220 40% 35%)" };

function mockMap(loaded = true) {
    const events = new Map<string, Set<() => void>>();
    const sources = new Map<string, { data: any; setData(data: any): void }>();
    const layers: any[] = [{ id: "particles" }, { id: "concentration-fill" }];
    const target = {
        loaded, styleReady: loaded, sources, layers,
        on(name: string, callback: () => void) {
            if (!events.has(name)) events.set(name, new Set());
            events.get(name)!.add(callback);
        },
        once(name: string, callback: () => void) {
            const once = () => { target.off(name, once); callback(); };
            // Match Evented.off's ability to remove a once-listener by its original callback.
            (once as any).original = callback;
            target.on(name, once);
        },
        off(name: string, callback: () => void) {
            for (const listener of events.get(name) ?? []) {
                if (listener === callback || (listener as any).original === callback) events.get(name)!.delete(listener);
            }
        },
        emit(name: string) { for (const listener of [...events.get(name) ?? []]) listener(); },
        isStyleLoaded() { return target.loaded; },
        getStyle() { return target.styleReady ? { version: 8, sources: {}, layers } : undefined; },
        getSource(id: string) { return sources.get(id); },
        addSource(id: string, options: any) {
            assert.equal(sources.has(id), false);
            sources.set(id, { data: options.data, setData(data) { this.data = data; } });
        },
        addLayer(layer: any) { layers.push(layer); },
    };
    return target;
}

test("footprint vertices lie one sigma in meters from each release and preserve its color", () => {
    const data = createReleaseFootprints([release, { ...release, lon: -125, color: "red" }]);
    assert.equal(data.features.length, 2);
    const feature = data.features[0];
    assert.equal(feature.properties.color, release.color);
    assert.equal(data.features[1].properties.color, "red");
    const ring = feature.geometry.coordinates[0];
    assert.equal(ring.length, 65);
    assert.deepEqual(ring[0], ring.at(-1));
    const radians = (value: number) => value * Math.PI / 180;
    for (const [lon, lat] of ring) {
        const a = Math.sin(radians(lat - release.lat) / 2) ** 2 +
            Math.cos(radians(lat)) * Math.cos(radians(release.lat)) * Math.sin(radians(lon - release.lon) / 2) ** 2;
        const meters = 2 * 6371008.8 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        assert.ok(Math.abs(meters - release.radius) < 0.001);
    }
});

test("zero sigma and invalid releases do not produce degenerate polygons", () => {
    assert.equal(createReleaseFootprints([
        { ...release, radius: 0 }, { ...release, radius: -1 },
        { ...release, lat: NaN }, { ...release, lon: Infinity },
    ]).features.length, 0);
});

test("labels retain release numbers and exact centers when an earlier footprint is omitted", () => {
    const map = mockMap();
    renderReleaseFootprints(map as any, [{ ...release, radius: 0 }, release]);
    const features = map.sources.get("release-footprints")!.data.features;
    const labels = features.filter((feature: any) => feature.geometry.type === "Point");
    assert.equal(labels.length, 1);
    assert.equal(labels[0].properties.label, "Release 2");
    assert.deepEqual(labels[0].geometry.coordinates, [release.lon, release.lat]);
    renderReleaseFootprints(map as any, [{ ...release, lon: -125, lat: 48.4 }]);
    const updated = map.sources.get("release-footprints")!.data.features.find((feature: any) => feature.geometry.type === "Point");
    assert.equal(updated.properties.label, "Initial Release");
    assert.deepEqual(updated.geometry.coordinates, [-125, 48.4]);
});

test("new and imported release geometry replaces the source without duplicating layers", () => {
    const map = mockMap();
    renderReleaseFootprints(map as any, [release]);
    assert.deepEqual(map.layers.slice(-3).map(layer => layer.id), ["release-footprints-fill", "release-footprints-outline", "release-footprints-labels"]);
    const source = map.sources.get("release-footprints")!;
    const original = JSON.stringify(source.data);
    renderReleaseFootprints(map as any, []);
    assert.equal(source.data.features.length, 0);
    renderReleaseFootprints(map as any, [{ ...release, lon: -125, radius: 2000, color: "red" }]);
    assert.notEqual(JSON.stringify(source.data), original);
    assert.equal(source.data.features[0].properties.color, "red");
    assert.equal(map.layers.length, 5);
});

test("reset cancels deferred footprints and style reload restores only the latest geometry", () => {
    const map = mockMap(false);
    renderReleaseFootprints(map as any, [release]);
    renderReleaseFootprints(map as any, []);
    map.loaded = true;
    map.styleReady = true;
    map.emit("style.load");
    assert.equal(map.sources.size, 0);
    renderReleaseFootprints(map as any, [{ ...release, color: "red" }]);
    map.sources.clear();
    map.layers.splice(2);
    map.emit("style.load");
    assert.equal(map.sources.get("release-footprints")!.data.features[0].properties.color, "red");
    map.emit("remove");
    map.sources.clear();
    map.emit("style.load");
    assert.equal(map.sources.size, 0);
});

test("footprints appear and update before idle while camera tiles are still loading", () => {
    const map = mockMap(false);
    map.styleReady = true;
    assert.equal(map.isStyleLoaded(), false);
    renderReleaseFootprints(map as any, [release]);
    const source = map.sources.get("release-footprints")!;
    assert.ok(source);
    assert.equal(map.layers.length, 5);
    renderReleaseFootprints(map as any, [{ ...release, lon: -125 }]);
    const label = source.data.features.find((feature: any) => feature.geometry.type === "Point");
    assert.deepEqual(label.geometry.coordinates, [-125, release.lat]);
    renderReleaseFootprints(map as any, []);
    assert.equal(source.data.features.length, 0);
});

test("footprints requested before initial style load appear on style.load without waiting for tiles", () => {
    const map = mockMap(false);
    renderReleaseFootprints(map as any, [release]);
    assert.equal(map.sources.size, 0);
    map.styleReady = true;
    map.emit("style.load");
    assert.equal(map.isStyleLoaded(), false);
    assert.equal(map.sources.size, 1);
});
