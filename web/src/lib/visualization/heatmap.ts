// heatmap.ts caches derived contours without storing them in snapshot history

interface HeatmapSource {
    activePositions: Float32Array;
    activeMasses: Float32Array;
}

type GenerateHeatmap = (
    positions: Float32Array,
    masses: Float32Array,
    probability: boolean,
    cellSize: number,
    smoothing: number,
    levels: Float32Array,
) => string;

export class HeatmapCache {
    private cached: {
        source: HeatmapSource;
        probability: boolean;
        cellSize: number;
        smoothing: number;
        levels: number[];
        geojson: any;
    }[] = [];

    private generate: GenerateHeatmap;
    private capacity: number;

    constructor(generate: GenerateHeatmap, capacity = 4) {
        this.generate = generate;
        this.capacity = capacity;
    }

    /** Immutable frames and snapshots are cache keys; keep only a few recent results. */
    get(
        source: HeatmapSource,
        cellSize: number,
        smoothing: number,
        levels: readonly number[],
        probability = false,
    ) {
        const index = this.cached.findIndex(
            (cached) =>
                cached.source === source &&
                cached.probability === probability &&
                cached.cellSize === cellSize &&
                cached.smoothing === smoothing &&
                cached.levels.length === levels.length &&
                cached.levels.every((v, i) => v === levels[i]),
        );
        if (index >= 0) {
            const [cached] = this.cached.splice(index, 1);
            this.cached.unshift(cached);
            return cached.geojson;
        }
        const geojson = JSON.parse(this.generate(
            source.activePositions,
            source.activeMasses,
            probability,
            cellSize,
            smoothing,
            new Float32Array(levels),
        ));
        this.cached.unshift({
            source,
            probability,
            cellSize,
            smoothing,
            levels: [...levels],
            geojson,
        });
        this.cached.length = Math.min(this.cached.length, this.capacity);
        return geojson;
    }

    /** release references when starting or resetting a simulation */
    clear() {
        this.cached = [];
    }
}
