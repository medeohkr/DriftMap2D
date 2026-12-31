<script lang="ts">
    import { config } from "$lib/stores/index.svelte"
    import ObjectSearch from "./ObjectSearch.svelte";
    import OilSearch from "./OilSearch.svelte";
    import { switchScenarioModule } from "$lib/scenario/state";
</script>


<div class="floating-container" id="model-selector-container-basic">
    <label for="model-selector-basic">Physics Module</label>
    <select value={config.tracerType} name="model-selector-basic" class="selector-primary" id="model-selector-basic"
        onchange={event => { switchScenarioModule(event.currentTarget.value); }}>
        <option value="generic">Generic Drift</option>
        <option value="oil">Oil Weathering</option>
        <option value="sar">Search & Rescue</option>
    </select>
</div>

{#if config.tracerType === 'oil'}
    <OilSearch />

{:else if config.tracerType === 'sar'}
    <ObjectSearch />
{/if}
