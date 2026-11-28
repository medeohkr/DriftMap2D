<script lang="ts">
    import { simulation, config, stats, mapUi } from "$lib/stores/index.svelte";
</script>

{#if mapUi.showStats}
    <div class="stats-container" id="stats-container">
        <div class="container-secondary">
            <span class="stats-primary-text">Active Particles</span>
            <span class="unit-text" id="total-mass"
                >{simulation.simulationActive ? stats.activeParticles : "—"}</span
            >
        </div>
        <div class="container-secondary">
            <span class="stats-primary-text">Stranded</span>
            <span class="unit-text" id="stranded">{simulation.simulationActive ? `${stats.stranded}%` : "—"}</span>
        </div>
        {#if config.tracerType === "oil"}
            <div class="container-secondary">
                <span class="stats-primary-text">Emulsified</span>
                <span class="unit-text" id="emulsified"
                    >{simulation.simulationActive ? `${stats.emulsified}%` : "—"}</span
                >
            </div>
            <div class="container-secondary">
                <span class="stats-primary-text">Evaporated</span>
                <span class="unit-text" id="evaporated"
                    >{simulation.simulationActive ? `${stats.evaporated}%` : "—"}</span
                >
            </div>
        {/if}
        {#if ["generic", "oil"].includes(config.tracerType)}
            <div class="container-secondary">
                <span class="stats-primary-text">Floating Mass</span>
                <span class="unit-text" id="total-mass"
                    >{simulation.simulationActive ? `${stats.totalMass} t` : "—"}</span
                >
            </div>
        {/if}
    </div>
{/if}

<style>
    .stats-container {
        display: grid;
        position: absolute;
        right: var(--spacing-md);
        top: calc(var(--workspace-header-height) + 14px);
        padding: 12px;
        border: 1px solid var(--border-color);
        row-gap: var(--spacing-xxs);
        background-color: var(--bg-primary);
        box-shadow: var(--shadow-size-secondary) var(--shadow-secondary);
        border-radius: var(--border-md);
    }

    .stats-primary-text {
        font-size: 11px;
        font-weight: var(--weight-primary);
        color: var(--text-secondary);
        margin-right: 24px;
    }

    @media (max-width: 768px) {
        .stats-container {
            top: calc(var(--workspace-header-height) + 14px);
            left: var(--spacing-sm);
            right: auto;
            width: var(--width-sidebar);
            max-width: calc(var(--ui-width, 100vw) - 2 * var(--spacing-sm));
            grid-template-rows: repeat(3, 14px);
            grid-auto-flow: column;
            grid-auto-columns: minmax(0, 1fr);
            gap: var(--spacing-xxs) var(--spacing-xs);
            padding: 6px var(--spacing-xs);
        }
        .stats-primary-text {
            margin-right: var(--spacing-xxs);
            font-size: var(--font-size-xxs);
            white-space: nowrap;
        }
        .stats-container :global(.unit-text) {
            width: auto;
            flex-shrink: 0;
            font-size: var(--font-size-xxs);
            text-align: right;
        }
    }
</style>
