import { readDisplayPreferences } from "../../visualization/displaySettings";
import { config } from '$lib/stores/config.svelte';
import { releaseConfig } from '$lib/stores/releases.svelte';
import { visualization } from '$lib/stores/visualization.svelte';
import { history } from '$lib/stores/history.svelte';
import type { DriftMap2DGeoJson } from './exportScenario';
import { readScenarioSettings, type ScenarioSettings } from "../settings";
import { applyScenarioSettings } from "../state";
import { showToast } from '$lib/stores/toast.svelte';
import { timeline } from '$lib/stores/timeline.svelte';
import { resetSimulation } from '$lib/simulation';
import { zoom, updateReleaseFootprints } from '$lib/map';
import { simulation } from '$lib/stores/simulation.svelte';
import { updateConcentrationLayer } from '$lib/visualization';
import { importSnapshot } from './snapshots';

function applyImportedConfig(settings: ScenarioSettings, display: unknown, legacyTrajectoryOpacity = false): void {
    const preferences = readDisplayPreferences(display, legacyTrajectoryOpacity);
    const mode = (display as { visualizationMode?: unknown } | null)?.visualizationMode;
    applyScenarioSettings(settings);
    Object.assign(visualization, preferences);
    visualization.visualizationMode = mode === "heatmap" || mode === "trajectory" ? mode : "particles";
}

export function applyConfig(value: unknown): void {
    const settings = readScenarioSettings(value);
    applyImportedConfig(settings, (value as { visualization?: unknown } | null)?.visualization);
}

export function loadSnapshots(geojson: DriftMap2DGeoJson): void {
    const sar = config.tracerType === "sar";
    const total = releaseConfig.releases.reduce((sum, release) =>
        sum + release.schedule.reduce((amount, interval) => amount + interval.amount, 0), 0);
    const initialMass = sar ? 1 : total / Math.max(config.particleCount, 1);
    const snapshots = geojson.features.map(feature => importSnapshot(feature, initialMass, sar));
    const indices = geojson.properties?.particleReleaseIndices;
    const releaseCount = releaseConfig.releases.length;
    if (indices !== undefined && (!Array.isArray(indices) ||
        indices.some(index => !Number.isInteger(index) || index < 0 || index >= releaseCount) ||
        snapshots.some(({ activeIds, strandedIds, releaseStats }) =>
            !activeIds || !strandedIds || (activeIds[activeIds.length - 1] ?? -1) >= indices.length ||
            (strandedIds[strandedIds.length - 1] ?? -1) >= indices.length ||
            !Array.isArray(releaseStats) || releaseStats.length !== releaseCount ||
            releaseStats.some(summary => !summary || !["activeParticles", "stranded", "evaporated", "emulsified", "totalMass"]
                .every(key => typeof summary[key as keyof typeof summary] === "string"))))) {
        throw new Error("Invalid particle release information in scenario");
    }
    history.particleReleaseIndices = indices === undefined ? undefined : new Uint32Array(indices);
    history.simulationHistory = snapshots;
    if (visualization.visualizationMode === "trajectory" && history.simulationHistory.some(
        snapshot => snapshot.activeIds === null || snapshot.strandedIds === null)) visualization.visualizationMode = "particles";
}

export async function importScenario(file: File): Promise<void> {
    try {
        const text = await file.text();
        if (simulation.simulationActive) return;
        const data: DriftMap2DGeoJson = JSON.parse(text);
        
        if (data.properties?.model !== "DriftMap2D") {
            showToast("Not a DriftMap scenario file", 3500, "error");
            return;
        }
        
        const settings = readScenarioSettings(data.properties.config, new Date(),
            data.properties.version === "0.1" ? 1000 : 1);
        await resetSimulation();
        applyImportedConfig(settings, data.properties.config?.visualization, Number(data.properties.version) <= 0.6);

        updateReleaseFootprints(true);

        if (data.properties.includesSnapshots && data.features.length > 0) {
            loadSnapshots(data);
            simulation.simulationActive = true;
            timeline.playbackMode = true;
            zoom();
            updateConcentrationLayer();
            showToast(`Loaded scenario with ${data.features.length} snapshots`, 3500, "success");
        } else {
            showToast("Loaded scenario config", 3500, "success");
        }
    } catch (e) {
        console.error("Import failed:", e);
        showToast("Failed to import scenario", 3500, "error");
    }
}
