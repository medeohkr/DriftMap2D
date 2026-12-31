import { pickDisplayPreferences, type DisplayPreferences } from "../../visualization/displaySettings";
import { config } from '$lib/stores/config.svelte';
import { releaseConfig } from '$lib/stores/releases.svelte';
import { visualization } from '$lib/stores/visualization.svelte';
import { oilOverrides } from '$lib/stores/oil-overrides.svelte';
import { objectOverrides } from '$lib/stores/object-overrides.svelte';
import { genericOverrides } from '$lib/stores/generic-overrides.svelte';
import { history } from '$lib/stores/history.svelte';
import type { ScenarioSettings } from "../settings";
import { getTotalDays } from "$lib/utils/datetime";
import { getModuleProfiles } from "../state";
import { exportSnapshot } from './snapshots';
import type { Stats } from "../../stores/stats.svelte";

export interface DriftMap2DConfig extends Omit<ScenarioSettings, "sar"> {
    sar: Omit<ScenarioSettings["sar"], "query"> & { query?: string };

    // Visualization
    visualization: Partial<DisplayPreferences> & {
        particleRadius: number;
        gridUpdateInterval: number;
        gridSize: number;
        smoothLevel: number;
        visualizationMode: string;
        autoZoom: boolean;
    };
}

export interface DriftMap2DGeoJson {
    type: "FeatureCollection";
    properties: {
        model: "DriftMap2D";
        version: string;
        date: string;
        includesSnapshots: boolean;
        config: DriftMap2DConfig;
        /** Release index for each particle ID, in creation order across the entire run. */
        particleReleaseIndices?: number[];
    };
    features: Array<{
        type: "Feature";
        properties: {
            day: number;
            date: string;
            stats: any;
            /** Tonnes, or unit weights for SAR, in the same order as each MultiPoint group. */
            activeMasses?: number[];
            strandedMasses?: number[];
            activeIds?: number[];
            strandedIds?: number[];
            activeBirthDays?: number[];
            strandedBirthDays?: number[];
            releaseStats?: Stats[];
        };
        geometry: {
            type: "GeometryCollection";
            geometries: any[];
        };
    }>;
}

export function getCurrentConfig(): DriftMap2DConfig {
    return {
        tracerType: config.tracerType,
        direction: config.direction,
        forcingModel: config.forcingModel,

        particleCount: config.particleCount,
        timeStepMin: config.timeStepMin,
        snapshotInterval: config.snapshotInterval,
        advectionScheme: config.advectionScheme,
        diffusionScheme: config.diffusionScheme,
        diffusionCoeffs: [...config.diffusionCoeffs],
        moduleProfiles: getModuleProfiles(),

        startDate: config.startDate,
        startTime: config.startTime,
        endDate: config.endDate,
        endTime: config.endTime,
        totalDays: getTotalDays(),

        releases: releaseConfig.releases.map(r => ({
            lat: r.lat,
            lon: r.lon,
            radius: r.radius,
            schedule: r.schedule.map(s => ({
                amount: s.amount,
                duration: s.duration,
            })),
        })),

        oil: {
            id: oilOverrides.id,
            query: oilOverrides.query,
            windFactor: oilOverrides.windFactor,
            deflectionScheme: oilOverrides.deflectionScheme,
            windDeflection: oilOverrides.windDeflection,
            emulOnset: oilOverrides.emulOnset,
            bullwinkleFrac: oilOverrides.bullwinkleFrac,
            bulltime: oilOverrides.bulltime,
        },

        sar: {
            id: objectOverrides.id,
            query: objectOverrides.query,
            jibeProbability: objectOverrides.jibeProbability,
            capsizing: objectOverrides.capsizing,
            capsizeThreshold: objectOverrides.capsizeThreshold,
            capsizeFraction: objectOverrides.capsizeFraction,
            capsizeSigma: objectOverrides.capsizeSigma,
        },

        generic: {
            windFactor: genericOverrides.windFactor,
            windDeflection: genericOverrides.windDeflection,
        },

        visualization: {
            ...pickDisplayPreferences(visualization),
            particleRadius: visualization.particleRadius,
            gridUpdateInterval: visualization.gridUpdateInterval,
            gridSize: visualization.gridSize,
            smoothLevel: visualization.smoothLevel,
            visualizationMode: visualization.visualizationMode,
            autoZoom: visualization.autoZoom,
        },
    };
}

/**
 * Format a latitude or longitude value as a hemisphere-suffixed string.
 * e.g. -48.4 -> "48S" (with pos="N", neg="S")
 */
function formatCoord(value: number, pos: string, neg: string): string {
    return `${Math.abs(value).toFixed(0)}${value >= 0 ? pos : neg}`;
}

/**
 * Build a descriptive filename from the current scenario state.
 *
 * Examples:
 *   driftmap2d-scenario-sar-48N125W-2026-10-17.geojson
 *   driftmap2d-config-oil-26N56E-2026-10-17.geojson
 */
export function buildFilename(hasSnapshots: boolean): string {
    const firstRelease = releaseConfig.releases[0];
    const location = firstRelease
        ? `${formatCoord(firstRelease.lat, "N", "S")}${formatCoord(firstRelease.lon, "E", "W")}`
        : "unnamed";

    const stamp = new Date().toISOString().slice(0, 10);

    if (hasSnapshots) {
        return `driftmap2d-scenario-${config.tracerType}-${location}-${stamp}.geojson`;
    } else {
        return `driftmap2d-config-${config.tracerType}-${location}-${stamp}.geojson`;
    }
}

export function exportScenario(filename?: string): void {
    const config = getCurrentConfig();
    const hasSnapshots = history.simulationHistory.length > 0;

    const geojson: DriftMap2DGeoJson = {
        type: "FeatureCollection",
        properties: {
            model: "DriftMap2D",
            version: "0.8",
            date: new Date().toISOString(),
            includesSnapshots: hasSnapshots,
            config,
            particleReleaseIndices: hasSnapshots && history.particleReleaseIndices
                ? Array.from(history.particleReleaseIndices) : undefined,
        },
        features: history.simulationHistory.map(exportSnapshot),
    };

    const blob = new Blob([JSON.stringify(geojson)], {
        type: "application/geo+json",
    });

    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename ?? buildFilename(hasSnapshots);
    a.click();
    URL.revokeObjectURL(a.href);
}
