<script lang="ts">
    import { mapUi } from "$lib/stores/index.svelte";
    import { setGraticuleVisible } from "$lib/map";

    const pointerCoordinates = $derived.by(() => {
        const position = mapUi.pointerCoordinates;
        if (!position) return "—";
        const { lat, lon } = position;
        return `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? "S" : "N"}  ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? "W" : "E"}`;
    });
</script>

<div class="map-readout">
    <output aria-label="Pointer coordinates">{pointerCoordinates}</output>
    <div class="map-toggles" role="group" aria-label="Map overlays">
        <button
            type="button"
            aria-label="Graticule"
            aria-pressed={mapUi.showGraticule}
            title={mapUi.showGraticule ? "Hide graticule" : "Show graticule"}
            onclick={() => setGraticuleVisible(!mapUi.showGraticule)}
        >
            <svg viewBox="0 0 20 20" aria-hidden="true">
                <rect x="3" y="3" width="14" height="14" rx="1" />
                <path d="M3 8h14M3 12h14M8 3v14M12 3v14" />
            </svg>
        </button>
        <button
            type="button"
            aria-label="Simulation statistics"
            aria-pressed={mapUi.showStats}
            title={mapUi.showStats ? "Hide statistics" : "Show statistics"}
            onclick={() => (mapUi.showStats = !mapUi.showStats)}
        >
            <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M3 3v14h14M7 13V9M11 13V5M15 13V7" />
            </svg>
        </button>
        <button
            type="button"
            aria-label="Heatmap legend"
            aria-pressed={mapUi.showLegend}
            title={mapUi.showLegend ? "Hide legend" : "Show legend"}
            onclick={() => (mapUi.showLegend = !mapUi.showLegend)}
        >
            <svg viewBox="0 0 20 20" aria-hidden="true">
                <rect x="3" y="3" width="5" height="14" rx="1" />
                <path d="M3 8h5M3 12h5M11 4h6M11 10h4M11 16h6" />
            </svg>
        </button>
    </div>
</div>

<style>
    .map-readout {
        display: flex;
        align-items: center;
        gap: var(--spacing-md);
        margin-left: auto;
        padding: 0 var(--spacing-lg);
        flex-shrink: 0;
        white-space: nowrap;
    }
    output {
        min-width: 215px;
        font: var(--font-size-xxs) var(--font-mono);
        color: var(--text-secondary);
    }
    .map-toggles {
        display: flex;
        gap: var(--spacing-xxs);
    }
    button {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        height: 30px;
        border: var(--border-sm) solid transparent;
        border-radius: var(--border-md);
        color: var(--text-muted);
        background: transparent;
        cursor: pointer;
        transition: background var(--transition-fast), color var(--transition-fast);
    }
    button:hover {
        color: var(--text-primary);
        background: var(--bg-hover);
    }
    button[aria-pressed="true"] {
        color: var(--accent);
        border-color: var(--border-color);
        background: var(--bg-tertiary);
    }
    svg {
        width: 18px;
        height: 18px;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.4;
        stroke-linecap: round;
        stroke-linejoin: round;
    }
    @media (max-width: 1050px) {
        output {
            display: none;
        }
    }
    @media (max-width: 768px) {
        .map-readout {
            padding: 0 var(--spacing-xs);
        }
    }
</style>
