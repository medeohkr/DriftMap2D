import {
    activeParticleColor,
    concentrationLevels,
    paletteColors,
    contourColorStops,
    type DisplayPreferences,
} from "./displaySettings";
import { map } from "$lib/map";
import {
    config,
    simulation,
    timeline,
    visualization,
    stats,
    history,
    releaseConfig,
} from "../stores/index.svelte";
import { HeatmapCache } from "./heatmap";
import { ParticleHeatmap } from "../../pkg/proteus_wasm";
import { ParticleFrameCache, type ParticleFrame } from "./particleFrame";
import type { Snapshot } from "../stores/history.svelte";
import { ParticleLayer } from "../map/layers/particleLayer";
import { particleLayer } from "../map/layers/particle";
import { TrajectoryBufferCache } from "./trajectory";
import { TrajectoryLayer } from "../map/layers/trajectoryLayer";
import { engineWork } from "$lib/simulation/engineWork";
import { getAverageReleasePosition, getTotalDays } from "$lib/utils";

export const trajectoryLayer = new TrajectoryLayer();
export const trajectoryDots = new ParticleLayer("trajectory-dots", 1);
let contourGenerator: ParticleHeatmap | null = null;
const heatmapCache = new HeatmapCache((...args) =>
    (contourGenerator ??= new ParticleHeatmap()).generate(...args),
);
const frameCache = new ParticleFrameCache();
const trajectoryCache = new TrajectoryBufferCache();

export function resetVisualizationCaches() {
    heatmapCache.clear();
    contourGenerator?.free();
    contourGenerator = null;
    frameCache.clear();
    trajectoryCache.clear();
    trajectoryLayer.clear();
    trajectoryDots.clear();
    filteredFrame = null;
    trajectorySelection = null;
    visualization.activeProbabilityShare = null;
    displayedHeatmap = { type: "FeatureCollection", features: [] };
}

export function getParticleFrame() {
    const source = simulation.proteus;
    if (!source) return null;
    return simulation.stepInFlight || engineWork.isBusy(source)
        ? frameCache.peek(source)
        : frameCache.get(source);
}

let displayedHeatmap: any = { type: "FeatureCollection", features: [] };

function displayFrame() {
    return timeline.playbackMode
        ? history.simulationHistory[timeline.timelineDay]
        : getParticleFrame();
}

function releaseIndicesFor(frame: ParticleFrame | Snapshot) {
    return "releaseIndices" in frame
        ? frame.releaseIndices
        : history.particleReleaseIndices;
}

function filterParticles(
    positions: Float32Array,
    ids: Uint32Array | null,
    indices: Uint32Array,
    release: number,
) {
    const offsets: number[] = [];
    ids?.forEach((id, offset) => {
        if (indices[id] === release) offsets.push(offset);
    });
    const selected = new Float32Array(offsets.length * 2);
    offsets.forEach((offset, index) => {
        selected[index * 2] = positions[offset * 2];
        selected[index * 2 + 1] = positions[offset * 2 + 1];
    });
    return { positions: selected, offsets };
}

let filteredFrame: {
    source: ParticleFrame | Snapshot;
    release: number;
    data: Pick<
        Snapshot,
        "activePositions" | "strandedPositions" | "activeMasses"
    >;
} | null = null;

function displayParticles(source: ParticleFrame | Snapshot) {
    const release = visualization.releaseFilter;
    if (release == null) return source;
    const indices = releaseIndicesFor(source);
    if (!indices) return source;
    if (filteredFrame?.source === source && filteredFrame.release === release)
        return filteredFrame.data;
    const active = filterParticles(
        source.activePositions,
        source.activeIds,
        indices,
        release,
    );
    const stranded = filterParticles(
        source.strandedPositions,
        source.strandedIds,
        indices,
        release,
    );
    const data = {
        activePositions: active.positions,
        activeMasses: Float32Array.from(
            active.offsets,
            (offset) => source.activeMasses[offset],
        ),
        strandedPositions: stranded.positions,
    };
    filteredFrame = { source, release, data };
    return data;
}

let trajectorySelection: {
    indices: Uint32Array;
    release: number;
    ids: number[];
} | null = null;

function trajectoryCandidates(indices: Uint32Array | null | undefined) {
    const release = visualization.releaseFilter;
    if (release == null || !indices) return;
    if (
        trajectorySelection?.indices === indices &&
        trajectorySelection.release === release
    )
        return trajectorySelection.ids;
    const ids: number[] = [];
    indices.forEach((index, id) => {
        if (index === release) ids.push(id);
    });
    if (
        trajectorySelection?.release === release &&
        trajectorySelection.ids.length === ids.length &&
        trajectorySelection.ids.every((id, index) => id === ids[index])
    ) {
        trajectorySelection.indices = indices;
        return trajectorySelection.ids;
    }
    trajectorySelection = { indices, release, ids };
    return ids;
}

