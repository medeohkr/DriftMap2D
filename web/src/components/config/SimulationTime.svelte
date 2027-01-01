<script lang="ts">
    import ResultsDropdown from "../ResultsDropdown.svelte";
    import { config, simulation, simulationTimeState, toast } from "$lib/stores/index.svelte";
    import { loadForcingWindow, utcInputTimestamp, type ForcingWindow } from "$lib/forcing";
    import { showToast } from "$lib/stores/toast.svelte";

    let bounds = $state<ForcingWindow | null>(null);
    let loading = $state(true);
    let availabilityError = $state("");
    const datePart = (time: number) => new Date(time).toISOString().slice(0, 10);
    const timePart = (time: number) => new Date(time).toISOString().slice(11, 16);
    const latestStart = $derived(bounds ? Math.min(bounds.end, utcInputTimestamp(config.endDate, config.endTime) - 60000) : null);
    const earliestEnd = $derived(bounds ? Math.max(bounds.start, utcInputTimestamp(config.startDate, config.startTime) + 60000) : null);
    const availabilityFormat = new Intl.DateTimeFormat("en-GB", {
        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC",
    });

    function updateEndpoint(event: Event, endpoint: "start" | "end", part: "Date" | "Time") {
        const input = event.currentTarget as HTMLInputElement;
        if (!bounds || !input.value) return;
        const date = part === "Date" ? input.value : config[`${endpoint}Date`];
        const time = part === "Time" ? input.value : config[`${endpoint}Time`];
        const requested = utcInputTimestamp(date, time);
        if (!Number.isFinite(requested)) return;
        const first = endpoint === "end" ? earliestEnd! : bounds.start;
        const last = endpoint === "start" ? latestStart! : bounds.end;
        const adjusted = Math.min(Math.max(requested, first), last);
        config[`${endpoint}Date`] = datePart(adjusted);
        config[`${endpoint}Time`] = timePart(adjusted);
        // typed dates can bypass the native picker limits
        input.value = config[`${endpoint}${part}`];
    }

    $effect(() => {
        const model = config.forcingModel;
        // imports and resets can replace dates without changing the forcing model
        const version = simulationTimeState.version;
        let cancelled = false;
        loading = true;
        availabilityError = "";
        loadForcingWindow(model).then(window => {
            if (cancelled || config.forcingModel !== model || simulationTimeState.version !== version) return;
            bounds = window;
            if (simulation.simulationActive) return;
            const start = utcInputTimestamp(config.startDate, config.startTime);
            const end = utcInputTimestamp(config.endDate, config.endTime);
            if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
            const clampedStart = Math.min(Math.max(start, window.start), window.end - 60000);
            const clampedEnd = Math.min(Math.max(end, clampedStart + 60000), window.end);
            if (Number.isFinite(clampedStart) && clampedStart !== start) {
                config.startDate = datePart(clampedStart);
                config.startTime = timePart(clampedStart);
            }
            if (Number.isFinite(clampedEnd) && clampedEnd !== end) {
                config.endDate = datePart(clampedEnd);
                config.endTime = timePart(clampedEnd);
            }
            if (clampedStart !== start || clampedEnd !== end) {
                const forcing = model === "norkyst" ? "NorKyst" : "CMEMS";
                const message = `Simulation time interval adjusted to fit ${forcing} availability`;
                const markerMoved = toast.visible && toast.message === "Default release moved to Norway";
                showToast(markerMoved
                    ? `${toast.message}\n${message}` : message);
            }
        }).catch(error => {
            if (!cancelled) availabilityError = String(error);
        }).finally(() => {
            if (!cancelled && config.forcingModel === model) loading = false;
        });
        return () => { cancelled = true; };
    });
</script>

{#snippet endpointFields(endpoint: "start" | "end", label: string)}
    {@const date = config[`${endpoint}Date`]}
    {@const lower = endpoint === "start" ? (bounds?.start ?? null) : earliestEnd}
    {@const upper = endpoint === "start" ? latestStart : (bounds?.end ?? null)}
    <div class="inline-container">
        <span class="inline-label">{label}</span>
        <div class="date-time-container">
            <input type="date" class="datetime-input" aria-label={`${label} date`}
                aria-describedby="forcing-time-availability"
                min={lower === null ? undefined : datePart(lower)}
                max={upper === null ? undefined : datePart(upper)}
                value={date} disabled={!bounds || simulation.simulationActive}
                oninput={event => updateEndpoint(event, endpoint, "Date")}
                onblur={event => { event.currentTarget.value = config[`${endpoint}Date`]; }} />
            <input type="time" class="datetime-input" aria-label={`${label} time (UTC)`}
                aria-describedby="forcing-time-availability" step="60"
                min={lower !== null && date === datePart(lower) ? timePart(lower) : "00:00"}
                max={upper !== null && date === datePart(upper) ? timePart(upper) : "23:59"}
                value={config[`${endpoint}Time`]} disabled={!bounds || simulation.simulationActive}
                oninput={event => updateEndpoint(event, endpoint, "Time")}
                onblur={event => { event.currentTarget.value = config[`${endpoint}Time`]; }} />
        </div>
    </div>
{/snippet}

<div class="floating-container interval-fields" aria-busy={loading}>
    <div class="container-secondary">
        <span>Direction</span>
        <ResultsDropdown label="Direction" bind:value={config.direction} disabled={simulation.simulationActive}
            options={[{ value: "forward", label: "Forward" }, { value: "backward", label: "Backward" }]}
        />
    </div>
    {#if availabilityError}
        <span class="inline-label">{availabilityError}</span>
    {/if}
    
    <div class="time-picker">
    <div class="simulation-time-container">
        {#if config.direction === "backward"}
            {@render endpointFields("end", "Start")}
            {@render endpointFields("start", "End")}
        {:else}
            {@render endpointFields("start", "Start")}
            {@render endpointFields("end", "End")}
        {/if}
    </div>
    <span id="forcing-time-availability" class="availability-info" aria-live="polite">
        {#if bounds}
            Available: {availabilityFormat.format(bounds.start)} – {availabilityFormat.format(bounds.end)}
        {:else if loading}
            Loading forcing availability…
        {:else}
            Forcing availability unavailable
        {/if}
    </span>
    </div>
</div>

<style>
.time-picker {
    display: flex;
    flex-direction: column;
    gap: var(--sidebar-row-gap);
}

.interval-fields {
    gap: var(--sidebar-group-gap);
}
.interval-fields > .container-secondary,
.inline-container {
    gap: var(--sidebar-row-gap);
}

.simulation-time-container {
    display: flex;
    flex-direction: column;
    row-gap: var(--sidebar-row-gap);
}

.inline-container {
    height: var(--height-control);
    min-height: var(--height-control);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text-secondary);
}

.availability-info {
    color: var(--text-muted);
    font-size: var(--font-size-xxs);
    line-height: var(--line-height-body);
    margin: 0;
    padding: 0;
    white-space: normal;
}

.date-time-container {
    display: flex;
    height: 100%;
    column-gap: var(--sidebar-row-gap);
    padding-inline: var(--spacing-xs);
    border: var(--border-sm) solid var(--border-color);
    border-radius: var(--border-md);
    background: var(--bg-secondary);
    color: var(--text-primary);
}

.datetime-input {
    height: 100%;
    border: 0;
    background: transparent;
    color: inherit;
    font: var(--font-size-xs) var(--font-mono);
    text-align: right;
    cursor: pointer;
}
</style>
