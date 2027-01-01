<script lang="ts">
    import ResultsDropdown from "../ResultsDropdown.svelte";
    import { config } from "$lib/stores/index.svelte"
    import ObjectSearch from "./ObjectSearch.svelte";
    import OilSearch from "./OilSearch.svelte";
    import { switchScenarioModule } from "$lib/scenario/state";
</script>


<div class="floating-container" id="model-selector-container-basic">
    <span>Physics Module</span>
    <ResultsDropdown id="model-selector-basic" label="Physics Module" wide value={config.tracerType}
        onselect={switchScenarioModule}
        options={[{ value: "generic", label: "Generic Drift" }, { value: "oil", label: "Oil Weathering" }, { value: "sar", label: "Search & Rescue" }]}
    />
</div>

{#if config.tracerType === 'oil'}
    <OilSearch />

{:else if config.tracerType === 'sar'}
    <ObjectSearch />
{/if}
