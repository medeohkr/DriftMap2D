<script lang="ts">
    import ColorControl from "./ColorControl.svelte";
    import ParameterHelp from "./ParameterHelp.svelte";
    import { config, mapUi } from "$lib/stores/index.svelte";
    import { visualization } from "$lib/stores/visualization.svelte";
    import {
        readDisplayPreferences,
        concentrationLevels,
        paletteColors,
        MAX_TRAJECTORY_LINES,
    } from "$lib/displaySettings";
    const previewLevels = $derived(
        config.tracerType === "sar"
            ? visualization.probabilityLevels
            : concentrationLevels(visualization),
    );
    const previewColors = $derived(
        paletteColors(visualization.palette, previewLevels.length),
    );
    const previewBands = $derived(
        previewLevels.map((value, index) => ({
            value,
            color: previewColors[
                config.tracerType === "sar"
                    ? previewColors.length - 1 - index
                    : index
            ],
            label:
                config.tracerType === "sar"
                    ? `${Number((value * 100).toPrecision(3))}%`
                    : Number(value.toPrecision(3)).toString(),
        })),
    );
    function resetDisplaySettings() {
        Object.assign(visualization, readDisplayPreferences(null));
        mapUi.statsVisibility = "automatic";
        mapUi.legendVisibility = "automatic";
        mapUi.computationTimeVisibility = "hidden";
    }
    type NumericSetting =
        | "markerOpacity"
        | "markerSize"
        | "particleRadius"
        | "particleOpacity"
        | "gridSize"
        | "smoothLevel"
        | "gridUpdateInterval"
        | "heatmapOpacity"
        | "colorBands"
        | "linearStep"
        | "logFactor"
        | "concentrationMax";
    type TrajectorySetting =
        | "maxTrajectoryLines"
        | "trajectoryThickness"
        | "trajectoryOpacity";
    function changeNumber(
        event: Event,
        key: NumericSetting | TrajectorySetting,
    ) {
        const input = event.currentTarget as HTMLInputElement;
        input.setCustomValidity("");
        const value = input.valueAsNumber;
        const candidate = { ...visualization, [key]: value };
        if (
            candidate.colorScale === "linear" &&
            candidate.linearStep * (candidate.colorBands - 1) >=
                candidate.concentrationMax
        )
            input.setCustomValidity(
                "Maximum must be greater than step times the number of gaps between bands.",
            );
        if (!input.reportValidity()) return;
        const settings = readDisplayPreferences({
            ...visualization,
            [key]: value,
        });
        visualization[key] = settings[key];
        visualization.linearStep = settings.linearStep;
        visualization.logFactor = settings.logFactor;
        input.value = String(visualization[key]);
    }
    function changeProbabilities(event: Event) {
        const input = event.currentTarget as HTMLInputElement;
        const values = input.value
            .split(",")
            .map((value) => Number(value.trim()) / 100);
        const valid =
            values.length >= 2 &&
            values.length <= 9 &&
            values.every(
                (value) => Number.isFinite(value) && value > 0 && value <= 1,
            ) &&
            new Set(values).size === values.length;
        input.setCustomValidity(
            valid
                ? ""
                : "Enter 2-9 unique percentages greater than 0 and at most 100, separated by commas.",
        );
        if (input.reportValidity())
            visualization.probabilityLevels = values.sort((a, b) => a - b);
    }
</script>

