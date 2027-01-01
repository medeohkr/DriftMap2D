<script lang="ts">
    import ResultsDropdown from "../ResultsDropdown.svelte";
    import { oilOverrides } from "$lib/stores/index.svelte";
    import { searchOils, getGenericOils } from "$lib/tracers/oils";

    function searchOptions(query: string) {
        const matches = query ? searchOils(query) : getGenericOils();
        return matches.map(record => ({
            value: record.oil_id,
            label: record.name || record.oil_id,
            detail: "API: " + (record.api_gravity?.toFixed(1) ?? "?"),
        }));
    }
</script>

<div class="floating-container">
    <span>Oil Type</span>
    <ResultsDropdown
        id="oil-search"
        label="Oil Type"
        value={oilOverrides.id}
        options={[{ value: oilOverrides.id, label: oilOverrides.query || "Search oils…" }]}
        search={searchOptions}
        placeholder="Search oils…"
        onselect={(value, option) => {
            oilOverrides.id = value;
            oilOverrides.query = option.label;
        }}
    />
</div>
