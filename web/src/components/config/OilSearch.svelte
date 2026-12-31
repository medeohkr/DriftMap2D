<script lang="ts">
    import { oilOverrides } from '$lib/stores/index.svelte';
    import { searchOils, type OilRecord, getGenericOils } from '$lib/tracers/oils';

    let query = $state("");
    let results: OilRecord[] = $state([]);
    let isFocused = $state(false);
    let container: HTMLDivElement;

    function closeOutside(target: EventTarget | null) {
        if (target instanceof Node && !container.contains(target)) isFocused = false;
    }

    $effect(() => {
        if (query.length > 0) {
            results = searchOils(query);
        } else if (isFocused) {
            results = getGenericOils();
        }
    });

    function selectOil(oil: OilRecord) {
        oilOverrides.id = oil.oil_id;
        oilOverrides.query = oil.name;
        query = "";
        results = [];
        isFocused = false;
    }
</script>

<svelte:window onpointerdown={(event) => closeOutside(event.target)} />

<div class="oil-selector-container" bind:this={container}
    onfocusout={(event) => closeOutside(event.relatedTarget)}>
    <div class="floating-container">
        <span>Oil Type</span>
        <input
            class="selector-primary oil-search"
            type="text"
            bind:value={query}
            onfocus={() => isFocused = true}
            placeholder={isFocused ? "Search oils…" : oilOverrides.query || "Search oils…"}
        />
    </div>

    {#if isFocused && results.length > 0}
        <ul class="results" tabindex="-1">
            {#each results as oil}
                <li>
                    <button onmousedown={() => selectOil(oil)}>
                        <span class="oil-name">{oil.name || oil.oil_id}</span>
                        <span class="oil-api">API: {oil.api_gravity?.toFixed(1) ?? '?'}</span>
                    </button>
                </li>
            {/each}
        </ul>
    {/if}
</div>

<style>
.oil-selector-container {
    position: relative;
    width: 100%;
}

.oil-search {
    width: 100%;
    text-overflow: ellipsis;
}

.oil-name {
    overflow: hidden;
    flex: 1;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.oil-api {
    margin-left: var(--spacing-sm);
}

.oil-search::placeholder {
    opacity: 1;
    color: var(--text-muted);
}

.oil-search::-moz-placeholder {
    opacity: 1;
    color: var(--text-muted);
}
</style>
