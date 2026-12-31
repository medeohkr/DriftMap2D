// particleFrame.ts shares owned position arrays and statistics across consumers of a step

import type { Stats } from "../stores/stats.svelte";

interface RawFrame {
    activeBirthDays: Float32Array;
    strandedBirthDays: Float32Array;
    activeIds: Uint32Array;
    strandedIds: Uint32Array;
    activePositions: Float32Array;
    strandedPositions: Float32Array;
    activeMasses: Float32Array;
    strandedMasses: Float32Array;
    boundingBox: Float32Array;
    /** active count, stranded percent, evaporation percent, emulsification percent, floating tons */
    summary: Float64Array;
    releaseSummaries?: Float64Array;
}

interface FrameSource {
    current_day(): number;
    get_particle_frame(): RawFrame;
    particle_release_indices?(): Uint32Array;
}

export interface ParticleFrame {
    day: number;
    activeBirthDays: Float32Array | null;
    strandedBirthDays: Float32Array | null;
    activeIds: Uint32Array;
    strandedIds: Uint32Array;
    activePositions: Float32Array;
    strandedPositions: Float32Array;
    activeMasses: Float32Array;
    strandedMasses: Float32Array;
    stats: Stats;
    releaseStats?: Stats[];
    releaseIndices: Uint32Array | null;
}

function formatStats(values: Float64Array, offset = 0): Stats {
    return {
        activeParticles: String(values[offset]),
        stranded: values[offset + 1].toFixed(1),
        evaporated: values[offset + 2].toFixed(1),
        emulsified: values[offset + 3].toFixed(1),
        totalMass: values[offset + 4].toFixed(1),
    };
}

export class ParticleFrameCache {
    private cached: {
        source: FrameSource;
        day: number;
        frame: ParticleFrame;
    } | null = null;

    get(source: FrameSource): ParticleFrame {
        const day = source.current_day();
        if (this.cached?.source === source && this.cached.day === day)
            return this.cached.frame;
        const raw = source.get_particle_frame();
        const summaries = raw.releaseSummaries;
        const count =
            raw.activePositions.length / 2 + raw.strandedPositions.length / 2;
        const previous =
            this.cached?.source === source
                ? this.cached.frame.releaseIndices
                : null;
        const releaseIndices = !summaries?.length
            ? null
            : previous?.length === count
              ? previous
              : (source.particle_release_indices?.() ?? null);
        const frame = {
            day,
            activeBirthDays: raw.activeBirthDays ?? null,
            strandedBirthDays: raw.strandedBirthDays ?? null,
            activeIds: raw.activeIds,
            strandedIds: raw.strandedIds,
            activePositions: raw.activePositions,
            strandedPositions: raw.strandedPositions,
            activeMasses: raw.activeMasses,
            strandedMasses: raw.strandedMasses,
            stats: formatStats(raw.summary),
            releaseStats: summaries?.length
                ? Array.from({ length: summaries.length / 5 }, (_, index) =>
                      formatStats(summaries, index * 5),
                  )
                : undefined,
            releaseIndices,
        };
        this.cached = { source, day, frame };
        return frame;
    }

    clear() {
        this.cached = null;
    }

    peek(source: FrameSource) {
        return this.cached?.source === source ? this.cached.frame : null;
    }
}
