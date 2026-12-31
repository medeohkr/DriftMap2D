<script lang="ts">
    import {
        simulation,
        config,
        visualization,
        mapUi,
    } from "$lib/stores/index.svelte";
    import { roundToSigFigs, formatNumber, getTotalDays } from "$lib/utils";
    import { paletteColors } from "$lib/visualization/displaySettings";
    import { getScaledConcentrations, getHeatmapColors } from "$lib/visualization";
    const dataAvailable = $derived(simulation.simulationActive && visualization.visualizationMode === "heatmap");
    const colors = $derived(getHeatmapColors().slice().reverse());
    const values = $derived(config.tracerType === "sar" ? visualization.probabilityLevels : getScaledConcentrations().slice().reverse());
    const isTrajectory = $derived(visualization.visualizationMode === "trajectory");
    const durationHours = $derived(getTotalDays() * 24);
    const ageColors = $derived(paletteColors(visualization.trajectoryPalette, 4));
    const sar = $derived(config.tracerType === "sar");
    const activeShare = $derived(visualization.activeProbabilityShare);
</script>

{#if mapUi.showLegend}
    <div id="concentration-legend">
        {#if isTrajectory}
            <div class="age-legend" aria-label={config.direction === "backward" ? "Hours before observation" : "Particle age in hours"}>
                <strong>{config.direction === "backward" ? "Before observation (h)" : "Particle age (h)"}</strong>
                <div class="age-scale">
                    <div class="age-bar" style:background={`linear-gradient(to top, ${ageColors.join(", ")})`}></div>
                    <div class="age-labels">
                        {#each [durationHours, durationHours / 2, 0] as age}
                            <span>{formatNumber(roundToSigFigs(age, 3))}</span>
                        {/each}
                    </div>
                </div>
            </div>
        {:else}
            <div class="coverage-legend">
                {#if dataAvailable && sar && activeShare != null}
                    <div class="coverage-reference">{(activeShare * 100).toFixed(1)}% of particles afloat</div>
                {/if}
                <div class="coverage-bands">
                    <div class="legend-bars">
                        {#each colors as color}
                            <div style:background={color}></div>
                        {/each}
                    </div>
                    <div class="legend-labels">
                        {#each values as value}
                            <div>
                                {#if !dataAvailable}—
                                {:else if sar}
                                    {activeShare == null ? "—" : `${(value * activeShare * 100).toFixed(1)}% Coverage`}
                                {:else}
                                    {formatNumber(roundToSigFigs(value, 3))} t / km²
                                {/if}
                            </div>
                        {/each}
                    </div>
                </div>
            </div>
        {/if}
    </div>
{/if}

<style>
    .age-legend { display: flex; flex-direction: column; gap: var(--spacing-xs); }
    .age-legend strong { font-size: var(--font-size-xs); font-weight: var(--weight-primary); color: var(--text-secondary); }
    .coverage-legend { display: grid; gap: var(--spacing-xs); }
    .coverage-bands { display: flex; column-gap: var(--spacing-sm); }
    .coverage-reference { font-size: var(--font-size-xxs); color: var(--text-muted); }
    .age-scale { display: flex; gap: var(--spacing-sm); height: 64px; }
    .age-bar { width: 30px; border-radius: var(--border-sm); }
    .age-labels { display: flex; flex: 1; flex-direction: column; justify-content: space-between; text-align: right;
        font-size: var(--font-size-xs); color: var(--text-secondary); }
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
