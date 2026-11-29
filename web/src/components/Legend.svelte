<script lang="ts">
    import {
        simulation,
        config,
        visualization,
        mapUi,
    } from "$lib/stores/index.svelte";
    import { roundToSigFigs, formatNumber } from "$lib/utils";
    import {
        getScaledConcentrations,
        COLORS,
        PROBABILTIES,
    } from "$lib/visualization";

    let oilScaling = $state(getScaledConcentrations());
    const dataAvailable = $derived(
        simulation.simulationActive && visualization.visualizationMode === "heatmap",
    );

    $effect(() => {
        oilScaling = getScaledConcentrations();
    });
</script>

{#if mapUi.showLegend}
    <div id="concentration-legend">
        <div class="legend-bars">
            {#each COLORS.slice().reverse() as color, i}
                <div style="background: {color};"></div>
            {/each}
        </div>
        <div class="legend-labels">
            {#if config.tracerType === "sar"}
                {#each PROBABILTIES.slice() as value}
                    <div>{dataAvailable ? `${formatNumber(value * 100)}% Confidence` : "—"}</div>
                {/each}
            {:else}
                {#each oilScaling.slice().reverse() as value}
                    <div>{dataAvailable ? `${formatNumber(roundToSigFigs(value, 3))} t / km²` : "—"}</div>
                {/each}
            {/if}
        </div>
    </div>
{/if}

<style>
    #concentration-legend {
        position: absolute;
        display: flex;
        bottom: var(--spacing-bottom);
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
