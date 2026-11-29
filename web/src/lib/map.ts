// @ts-expect-error
import * as maplibregl from 'https://unpkg.com/maplibre-gl@^6.6.0/dist/maplibre-gl.mjs';
import { GeoGrid } from "geogrid-maplibre-gl";
import "geogrid-maplibre-gl/dist/geogrid.css";
import { mount, unmount } from "svelte";
import MapDisplay from "../components/MapDisplay.svelte";
import { simulation, config, visualization, releaseConfig } from "./stores/index.svelte";
import { mapUi } from "./stores/mapUi.svelte";
import { preload_forcing, cancel_marker_preloads } from "../pkg/proteus_wasm";
import { getReleasePositions, normalizeLongitude, getReleaseBounds, getReleaseColor, renderForcingCoverage } from "./utils";
import { getGraticuleSpacing, formatGraticuleLabel, hideOverlappingGraticuleLabels } from "./utils";
import { renderReleaseFootprints } from "./releaseFootprints";
import { engineWork } from "./engineWork";



export let map: any;
let graticule: GeoGrid | undefined;

export function setGraticuleVisible(visible: boolean) {
    if (visible === mapUi.showGraticule) return;
    mapUi.showGraticule = visible;
    if (graticule) {
        if (visible) graticule.add();
        else graticule.remove();
    }
}

export function initMap() {
    map = new maplibregl.Map({
        container: "map",
        style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json?key=cb1_2i6g_1_acb8c049139549a1b56e3610",
        center: [releaseConfig.activeRelease.lon, releaseConfig.activeRelease.lat],
        zoom: 3,
        attributionControl: false,
    });

    const attribution = new maplibregl.AttributionControl();

    const updateCoordinates = (event: { lngLat: { lat: number; lng: number } }) => {
        mapUi.pointerCoordinates = {
            lat: event.lngLat.lat,
            lon: normalizeLongitude(event.lngLat.lng),
        };
    };
    map.on("mousemove", updateCoordinates);
    map.once("remove", () => {
        map.off("mousemove", updateCoordinates);
        mapUi.pointerCoordinates = null;
        graticule = undefined;
    });
    map.once("load", () => {
        // Keep geography subdued so trajectories and concentration remain prominent.
        for (const layer of map.getStyle().layers) {
            const sourceLayer = layer["source-layer"] ?? "";
            if (layer.type === "background") {
                map.setPaintProperty(layer.id, "background-color", "#2c3238");
            } else if (layer.type === "fill" && (sourceLayer === "water" || /water|ocean/i.test(layer.id))) {
                map.setPaintProperty(layer.id, "fill-color", "#151e26");
            } else if (layer.type === "fill" && /landcover|landuse|park/i.test(sourceLayer + layer.id)) {
                map.setPaintProperty(layer.id, "fill-color", "#30373d");
            } else if (layer.type === "line" && /boundary|admin/i.test(sourceLayer + layer.id)) {
                map.setPaintProperty(layer.id, "line-color", "#505c66");
            }
            if (layer.type === "symbol" && layer.layout?.["text-field"]) {
                map.setPaintProperty(layer.id, "text-color", "#a4afb9");
                map.setPaintProperty(layer.id, "text-halo-color", "#202830");
                map.setPaintProperty(layer.id, "text-halo-width", 1);
            }
        }
        const beforeLayerId = map.getStyle().layers.find((layer: { type: string }) => layer.type === "symbol")?.id;
        graticule = new GeoGrid({
            map,
            beforeLayerId,
            gridDensity: getGraticuleSpacing,
            formatLabels: value => formatGraticuleLabel(value, getGraticuleSpacing(map.getZoom())),
            gridStyle: { color: "rgba(147, 164, 179, 0.14)", width: 1 },
            labelStyle: {
                color: "#93a4b3",
                fontSize: "11px",
                fontFamily: "Segoe UI, sans-serif",
                textShadow: "0 1px 3px black",
            },
        });
        // the style is already loaded so add the grid without waiting for another load event
        map.off("load", graticule.add);
        if (mapUi.showGraticule) graticule.add();
        map.on("render", () => {
            if (mapUi.showGraticule) hideOverlappingGraticuleLabels(map.getContainer());
        });
    });

    const scale = new maplibregl.ScaleControl({ maxWidth: 100, unit: "metric" });
    let display: ReturnType<typeof mount>;
    let displayContainer: HTMLDivElement;
    map.addControl({
        onAdd(controlMap: any) {
            displayContainer = document.createElement("div");
            displayContainer.className = "maplibregl-ctrl map-display-control";
            display = mount(MapDisplay, {
                target: displayContainer,
                props: {
                    scaleElement: scale.onAdd(controlMap),
                    attributionElement: attribution.onAdd(controlMap),
                },
            });
            return displayContainer;
        },
        onRemove() {
            scale.onRemove();
            attribution.onRemove();
            void unmount(display);
            displayContainer.remove();
        },
    }, "bottom-right");
    map.getCanvas().style.cursor = simulation.simulationActive ? "" : "crosshair";
    map.on("load", updateForcingCoverage);
    map.on("dragstart", () => {
        map.getCanvas().style.cursor = "move";
    });
    map.on("dragend", () => {
        map.getCanvas().style.cursor = simulation.simulationActive ? "" : "crosshair";
    });

    map.on("click", (e: any) => {
        if (e.originalEvent.target.closest?.(".maplibregl-marker")) return;
        if (!simulation.simulationActive) {
            releaseConfig.activeRelease.lon = parseFloat(e.lngLat.lng.toFixed(3));
            releaseConfig.activeRelease.lat = parseFloat(e.lngLat.lat.toFixed(3));
        }
    });

}

export function updateForcingCoverage() {
    return renderForcingCoverage(map, config.forcingModel === "norkyst" && !simulation.simulationActive);
}