export function getHeatmapColors() {
    const count =
        config.tracerType === "sar"
            ? visualization.probabilityLevels.length
            : visualization.colorBands;
    return paletteColors(visualization.palette, count);
}

export function initGridLayer() {
    map.on("style.load", () => {
        if (map.getSource("concentration")) return;
        map.addSource("concentration", {
            type: "geojson",
            data: displayedHeatmap,
            tolerance: 0,
            maxzoom: 24,
        });
        map.addLayer({
            id: "concentration-fill",
            type: "fill",
            source: "concentration",
            paint: {
                "fill-opacity": 1.0,
                "fill-antialias": false,
            },
        });
        map.addSource("sar-probability", {
            type: "geojson",
            data: {
                type: "FeatureCollection",
                features: [],
            },
            tolerance: 0,
            maxzoom: 24,
        });

        map.addLayer(trajectoryLayer);
        map.addLayer(trajectoryDots);
        map.addLayer(particleLayer);
        particleLayer.setRadius(visualization.particleRadius);

        updateConcentrationLayer();
        updateParticleAppearance();
        updateTrajectoryAppearance();
        toggleVisualizationMode();
        updateSnapshotVisualization();
    });
}

export function getScaledConcentrations() {
    return concentrationLevels(visualization);
}

export function tonsPerKm2ToTonsPerCell(value: number) {
    const release =
        visualization.releaseFilter == null
            ? undefined
            : releaseConfig.releases[visualization.releaseFilter];
    const kmPerDegreeLon =
        111.12 *
        Math.cos(
            ((release?.lat ?? getAverageReleasePosition()[1]) * Math.PI) / 180,
        );
    const kmPerDegreeLat = 111.12;
    const cellAreaKm2 =
        kmPerDegreeLon *
        kmPerDegreeLat *
        visualization.gridSize *
        visualization.gridSize;

    return value * cellAreaKm2;
}

export function updateConcentrationLayer(
    settings: DisplayPreferences = visualization,
    tracer = config.tracerType,
) {
    if (!map?.getLayer("concentration-fill")) return;
    const sar = tracer === "sar";
    const thresholds = sar
        ? settings.probabilityLevels
        : concentrationLevels(settings).map(tonsPerKm2ToTonsPerCell);
    const colors = paletteColors(settings.palette, thresholds.length);
    if (sar) colors.reverse();
    const stops = contourColorStops(thresholds, colors);
    // Each contour has a discrete threshold; zero stays transparent on both scales.
    map.setPaintProperty("concentration-fill", "fill-color", [
        "step",
        ["get", "concentration"],
        "rgba(0,0,0,0)",
        ...stops,
    ]);
    map.setPaintProperty(
        "concentration-fill",
        "fill-opacity",
        settings.heatmapOpacity / 100,
    );
}

export function toggleVisualizationMode() {
    if (!map?.getLayer("concentration-fill")) return;
    const isHeatmap = visualization.visualizationMode === "heatmap";
    map.setLayoutProperty(
        "concentration-fill",
        "visibility",
        isHeatmap ? "visible" : "none",
    );
    trajectoryLayer.setVisible(
        visualization.visualizationMode === "trajectory",
    );
    trajectoryDots.setVisible(visualization.visualizationMode === "trajectory");
    particleLayer.setVisible(visualization.visualizationMode === "particles");
}

export function toggleParticleMode() {
    if (visualization.visualizationMode === "particles") return;
    visualization.visualizationMode = "particles";
    toggleVisualizationMode();
    if (timeline.playbackMode || simulation.simulationActive)
        updateParticleVisualization();
}

export function toggleHeatmapMode() {
    if (visualization.visualizationMode === "heatmap") return;
    visualization.visualizationMode = "heatmap";
    toggleVisualizationMode();
    if (timeline.playbackMode || simulation.simulationActive)
        updateHeatmapVisualization();
}

export function toggleTrajectoryMode() {
    if (visualization.visualizationMode === "trajectory") return;
    visualization.visualizationMode = "trajectory";
    toggleVisualizationMode();
    if (simulation.simulationActive) updateTrajectoryVisualization();
}

