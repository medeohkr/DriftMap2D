<script lang="ts">
    import { config } from "$lib/stores/config.svelte";
    import { genericOverrides, objectOverrides, oilOverrides } from "$lib/stores/index.svelte";
    import { numberInput } from "$lib/utils";
    import ParameterHelp from "./ParameterHelp.svelte";

    const windageHelp = "Percentage of wind speed added to surface drift (e.g., 3% of a 10 m/s wind adds 0.3 m/s).";
    const angleHelp = "Angle from downwind. Positive angles deflect left in the Northern Hemisphere and right in the Southern Hemisphere; negative angles reverse the direction.";
</script>

<summary style="cursor: pointer; user-select: none;">Tracer Settings</summary>
{#if config.tracerType === "oil"}
    <div class="box-container">
        <div class="container-secondary">
            <ParameterHelp label="Windage Factor (%)" text={windageHelp} />
            <input
                type="number"
                class="field-primary"
                bind:value={oilOverrides.windFactor}
                step="any"
                min="0"
                use:numberInput={{ min: 0, max: 100 }}
            />
        </div>
        <div class="container-secondary">
            <ParameterHelp label="Deflection Scheme" text="Constant uses a fixed angle. Samuels uses an empirical wind-speed relation for Coriolis-related surface drift. The angle is largest in light winds and decreases as wind strengthens." />
            <select bind:value={oilOverrides.deflectionScheme} class="scheme-selector">
                <option value="constant">Constant</option>
                <option value="samuels">Samuels</option>
            </select>
        </div>
        {#if oilOverrides.deflectionScheme === "constant"}
            <div class="container-secondary">
                <ParameterHelp label="Deflection Angle (°)" text={angleHelp} />
                <input
                    type="number"
                    class="field-primary"
                    bind:value={oilOverrides.windDeflection}
                    step="any"
                    min="-90"
                    max="90"
                    use:numberInput={{ min: -90, max: 90 }}
                />
            </div>
        {/if}
    </div>
    {#if oilOverrides.id.length > 0}
        <div class="box-container" style="margin-top: 12px;">
            <div class="container-secondary">
                <ParameterHelp label="Emulsification Onset" text="Oil Default uses the oil record’s onset criteria. After Time uses hours since each particle was released. At Evap % uses the fraction of its initial oil mass that has evaporated." />
                <select bind:value={oilOverrides.emulOnset} class="scheme-selector" disabled={config.direction === "backward"}>
                    <option value="oil">Oil Default</option>
                    <option value="time">After Time</option>
                    <option value="fraction">At Evap %</option>
                </select>
            </div>
            {#if oilOverrides.emulOnset === "time"}
                <div class="container-secondary">
                    <span>Time Elapsed (hours)</span>
                    <input
                        type="number"
                        class="field-primary"
                        bind:value={oilOverrides.bulltime}
                        disabled={config.direction === "backward"}
                        step="any"
                        min="0"
                        use:numberInput={{ min: 0, max: 1e3 }}
                    />
                </div>
            {:else if oilOverrides.emulOnset === "fraction"}
                <div class="container-secondary">
                    <ParameterHelp label="Evaporated (%)" text="Percentage of a particle’s initial oil mass that must evaporate before emulsification starts. Zero disables this threshold." />
                    <input
                        type="number"
                        class="field-primary"
                        bind:value={oilOverrides.bullwinkleFrac}
                        disabled={config.direction === "backward"}
                        step="any"
                        min="0"
                        use:numberInput={{ min: 0, max: 100 }}
                    />
                </div>
            {/if}
        </div>
    {/if}
    {#if config.direction === "backward"}
        <span class="inline-label">Weathering is frozen during backward runs.</span>
    {/if}
{:else if config.tracerType === "sar"}
    <div class="box-container">
        <div class="container-secondary">
            <ParameterHelp label="Jibing Probability (%)" text="Chance of switching between left and right crosswind drift over one hour. The engine scales it to the integration time step." />
            <input
                type="number"
                class="field-primary"
                bind:value={objectOverrides.jibeProbability}
                step="any"
                min="0"
                use:numberInput={{ min: 0, max: 100 }}
            />
        </div>
        <div class="container-secondary">
            <ParameterHelp label="Object Can Capsize" text="Allows wind-dependent capsizing in forward runs. Once capsized, the object keeps the configured fraction of its original leeway." />
            <select value={config.direction === "backward" ? false : objectOverrides.capsizing} class="scheme-selector"
                disabled={config.direction === "backward"}
                onchange={event => { objectOverrides.capsizing = event.currentTarget.value === "true"; }}>
                <option value={true}>True</option>
                <option value={false}>False</option>
            </select>
        </div>
    </div>
    {#if config.direction === "backward"}
        <span class="inline-label">Capsizing is disabled during backward runs.</span>
    {/if}
    {#if objectOverrides.capsizing && config.direction !== "backward"}
        <div class="box-container" style="margin-top: 12px;">
            <div class="container-secondary">
                <span>Wind Threshold (m/s)</span>
                <input
                    type="number"
                    class="field-primary"
                    bind:value={objectOverrides.capsizeThreshold}
                    step="any"
                    min="0"
                    use:numberInput={{ min: 0, max: 1e3 }}
                />
            </div>
            <div class="container-secondary">
                <span>Capsize Fraction (%)</span>
                <input
                    type="number"
                    class="field-primary"
                    bind:value={objectOverrides.capsizeFraction}
                    step="any"
                    min="0"
                    use:numberInput={{ min: 0, max: 100 }}
                />
            </div>
            <div class="container-secondary">
                <span>Capsize Sigma</span>
                <input
                    type="number"
                    class="field-primary"
                    bind:value={objectOverrides.capsizeSigma}
                    step="any"
                    min="0"
                    use:numberInput={{ min: 0, max: 1e3 }}
                />
            </div>
        </div>

    {/if}
{:else}
    <div class="box-container">
        <div class="container-secondary">
            <ParameterHelp label="Windage Factor (%)" text={windageHelp} />
            <input
                type="number"
                class="field-primary"
                bind:value={genericOverrides.windFactor}
                step="any"
                min="0"
                use:numberInput={{ min: 0, max: 100 }}
            />
        </div>
        <div class="container-secondary">
            <ParameterHelp label="Deflection Angle (°)" text={angleHelp} />
            <input
                type="number"
                class="field-primary"
                bind:value={genericOverrides.windDeflection}
                step="any"
                min="-90"
                max="90"
                use:numberInput={{ min: -90, max: 90 }}
            />
        </div>
    </div>
{/if}
