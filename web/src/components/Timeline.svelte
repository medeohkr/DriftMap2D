<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import {
        config,
        stats,
        timeline,
        history,
        visualization,
    } from "$lib/stores/index.svelte";
    import { updateSnapshotVisualization } from "$lib/visualization";

    const lastStep = $derived(
        timeline.playbackMode
            ? Math.max(0, history.simulationHistory.length - 1)
            : 0,
    );
    const sliderProgress = $derived(
        lastStep > 0 ? (timeline.timelineDay / lastStep) * 100 : 0,
    );
    const dateFormat = new Intl.DateTimeFormat("en-GB", {
        month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit",
        hourCycle: "h23", timeZone: "UTC",
    });
    const displayDate = $derived.by(() => {
        const value = timeline.timelineDate;
        if (!value) return "—";
        const match = value.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/);
        if (!match) return value;
        const date = new Date(match[1] + "T" + match[2] + (match[3] || "Z"));
        if (!Number.isFinite(date.getTime())) return value;
        const parts = dateFormat.formatToParts(date);
        const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value;
        return part("day") + " " + part("month") + " · " + part("hour") + ":" + part("minute") + " UTC";
    });
    let slider = $state<HTMLInputElement>();
    let previousTime = 0;
    let progress = 0;

    $effect(() => {
        if (!slider) return;
        // changing max can clamp the thumb even when the snapshot index stays unchanged
        slider.max = String(lastStep);
        slider.value = String(timeline.timelineDay);
    });

    $effect(() => {
        if (timeline.playbackMode) {
            untrack(() => updateDisplay(history.simulationHistory.length - 1));
        }
    });

    $effect(() => {
        if (!timeline.playbackMode)
            untrack(() => {
                stopPlayback();
                progress = 0;
            });
    });
    onDestroy(stopPlayback);

    function updateDisplay(index: number) {
        const s = history.simulationHistory[index];
        if (!s) return;
        timeline.timelineDay = index;
        timeline.timelineDate = s.dateStr;

        stats.activeParticles = s.stats.activeParticles;
        stats.stranded = s.stats.stranded;
        stats.emulsified = s.stats.emulsified;
        stats.evaporated = s.stats.evaporated;
        stats.totalMass = s.stats.totalMass;

        updateSnapshotVisualization();
    }

    function advancePlayback(now: number) {
        if (!timeline.timelinePlaying || !timeline.playbackMode) return;
        const snapshotMinutes =
            config.timeStepMin * visualization.snapshotInterval;
        const interval = timeline.playbackSpeed * (snapshotMinutes / 30);
        progress += Math.max(0, now - previousTime) / interval;
        previousTime = now;
        const steps = Math.floor(progress);
        if (steps > 0) {
            progress -= steps;
            // render only the latest due snapshot when several fit within one display frame
            updateDisplay(
                Math.min(
                    timeline.timelineDay + steps,
                    history.simulationHistory.length - 1,
                ),
            );
        }
        if (timeline.timelineDay >= history.simulationHistory.length - 1) {
            stopPlayback();
            progress = 0;
        }
    }

    function timelinePlayback(now: number) {
        timeline.timelineAnimationId = null;
        advancePlayback(now);
        if (timeline.timelinePlaying && timeline.playbackMode) {
            timeline.timelineAnimationId =
                requestAnimationFrame(timelinePlayback);
        }
    }

    function startPlayback() {
        if (
            timeline.timelinePlaying ||
            !timeline.playbackMode ||
            timeline.timelineDay >= lastStep
        )
            return;
        previousTime = performance.now();
        timeline.timelinePlaying = true;
        timeline.timelineAnimationId = requestAnimationFrame(timelinePlayback);
    }

    function stopPlayback() {
        if (timeline.timelineAnimationId !== null)
            cancelAnimationFrame(timeline.timelineAnimationId);
        timeline.timelineAnimationId = null;
        timeline.timelinePlaying = false;
    }

    function pausePlayback() {
        advancePlayback(performance.now());
        stopPlayback();
    }

    function updatePlaybackSpeed() {
        advancePlayback(performance.now());
        if (timeline.playbackSpeed === 40) {
            timeline.playbackSpeed = 20;
        } else if (timeline.playbackSpeed === 20) {
            timeline.playbackSpeed = 10;
        } else if (timeline.playbackSpeed === 10) {
            timeline.playbackSpeed = 80;
        } else {
            timeline.playbackSpeed = 40;
        }
    }

    function goToStart() {
        stopPlayback();
        progress = 0;
        updateDisplay(0);
    }

    function onSliderInput(e: Event) {
        const target = e.target as HTMLInputElement;
        const index = parseInt(target.value, 10);
        progress = 0;
        previousTime = performance.now();
        updateDisplay(index);
    }
</script>

<div
    id="timeline-container"
    class="timeline-container"
    class:inactive={!timeline.playbackMode}
    inert={!timeline.playbackMode}
    aria-hidden={!timeline.playbackMode}
    style:--timeline-progress={sliderProgress + "%"}
