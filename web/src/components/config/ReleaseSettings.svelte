<script lang="ts">
    import { config, releaseConfig } from "$lib/stores/index.svelte";
    import { map, updateMarker, updateMarkerSelection } from "$lib/map";
    import {
        normalizeLongitude,
        numberInput,
        getReleasePositions,
    } from "$lib/utils";

    import { untrack } from "svelte";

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

<div class="floating-container">
    <div class="release-selection">
        <select
            id="active-release"
            class="selector-primary"
            bind:value={releaseConfig.activeReleaseIndex}
        >
            {#each releaseConfig.releases as release, index}
                <option value={index}>Release {index + 1}</option>
            {/each}
        </select>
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
        <label for="release-radius">Release spread, σ <span>(m)</span></label>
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
{#if config.tracerType !== "sar"}
    <div class="floating-container schedule">
        <span class="subheading">Release schedule</span>
        <div class="schedule-row schedule-head" aria-hidden="true">
            <span>#</span><span>Mass (t)</span><span>Duration (h)</span><span
            ></span>
        </div>
        {#each releaseConfig.activeRelease.schedule as interval, index}
            <div class="schedule-row">
                <span class="row-index">{index + 1}</span>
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
                <button
                    type="button"
                    class="remove-interval"
                    disabled={releaseConfig.activeRelease.schedule.length === 1}
                    aria-label={`Remove interval ${index + 1}`}
                    title="Remove interval"
                    onclick={() => releaseConfig.removeInterval(index)}
                >
                    <svg viewBox="0 0 16 16" aria-hidden="true"
                        ><path d="m4 4 8 8M12 4l-8 8" /></svg
                    >
                </button>
            </div>
        {/each}
        <button
            type="button"
            class="secondary-action add-interval"
            onclick={() => releaseConfig.addInterval({})}>Add interval</button
        >
    </div>
{/if}

<style>
    .release-selection {
        display: flex;
        gap: 6px;
    }
    .release-selection select {
        flex: 1;
        min-width: 0;
    }
    .secondary-action {
        border: 1px solid var(--border-color);
        border-radius: 2px;
        padding: 5px 10.25px;
        color: var(--text-secondary);
        background: var(--bg-secondary);
        font: 11px var(--font-family);
        cursor: pointer;
    }
    .secondary-action:hover:enabled {
        background: var(--bg-hover);
        color: var(--text-primary);
    }
    .position-fields label span {
        color: var(--text-muted);
    }
    .subheading {
        color: var(--text-secondary);
        font-size: 12px;
        margin-top: 2px;
    }
    .schedule {
        gap: 6px;
    }
    .schedule-row {
        display: grid;
        grid-template-columns: 16px minmax(0, 1fr) minmax(0, 1fr) 22px;
        gap: 6px;
        align-items: center;
    }
    .schedule-head {
        font: 10px var(--font-family);
        color: var(--text-muted);
    }
    .schedule-head span:not(:first-child) {
        text-align: right;
        padding-right: 8px;
    }
    .schedule-row .field-primary {
        width: 100%;
        min-width: 0;
    }
    .row-index {
        color: var(--text-muted);
        font: 10px var(--font-mono);
    }
    .remove-interval {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 22px;
        height: 28px;
        border: 0;
        background: transparent;
        color: var(--text-muted);
        cursor: pointer;
    }
    .remove-interval:hover:enabled {
        color: var(--text-primary);
    }
    .remove-interval svg {
        width: 14px;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.2;
    }
    .add-interval {
        align-self: flex-start;
        margin-top: 3px;
    }
</style>
