<script lang="ts">
    import { onMount } from "svelte";

    let {
        scaleElement,
        attributionElement,
    }: {
        scaleElement: HTMLElement;
        attributionElement: HTMLElement;
    } = $props();
    let scaleHost: HTMLDivElement;
    let attributionHost: HTMLDivElement;
    let attributionExpanded = $state(false);

    onMount(() => {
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
    <div class="scale" bind:this={scaleHost}></div>
    <div class="attribution" bind:this={attributionHost}></div>
</div>

<style>
    .map-display {
        display: flex;
        flex-direction: row;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        padding: var(--spacing-primary);
        gap: var(--spacing-md);
        font-family: var(--font-family);
        font-size: var(--font-size-xs);
        pointer-events: none;
    }

    .scale {
        display: flex;
        width: 100px;
        flex-shrink: 0;
        justify-content: flex-start;
    }

    .scale :global(.maplibregl-ctrl-scale) {
        margin: 0;
        pointer-events: none;
    }

    .attribution {
        min-width: 24px;
        width: max-content;
        max-width: calc(100% - 100px - 16px);
        pointer-events: auto;
    }

    .attribution :global(.maplibregl-ctrl-attrib) {
        margin: 0;
        color: var(--text-secondary);
        font-size: var(--font-size-xxs);
    }

    @media (max-width: 768px) {
        .map-display {
            display: none;
        }
    }
</style>
