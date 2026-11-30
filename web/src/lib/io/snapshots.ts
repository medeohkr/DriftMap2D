// snapshots.ts converts compact playback arrays to and from scenario GeoJSON

import type { Snapshot } from "../stores/history.svelte";
import type { DriftMap2DGeoJson } from "./exportScenario";

/** serialize particle positions only when the user exports a scenario */
export function positionsToCoordinates(positions: Float32Array): number[][] {
    return Array.from({ length: positions.length / 2 }, (_, i) => [positions[i * 2], positions[i * 2 + 1]]);
}

/** preserve the existing MultiPoint file format without retaining point objects in memory */
export function coordinatesToPositions(coordinates: number[][]): Float32Array {
    const positions = new Float32Array(coordinates.length * 2);
    for (let i = 0; i < coordinates.length; i++) {
        const point = coordinates[i];
        if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
            throw new Error("Invalid particle coordinates in scenario");
        }
        positions[i * 2] = point[0];
        positions[i * 2 + 1] = point[1];
    }
    return positions;
}

export function exportSnapshot(snapshot: Snapshot) {
    return {
        type: "Feature" as const,
        properties: {
            day: snapshot.day,
            date: snapshot.dateStr,
            stats: snapshot.stats,
            activeMasses: Array.from(snapshot.activeMasses),
            strandedMasses: Array.from(snapshot.strandedMasses),
        },
        geometry: {
            type: "GeometryCollection" as const,
            geometries: [
                { type: "MultiPoint", coordinates: positionsToCoordinates(snapshot.activePositions) },
                { type: "MultiPoint", coordinates: positionsToCoordinates(snapshot.strandedPositions) },
            ],
        },
    };
}

function readMasses(value: unknown, count: number, fallback: number): Float32Array {
    if (value === undefined) return new Float32Array(count).fill(fallback);
    if (!Array.isArray(value) || value.length !== count ||
        value.some(mass => typeof mass !== "number" || !Number.isFinite(mass) || mass < 0 || !Number.isFinite(Math.fround(mass)))) {
        throw new Error("Invalid particle masses in scenario");
    }
    return new Float32Array(value);
}

export function importSnapshot(feature: DriftMap2DGeoJson["features"][number], initialMass = 1, probability = false): Snapshot {
    const activePositions = coordinatesToPositions(feature.geometry.geometries[0].coordinates);
    const strandedPositions = coordinatesToPositions(feature.geometry.geometries[1].coordinates);
    // Legacy files only contain rounded total floating mass, so individual masses are estimates.
    const total = Number(feature.properties.stats?.totalMass);
    const activeCount = activePositions.length / 2;
    const activeFallback = !probability && activeCount > 0 && Number.isFinite(total) && total >= 0
        ? total / activeCount : initialMass;
    return {
        day: feature.properties.day,
        dateStr: feature.properties.date,
        stats: feature.properties.stats,
        activePositions,
        strandedPositions,
        activeMasses: readMasses(feature.properties.activeMasses, activeCount, activeFallback),
        strandedMasses: readMasses(feature.properties.strandedMasses, strandedPositions.length / 2, initialMass),
    };
}
