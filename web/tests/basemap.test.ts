import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Exercise the real switching functions without loading the browser/CDN map module.
const source = readFileSync(new URL("../src/lib/map/controller.ts", import.meta.url), "utf8");
const switching = source.slice(source.indexOf("export function updateMapStyle("),
    source.indexOf("export function refreshReleaseFootprints("));

test("basemap switching skips GeoGrid.remove when the default-off grid has no DOM node", () => {
    const styles: unknown[] = [];
    let removals = 0;
    const context = {
        map: { getLayer: () => undefined, setStyle: (style: unknown) => styles.push(style) },
        particleLayer: { id: "particles" },
        currentMapStyle: "dark", visualization: { mapStyle: "light" },
        mapStyles: { dark: "dark", light: "light", satellite: "satellite" },
        graticuleAdded: false,
        graticule: { remove() { removals++; throw new Error("NotFoundError: grid DOM node was never attached"); } },
    };
    runInNewContext(switching.replace("export function", "function") + "\nupdateMapStyle();", context);
    assert.deepEqual(styles, ["light"]);
    assert.equal(removals, 0);
    assert.equal(context.currentMapStyle, "light");
    assert.equal(context.graticule, undefined);
});

test("basemap switching removes attached overlays before replacing the style", () => {
    let removals = 0;
    const operations: string[] = [];
    const context = {
        map: {
            getLayer: (id: string) => id === "particles",
            removeLayer: (id: string) => operations.push(`remove ${id}`),
            setStyle: (style: string) => operations.push(`style ${style}`),
        },
        particleLayer: { id: "particles" },
        currentMapStyle: "dark", visualization: { mapStyle: "satellite" },
        mapStyles: { satellite: "satellite" }, graticuleAdded: true,
        graticule: { remove() { removals++; } },
    };
    runInNewContext(switching.replace("export function", "function") + "\nupdateMapStyle(); updateMapStyle();", context);
    assert.deepEqual(operations, ["remove particles", "style satellite"]);
    assert.equal(removals, 1);
    assert.equal(context.graticuleAdded, false);
});
