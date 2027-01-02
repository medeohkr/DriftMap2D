type ManualVisibility = "shown" | "hidden";
type OverlayVisibility = "automatic" | ManualVisibility;

/** Serializable display preferences shared by storage, imports and the controls. */
export const displayDefaults = {
    mapStyle: "dark" as "dark" | "light" | "satellite",
    autoZoom: true,
    runMode: "live" as "live" | "fast",
    statsVisibility: "automatic" as OverlayVisibility,
    legendVisibility: "automatic" as OverlayVisibility,
    computationTimeVisibility: "shown" as ManualVisibility,
    markerOpacity: 100,
    markerSize: 37,
    particleColorMode: "auto" as "auto" | "custom",
    particleColor: "#ffffff",
    strandedColor: "#ff3b14",
    particleRadius: 1.5,
    particleOpacityMode: "manual" as "auto" | "manual",
    particleOpacity: 70,
    showReleaseFootprints: true,
    gridSize: 0.01,
    smoothLevel: 1,
    gridUpdateInterval: 10,
    heatmapOpacity: 100,
    palette: "orange" as "blue" | "green" | "orange" | "purple",
    colorScale: "logarithmic" as "linear" | "logarithmic",
    colorBands: 4,
    concentrationMax: 1,
    linearStep: 0.25,
    logFactor: 5,
    probabilityLevels: [0.25, 0.5, 0.75, 0.95],
    maxTrajectoryLines: 500,
    trajectoryPalette: "orange" as "blue" | "green" | "orange" | "purple",
    trajectoryThickness: 0.5,
    trajectoryOpacity: 30,
};
export type DisplayPreferences = typeof displayDefaults;
export const DISPLAY_STORAGE_KEY = "driftmap2d.display.v2";
export const displayLimits = {
    markerOpacity: { min: 0, max: 100 },
    markerSize: { min: 8, max: 100 },
    particleRadius: { min: 0, max: 100 },
    particleOpacity: { min: 0, max: 100 },
    heatmapOpacity: { min: 0, max: 100 },
    gridSize: { min: 0.0001, max: 10 },
    smoothLevel: { min: 0, max: 100 },
    gridUpdateInterval: { min: 0, max: 60_000 },
    colorBands: { min: 3, max: 9 },
    linearStep: { min: 1e-12, max: 1e12 },
    logFactor: { min: 1.01, max: 100 },
    concentrationMax: { min: 1e-12, max: 1e12 },
    maxTrajectoryLines: { min: 1, max: 10_000 },
    trajectoryThickness: { min: 0.1, max: 20 },
    trajectoryOpacity: { min: 0, max: 100 },
} as const;
export type NumericDisplaySetting = keyof typeof displayLimits;

export function activeParticleColor(
    settings: Pick<
        DisplayPreferences,
        "mapStyle" | "particleColorMode" | "particleColor"
    >,
): string {
    if (settings.particleColorMode === "custom") return settings.particleColor;
    return settings.mapStyle === "light"
        ? "#000000"
        : displayDefaults.particleColor;
}

