import circle from "@turf/circle";
import type { FeatureCollection, Point, Polygon } from "geojson";
import type { GeoJSONSource, Map } from "maplibre-gl";

interface ReleaseFootprint {
    lon: number;
    lat: number;
    radius: number;
    color: string;
    label?: string;
}

type FootprintProperties = {
    color: string;
    label: string;
    center: [number, number];
};
type Footprints = FeatureCollection<Polygon, FootprintProperties>;
const sourceId = "release-footprints";
export const releaseLabelColor = "#ffe066";
const states = new WeakMap<Map, { data: Footprints; sync: () => void }>();

export function createReleaseFootprints(
    releases: readonly ReleaseFootprint[],
): Footprints {
    return {
        type: "FeatureCollection",
        features: releases.flatMap((release, index) => {
            if (
                !(
                    Number.isFinite(release.lon) &&
                    Number.isFinite(release.lat) &&
                    Math.abs(release.lat) <= 90 &&
                    Number.isFinite(release.radius) &&
                    release.radius > 0
                )
            )
                return [];
            return [
                circle<FootprintProperties>(
                    [release.lon, release.lat],
                    release.radius,
                    {
                        units: "meters",
                        steps: 64,
                        properties: {
                            color: release.color,
                            label:
                                release.label ??
                                (releases.length === 1
                                    ? "Initial Release"
                                    : `Release ${index + 1}`),
                            center: [release.lon, release.lat],
                        },
                    },
                ),
            ];
        }),
    };
}

function withLabels(
    data: Footprints,
): FeatureCollection<Polygon | Point, FootprintProperties> {
    return {
        type: "FeatureCollection",
        features: [
            ...data.features,
            ...data.features.map((feature) => ({
                type: "Feature" as const,
                properties: feature.properties,
                geometry: {
                    type: "Point" as const,
                    coordinates: feature.properties.center,
                },
            })),
        ],
    };
}

export function renderReleaseFootprints(
    target: Map,
    releases: readonly ReleaseFootprint[],
) {
    let state = states.get(target);
    if (!state) {
        state = {
            data: createReleaseFootprints(releases),
            sync: () => syncReleaseFootprints(target),
        };
        states.set(target, state);
        target.on("style.load", state.sync);
        const sync = state.sync;
        target.once("remove", () => {
            target.off("style.load", sync);
            states.delete(target);
        });
    } else {
        state.data = createReleaseFootprints(releases);
    }
    state.sync();
}

function syncReleaseFootprints(target: Map) {
    const current = states.get(target);
    if (!current) return;
    // isStyleLoaded() also waits for source tiles. A serialized style is enough to
    // add layers while tiles are loading or the camera is animating.
    // The style.load listener retries if the initial style isn't available yet.
    if (!target.getStyle()) return;
    const source = target.getSource(sourceId) as GeoJSONSource | undefined;
    if (!current.data.features.length) {
        source?.setData(current.data);
        return;
    }
    if (source) {
        source.setData(withLabels(current.data));
        return;
    }
    target.addSource(sourceId, {
        type: "geojson",
        data: withLabels(current.data),
        tolerance: 0,
        maxzoom: 24,
    });
    // Append above particles and the opaque heatmap so origins remain visible in either mode.
    target.addLayer({
        id: "release-footprints-fill",
        type: "fill",
        source: sourceId,
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": ["get", "color"], "fill-opacity": 0.4 },
    });
    target.addLayer({
        id: "release-footprints-outline",
        type: "line",
        source: sourceId,
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: {
            "line-color": releaseLabelColor,
            "line-opacity": 1,
            "line-width": 1.5,
        },
    });
    target.addLayer({
        id: "release-footprints-labels",
        type: "symbol",
        source: sourceId,
        filter: ["==", ["geometry-type"], "Point"],
        layout: {
            "text-field": ["get", "label"],
            "text-font": ["Open Sans Regular"],
            "text-size": 12,
            "text-variable-anchor": ["left", "right", "top", "bottom"],
            "text-radial-offset": 0.8,
            "text-padding": 4,
            "text-allow-overlap": false,
            "text-ignore-placement": false,
        },
        paint: {
            "text-color": releaseLabelColor,
            "text-halo-color": "#151e26",
            "text-halo-width": 2,
        },
    });
}
