// @ts-expect-error
import * as maplibregl from "https://unpkg.com/maplibre-gl@^6.6.0/dist/maplibre-gl.mjs";
import { GeoGrid } from "geogrid-maplibre-gl";
import "geogrid-maplibre-gl/dist/geogrid.css";
import { mount, unmount } from "svelte";
import MapDisplay from "../../components/MapDisplay.svelte";
import {
    simulation,
    config,
    visualization,
    releaseConfig,
} from "../stores/index.svelte";
import { mapUi } from "../stores/mapUi.svelte";
import { preload_forcing, cancel_marker_preloads } from "../../pkg/proteus_wasm";
import {
    getReleasePositions,
    normalizeLongitude,
} from "$lib/utils";
import { renderForcingCoverage } from "$lib/forcing/coverageLayers";
import { getReleaseBounds } from "./releaseBounds";
import {
    getGraticuleSpacing,
    formatGraticuleLabel,
    hideOverlappingGraticuleLabels,
} from "./graticule";
import {
    releaseLabelColor,
    renderReleaseFootprints,
} from "./releaseFootprints";
import { getReleaseColor } from "./releaseColors";
import { engineWork } from "$lib/simulation/engineWork";
import { particleLayer } from "./layers/particle";

export let map: any;
let graticule: GeoGrid | undefined;
let graticuleAdded = false;
let currentMapStyle: string;
let footprintsRequested = false;
const cartoKey = "?key=cb1_2i6g_1_acb8c049139549a1b56e3610";
const mapStyles = {
    dark:
        "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json" +
        cartoKey,
    light:
        "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json" +
        cartoKey,
    satellite: {
        version: 8,
        glyphs: "https://fonts.openmaptiles.org/{fontstack}/{range}.pbf",
        sources: {
            imagery: {
                type: "raster",
                tileSize: 256,
                maxzoom: 19,
                tiles: [
                    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
                ],
                attribution:
                    'Source: <a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9">Esri, Vantor, Earthstar Geographics, and the GIS User Community</a>',
            },
        },
        layers: [
            { id: "satellite-imagery", type: "raster", source: "imagery" },
        ],
    },
};

export function updateMapStyle(style = visualization.mapStyle) {
    if (!map || currentMapStyle === style) return;
    if (graticuleAdded) graticule?.remove();
    graticuleAdded = false;
    graticule = undefined;
    currentMapStyle = style;
    // Replacing the whole style can skip custom layer teardown.
    if (map.getLayer(particleLayer.id)) map.removeLayer(particleLayer.id);
    map.setStyle(mapStyles[style], { diff: false });
}

export function refreshReleaseFootprints(
    show = visualization.showReleaseFootprints,
) {
    updateReleaseFootprints(footprintsRequested, show);
}

export function setGraticuleVisible(visible: boolean) {
    if (visible === mapUi.showGraticule) return;
    mapUi.showGraticule = visible;
    if (graticule) {
        if (visible && !graticuleAdded) {
            graticule.add();
            graticuleAdded = true;
        } else if (!visible && graticuleAdded) {
            graticule.remove();
            graticuleAdded = false;
        }
    }
}