let landmaskPreloadInFlight = false;
let markerPreloadRevision = 0;
let pendingLandmaskPreload: Float32Array | null = null;
let releaseMarkers: any[] = [];

export async function updateMarker() {
    // A reused marker can retain its previous world-copy position through
    // MapLibre's smart wrapping. Start fresh at the unwrapped release longitude.
    releaseMarkers.forEach(marker => marker.remove());
    releaseMarkers = releaseConfig.releases.map((release, index) => {
        const active = index === releaseConfig.activeReleaseIndex;
        const marker = new maplibregl.Marker({
            color: getReleaseColor(release),
            scale: 0.9,
            opacity: active ? 1 : 0.5,
            draggable: !simulation.simulationActive,
        }).setLngLat([release.lon, release.lat]);
        const element = marker.getElement();
        element.style.display = simulation.simulationActive ? "none" : "";
        element.style.cursor = "grab";
        element.setAttribute("role", "button");
        element.setAttribute("aria-label", `Edit release ${index + 1}`);
        element.setAttribute("aria-pressed", String(active));
        element.tabIndex = 0;
        const select = () => {
            if (!simulation.simulationActive) {
                releaseConfig.activeReleaseIndex = index;
                updateMarkerSelection();
            }
        };
        marker.on("dragstart", () => {
            select();
            element.style.cursor = "grabbing";
        });
        marker.on("dragend", () => {
            element.style.cursor = "grab";
            if (simulation.simulationActive) return;
            const position = marker.getLngLat();
            release.lon = parseFloat(position.lng.toFixed(3));
            release.lat = parseFloat(position.lat.toFixed(3));
        });
        element.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            select();
        });
        element.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                select();
            }
        });
        return marker.addTo(map);
    });
    updateMarkerSelection();

    const positions = new Float32Array(getReleasePositions());
    const currentDate = parseInt(config.startDate.replace(/-/g, ""));
    if (!simulation.simulationActive) {
        cancelMarkerPreloads();
        void preload_forcing(positions, currentDate, config.forcingModel)
            .catch(error => {
                if (error?.name !== "AbortError") console.warn("forcing preload failed", error);
            });
        queueLandmaskPreload(positions);
    }
}

function queueLandmaskPreload(positions: Float32Array) {
    pendingLandmaskPreload = positions;
    if (!landmaskPreloadInFlight) {
        void runPendingLandmaskPreload();
    }
}

export function cancelMarkerPreloads() {
    markerPreloadRevision++;
    pendingLandmaskPreload = null;
    cancel_marker_preloads();
}

export function updateMarkerSelection() {
    releaseMarkers.forEach((marker, index) => {
        const active = index === releaseConfig.activeReleaseIndex;
        marker.setOpacity(active ? 1 : 0.5);
        const element = marker.getElement();
        element.setAttribute("aria-pressed", String(active));
    });
    visualization.currentMarker = releaseMarkers[releaseConfig.activeReleaseIndex] ?? null;
}

async function runPendingLandmaskPreload() {
    landmaskPreloadInFlight = true;
    try {
        while (pendingLandmaskPreload) {
            const revision = markerPreloadRevision;
            const positions = pendingLandmaskPreload;
            pendingLandmaskPreload = null;

            try {
                const engine = simulation.proteus;
                if (!engine || simulation.simulationActive) continue;
                await engineWork.waitForIdle(engine);
                if (revision !== markerPreloadRevision || simulation.proteus !== engine ||
                    simulation.simulationActive || pendingLandmaskPreload) continue;
                await engineWork.run(engine, () => engine.load_landmask_tiles(positions));
            } catch (e) {
                if (revision === markerPreloadRevision && !(e instanceof Error && e.name === "AbortError")) {
                    console.error("Landmask preload failed:", e);
                }
            }
        }
    } finally {
        landmaskPreloadInFlight = false;
    }
}

export function awaitLandmaskPreload(): Promise<void> {
    if (!simulation.simulationActive) {
        queueLandmaskPreload(new Float32Array(getReleasePositions()));
    }
    return new Promise(resolve => {
        const check = () => {
            if (!landmaskPreloadInFlight) {
                resolve();
            } else {
                setTimeout(check, 10);
            }
        };
        check();
    });
}

export function zoom() {
    if (!visualization.autoZoom || !map) return;
    const activeLongitude = releaseConfig.activeRelease?.lon;
    const referenceLongitude = Number.isFinite(activeLongitude)
        ? activeLongitude
        : map.getCenter().lng;
    const bounds = getReleaseBounds(releaseConfig.releases, referenceLongitude);
    if (!bounds) return;
    const { width, height } = map.getContainer().getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    const padding = Math.min(80, width * 0.15, height * 0.15);
    map.fitBounds(bounds, {
        bearing: map.getBearing(),
        padding: {
            top: height * 0.1 + padding,
            bottom: padding,
            left: width * 0.15 + padding,
            right: padding,
        },
        maxZoom: Math.max(6, map.getZoom()),
        duration: 1500,
    });
}

export function updateReleaseFootprints(visible: boolean) {
    if (!map) return;
    renderReleaseFootprints(map, visible ? releaseConfig.releases.map(release => ({
        lon: release.lon,
        lat: release.lat,
        radius: release.radius,
        color: getReleaseColor(release),
    })) : []);
}

export function setMarkerVisible(visible: boolean) {
    if (map) map.getCanvas().style.cursor = simulation.simulationActive ? "" : "crosshair";
    releaseMarkers.forEach(marker => {
        const draggable = visible && !simulation.simulationActive;
        if (marker.isDraggable() !== draggable) marker.setDraggable(draggable);
        marker.getElement().style.display = visible ? "" : "none";
    });
}
