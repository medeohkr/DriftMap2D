<script lang="ts">
    import { simulation, config, stats, mapUi, visualization } from "$lib/stores/index.svelte";
    import { formatNumber } from "$lib/utils/numbers";
</script>

    <div class="stats-container" class:stats-hidden={!mapUi.showStats} id="stats-container" aria-hidden={!mapUi.showStats}>
        <div class="stats-rows">
            <div class="container-secondary">
                <span class="stats-primary-text">Active Particles</span>
                <span class="unit-text" id="total-mass"
                    >{simulation.simulationActive ? formatNumber(stats.activeParticles) : "—"}</span
                >
            </div>
            <div class="container-secondary">
                <span class="stats-primary-text">Stranded</span>
                <span class="unit-text" id="stranded">{simulation.simulationActive ? `${formatNumber(stats.stranded)}%` : "—"}</span>
            </div>
            {#if config.tracerType === "oil"}
                <div class="container-secondary">
                    <span class="stats-primary-text">Emulsified</span>
                    <span class="unit-text" id="emulsified"
                        >{config.direction === "backward" ? "-" : simulation.simulationActive ? `${formatNumber(stats.emulsified)}%` : "—"}</span
                    >
                </div>
                <div class="container-secondary">
                    <span class="stats-primary-text">Evaporated</span>
                    <span class="unit-text" id="evaporated"
                        >{config.direction === "backward" ? "-" : simulation.simulationActive ? `${formatNumber(stats.evaporated)}%` : "—"}</span
                    >
                </div>
            {/if}
            {#if ["generic", "oil"].includes(config.tracerType)}
                <div class="container-secondary">
                    <span class="stats-primary-text">Floating Mass</span>
                    <span class="unit-text" id="total-mass"
                        >{simulation.simulationActive ? `${formatNumber(stats.totalMass)} t` : "—"}</span
                    >
                </div>
            {/if}
        </div>
        {#if visualization.computationTimeVisibility === "shown"}
            <div class="container-secondary computation-time">
                <span class="stats-primary-text">Computation Time</span>
                <span class="unit-text">{simulation.computationTimeMs === null
                    ? "—"
                    : `${formatNumber((simulation.computationTimeMs / 1000).toFixed(3))} s`}</span>
            </div>
        {/if}
    </div>

<style>
    .stats-container {
        display: grid;
        position: absolute;
        right: var(--spacing-md);
        top: calc(var(--height-header) + var(--spacing-overlay));
        padding: var(--spacing-sm);
        border: var(--border-sm) solid var(--border-color);
        background-color: var(--bg-primary);
        box-shadow: var(--shadow-panel);
        border-radius: var(--border-md);
    }
    .stats-hidden {
        visibility: hidden;
        pointer-events: none;
    }

    .stats-rows {
        display: grid;
    }
    .computation-time {
        border-top: var(--border-sm) solid var(--border-subtle);
        margin-top: var(--spacing-xs);
        padding-top: var(--spacing-xs);
    }
    .stats-container .container-secondary {
        min-height: 20px;
    }
    .stats-container .unit-text {
        width: auto;
        min-width: var(--width-units);
        white-space: nowrap;
    }
    .stats-primary-text {
        font-size: var(--font-size-xxs);
        font-weight: var(--weight-primary);
        color: var(--text-secondary);
        margin-right: var(--spacing-xl);
    }

    @media (max-width: 768px) {
        .stats-container .container-secondary {
            min-height: 0;
        }
        .stats-container .unit-text {
            min-width: 0;
        }
        .stats-container {
            top: calc(var(--height-header) + var(--spacing-overlay));
            left: var(--spacing-sm);
            right: auto;
            width: var(--width-sidebar);
            transform: scale(var(--sidebar-scale));
            transform-origin: top left;
            padding: var(--spacing-compact) var(--spacing-xs);
        }
        .stats-rows {
            grid-template-rows: repeat(3, 14px);
            grid-auto-flow: column;
            grid-auto-columns: minmax(0, 1fr);
            gap: var(--spacing-xxs) var(--spacing-xs);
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