export function initMap() {
    currentMapStyle = visualization.mapStyle;
    map = new maplibregl.Map({
        container: "map",
        style: mapStyles[visualization.mapStyle],
        center: [
            releaseConfig.activeRelease.lon,
            releaseConfig.activeRelease.lat,
        ],
        zoom: 3,
        attributionControl: false,
    });

    const attribution = new maplibregl.AttributionControl();

    const updateCoordinates = (event: {
        lngLat: { lat: number; lng: number };
    }) => {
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
        graticuleAdded = false;
    });
    map.on("style.load", () => {
        // Keep geography subdued so trajectories and concentration remain prominent.
        const layers = map.getStyle().layers;
        const light = currentMapStyle === "light";
        if (light) {
            for (const layer of layers) {
                if (layer.type === "background") {
                    map.setPaintProperty(
                        layer.id,
                        "background-color",
                        "#faf9f5",
                    );
                } else if (layer.type === "fill" && layer.id === "water") {
                    map.setPaintProperty(layer.id, "fill-color", "#b8d7e8");
                }
            }
        }
        for (const layer of currentMapStyle === "dark" ? layers : []) {
            const sourceLayer = layer["source-layer"] ?? "";
            if (layer.type === "background") {
                map.setPaintProperty(layer.id, "background-color", "#2c3238");
            } else if (
                layer.type === "fill" &&
                (sourceLayer === "water" || /water|ocean/i.test(layer.id))
            ) {
                map.setPaintProperty(layer.id, "fill-color", "#151e26");
            } else if (
                layer.type === "fill" &&
                /landcover|landuse|park/i.test(sourceLayer + layer.id)
            ) {
                map.setPaintProperty(layer.id, "fill-color", "#30373d");
            } else if (
                layer.type === "line" &&
                /boundary|admin/i.test(sourceLayer + layer.id)
            ) {
                map.setPaintProperty(layer.id, "line-color", "#505c66");
            }
            if (layer.type === "symbol" && layer.layout?.["text-field"]) {
                map.setPaintProperty(layer.id, "text-color", "#a4afb9");
                map.setPaintProperty(layer.id, "text-halo-color", "#202830");
                map.setPaintProperty(layer.id, "text-halo-width", 1);
            }
        }
        const beforeLayerId = layers.find(
            (layer: { type: string }) => layer.type === "symbol",
        )?.id;
        graticule = new GeoGrid({
            map,
            beforeLayerId,
            gridDensity: getGraticuleSpacing,
            formatLabels: (value) =>
                formatGraticuleLabel(value, getGraticuleSpacing(map.getZoom())),
            gridStyle: {
                color: light
                    ? "rgba(48, 65, 80, 0.2)"
                    : "rgba(147, 164, 179, 0.14)",
                width: 1,
            },
            labelStyle: {
                color: light ? "#455565" : "#93a4b3",
                fontSize: "11px",
                fontFamily: "Segoe UI, sans-serif",
                textShadow: light ? "0 1px 3px white" : "0 1px 3px black",
            },
        });
        // the style is already loaded so add the grid without waiting for another load event
        map.off("load", graticule.add);
        graticuleAdded = false;
        if (mapUi.showGraticule) {
            graticule.add();
            graticuleAdded = true;
        }
    });

    map.on("render", () => {
        if (mapUi.showGraticule)
            hideOverlappingGraticuleLabels(map.getContainer());
    });
    const scale = new maplibregl.ScaleControl({
        maxWidth: 100,
        unit: "metric",
    });
    let display: ReturnType<typeof mount>;
    let displayContainer: HTMLDivElement;
    map.addControl(
        {
            onAdd(controlMap: any) {
                displayContainer = document.createElement("div");
                displayContainer.className =
                    "maplibregl-ctrl map-display-control";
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
        },
        "bottom-right",
    );
    map.getCanvas().style.cursor = simulation.simulationActive
        ? ""
        : "crosshair";
    map.on("style.load", updateForcingCoverage);
    map.on("dragstart", () => {
        map.getCanvas().style.cursor = "move";
    });
    map.on("dragend", () => {
        map.getCanvas().style.cursor = simulation.simulationActive
            ? ""
            : "crosshair";
    });

    map.on("click", (e: any) => {
        if (e.originalEvent.target.closest?.(".maplibregl-marker")) return;
        if (!simulation.simulationActive) {
            releaseConfig.activeRelease.lon = parseFloat(
                e.lngLat.lng.toFixed(3),
            );
            releaseConfig.activeRelease.lat = parseFloat(
                e.lngLat.lat.toFixed(3),
            );
        }
    });
}

export function updateForcingCoverage() {
    return renderForcingCoverage(
        map,
        config.forcingModel === "norkyst" && !simulation.simulationActive,
    );
}

let landmaskPreloadInFlight = false;
let markerPreloadRevision = 0;
let pendingLandmaskPreload: Float32Array | null = null;
let releaseMarkers: any[] = [];

