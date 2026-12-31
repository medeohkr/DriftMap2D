<script lang="ts">
    import { config } from "$lib/stores/config.svelte";
    import { simulation } from "$lib/stores/simulation.svelte";
    import { numberInput } from "$lib/utils";
    import { readScenarioSettings } from "$lib/scenario/settings";
    import ParameterHelp from "./ParameterHelp.svelte";

    // Proteus fits an integer number of integration steps into each day.
    const stepsPerDay = $derived(Math.min(0xffffffff, Math.floor(Math.fround(1440 / Math.fround(config.timeStepMin)))));
    const snapshotMinutes = $derived(1440 * config.snapshotInterval / stepsPerDay);
    const snapshotDuration = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 5 });
    function changeCalculation(event: Event, key: "particleCount" | "timeStepMin" | "snapshotInterval") {
        const input = event.currentTarget as HTMLInputElement;
        input.setCustomValidity("");
        if (!simulation.simulationActive && input.reportValidity()) {
            try { config[key] = readScenarioSettings({ [key]: input.valueAsNumber })[key]; }
            catch {
                input.setCustomValidity("Enter a finite value within the allowed range.");
                input.reportValidity();
            }
        }
        input.value = String(config[key]);
        input.setCustomValidity("");
    }
</script>

<summary style="cursor: pointer; user-select: none;">Numerical integration</summary>
<div class="box-container">
    <div class="container-secondary">
        <span>Particle Count</span>
        <input
            type="number"
            class="field-primary"
            value={config.particleCount}
            step="1"
            min="1"
            max="100000"
            required
            onchange={event => changeCalculation(event, "particleCount")}
        />
    </div>
    <div class="container-secondary">
        <span>Time Step (minutes)</span>
        <input
            type="number"
            class="field-primary"
            value={config.timeStepMin}
            aria-label="Time step in minutes"
            step="any"
            min={Number.MIN_VALUE}
            max="1440"
            required
            onchange={event => changeCalculation(event, "timeStepMin")}
        />
    </div>
    <div class="container-secondary">
        <div class="snapshot-label">
            <ParameterHelp label="Snapshot Interval (steps)" text="Steps between saved playback frames. The duration uses the engine’s step length, which fits a whole number of steps into a day. The final state is always saved." />
            <output id="snapshot-duration">{snapshotDuration.format(snapshotMinutes)} min</output>
        </div>
        <input type="number" class="field-primary" aria-label="Snapshot interval in steps"
            aria-describedby="snapshot-duration"
            value={config.snapshotInterval} min="1" max="1000" step="1" required
            disabled={simulation.simulationActive} onchange={event => changeCalculation(event, "snapshotInterval")} />
    </div>
    <div class="container-secondary">
        <ParameterHelp label="Advection Scheme" text="Euler samples velocity at the start of each step. RK2 also samples the midpoint. RK4 combines four samples for greater accuracy in changing flow at higher cost." />
        <select bind:value={config.advectionScheme} class="scheme-selector">
            <option value="euler">Euler</option>
            <option value="rk2">RK2</option>
            <option value="rk4">RK4</option>
        </select>
    </div>
    {#if config.tracerType != "sar"}
        <div class="container-secondary">
            <ParameterHelp label="Diffusion Scheme" text="Constant applies the same diffusivity everywhere. Smagorinsky estimates spreading from current shear and forcing grid cell area." />
            <select bind:value={config.diffusionScheme} class="scheme-selector">
                <option value="constant">Constant</option>
                <option value="smagorinsky">Smagorinsky</option>
            </select>
        </div>
        {#if config.diffusionScheme == "constant"}
        <div class="container-secondary">
            <ParameterHelp label="Diffusivity (m²/s)" text="Sets the strength of random horizontal spreading with Constant diffusion" />
            <input
                type="number"
                class="field-primary"
                bind:value={config.diffusionCoeffs[0]}
                step="any"
                min="0"
                use:numberInput={{ min: 0, max: 1e6 }}
            />
        </div>
        {:else}
        <div class="container-secondary">
            <span>Tuning Constant</span>
            <input
                type="number"
                class="field-primary"
                bind:value={config.diffusionCoeffs[1]}
                step="any"
                min="0"
                use:numberInput={{ min: 0, max: 1e3 }}
            />
        </div>
        {/if}
    {/if}
</div>

<style>
    .snapshot-label {
        display: grid;
    }
    .snapshot-label output {
        color: var(--text-muted);
        font-size: var(--font-size-xxs);
    }
</style>
