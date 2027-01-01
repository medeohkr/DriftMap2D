<script lang="ts">
    import ResultsDropdown from "../ResultsDropdown.svelte";
    import { config, releaseConfig } from "$lib/stores/index.svelte";
    import { map, updateMarker, updateMarkerSelection } from "$lib/map";
    import {
        normalizeLongitude,
        numberInput,
        getReleasePositions,
    } from "$lib/utils";

    import { untrack } from "svelte";

    const multipleIntervals = $derived(releaseConfig.activeRelease.schedule.length > 1);

    $effect(() => {
        getReleasePositions();
        untrack(() => {
            if (map) {
                updateMarker();
            }
        });
    });

    $effect(() => {
        releaseConfig.activeReleaseIndex;
        untrack(updateMarkerSelection);
    });

    function updateReleaseLat(e: Event) {
        const value = parseFloat((e.target as HTMLInputElement).value);
        if (!isNaN(value)) {
            releaseConfig.activeRelease.lat = value;
        }
    }

    function updateReleaseLon(e: Event) {
        const value = parseFloat((e.target as HTMLInputElement).value);
        if (!isNaN(value)) {
            releaseConfig.activeRelease.lon = value;
        }
    }
</script>

<div class="floating-container release-fields">
    <div class="release-selection">
        <ResultsDropdown id="active-release" label="Active release" wide bind:value={releaseConfig.activeReleaseIndex}
            options={releaseConfig.releases.map((_, index) => ({ value: index, label: "Release " + (index + 1) }))}
        />
        <button
            type="button"
            class="secondary-action"
            onclick={() => releaseConfig.addRelease({})}>Add</button
        >
        <button
            type="button"
            class="secondary-action"
            disabled={releaseConfig.releases.length === 1}
            onclick={() =>
                releaseConfig.removeRelease(releaseConfig.activeReleaseIndex)}
            >Remove</button
        >
    </div>
    <div class="box-container position-fields">
        <div class="container-secondary">
            <label for="release-latitude">Latitude <span>(°N)</span></label>
            <input
                id="release-latitude"
                oninput={updateReleaseLat}
                type="number"
                class="field-primary"
                value={releaseConfig.activeRelease.lat.toFixed(3)}
                step="any"
                use:numberInput={{ min: -90, max: 90 }}
            />
        </div>
        <div class="container-secondary">
            <label for="release-longitude">Longitude <span>(°E)</span></label>
            <input
                id="release-longitude"
                oninput={updateReleaseLon}
                type="number"
                class="field-primary"
                value={normalizeLongitude(releaseConfig.activeRelease.lon).toFixed(
                    3,
                )}
                step="any"
                use:numberInput={{ min: -180, max: 180 }}
            />
        </div>
        <div class="container-secondary">
            <label for="release-radius">Radius <span>(m)</span></label>
            <input
                id="release-radius"
                bind:value={releaseConfig.activeRelease.radius}
                type="number"
                class="field-primary"
                step="any"
                use:numberInput={{ min: 0, max: 1e6 }}
            />
        </div>
    </div>
</div>
{#if config.tracerType !== "sar"}
    <div class="floating-container schedule" class:multiple-intervals={multipleIntervals}>
        <div class="schedule-heading">
            <span>Release Schedule</span>
            <button
                type="button"
                class="add-interval"
                onclick={() => releaseConfig.addInterval({})}>+ Add Interval</button
            >
        </div>
        <div class="schedule-row schedule-head" aria-hidden="true">
            <span>Mass (t)</span><span>Duration (h)</span>{#if multipleIntervals}<span></span>{/if}
        </div>
        {#each releaseConfig.activeRelease.schedule as interval, index}
            <div class="schedule-row">
                <input
                    bind:value={interval.amount}
                    type="number"
                    class="field-primary"
                    step="any"
                    aria-label={`Interval ${index + 1} mass in tonnes`}
                    use:numberInput={{ min: 0, max: 1e9 }}
                />
                <input
                    bind:value={interval.duration}
                    type="number"
                    class="field-primary"
                    step="any"
                    aria-label={`Interval ${index + 1} duration in hours`}
                    use:numberInput={{ min: 0, max: 1e3 }}
                />
                {#if multipleIntervals}
                <button
                    type="button"
                    class="remove-interval"
                    aria-label={`Remove interval ${index + 1}`}
                    title="Remove interval"
                    onclick={() => releaseConfig.removeInterval(index)}
                >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                        <path d="m4 4 8 8M12 4l-8 8" />
                    </svg>
                </button>
                {/if}
            </div>
        {/each}
    </div>
{/if}

<style>
    .release-fields {
        gap: var(--sidebar-group-gap);
    }
    .position-fields,
    .position-fields .container-secondary {
        gap: var(--sidebar-row-gap);
    }
    .release-selection {
        display: flex;
        gap: var(--sidebar-row-gap);
    }
    .release-selection :global(#active-release) {
        flex: 1;
        min-width: 0;
    }
    .secondary-action {
        border: var(--border-sm) solid var(--border-color);
        border-radius: var(--border-md);
        padding: var(--spacing-tight) 10.25px;
        background: var(--bg-secondary);
        font: var(--font-size-xxs) var(--font-family);
        cursor: pointer;
    }
    .secondary-action:hover:enabled {
        background: var(--bg-hover);
    }
    .position-fields label span {
        color: var(--text-muted);
    }
    .schedule-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-weight: var(--weight-bold);
        color: var(--text-primary);
        gap: var(--sidebar-row-gap);
    }
    .schedule {
        gap: var(--sidebar-row-gap);
    }
    .schedule-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: var(--sidebar-row-gap);
        align-items: center;
    }
    .multiple-intervals .schedule-row {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 22px;
    }
    .schedule-head {
        font: var(--font-size-caption) var(--font-family);
        color: var(--text-muted);
    }
    .schedule-head span {
        text-align: left;
    }
    .schedule-row .field-primary {
        width: 100%;
        min-width: 0;
    }

    .add-interval {
        flex-shrink: 0;
        height: var(--spacing-md);
        background: none;
        border: none;
        font-family: var(--font-family);
        font-weight: var(--weight-secondary);
        font-size: var(--font-size-xs);
        cursor: pointer;
        transition: opacity var(--transition-fast);
    }
    .add-interval:hover {
        opacity: 0.6;
    }
    .remove-interval {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 22px;
        border: none;
        background: transparent;
        cursor: pointer;
    }
    .remove-interval:hover:enabled {
        background: var(--bg-hover);
    }
    .remove-interval svg {
        width: 14px;
        height: 14px;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.2;
    }
</style>