{#snippet numberRow(
    key: NumericSetting | TrajectorySetting,
    label: string,
    unit: string,
    min: number,
    max: number,
    step: number | "any",
    help?: string,
)}
    {@const fieldLabel = unit ? `${label} (${unit})` : label}
    <div class="container-secondary number-row">
        {#if help}
            <ParameterHelp label={fieldLabel} text={help} />
        {:else}
            <label for={`display-${key}`}>{fieldLabel}</label>
        {/if}
        <input
            id={`display-${key}`}
            aria-label={help ? fieldLabel : undefined}
            type="number"
            class="field-primary"
            value={visualization[key]}
            {min}
            {max}
            {step}
            required
            onchange={(event) => changeNumber(event, key)}
        />
    </div>
{/snippet}

{#snippet overlayRow(label: string, key: "statsVisibility" | "legendVisibility" | "computationTimeVisibility")}
    <label class="container-secondary">
        <span>{label}</span>
        <select class="scheme-selector" bind:value={mapUi[key]}>
            {#if key !== "computationTimeVisibility"}
                <option value="automatic">Auto</option>
            {/if}
            <option value="shown">Show</option>
            <option value="hidden">Hide</option>
        </select>
    </label>
{/snippet}

<section class="parameter-group display-group">
    <details open class="floating-container">
        <summary>Map</summary>
        <div class="box-container">
            <label class="container-secondary"
                ><span>Map Style</span>
                <select
                    class="scheme-selector"
                    bind:value={visualization.mapStyle}
                >
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
                    <option value="satellite">Satellite</option>
                </select>
            </label>
            <label class="container-secondary"
                ><span>Auto-Zoom</span>
                <select
                    class="scheme-selector"
                    bind:value={visualization.autoZoom}
                    ><option value={true}>Enabled</option><option value={false}
                        >Disabled</option
                    ></select
                >
            </label>
            <div
                class="marker-settings box-container"
                role="group"
                aria-label="Release markers"
            >
                {@render numberRow(
                    "markerSize",
                    "Marker Height",
                    "px",
                    8,
                    100,
                    1,
                )}
                {@render numberRow(
                    "markerOpacity",
                    "Marker Opacity",
                    "%",
                    0,
                    100,
                    1,
                )}
            </div>
            <label class="container-secondary"
                ><span>Release Footprints</span>
                <select
                    class="scheme-selector"
                    bind:value={visualization.showReleaseFootprints}
                    ><option value={true}>Shown</option><option value={false}
                        >Hidden</option
                    ></select
                >
            </label>
        </div>
    </details>
</section>
<section class="parameter-group display-group">
    <details open class="floating-container">
        <summary>Overlays</summary>
        <div class="box-container">
            {@render overlayRow("Stats", "statsVisibility")}
            {@render overlayRow("Computation Time", "computationTimeVisibility")}
            {@render overlayRow("Legend", "legendVisibility")}
        </div>
    </details>
</section>
<section class="parameter-group display-group">
    <details open class="floating-container">
        <summary>Particles</summary>
        <div class="box-container">
            <label class="container-secondary">
                <span>Active Color</span>
                <select
                    class="scheme-selector"
                    bind:value={visualization.particleColorMode}
                >
                    <option value="auto">Automatic</option>
                    <option value="custom">Custom</option>
                </select>
            </label>
            {#if visualization.particleColorMode === "custom"}
                <ColorControl
                    label="Custom Active Color"
                    bind:value={visualization.particleColor}
                />
            {/if}
            <ColorControl
                label="Stranded Color"
                bind:value={visualization.strandedColor}
            />
            {@render numberRow("particleRadius", "Radius", "px", 0, 100, 0.1)}
            <label class="container-secondary">
                <span>Opacity Mode</span>
                <select class="scheme-selector" bind:value={visualization.particleOpacityMode}>
                    <option value="auto">Auto</option>
                    <option value="manual">Manual</option>
                </select>
            </label>
            {#if visualization.particleOpacityMode === "manual"}
                {@render numberRow("particleOpacity", "Opacity", "%", 0, 100, 1)}
            {/if}
        </div>
    </details>
</section>
<section class="parameter-group display-group">
    <details open class="floating-container">
        <summary>Heatmap</summary>
        <div class="box-container">
            <label class="container-secondary"
                ><span>Color Palette</span>
                <select
                    class="scheme-selector"
                    bind:value={visualization.palette}
                >
                    <option value="blue">Blue</option><option value="green"
                        >Green</option
                    >
                    <option value="orange">Orange</option><option value="purple"
                        >Purple</option
                    >
                </select>
            </label>
            {@render numberRow("heatmapOpacity", "Opacity", "%", 0, 100, 1)}
            <fieldset>
                <div class="box-container">
                    {#if config.tracerType === "sar"}
                        <div class="probability-row">
                            <ParameterHelp label="Probability Coverage (%)" text="Each contour encloses approximately the specified share of the modeled search probability, starting with the highest-density cells." />
                            <input
                                class="field-primary"
                                type="text"
                                value={visualization.probabilityLevels
                                    .map((value) =>
                                        Number((value * 100).toFixed(2)),
                                    )
                                    .join(", ")}
                                onchange={changeProbabilities}
                                aria-label="Probability coverage percentages, separated by commas"
                            />
                        </div>
                    {:else}
                        <label class="container-secondary"
                            ><span>Color Scale</span>
                            <select
                                class="scheme-selector"
                                bind:value={visualization.colorScale}
                                ><option value="linear">Linear</option><option
                                    value="logarithmic">Logarithmic</option
                                ></select
                            >
                        </label>
                        {@render numberRow(
                            "colorBands",
                            "Color Bands",
                            "",
                            3,
                            9,
                            1,
                        )}
                        {@render numberRow(
                            "concentrationMax",
                            "Maximum",
                            "t/km²",
                            1e-12,
                            1e12,
                            "any",
                        )}
                        {#if visualization.colorScale === "linear"}
                            {@render numberRow(
                                "linearStep",
                                "Step",
                                "t/km²",
                                1e-12,
                                1e12,
                                "any",
                            )}
                        {:else}
                            {@render numberRow(
                                "logFactor",
                                "Step Factor",
                                "×",
                                1.01,
                                100,
                                "any",
                            )}
                        {/if}
                    {/if}
                </div>
            </fieldset>
            <figure class="band-preview">
                <figcaption>
                    Color bands ({config.tracerType === "sar"
                        ? "% coverage"
                        : "t/km²"})
                </figcaption>
                <div class="band-grid">
                    {#each previewBands as band}
                        <div
                            class="band-item"
                            title={`${band.value}${config.tracerType === "sar" ? " probability" : " t/km²"}`}
                        >
                            <span
                                class="band-swatch"
                                style:background={band.color}
                            ></span>
                            <span>{band.label}</span>
                        </div>
                    {/each}
                </div>
            </figure>
            <details class="advanced">
                <summary>Advanced</summary>
                <div class="box-container">
                    {@render numberRow(
                        "gridSize",
                        "Grid Size",
                        "°",
                        0.0001,
                        10,
                        0.0001,
                        "Side length of a heatmap cell in degrees. Smaller cells show finer detail and increase contouring cost.",
                    )}
                    {@render numberRow(
                        "smoothLevel",
                        "Gaussian Smoothing",
                        "",
                        0,
                        100,
                        1,
                        "Number of Gaussian smoothing passes applied to the heatmap grid. More passes soften the contours.",
                    )}
                    {@render numberRow(
                        "gridUpdateInterval",
                        "Update Interval",
                        "ms",
                        0,
                        60000,
                        1,
                        "Minimum real time between live heatmap redraws, in milliseconds. The final heatmap is always drawn.",
                    )}
                </div>
            </details>
        </div>
    </details>
</section>
<section class="parameter-group display-group">
    <details open class="floating-container">
        <summary>Trajectory</summary>
        <div class="box-container">
            {@render numberRow(
                "maxTrajectoryLines",
                "Max Plots",
                "",
                1,
                MAX_TRAJECTORY_LINES,
                1,
            )}
            <label class="container-secondary">
                <span>Color Palette</span>
                <select
                    class="scheme-selector"
                    bind:value={visualization.trajectoryPalette}
                >
                    <option value="blue">Blue</option><option value="green"
                        >Green</option
                    >
                    <option value="orange">Orange</option><option value="purple"
                        >Purple</option
                    >
                </select>
            </label>
            {@render numberRow(
                "trajectoryThickness",
                "Line Thickness",
                "px",
                0.1,
                20,
                0.1,
            )}
            {@render numberRow(
                "trajectoryOpacity",
                "Line Opacity",
                "%",
                0,
                100,
                1,
            )}
        </div>
    </details>
</section>

<div class="display-actions">
    <button
        type="button"
        class="reset-display"
        onclick={resetDisplaySettings}>Reset Display Settings</button
    >
</div>

<style>
    .display-actions {
        padding: var(--spacing-primary);
    }
    .reset-display {
        padding: 0 var(--spacing-control-x);
        font-family: var(--font-family);
        font-size: var(--font-size-xs);
        color: var(--text-secondary);
        background: transparent;
        border: var(--border-sm) solid var(--border-color);
        border-radius: var(--border-md);
        transition: background var(--transition-fast);
    }
    .reset-display:enabled {
        cursor: pointer;
    }
    .reset-display:hover:enabled {
        background: var(--bg-hover);
    }
    .display-group {
        padding: var(--spacing-primary);
        border-bottom: var(--border-sm) solid var(--border-subtle);
    }
    summary {
        cursor: pointer;
        user-select: none;
    }
    label {
        cursor: default;
    }
    select {
        max-width: 132px;
    }
    .marker-settings {
        margin-block: var(--spacing-xs);
    }
    .band-preview {
        margin: var(--spacing-xs) 0;
    }
    figcaption {
        color: var(--text-muted);
        font-size: var(--font-size-xxs);
        margin-bottom: var(--spacing-xs);
    }
    .band-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--spacing-xs);
    }
    .band-item {
        display: flex;
        align-items: center;
        gap: var(--spacing-xs);
        min-width: 0;
        font: var(--font-size-xxs) var(--font-mono);
    }
    .band-swatch {
        width: 12px;
        height: 12px;
        flex-shrink: 0;
        border-radius: var(--border-sm);
        border: var(--border-sm) solid var(--border-color);
    }
    .advanced {
        margin-top: var(--spacing-sm);
    }
    fieldset {
        margin: 0;
        padding: 0;
        border: 0;
        min-width: 0;
    }
    .probability-row {
        display: grid;
        gap: var(--spacing-xs);
    }
    .probability-row input {
        width: 100%;
    }
</style>
