import { readDisplayPreferences } from "../displaySettings";
import { config, simulationTimeState } from '$lib/stores/config.svelte';
import { releaseConfig } from '$lib/stores/releases.svelte';
import { visualization } from '$lib/stores/visualization.svelte';
import { oilOverrides } from '$lib/stores/oil-overrides.svelte';
import { objectOverrides } from '$lib/stores/object-overrides.svelte';
import { genericOverrides } from '$lib/stores/generic-overrides.svelte';
import { history } from '$lib/stores/history.svelte';
import type { DriftMap2DGeoJson, DriftMap2DConfig } from './exportScenario';
import { showToast } from '$lib/stores/toast.svelte';
import { timeline } from '$lib/stores/timeline.svelte';
import { resetSimulation } from '$lib/simulation';
import { zoom, updateReleaseFootprints } from '$lib/map';
import { simulation } from '$lib/stores/simulation.svelte';
import { updateConcentrationLayer } from '$lib/visualization';
import { importSnapshot } from './snapshots';

export function applyConfig(cfg: DriftMap2DConfig): void {
    simulationTimeState.version++;
    // Tracer
    config.tracerType = cfg.tracerType;
    config.forcingModel = cfg.forcingModel === "norkyst" ? "norkyst" : "global";
    
    // Simulation
    config.particleCount = cfg.particleCount;
    config.timeStepMin = cfg.timeStepMin;
    config.advectionScheme = cfg.advectionScheme;
    config.diffusionScheme = cfg.diffusionScheme;
    config.diffusionCoeffs = [...cfg.diffusionCoeffs];
    
    // Time
    config.startDate = cfg.startDate;
    config.startTime = cfg.startTime;
    config.endDate = cfg.endDate;
    config.endTime = cfg.endTime;
    config.totalDays = cfg.totalDays;
    
    // Releases
    releaseConfig.activeReleaseIndex = 0;
    releaseConfig.releases = cfg.releases.map(r => ({
        lat: r.lat,
        lon: r.lon,
        radius: r.radius,
        schedule: r.schedule.map(s => ({
            amount: s.amount,
            duration: s.duration,
        })),
    }));
    

    // Oil
    oilOverrides.id = cfg.oil.id;
    oilOverrides.query = cfg.oil.query;
    oilOverrides.windFactor = cfg.oil.windFactor;
    oilOverrides.deflectionScheme = cfg.oil.deflectionScheme as "samuels" | "constant";
    oilOverrides.windDeflection = cfg.oil.windDeflection;
    oilOverrides.emulOnset = cfg.oil.emulOnset === "time" || cfg.oil.emulOnset === "fraction" ? cfg.oil.emulOnset : "oil";
    oilOverrides.bullwinkleFrac = cfg.oil.bullwinkleFrac;
    oilOverrides.bulltime = cfg.oil.bulltime;
    
    // SAR
    objectOverrides.id = cfg.sar.id;
    objectOverrides.query = cfg.sar.id;
    objectOverrides.jibeProbability = cfg.sar.jibeProbability;
    objectOverrides.capsizing = cfg.sar.capsizing;
    objectOverrides.capsizeThreshold = cfg.sar.capsizeThreshold;
    objectOverrides.capsizeFraction = cfg.sar.capsizeFraction;
    objectOverrides.capsizeSigma = cfg.sar.capsizeSigma;
    
    // Generic
    genericOverrides.windFactor = cfg.generic.windFactor;
    genericOverrides.windDeflection = cfg.generic.windDeflection;
    
    // Visualization
    Object.assign(visualization, readDisplayPreferences(cfg.visualization));
    if (cfg.visualization?.visualizationMode === "particles" || cfg.visualization?.visualizationMode === "heatmap") {
        visualization.visualizationMode = cfg.visualization.visualizationMode;
    }
}

export function loadSnapshots(geojson: DriftMap2DGeoJson): void {
    const sar = config.tracerType === "sar";
    const total = releaseConfig.releases.reduce((sum, release) =>
        sum + release.schedule.reduce((amount, interval) => amount + interval.amount, 0), 0);
    const initialMass = sar ? 1 : total / Math.max(config.particleCount, 1);
    history.simulationHistory = geojson.features.map(feature => importSnapshot(feature, initialMass, sar));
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
        
        resetSimulation();
        const cfg = data.properties.config;
        const radiusScale = data.properties.version === "0.1" ? 1000 : 1;
        applyConfig({
            ...cfg,
            releases: cfg.releases.map(release => ({
                ...release,
                radius: release.radius * radiusScale,
            })),
        });
        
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
