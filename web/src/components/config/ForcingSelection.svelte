<script lang="ts">
    import ResultsDropdown from "../ResultsDropdown.svelte";
    import { map } from "$lib/map";
    import { config, simulation } from "$lib/stores/index.svelte"
    import { loadNorkystCoverage } from "$lib/forcing";
    import { updateDefaultReleaseLocation } from "$lib/utils/releases";
    import { showToast } from "$lib/stores/toast.svelte";
    import { untrack } from "svelte";

    $effect(() => {
        const model = config.forcingModel;
        untrack(() => {
            if (!simulation.simulationActive && updateDefaultReleaseLocation(model)) {
                showToast("Default release moved to Norway");
            }
        });
    });

    async function flyToNorKystCoverage() {
        try {
            const coverage = await loadNorkystCoverage();
            if (config.forcingModel !== "norkyst") return;
            map.fitBounds(coverage.bounds, {
                padding: {
                    bottom: 30,
                    top: 30,
                    left: 200,
                },
                duration: 2000,
                essential: true,
            });
        } catch (error) {
            showToast(String(error), 3500, "error");
        }
    }
</script>


<div class="floating-container" id="forcing-selector-container">
    <div class="container-secondary forcing-heading">
        <span>Forcing Model</span>
        {#if config.forcingModel == "norkyst"}
            <button class="zoom-btn" onclick={flyToNorKystCoverage}>
                ⌕ &nbsp;Zoom to Coverage
            </button>
        {/if}
    </div>
    <ResultsDropdown id="forcing-selector" label="Forcing Model" wide bind:value={config.forcingModel}
        options={[{ value: "global", label: "Global (CMEMS 1/12° + ECMWF 1/10°)" }, { value: "norkyst", label: "Norway (NorKyst 800m)" }]}
    />
</div>

<style>
.forcing-heading { min-height: 0; }
.zoom-btn {
    background: none;
    height: 16px;
    border: none;
    font-family: var(--font-family);
    font-weight: var(--weight-secondary);
    font-size: var(--font-size-xs);
    cursor: pointer;
    transition: opacity var(--transition-fast);
}

.zoom-btn:hover {
    opacity: 0.6;
}
</style>
