import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Exercise the real switching functions without loading the browser/CDN map module.
const source = readFileSync(new URL("../src/lib/map.ts", import.meta.url), "utf8");
const switching = source.slice(source.indexOf("export function updateMapStyle("),
    source.indexOf("export function refreshReleaseFootprints("));

test("basemap switching skips GeoGrid.remove when the default-off grid has no DOM node", () => {
    const styles: unknown[] = [];
    let removals = 0;
    const context = {
        map: { setStyle: (style: unknown) => styles.push(style) },
        currentMapStyle: "dark", visualization: { mapStyle: "voyager" },
        mapStyles: { dark: "dark", voyager: "voyager", satellite: "satellite" },
        graticuleAdded: false,
        graticule: { remove() { removals++; throw new Error("NotFoundError: grid DOM node was never attached"); } },
    };
    runInNewContext(switching.replace("export function", "function") + "\nupdateMapStyle();", context);
    assert.deepEqual(styles, ["voyager"]);
    assert.equal(removals, 0);
    assert.equal(context.currentMapStyle, "voyager");
    assert.equal(context.graticule, undefined);
});

test("basemap switching removes an attached grid once and skips unchanged styles", () => {
    let removals = 0;
    const styles: unknown[] = [];
    const context = {
        map: { setStyle: (style: unknown) => styles.push(style) },
        currentMapStyle: "dark", visualization: { mapStyle: "satellite" },
        mapStyles: { satellite: "satellite" }, graticuleAdded: true,
        graticule: { remove() { removals++; } },
    };
    runInNewContext(switching.replace("export function", "function") + "\nupdateMapStyle(); updateMapStyle();", context);
    assert.deepEqual(styles, ["satellite"]);
    assert.equal(removals, 1);
    assert.equal(context.graticuleAdded, false);
});