>
    <div class="timeline-controls" role="group" aria-label="Playback controls">
        <button
            type="button"
            onclick={goToStart}
            id="timeline-rewind"
            aria-label="First snapshot"
            title="First snapshot"
            class="timeline-btn"
            disabled={lastStep === 0}
        >
            <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M4 4v12" class="icon-stroke" />
                <path d="m15 4-9 6 9 6z" />
            </svg>
        </button>
        <button
            type="button"
            onclick={() => timeline.timelinePlaying ? pausePlayback() : startPlayback()}
            id="timeline-playback"
            aria-label={timeline.timelinePlaying ? "Pause playback" : "Play results"}
            title={timeline.timelinePlaying ? "Pause playback" : "Play results"}
            class="timeline-btn"
            disabled={lastStep === 0 || (!timeline.timelinePlaying && timeline.timelineDay >= lastStep)}
        >
            <svg viewBox="0 0 20 20" aria-hidden="true">
                {#if timeline.timelinePlaying}
                    <path d="M5 4h3v12H5zM12 4h3v12h-3z" />
                {:else}
                    <path d="m6 3 11 7-11 7z" />
                {/if}
            </svg>
        </button>
        <button
            type="button"
            onclick={updatePlaybackSpeed}
            id="timeline-speed"
            aria-label={"Change playback speed, currently " + 40 / timeline.playbackSpeed + " times"}
            title="Change playback speed"
            class="timeline-btn speed-button"
        >{40 / timeline.playbackSpeed}×</button>
    </div>
    <input
        bind:this={slider}
        oninput={onSliderInput}
        type="range"
        id="timeline-slider"
        aria-label="Simulation snapshot"
        aria-valuetext={displayDate}
        class="timeline-slider"
        min="0"
        step="1"
        disabled={lastStep === 0}
    />
    <output class="timeline-date" for="timeline-slider" title={timeline.timelineDate}>
        {displayDate}
    </output>
</div>

<style>
    .timeline-container.inactive {
        visibility: hidden;
        pointer-events: none;
    }
    .timeline-container {
        position: absolute;
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: center;
        bottom: var(--height-header);
        left: calc(50% + var(--map-controls-left, var(--width-sidebar)) / 3);
        transform: translateX(-50%);
        width: 720px;
        margin: 0 auto;
        padding: var(--spacing-sm) var(--spacing-md);
        background: var(--bg-primary);
        border: var(--border-sm) solid var(--border-color);
        border-radius: var(--border-md);
    }
    .timeline-controls {
        display: flex;
        align-items: center;
        gap: var(--spacing-xxs);
    }
    .timeline-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: var(--height-control);
        padding: 0;
        border: 0;
        border-radius: var(--border-lg);
        background: transparent;
        color: var(--text-secondary);
        cursor: pointer;
        transition: color var(--transition-fast), background var(--transition-fast);
    }
    .timeline-btn:hover:enabled {
        color: var(--text-primary);
        background: var(--bg-hover);
    }
    .timeline-btn:disabled {
        cursor: not-allowed;
    }
    .timeline-btn svg {
        width: 20px;
        height: 20px;
        fill: currentColor;
    }
    .icon-stroke {
        fill: none;
        stroke: currentColor;
        stroke-width: 2;
    }
    .speed-button {
        width: 42px;
        font: var(--font-size-md) var(--font-mono);
        font-variant-numeric: tabular-nums;
    }
    .timeline-slider {
        --slider-fill: linear-gradient(to right,
            var(--accent) 0%, var(--accent) var(--timeline-progress),
            var(--timeline-slider) var(--timeline-progress), var(--timeline-slider) 100%);
        width: 100%;
        min-width: 0;
        margin: 0;
        appearance: none;
        -webkit-appearance: none;
        background: transparent;
        cursor: pointer;
    }
    .timeline-slider::-webkit-slider-runnable-track {
        height: 4px;
        border-radius: var(--border-xl);
        background: var(--slider-fill);
    }
    .timeline-slider::-moz-range-track {
        height: 4px;
        border-radius: var(--border-xl);
        background: var(--slider-fill);
    }
    .timeline-slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        width: 14px;
        height: 14px;
        margin-top: calc(0px - var(--spacing-tight));
        border: 0;
        border-radius: 50%;
        background: var(--text-primary);
    }
    .timeline-slider::-moz-range-thumb {
        width: 14px;
        height: 14px;
        border: 0;
        border-radius: 50%;
        background: var(--text-primary);
    }
    .timeline-date {
        min-width: 21ch;
        color: var(--text-secondary);
        font: var(--font-size-xs) var(--font-mono);
        font-variant-numeric: tabular-nums;
        text-align: right;
        white-space: nowrap;
    }
    @media (max-width: 768px) {
        .timeline-container {
            position: fixed;
            bottom: calc(var(--spacing-md) + env(safe-area-inset-bottom, 0px));
            left: var(--spacing-sm);
            right: var(--spacing-sm);
            width: auto;
            margin: 0;
            transform: none;
            grid-template-columns: auto minmax(0, 1fr);
            gap: var(--spacing-xxs) var(--spacing-xs);
            padding: var(--spacing-xs) var(--spacing-sm);
        }
        .timeline-slider {
            grid-row: 2;
            grid-column: 1 / -1;
        }
        .timeline-date {
            min-width: 0;
            font-size: var(--font-size-xxs);
        }
    }
</style>
