<script lang="ts">
    import { visualization, simulation } from "$lib/stores/index.svelte";
    import {
        toggleParticleMode,
        toggleHeatmapMode,
    } from "../lib/visualization";
</script>

<div
    class="visualization-toggle-container"
    class:simulation-active={!simulation.simulationActive}
>
    <button
        class="visualization-toggle"
        id="particle-toggle"
        class:active={visualization.visualizationMode === "particles"}
        aria-pressed={visualization.visualizationMode === "particles"}
        onclick={toggleParticleMode}>Particles</button
    >
    <button
        class="visualization-toggle"
        id="heatmap-toggle"
        class:active={visualization.visualizationMode === "heatmap"}
        aria-pressed={visualization.visualizationMode === "heatmap"}
        onclick={toggleHeatmapMode}>Heatmap</button
    >
</div>

<style>
    .visualization-toggle-container {
        position: absolute;
        top: calc(var(--height-header) + var(--spacing-overlay));
        left: calc(var(--width-sidebar) + 17px);
        display: flex;
        gap: 0;
        background: var(--bg-primary);
        padding: var(--spacing-mini);
        border: var(--border-color) solid var(--border-sm);
        border-radius: var(--border-sm);
        font-family: var(--font-family);
        white-space: nowrap;
    }
    .visualization-toggle {
        padding: 0 var(--spacing-control-x);
        border: var(--border-sm) solid transparent;
        border-radius: var(--border-md);
        background: transparent;
        color: var(--text-muted);
        font: var(--font-size-xs) var(--font-family);
        cursor: pointer;
    }
    .visualization-toggle:hover {
        color: var(--text-primary);
    }
    .visualization-toggle.active {
        background: var(--bg-selected);
        color: var(--text-primary);
        border-color: var(--border-selected);
    }
    @media (max-width: 768px) {
        .visualization-toggle-container {
            top: calc(var(--height-header) + var(--spacing-overlay));
            left: auto;
            right: var(--spacing-sm);
            transform: scale(0.7);
            transform-origin: top right;
        }
        .visualization-toggle-container.simulation-active {
            display: none;
        }
    }
</style>
