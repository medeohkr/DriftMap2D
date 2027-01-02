<script lang="ts">
    import ResultsDropdown from "../ResultsDropdown.svelte";
    import { config } from "$lib/stores/config.svelte";
    import { simulation } from "$lib/stores/simulation.svelte";
    import { visualization } from "$lib/stores/visualization.svelte";
    import { numberInput } from "$lib/utils";
    import { effectiveTimeStepMinutes, MIN_TIME_STEP_MINUTES, readScenarioSettings } from "$lib/scenario/settings";
    import ParameterHelp from "./ParameterHelp.svelte";

    const snapshotMinutes = $derived(effectiveTimeStepMinutes(config.timeStepMin) * config.snapshotInterval);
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
<div class="box-container compact-rows">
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
            min={MIN_TIME_STEP_MINUTES}
            max="1440"
            required
            onchange={event => changeCalculation(event, "timeStepMin")}
        />
    </div>
    <div class="container-secondary">
        <div class="snapshot-label">
            <ParameterHelp label="Snapshot Interval (steps)" text="Steps between saved playback frames. The final snapshot is saved at the exact end, even if the last step is shorter." />
            <output id="snapshot-duration">{snapshotDuration.format(snapshotMinutes)} min</output>
        </div>
        <input type="number" class="field-primary" aria-label="Snapshot interval in steps"
            aria-describedby="snapshot-duration"
            value={config.snapshotInterval} min="1" max="1000" step="1" required
            disabled={simulation.simulationActive} onchange={event => changeCalculation(event, "snapshotInterval")} />
    </div>
    <div class="container-secondary">
        <ParameterHelp label="Run Mode" text="Live updates after each step. Fast batches steps between map updates while keeping the same timestep and snapshot interval." />
        <ResultsDropdown label="Run Mode" bind:value={visualization.runMode}
            disabled={simulation.simulationActive}
            options={[{ value: "live", label: "Live" }, { value: "fast", label: "Fast" }]}
        />
    </div>
    <div class="container-secondary">
        <ParameterHelp label="Advection Scheme" text="Euler samples velocity at the start of each step. RK2 also samples the midpoint. RK4 combines four samples for greater accuracy in changing flow at higher cost." />
        <ResultsDropdown label="Advection Scheme" bind:value={config.advectionScheme}
            options={[{ value: "euler", label: "Euler" }, { value: "rk2", label: "RK2" }, { value: "rk4", label: "RK4" }]}
        />
    </div>
    {#if config.tracerType != "sar"}
        <div class="container-secondary">
            <ParameterHelp label="Diffusion Scheme" text="Constant applies the same diffusivity everywhere. Smagorinsky estimates spreading from current shear and forcing grid cell area." />
            <ResultsDropdown label="Diffusion Scheme" bind:value={config.diffusionScheme}
                options={[{ value: "constant", label: "Constant" }, { value: "smagorinsky", label: "Smagorinsky" }]}
            />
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