export function updateTrajectoryAppearance() {
    trajectoryLayer.setAppearance(
        paletteColors(visualization.trajectoryPalette, 4),
        visualization.trajectoryThickness,
        visualization.trajectoryOpacity / 100,
        getTotalDays(),
    );
    trajectoryDots.setRadius(3);
    trajectoryDots.setAppearance(
        activeParticleColor(visualization),
        visualization.strandedColor,
        100,
    );
}

export function updateTrajectoryVisualization() {
    updateTrajectoryAppearance();
    if (!simulation.simulationActive) return;
    const live = timeline.playbackMode ? null : getParticleFrame();
    const display = trajectoryCache.update(
        history.simulationHistory,
        visualization.maxTrajectoryLines,
        config.particleCount,
        timeline.playbackMode
            ? timeline.timelineDay
            : history.simulationHistory.length - 1,
        live,
        trajectoryCandidates(
            live?.releaseIndices ?? history.particleReleaseIndices,
        ),
    );
    trajectoryLayer.setData(display.segments, display.tips, display.time);
    trajectoryDots.setPositions(
        display.activePositions,
        display.strandedPositions,
    );
}

export function updateParticleAppearance(
    settings: Pick<
        DisplayPreferences,
        | "mapStyle"
        | "particleColorMode"
        | "particleRadius"
        | "particleColor"
        | "strandedColor"
        | "particleOpacityMode"
        | "particleOpacity"
    > = visualization,
) {
    particleLayer.setRadius(settings.particleRadius);
    particleLayer.setAppearance(
        activeParticleColor(settings),
        settings.strandedColor,
        settings.particleOpacityMode === "auto"
            ? "auto"
            : settings.particleOpacity,
    );
    trajectoryDots.setAppearance(
        activeParticleColor(settings),
        settings.strandedColor,
        100,
    );
}

export function updateParticleVisualization() {
    updateParticleAppearance();
    if (!simulation.simulationActive) return;
    const frame = displayFrame();
    if (frame) {
        const particles = displayParticles(frame);
        particleLayer.setPositions(
            particles.activePositions,
            particles.strandedPositions,
        );
    }
}

/** update only the visible view when changing the playback snapshot */
export function updateSnapshotVisualization() {
    if (!simulation.simulationActive) return;
    const frame = displayFrame();
    const report =
        frame?.releaseStats?.[visualization.releaseFilter ?? -1] ??
        frame?.stats;
    if (report) Object.assign(stats, report);
    if (visualization.visualizationMode === "particles")
        updateParticleVisualization();
    else if (visualization.visualizationMode === "heatmap")
        updateHeatmapVisualization();
    else updateTrajectoryVisualization();
}

export function updateHeatmapVisualization() {
    const geojson = getHeatmapGeojson();
    displayedHeatmap = geojson ?? { type: "FeatureCollection", features: [] };
    map?.getSource("concentration")?.setData(displayedHeatmap);
}

export function captureSnapshot(day: number) {
    const frame = getParticleFrame();
    if (frame?.releaseIndices)
        history.particleReleaseIndices = frame.releaseIndices;
    history.simulationHistory.push({
        day: day,
        dateStr: simulation.proteus?.current_time_str() ?? "",
        activePositions: frame?.activePositions ?? new Float32Array(),
        strandedPositions: frame?.strandedPositions ?? new Float32Array(),
        activeMasses: frame?.activeMasses ?? new Float32Array(),
        strandedMasses: frame?.strandedMasses ?? new Float32Array(),
        activeIds: frame?.activeIds ?? null,
        strandedIds: frame?.strandedIds ?? null,
        activeBirthDays: frame?.activeBirthDays ?? null,
        strandedBirthDays: frame?.strandedBirthDays ?? null,
        releaseStats: frame?.releaseStats,
        stats: {
            ...(frame?.stats ?? stats),
        },
    });
}

export function getHeatmapGeojson() {
    const frame = displayFrame();
    if (!frame) {
        visualization.activeProbabilityShare = null;
        return { type: "FeatureCollection", features: [] };
    }
    const source = displayParticles(frame);
    const probability = config.tracerType === "sar";
    const released =
        source.activePositions.length + source.strandedPositions.length;
    visualization.activeProbabilityShare = probability
        ? (released > 0 ? source.activePositions.length / released : 0)
        : null;
    if (probability && !source.activePositions.length) {
        return { type: "FeatureCollection", features: [] };
    }
    const levels = probability
        ? visualization.probabilityLevels
        : getScaledConcentrations().map(tonsPerKm2ToTonsPerCell);
    return heatmapCache.get(
        source,
        visualization.gridSize,
        visualization.smoothLevel,
        levels,
        probability,
    );
}