export function updateMarkerAppearance(appearance: {
    markerOpacity: number;
    markerSize: number;
}) {
    if (map) void updateMarker(false, appearance);
}

export async function updateMarker(
    preload = true,
    appearance: { markerOpacity: number; markerSize: number } = visualization,
) {
    // A reused marker can retain its previous world-copy position through
    // MapLibre's smart wrapping. Start fresh at the unwrapped release longitude.
    releaseMarkers.forEach((marker) => marker.remove());
    releaseMarkers = releaseConfig.releases.map((release, index) => {
        const active = index === releaseConfig.activeReleaseIndex;
        const marker = new maplibregl.Marker({
            color: getReleaseColor(release),
            scale: appearance.markerSize / 41,
            opacity: (appearance.markerOpacity / 100) * (active ? 1 : 0.5),
            draggable: !simulation.simulationActive,
        }).setLngLat([release.lon, release.lat]);
        const element = marker.getElement();
        element.style.display = simulation.simulationActive ? "none" : "";
        element.style.cursor = "grab";
        element.setAttribute("role", "button");
        element.setAttribute("aria-label", `Edit release ${index + 1}`);
        element.setAttribute("aria-pressed", String(active));
        element.tabIndex = 0;
        if (releaseConfig.releases.length > 1) {
            const label = document.createElement("span");
            label.className = "release-marker-label";
            label.textContent = `Release ${index + 1}`;
            label.style.color = releaseLabelColor;
            label.setAttribute("aria-hidden", "true");
            element.appendChild(label);
        }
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

    if (!preload) return;
    const positions = new Float32Array(getReleasePositions());
    const currentDate = parseInt(
        (config.direction === "backward"
            ? config.endDate
            : config.startDate
        ).replace(/-/g, ""),
    );
    if (!simulation.simulationActive) {
        cancelMarkerPreloads();
        void preload_forcing(positions, currentDate, config.forcingModel).catch(
            (error) => {
                if (error?.name !== "AbortError")
                    console.warn("forcing preload failed", error);
            },
        );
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
        marker.setOpacity(
            (visualization.markerOpacity / 100) * (active ? 1 : 0.5),
        );
        const element = marker.getElement();
        element.setAttribute("aria-pressed", String(active));
    });
    visualization.currentMarker =
        releaseMarkers[releaseConfig.activeReleaseIndex] ?? null;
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
                if (
                    revision !== markerPreloadRevision ||
                    simulation.proteus !== engine ||
                    simulation.simulationActive ||
                    pendingLandmaskPreload
                )
                    continue;
                await engineWork.run(engine, () =>
                    engine.load_landmask_tiles(positions),
                );
            } catch (e) {
                if (
                    revision === markerPreloadRevision &&
                    !(e instanceof Error && e.name === "AbortError")
                ) {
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
    return new Promise((resolve) => {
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

export function updateReleaseFootprints(
    visible: boolean,
    show = visualization.showReleaseFootprints,
) {
    footprintsRequested = visible;
    if (!map) return;
    const selected = visualization.releaseFilter;
    renderReleaseFootprints(
        map,
        visible && show
            ? releaseConfig.releases.flatMap((release, index) =>
                  selected != null && index !== selected
                      ? []
                      : [
                            {
                                lon: release.lon,
                                lat: release.lat,
                                radius: release.radius,
                                color: getReleaseColor(release),
                                label:
                                    selected != null
                                        ? `Release ${index + 1}`
                                        : undefined,
                            },
                        ],
              )
            : [],
    );
}

export function setMarkerVisible(visible: boolean) {
    if (map)
        map.getCanvas().style.cursor = simulation.simulationActive
            ? ""
            : "crosshair";
    releaseMarkers.forEach((marker) => {
        const draggable = visible && !simulation.simulationActive;
        if (marker.isDraggable() !== draggable) marker.setDraggable(draggable);
        marker.getElement().style.display = visible ? "" : "none";
    });
}
