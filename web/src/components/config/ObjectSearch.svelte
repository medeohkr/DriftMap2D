<script lang="ts">
    import ResultsDropdown from "../ResultsDropdown.svelte";
    import { objectOverrides } from "$lib/stores/index.svelte";
    import { searchObjects, getGenericObjects } from "$lib/tracers/objects";

    function searchOptions(query: string) {
        const matches = query ? searchObjects(query) : getGenericObjects();
        return matches.map(record => ({
            value: record.name,
            label: record.name,
        }));
    }
</script>

<div class="floating-container">
    <span>SAR Object</span>
    <ResultsDropdown
        id="object-search"
        label="SAR Object"
        value={objectOverrides.id}
        options={[{ value: objectOverrides.id, label: objectOverrides.query || "Search objects…" }]}
        search={searchOptions}
        matchTriggerWidth
        placeholder="Search objects…"
        onselect={(value, option) => {
            objectOverrides.id = value;
            objectOverrides.query = option.label;
        }}
    />
</div>
