<script lang="ts">
    import {
        startSimulation,
        stopSimulation,
        resetSimulation,
        resumeSimulation,
    } from "$lib/simulation";
    import {
        simulation,
        timeline,
        sidebarState,
        config,
    } from "$lib/stores/index.svelte";
    let { toggleSidebar }: { toggleSidebar: () => void } = $props();
    const mode = $derived(
        timeline.playbackMode
            ? "results"
            : simulation.simulationRunning
              ? "running"
              : simulation.simulationActive
                ? "paused"
                : "setup",
    );
    const actionLabel = $derived(
        mode === "results"
            ? "New simulation"
            : mode === "running"
              ? "Pause simulation"
              : mode === "paused"
                ? "Resume simulation"
                : "Run simulation",
    );
    const status = $derived(
        mode === "results"
            ? "Results available"
            : mode === "running"
              ? "Integrating trajectories"
              : mode === "paused"
                ? "Integration paused"
                : "Simulation setup",
    );
    function performAction() {
        if (mode === "results") void resetSimulation();
        else if (mode === "running") stopSimulation();
        else if (mode === "paused") resumeSimulation();
        else void startSimulation();
    }
</script>

<div class="run-summary">
    <span role="status">{status}</span><span class="run-resolution"
        >{config.particleCount?.toLocaleString("en-US") ?? "—"} particles · {config.timeStepMin}
        min</span
    >
</div>
<div class="run-actions">
    <button
        type="button"
        class="icon-button"
        onclick={toggleSidebar}
        aria-label={sidebarState.collapseStage === 0
            ? "Collapse sidebar"
            : "Expand sidebar"}
        aria-expanded={sidebarState.collapseStage === 0}
        title={sidebarState.collapseStage === 0
            ? "Collapse sidebar"
            : "Expand sidebar"}
    >
        <svg viewBox="0 0 18 18" aria-hidden="true"
            ><path d="M3 3h12v12H3zM7 3v12" /><path
                d={sidebarState.collapseStage === 0
                    ? "m12 7-2 2 2 2"
                    : "m10 7 2 2-2 2"}
            /></svg
        >
    </button>
    <button type="button" class="run-button" onclick={performAction}>
        <svg viewBox="0 0 18 18" aria-hidden="true"
            >{#if mode === "running"}<path d="M6 4v10M12 4v10" />{:else}<path
                    d="m6 4 8 5-8 5z"
                />{/if}</svg
        >
        {actionLabel}
    </button>
    <button
        type="button"
        class="icon-button"
        onclick={() => resetSimulation()}
        aria-label="Reset simulation"
        title="Reset simulation"
    >
        <svg viewBox="0 0 18 18" aria-hidden="true"
            ><path d="M3 7a6 6 0 1 1 0 5M3 3v4h4" /></svg
        >
    </button>
</div>

<style>
    .run-summary {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 10px;
        font: 10px var(--font-family);
        color: var(--text-muted);
    }
    .run-resolution {
        font-family: var(--font-mono);
        white-space: nowrap;
    }
    .run-actions {
        display: flex;
        gap: 6px;
    }
    button {
        display: flex;
        justify-content: center;
        align-items: center;
        height: 34px;
        border: 1px solid var(--border-color);
        border-radius: 3px;
        font: 12px var(--font-family);
        cursor: pointer;
    }
    svg {
        width: 16px;
        height: 16px;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.4;
        stroke-linejoin: round;
        stroke-linecap: round;
        flex-shrink: 0;
    }
    .icon-button {
        width: 34px;
        flex-shrink: 0;
        color: var(--text-secondary);
        background: var(--bg-primary);
    }
    .icon-button:hover {
        background: var(--bg-hover);
        color: var(--text-primary);
    }
    .run-button {
        flex: 1;
        gap: 8px;
        color: #f0f5f8;
        background: #34566c;
        border-color: #52778e;
        font-weight: 500;
    }
    .run-button:hover {
        background: #40667e;
    }
</style>
