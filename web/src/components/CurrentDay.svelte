<script lang="ts">
    import { simulation, timeline } from "$lib/stores/index.svelte";
</script>

{#if simulation.simulationActive && !timeline.playbackMode}
    <span id="current-day">{simulation.currentTime}</span>
{/if}

<style>
    #current-day {
        position: absolute;
        color: var(--text-primary);
        font-family: var(--font-family);
        font-size: var(--font-size-md);
        font-weight: var(--weight-primary);
        bottom: var(--spacing-primary);
        left: calc(50% + var(--map-controls-left, var(--width-sidebar)) / 3);
        transform: translateX(-50%);
    }
    @media (max-width: 768px) {
        #current-day {
            top: calc(var(--height-header) + var(--spacing-overlay) + var(--height-control) + var(--spacing-xs));
            bottom: auto;
            left: auto;
            right: var(--spacing-sm);
            text-align: right;
            transform: none;
            font-size: var(--font-size-sm);
            white-space: nowrap;
        }
    }
</style>
