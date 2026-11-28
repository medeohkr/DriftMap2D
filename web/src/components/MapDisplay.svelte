<script lang="ts">
    import { onMount } from "svelte";
    import { releaseConfig } from "$lib/stores/index.svelte";
    import { getReleaseColor } from "$lib/utils/releases";

    let {
        scaleElement,
        attributionElement,
        toggleGraticule,
        coordinateMap,
    }: {
        coordinateMap: any;
        scaleElement: HTMLElement;
        attributionElement: HTMLElement;
        toggleGraticule: (visible: boolean) => void;
    } = $props();
    let showGraticule = $state(false);
    let pointerCoordinates = $state("—");
    let scaleHost: HTMLDivElement;
    let attributionHost: HTMLDivElement;
    let attributionExpanded = $state(false);
    const color = $derived(
        releaseConfig.releases[0]
            ? getReleaseColor(releaseConfig.releases[0])
            : "#37579b",
    );

    onMount(() => {
        const updateCoordinates = (event: {
            lngLat: { lng: number; lat: number };
        }) => {
            const lon = ((((event.lngLat.lng + 180) % 360) + 360) % 360) - 180;
            pointerCoordinates = `${Math.abs(event.lngLat.lat).toFixed(4)}° ${event.lngLat.lat < 0 ? "S" : "N"}  ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? "W" : "E"}`;
        };
        coordinateMap.on("mousemove", updateCoordinates);
        scaleHost.appendChild(scaleElement);
        attributionHost.appendChild(attributionElement);
        const button = attributionElement.querySelector("summary")!;
        const syncAttribution = () => {
            // keep MapLibre's style and drag updates from changing the user's choice
            if (!attributionElement.classList.contains("maplibregl-compact")) {
                attributionElement.classList.add("maplibregl-compact");
            }
            if (
                attributionElement.classList.contains(
                    "maplibregl-compact-show",
                ) !== attributionExpanded
            ) {
                attributionElement.classList.toggle(
                    "maplibregl-compact-show",
                    attributionExpanded,
                );
            }
            if (
                attributionElement.hasAttribute("open") !== attributionExpanded
            ) {
                attributionElement.toggleAttribute("open", attributionExpanded);
            }
            button.setAttribute("aria-expanded", String(attributionExpanded));
        };
        const toggleAttribution = (event: MouseEvent) => {
            if (
                !(event.target instanceof Element) ||
                !event.target.closest("summary")
            )
                return;
            event.preventDefault();
            event.stopImmediatePropagation();
            attributionExpanded = !attributionExpanded;
            syncAttribution();
        };
        syncAttribution();
        const observer = new MutationObserver(syncAttribution);
        observer.observe(attributionElement, {
            attributes: true,
            attributeFilter: ["class", "open"],
        });
        attributionElement.addEventListener("click", toggleAttribution, true);
        return () => {
            coordinateMap.off("mousemove", updateCoordinates);
            observer.disconnect();
            attributionElement.removeEventListener(
                "click",
                toggleAttribution,
                true,
            );
        };
    });
</script>

<div class="map-display">
    <div class="coordinate-readout">
        <span>WGS 84</span><output aria-label="Pointer coordinates"
            >{pointerCoordinates}</output
        >
    </div>
    <label>
        <span>Graticule</span>
        <input
            type="checkbox"
            bind:checked={showGraticule}
            onchange={(event) => toggleGraticule(event.currentTarget.checked)}
            style:accent-color={color}
        />
    </label>
    <div class="scale" bind:this={scaleHost}></div>
    <div class="attribution" bind:this={attributionHost}></div>
</div>

<style>
    .map-display {
        display: flex;
        flex-direction: row;
        align-items: center;
        width: max-content;
        padding: 6px 10px;
        gap: 16px;
        /* background: rgba(27, 30, 34, 0.96); */
        /* border: 1px solid var(--border-color); */
        /* color: var(--text-secondary); */
        font-family: var(--font-family);
        font-size: var(--font-size-xs);
    }

    label {
        display: flex;
        margin-bottom: 0;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
        cursor: pointer;
    }

    input {
        margin: 0;
        cursor: pointer;
    }

    .scale {
        display: flex;
        width: 100px;
        justify-content: flex-end;
    }

    .scale :global(.maplibregl-ctrl-scale) {
        margin: 0;
    }

    .attribution {
        min-width: 24px;
        width: max-content;
        max-width: calc(100vw - 20px);
    }

    .attribution :global(.maplibregl-ctrl-attrib) {
        margin: 0;
        color: var(--text-secondary);
        font-size: 11px;
    }

    .coordinate-readout {
        display: flex;
        align-items: center;
        gap: 12px;
        white-space: nowrap;
    }
    .coordinate-readout span {
        font-size: 10px;
        color: var(--text-muted);
    }
    output {
        min-width: 215px;
        font: 11px var(--font-mono);
        color: var(--text-secondary);
    }
    @media (max-width: 1050px) {
        .coordinate-readout {
            display: none;
        }
    }
    @media (max-width: 768px) {
        .map-display {
            display: none;
        }
    }
</style>