export function readDisplayPreferences(
    value: unknown,
    legacyTrajectoryOpacity = false,
): DisplayPreferences {
    const result = {
        ...displayDefaults,
        probabilityLevels: [...displayDefaults.probabilityLevels],
    };
    if (!value || typeof value !== "object") return result;
    const input = { ...value } as Record<string, unknown>;
    input.computationTimeVisibility ??= input.simulationTimeVisibility;
    if (legacyTrajectoryOpacity && typeof input.trajectoryOpacity === "number")
        input.trajectoryOpacity *= 100;
    for (const key of ["autoZoom", "showReleaseFootprints"] as const)
        if (typeof input[key] === "boolean") result[key] = input[key];
    for (const key of ["particleColor", "strandedColor"] as const)
        if (typeof input[key] === "string" && /^#[\da-f]{6}$/i.test(input[key]))
            result[key] = input[key];
    if (
        input.particleColorMode === "auto" ||
        input.particleColorMode === "custom"
    ) {
        result.particleColorMode = input.particleColorMode;
    } else if (
        result.particleColor.toLowerCase() !== displayDefaults.particleColor
    ) {
        // Older preferences saved the color alone, with white as the default.
        result.particleColorMode = "custom";
    }
    if (input.mapStyle === "voyager") result.mapStyle = "light";
    if (typeof input.palette === "string" && input.palette.endsWith("-dark"))
        input.palette = input.palette.slice(0, -5);
    const choices = {
        mapStyle: ["dark", "light", "satellite"],
        runMode: ["live", "fast"],
        statsVisibility: ["automatic", "shown", "hidden"],
        legendVisibility: ["automatic", "shown", "hidden"],
        computationTimeVisibility: ["shown", "hidden"],
        palette: ["blue", "green", "orange", "purple"],
        trajectoryPalette: ["blue", "green", "orange", "purple"],
        colorScale: ["linear", "logarithmic"],
        particleOpacityMode: ["auto", "manual"],
    };
    for (const key of Object.keys(choices) as (keyof typeof choices)[])
        if (choices[key].includes(input[key] as string))
            (result as any)[key] = input[key];
    for (const key of Object.keys(displayLimits) as NumericDisplaySetting[]) {
        const number = input[key];
        if (typeof number === "number" && Number.isFinite(number)) {
            const { min, max } = displayLimits[key];
            const bounded = Math.min(max, Math.max(min, number));
            result[key] = [
                "smoothLevel",
                "colorBands",
                "maxTrajectoryLines",
            ].includes(key)
                ? Math.round(bounded)
                : bounded;
        }
    }
    // Older saved preferences specified endpoints rather than a step.
    if (
        typeof input.concentrationMin === "number" &&
        input.concentrationMin > 0 &&
        input.concentrationMin < result.concentrationMax
    ) {
        if (input.linearStep === undefined)
            result.linearStep =
                (result.concentrationMax - input.concentrationMin) /
                (result.colorBands - 1);
        if (input.logFactor === undefined)
            result.logFactor = Math.pow(
                result.concentrationMax / input.concentrationMin,
                1 / (result.colorBands - 1),
            );
    }
    if (
        !(result.linearStep * (result.colorBands - 1) < result.concentrationMax)
    )
        result.linearStep = result.concentrationMax / result.colorBands;
    const { min, max } = displayLimits.logFactor;
    result.logFactor = Math.min(max, Math.max(min, result.logFactor));
    if (
        Array.isArray(input.probabilityLevels) &&
        input.probabilityLevels.length >= 2 &&
        input.probabilityLevels.length <= 9 &&
        input.probabilityLevels.every(
            (n) =>
                typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 1,
        )
    ) {
        const levels = [...new Set(input.probabilityLevels)].sort(
            (a, b) => a - b,
        );
        if (levels.length >= 2) result.probabilityLevels = levels;
    }
    return result;
}

export function pickDisplayPreferences(
    value: DisplayPreferences,
): DisplayPreferences {
    return Object.fromEntries(
        Object.keys(displayDefaults).map((key) => [
            key,
            value[key as keyof DisplayPreferences],
        ]),
    ) as DisplayPreferences;
}

const palettes = {
    blue: ["#ffffff", "#7bdaff", "#5498fe", "#4561ff"],
    green: ["#ffffff", "#b7efb0", "#67c96f", "#229c48"],
    orange: ["#ffffff", "#ffe0a3", "#ffb44f", "#ed8424"],
    purple: ["#ffffff", "#e1c7ff", "#b88af2", "#8b52d1"],
};

export function paletteColors(
    palette: DisplayPreferences["palette"],
    count: number,
): string[] {
    const anchors = palettes[palette];
    return Array.from({ length: count }, (_, index) => {
        const position = (index / (count - 1)) * (anchors.length - 1);
        const left = Math.floor(position),
            right = Math.min(left + 1, anchors.length - 1);
        const rgb = [1, 3, 5].map((offset) => {
            const a = parseInt(anchors[left].slice(offset, offset + 2), 16);
            const b = parseInt(anchors[right].slice(offset, offset + 2), 16);
            return Math.round(a + (b - a) * (position - left));
        });
        return `rgb(${rgb.join(", ")})`;
    });
}

/** Absolute particle age is normalized to the requested interval, including early completion. */
export function trajectoryColorExpression(
    settings: DisplayPreferences,
    durationDays: number,
): any {
    const colors = paletteColors(settings.trajectoryPalette, 4);
    const duration =
        Number.isFinite(durationDays) && durationDays > 0 ? durationDays : 1;
    return [
        "interpolate",
        ["linear"],
        ["min", 1, ["max", 0, ["/", ["get", "ageDays"], duration]]],
        ...colors.flatMap((color, i) => [i / (colors.length - 1), color]),
    ];
}

export function concentrationLevels(settings: DisplayPreferences): number[] {
    return Array.from({ length: settings.colorBands }, (_, i) => {
        const steps = settings.colorBands - 1 - i;
        return settings.colorScale === "logarithmic"
            ? settings.concentrationMax / Math.pow(settings.logFactor, steps)
            : settings.concentrationMax - settings.linearStep * steps;
    });
}

/** Match the float32 thresholds serialized by the WASM contour generator. */
export function contourColorStops(
    thresholds: readonly number[],
    colors: readonly string[],
): (number | string)[] {
    return thresholds.flatMap((threshold, i) => [
        Math.fround(threshold),
        colors[i],
    ]);
}
