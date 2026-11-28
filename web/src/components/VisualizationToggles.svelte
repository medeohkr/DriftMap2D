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
        top: calc(var(--workspace-header-height) + 14px);
        left: calc(var(--width-sidebar) + 16px);
        display: flex;
        gap: 0;
        padding: 3px;
        background: #24282d;
        border: 1px solid var(--border-color);
        font-family: var(--font-family);
        white-space: nowrap;
    }
    .visualization-toggle {
        padding: 5px 14px;
        border: 1px solid transparent;
        border-radius: 2px;
        background: transparent;
        color: var(--text-muted);
        font: 12px var(--font-family);
        cursor: pointer;
    }
    .visualization-toggle:hover {
        color: var(--text-primary);
    }
    .visualization-toggle.active {
        background: #3a424b;
        color: var(--text-primary);
        border-color: #515e69;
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
