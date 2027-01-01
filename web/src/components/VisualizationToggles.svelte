<script lang="ts">
    import ResultsDropdown from "./ResultsDropdown.svelte";
    import { visualization, simulation, timeline, history, releaseConfig } from "$lib/stores/index.svelte";
    import {
        toggleParticleMode,
        toggleHeatmapMode,
        toggleTrajectoryMode,
    } from "../lib/visualization";
    const trajectoriesAvailable = $derived(!timeline.playbackMode || history.simulationHistory.every(
        snapshot => snapshot.activeIds !== null && snapshot.strandedIds !== null));
    const canIsolate = $derived(!timeline.playbackMode || history.particleReleaseIndices !== undefined);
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
    <button
        class="visualization-toggle"
        id="trajectory-toggle"
        class:active={visualization.visualizationMode === "trajectory"}
        aria-pressed={visualization.visualizationMode === "trajectory"}
        disabled={!trajectoriesAvailable}
        aria-label={trajectoriesAvailable ? "Trajectory" : "Trajectory requires a scenario saved with particle IDs"}
        onclick={toggleTrajectoryMode}>Trajectory</button
    >
    {#if simulation.simulationActive && releaseConfig.releases.length > 1}
        <div class="release-filter">
            <ResultsDropdown label="Filter by release" bind:value={visualization.releaseFilter}
                disabled={!canIsolate} title={canIsolate ? undefined : "This scenario was saved without particle release information"}
                options={[{ value: null, label: "All releases" },
                    ...releaseConfig.releases.map((_, index) => ({ value: index, label: "Release " + (index + 1) }))]}
            />
        </div>
    {/if}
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
        box-shadow: var(--shadow-panel);
        font-family: var(--font-family);
        white-space: nowrap;
    }
    .visualization-toggle {
        padding: 0 var(--spacing-control-x);
        border: var(--border-sm) solid transparent;
        border-radius: var(--border-md);
        background: transparent;
        font: var(--font-size-xs) var(--font-family);
        cursor: pointer;
    }
    .visualization-toggle:enabled:not(.active, :hover, :focus-visible) {
        color: var(--text-muted);
    }
    .visualization-toggle:hover:enabled {
        background: var(--bg-hover);
    }
    .visualization-toggle.active {
        background: var(--bg-selected);
        border-color: var(--border-selected);
    }
    .release-filter {
        border-left: var(--border-sm) solid var(--border-subtle);
        margin-left: var(--spacing-xs);
        padding-left: var(--spacing-xs);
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
    @media (max-width: 480px) {
        .visualization-toggle-container:has(.release-filter) {
            transform: scale(0.6);
        }
        .visualization-toggle-container:has(.release-filter) .visualization-toggle {
            padding-inline: var(--spacing-xs);
        }
    }
</style>
