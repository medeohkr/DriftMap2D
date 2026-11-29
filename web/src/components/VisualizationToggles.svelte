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
        top: calc(var(--workspace-header-height) + var(--spacing-overlay));
        left: calc(var(--width-sidebar) + 17px);
        display: flex;
        gap: 0;
        padding: var(--spacing-mini);
        background: var(--bg-primary);
        border: var(--border-sm) solid var(--border-color);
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
            left: auto;
            right: 12px;
        }
        .visualization-toggle-container.simulation-active {
            display: none;
        }
    }
</style>
