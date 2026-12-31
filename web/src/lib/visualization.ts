import { activeParticleColor, concentrationLevels, paletteColors, contourColorStops, type DisplayPreferences } from "./displaySettings";
import { map } from "./map";
import {
    config,
    simulation,
    timeline,
    visualization,
    stats,
    history,
} from "./stores/index.svelte";
import { HeatmapCache } from "./heatmap";
import { ParticleHeatmap } from "../pkg/proteus_wasm";
import { ParticleFrameCache } from "./particleFrame";
import { ParticleLayer } from "./particleLayer";
import { TrajectoryBufferCache } from "./trajectory";
import { TrajectoryLayer } from "./trajectoryLayer";
import { engineWork } from "./engineWork";
import { getAverageReleasePosition, getTotalDays } from "./utils";

export const particleLayer = new ParticleLayer();
export const trajectoryLayer = new TrajectoryLayer();
export const trajectoryDots = new ParticleLayer("trajectory-dots", 1);
let contourGenerator: ParticleHeatmap | null = null;
const heatmapCache = new HeatmapCache((...args) =>
    (contourGenerator ??= new ParticleHeatmap()).generate(...args));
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
    displayedHeatmap = { type: "FeatureCollection", features: [] };
}

export function getParticleFrame() {
    const source = simulation.proteus;
    if (!source) return null;
    return simulation.stepInFlight || engineWork.isBusy(source) ? frameCache.peek(source) : frameCache.get(source);
}

let displayedHeatmap: any = { type: "FeatureCollection", features: [] };

export function getHeatmapColors() {
    const count = config.tracerType === "sar" ? visualization.probabilityLevels.length : visualization.colorBands;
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
    const kmPerDegreeLon =
        111.12 * Math.cos((getAverageReleasePosition()[1] * Math.PI) / 180);
    const kmPerDegreeLat = 111.12;
    const cellAreaKm2 =
        kmPerDegreeLon *
        kmPerDegreeLat *
        visualization.gridSize *
        visualization.gridSize;

    return value * cellAreaKm2;
}

export function updateConcentrationLayer(settings: DisplayPreferences = visualization, tracer = config.tracerType) {
    if (!map?.getLayer("concentration-fill")) return;
    const sar = tracer === "sar";
    const thresholds = sar ? settings.probabilityLevels : concentrationLevels(settings).map(tonsPerKm2ToTonsPerCell);
    const colors = paletteColors(settings.palette, thresholds.length);
    if (sar) colors.reverse();
    const stops = contourColorStops(thresholds, colors);
    // Each contour has a discrete threshold; zero stays transparent on both scales.
    map.setPaintProperty("concentration-fill", "fill-color", [
        "step", ["get", "concentration"], "rgba(0,0,0,0)", ...stops,
    ]);
    map.setPaintProperty("concentration-fill", "fill-opacity", settings.heatmapOpacity / 100);
}

export function toggleVisualizationMode() {
    if (!map?.getLayer("concentration-fill")) return;
    const isHeatmap = visualization.visualizationMode === "heatmap";
    map.setLayoutProperty(
        "concentration-fill",
        "visibility",
        isHeatmap ? "visible" : "none",
    );
    trajectoryLayer.setVisible(visualization.visualizationMode === "trajectory");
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
    trajectoryLayer.setAppearance(paletteColors(visualization.trajectoryPalette, 4),
        visualization.trajectoryThickness, visualization.trajectoryOpacity / 100, getTotalDays());
    trajectoryDots.setRadius(3);
    trajectoryDots.setAppearance(activeParticleColor(visualization), visualization.strandedColor, 100);
}

export function updateTrajectoryVisualization() {
    updateTrajectoryAppearance();
    if (!simulation.simulationActive) return;
    const display = trajectoryCache.update(history.simulationHistory, visualization.maxTrajectoryLines,
        config.particleCount, timeline.playbackMode ? timeline.timelineDay : history.simulationHistory.length - 1,
        timeline.playbackMode ? null : getParticleFrame());
    trajectoryLayer.setData(display.segments, display.tips, display.time);
    trajectoryDots.setPositions(display.activePositions, display.strandedPositions);
}

export function updateParticleAppearance(settings: Pick<DisplayPreferences, "mapStyle" | "particleColorMode" | "particleRadius" | "particleColor" | "strandedColor" | "particleOpacityMode" | "particleOpacity"> = visualization) {
    particleLayer.setRadius(settings.particleRadius);
    particleLayer.setAppearance(activeParticleColor(settings), settings.strandedColor,
        settings.particleOpacityMode === "auto" ? "auto" : settings.particleOpacity);
    trajectoryDots.setAppearance(activeParticleColor(settings), settings.strandedColor, 100);
}

export function updateParticleVisualization() {
    updateParticleAppearance();
    if (!simulation.simulationActive) return;
    if (timeline.playbackMode) {
        const snapshot = history.simulationHistory[timeline.timelineDay];
        if (snapshot) particleLayer.setPositions(snapshot.activePositions, snapshot.strandedPositions);
        return;
    }
    const proteus = simulation.proteus;
    if (proteus) {
        const frame = getParticleFrame();
        if (frame) particleLayer.setPositions(frame.activePositions, frame.strandedPositions);
    }
}

/** update only the visible view when changing the playback snapshot */
export function updateSnapshotVisualization() {
    if (!simulation.simulationActive) return;
    if (visualization.visualizationMode === "particles") updateParticleVisualization();
    else if (visualization.visualizationMode === "heatmap") updateHeatmapVisualization();
    else updateTrajectoryVisualization();
}

export function updateHeatmapVisualization() {
    const geojson = getHeatmapGeojson();
    displayedHeatmap = geojson ?? { type: "FeatureCollection", features: [] };
    map?.getSource("concentration")?.setData(displayedHeatmap);
}

export function captureSnapshot(day: number) {
    const frame = getParticleFrame();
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
        stats: {
            ...(frame?.stats ?? stats),
        },
    });
}

export function getHeatmapGeojson() {
    const source = timeline.playbackMode
        ? history.simulationHistory[timeline.timelineDay]
        : getParticleFrame();
    if (!source) return { type: "FeatureCollection", features: [] };
    const levels = config.tracerType === "sar"
        ? visualization.probabilityLevels
        : getScaledConcentrations().map(tonsPerKm2ToTonsPerCell);
    return heatmapCache.get(source, visualization.gridSize, visualization.smoothLevel, levels, config.tracerType === "sar");
}
