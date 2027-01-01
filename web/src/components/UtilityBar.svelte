<script lang="ts">
    import { exportScenario } from "$lib/scenario/io/exportScenario";
    import { importScenario } from "$lib/scenario/io/importScenario";
    import { simulation } from "$lib/stores/index.svelte";
    import { resetScenarioConfig } from "$lib/scenario/state";
    let fileInput = $state<HTMLInputElement | undefined>(undefined);

    function openFilePicker() {
        if (simulation.simulationActive) return;
        fileInput?.click();
    }

    async function handleFileChange(e: Event) {
        const input = e.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        if (file) {
            await importScenario(file);
        }
        input.value = "";
    }
</script>

<button class="btn-tertiary" disabled={simulation.simulationActive} onclick={openFilePicker}>Import...</button>
<input
    bind:this={fileInput}
    type="file"
    id="import-geojson-file"
    accept=".json,.geojson"
    disabled={simulation.simulationActive}
    onchange={handleFileChange}
/>
<button class="btn-tertiary" onclick={() => exportScenario()}
    >Export Scenario</button
>
<button class="btn-tertiary" disabled={simulation.simulationActive} onclick={() => resetScenarioConfig()}>Reset Config</button>

<style>
    .btn-tertiary {
        flex: 1 1 auto;
        padding: 0 var(--spacing-control-x);
        font-family: var(--font-family);
        font-size: var(--font-size-xs);
        background-color: var(--bg-secondary);
        border: var(--border-sm) solid var(--border-color);
        border-radius: var(--border-md);
        transition: opacity var(--transition-fast);
    }

    .btn-tertiary:enabled {
        cursor: pointer;
    }
    .btn-tertiary:hover:enabled {
        background: var(--bg-hover);
    }
    #import-geojson-file {
        display: none;
    }
</style>
