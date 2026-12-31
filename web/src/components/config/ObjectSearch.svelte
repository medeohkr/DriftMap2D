<script lang="ts">
    import { objectOverrides } from '$lib/stores/index.svelte';
    import { searchObjects, getGenericObjects } from '$lib/tracers/objects';

    interface SarObject {
        name: string;
        downwind: number[];
        right: number[];
        left: number[];
    }

    let query = $state("");
    let results: SarObject[] = $state([]);
    let isFocused = $state(false);
    let container: HTMLDivElement;

    function closeOutside(target: EventTarget | null) {
        if (target instanceof Node && !container.contains(target)) isFocused = false;
    }

    $effect(() => {
        if (query.length > 0) {
            results = searchObjects(query);
        } else if (isFocused) {
            results = getGenericObjects();
        }
    });

    function selectObject(obj: SarObject) {
        objectOverrides.id = obj.name;
        objectOverrides.query = obj.name;
        query = "";
        results = [];
        isFocused = false;
    }
</script>

<svelte:window onpointerdown={(event) => closeOutside(event.target)} />

<div class="object-selector-container" bind:this={container}
    onfocusout={(event) => closeOutside(event.relatedTarget)}>
    <div class="floating-container">
        <span>SAR Object</span>
        <input
            class="selector-primary object-search"
            type="text"
            bind:value={query}
            onfocus={() => isFocused = true}
            placeholder={isFocused ? "Search objects…" : objectOverrides.query || "Search objects…"}
        />
    </div>

    {#if isFocused && results.length > 0}
        <ul class="results" tabindex="-1">
            {#each results as object}
                <li>
                    <button onmousedown={() => selectObject(object)}>
                        <span class="object-name">{object.name}</span>
                    </button>
                </li>
            {/each}
        </ul>
    {/if}
</div>

<style>
.object-selector-container {
    position: relative;
    width: 100%;
}

.object-search {
    width: 100%;
    text-overflow: ellipsis;
}

.object-name {
    flex: 1;
    white-space: nowrap;
}

.object-search::placeholder {
    opacity: 1;
    color: var(--text-muted);
}

.object-search::-moz-placeholder {
    opacity: 1;
    color: var(--text-muted);
}
</style>
