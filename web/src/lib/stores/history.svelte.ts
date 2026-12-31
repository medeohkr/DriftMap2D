import type { Stats } from "./stats.svelte";

export interface Snapshot {
    activeBirthDays: Float32Array | null;
    strandedBirthDays: Float32Array | null;
    /** Older scenario files have no stable particle identities. */
    activeIds: Uint32Array | null;
    strandedIds: Uint32Array | null;
    day: number;
    dateStr: string;
    activePositions: Float32Array;
    strandedPositions: Float32Array;
    activeMasses: Float32Array;
    strandedMasses: Float32Array;
    stats: Stats;
    releaseStats?: Stats[];
}

export interface History {
    simulationHistory: Snapshot[];
    particleReleaseIndices?: Uint32Array;
}

export const history: History = {
    simulationHistory: [],
};
