<script lang="ts">
    import {
        simulation,
        config,
        visualization,
        mapUi,
    } from "$lib/stores/index.svelte";
    import { roundToSigFigs, formatNumber } from "$lib/utils";
    import { getScaledConcentrations, getHeatmapColors } from "$lib/visualization";
    const dataAvailable = $derived(simulation.simulationActive && visualization.visualizationMode === "heatmap");
    const colors = $derived(getHeatmapColors().slice().reverse());
    const values = $derived(config.tracerType === "sar" ? visualization.probabilityLevels : getScaledConcentrations().slice().reverse());
</script>

{#if mapUi.showLegend}
    <div id="concentration-legend">
        <div class="legend-bars">
            {#each colors as color}<div style:background={color}></div>{/each}
        </div>
        <div class="legend-labels">
            {#each values as value}
                <div>{dataAvailable ? (config.tracerType === "sar" ? `${formatNumber(value * 100)}% Coverage` : `${formatNumber(roundToSigFigs(value, 3))} t / km²`) : "—"}</div>
            {/each}
        </div>
    </div>
{/if}

<style>
    #concentration-legend {
        position: absolute;
        display: flex;
        bottom: var(--height-header);
        right: var(--spacing-md);
        padding: var(--spacing-sm);
        column-gap: var(--spacing-sm);
        font-family: var(--font-family);
        background-color: var(--bg-primary);
        border-radius: var(--border-md);
        border: var(--border-sm) solid var(--border-color);
        box-shadow: var(--shadow-panel);
        pointer-events: none;
    }
    @media (max-width: 768px) {
        #concentration-legend {
            position: fixed;
            bottom: var(
                --mobile-sidebar-bottom,
                calc(var(--legend-offset) + 24px)
            );
            transform: scale(0.7);
            transform-origin: bottom right;
        }
    }
    .legend-bars {
        display: flex;
        flex-direction: column;
        gap: var(--spacing-xxxs);
    }

    .legend-bars div {
        height: var(--spacing-lg);
        width: 30px;
    }

    .legend-labels {
        display: flex;
        flex-direction: column;
        gap: var(--spacing-xxxs);
        text-align: right;
    }

    .legend-labels div {
        color: var(--text-secondary);
        font-size: var(--font-size-xs);
        line-height: var(--spacing-lg);
        white-space: nowrap;
    }
</style>
