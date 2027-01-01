import type { Config } from "../stores/config.svelte";
import type { Release, Schedule } from "../stores/releases.svelte";
import type { OilOverrides } from "../stores/oil-overrides.svelte";
import type { ObjectOverrides } from "../stores/object-overrides.svelte";
import type { GenericOverrides } from "../stores/generic-overrides.svelte";

export interface ScenarioSettings extends Config {
    releases: Release[];
    oil: OilOverrides;
    sar: ObjectOverrides;
    generic: GenericOverrides;
    moduleProfiles?: ModuleProfiles;
}

export interface ModuleProfile {
    diffusionScheme: string;
    diffusionCoeffs: number[];
    schedules: Schedule[][];
}
export interface ModuleProfiles {
    drift: ModuleProfile;
    sar: ModuleProfile;
}
export function moduleGroup(tracerType: string): keyof ModuleProfiles {
    return tracerType === "sar" ? "sar" : "drift";
}

export const MIN_TIME_STEP_MINUTES = 1 / 60_000;

export function effectiveTimeStepMinutes(minutes: number): number {
    return Math.round(minutes * 60_000) / 60_000;
}

export const releaseLocations = {
    global: { lat: 48.4, lon: -125.0 },
    norkyst: { lat: 60.0, lon: 4.5 },
};

/** Shared startup and reset values. Dates are generated when a scenario is created. */
export const scenarioDefaults: Omit<
    ScenarioSettings,
    "startDate" | "endDate" | "endTime"
> = {
    particleCount: 10000,
    timeStepMin: 15,
    snapshotInterval: 2,
    advectionScheme: "euler",
    diffusionScheme: "constant",
    diffusionCoeffs: [10, 0.1],
    startTime: "00:00",
    totalDays: 2,
    tracerType: "generic",
    forcingModel: "global",
    direction: "forward",
    releases: [
        {
            ...releaseLocations.global,
            radius: 500,
            schedule: [{ amount: 100, duration: 6 }],
        },
    ],
    generic: { windFactor: 2, windDeflection: 0 },
    oil: {
        query: "Generic Light Crude",
        id: "GN00006",
        windFactor: 3,
        windDeflection: 0,
        deflectionScheme: "constant",
        emulOnset: "oil",
        bullwinkleFrac: 0,
        bulltime: 0,
    },
    sar: {
        query: "Person in water, unknown state (mean values)",
        id: "Person in water, unknown state (mean values)",
        jibeProbability: 4,
        capsizing: false,
        capsizeThreshold: 30,
        capsizeFraction: 40,
        capsizeSigma: 5,
    },
};

export const DEFAULT_SIMULATION_DAYS = scenarioDefaults.totalDays;
const DAY = 86400000;

export function createDefaultSchedule(
    tracerType = scenarioDefaults.tracerType,
): Schedule {
    const schedule = { ...scenarioDefaults.releases[0].schedule[0] };
    if (tracerType === "sar") schedule.duration = 0;
    return schedule;
}

export function createDefaultRelease(
    model = scenarioDefaults.forcingModel,
    tracerType = scenarioDefaults.tracerType,
): Release {
    const release = structuredClone(scenarioDefaults.releases[0]);
    if (tracerType === "sar") release.schedule = [createDefaultSchedule("sar")];
    return model === scenarioDefaults.forcingModel
        ? release
        : { ...release, ...releaseLocations[model] };
}

export function defaultDiffusionCoefficients(tracerType: string): number[] {
    return tracerType === "sar"
        ? [0, 0]
        : [...scenarioDefaults.diffusionCoeffs];
}

export function createModuleProfiles(
    settings: Pick<
        ScenarioSettings,
        "tracerType" | "diffusionScheme" | "diffusionCoeffs" | "releases"
    >,
): ModuleProfiles {
    const profiles: ModuleProfiles = {
        drift: {
            diffusionScheme: scenarioDefaults.diffusionScheme,
            diffusionCoeffs: defaultDiffusionCoefficients("generic"),
            schedules: settings.releases.map(() => [
                createDefaultSchedule("generic"),
            ]),
        },
        sar: {
            diffusionScheme: "constant",
            diffusionCoeffs: defaultDiffusionCoefficients("sar"),
            schedules: settings.releases.map(() => [
                createDefaultSchedule("sar"),
            ]),
        },
    };
    const active = profiles[moduleGroup(settings.tracerType)];
    active.diffusionScheme = settings.diffusionScheme;
    active.diffusionCoeffs = [...settings.diffusionCoeffs];
    active.schedules = settings.releases.map((release) =>
        release.schedule.map((interval) => ({ ...interval })),
    );
    return profiles;
}

export function createDefaultScenario(now = new Date()): ScenarioSettings {
    const startDate = now.toISOString().slice(0, 10);
    const end = new Date(
        Date.parse(`${startDate}T${scenarioDefaults.startTime}Z`) +
            scenarioDefaults.totalDays * DAY,
    ).toISOString();
    const settings = {
        ...structuredClone(scenarioDefaults),
        startDate,
        endDate: end.slice(0, 10),
        endTime: end.slice(11, 16),
    };
    settings.moduleProfiles = createModuleProfiles(settings);
    return settings;
}

function invalid(path: string): never {
    throw new Error(`Invalid scenario setting: ${path}`);
}
function record(value: unknown, path: string): Record<string, unknown> {
    if (value === undefined) return {};
    if (!value || typeof value !== "object" || Array.isArray(value))
        return invalid(path);
    return value as Record<string, unknown>;
}
function number(
    value: unknown,
    fallback: number,
    path: string,
    min: number,
    max = Number.MAX_VALUE,
    integer = false,
) {
    if (value === undefined) return fallback;
    if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        !Number.isFinite(Math.fround(value)) ||
        value < min ||
        value > max ||
        (integer && !Number.isInteger(value))
    )
        return invalid(path);
    return value;
}
function choice<T extends string>(
    value: unknown,
    fallback: T,
    choices: readonly string[],
    path: string,
): T {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !choices.includes(value))
        return invalid(path);
    return value as T;
}
function string(value: unknown, fallback: string, path: string) {
    if (value === undefined) return fallback;
    if (typeof value !== "string") return invalid(path);
    return value;
}
function date(value: unknown, fallback: string, path: string) {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
        return invalid(path);
    const parsed = new Date(`${value}T00:00Z`);
    if (
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== value
    )
        return invalid(path);
    return value;
}
function time(value: unknown, fallback: string, path: string) {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
        return invalid(path);
    return value;
}

function readSchedule(
    value: unknown,
    fallback: Schedule[],
    path: string,
): Schedule[] {
    if (value === undefined)
        return fallback.map((interval) => ({ ...interval }));
    if (!Array.isArray(value) || value.length === 0) invalid(path);
    return value.map((value, i) => {
        const interval = record(value, `${path}[${i}]`),
            defaults = fallback[0];
        return {
            amount: number(
                interval.amount,
                defaults.amount,
                `${path}[${i}].amount`,
                0,
                1e9,
            ),
            duration: number(
                interval.duration,
                defaults.duration,
                `${path}[${i}].duration`,
                0,
                1000,
            ),
        };
    });
}

/** Missing fields get defaults; malformed provided physics values are rejected, never silently changed. */
export function readScenarioSettings(
    value: unknown,
    now = new Date(),
    radiusScale = 1,
): ScenarioSettings {
    const input = record(value, "config"),
        result = createDefaultScenario(now);
    result.tracerType = choice(
        input.tracerType,
        result.tracerType,
        ["generic", "oil", "sar"],
        "tracerType",
    );
    result.direction = choice(
        input.direction,
        result.direction,
        ["forward", "backward"],
        "direction",
    );
    result.forcingModel = choice(
        input.forcingModel,
        result.forcingModel,
        ["global", "norkyst"],
        "forcingModel",
    );
    result.particleCount = number(
        input.particleCount,
        result.particleCount,
        "particleCount",
        1,
        100000,
        true,
    );
    result.timeStepMin = number(
        input.timeStepMin,
        result.timeStepMin,
        "timeStepMin",
        MIN_TIME_STEP_MINUTES,
        1440,
    );
    result.snapshotInterval = number(
        input.snapshotInterval === undefined
            ? (input.visualization as { snapshotInterval?: unknown } | null)
                  ?.snapshotInterval
            : input.snapshotInterval,
        result.snapshotInterval,
        "snapshotInterval",
        1,
        1000,
        true,
    );
    result.advectionScheme = choice(
        input.advectionScheme,
        result.advectionScheme,
        ["euler", "rk2", "rk4"],
        "advectionScheme",
    );
    result.diffusionScheme = choice(
        input.diffusionScheme,
        result.diffusionScheme,
        ["constant", "smagorinsky", "none"],
        "diffusionScheme",
    );
    result.diffusionCoeffs = defaultDiffusionCoefficients(result.tracerType);
    if (input.diffusionCoeffs !== undefined) {
        if (
            !Array.isArray(input.diffusionCoeffs) ||
            input.diffusionCoeffs.length !== 2
        )
            invalid("diffusionCoeffs");
        result.diffusionCoeffs = input.diffusionCoeffs.map((v, i) =>
            number(v, result.diffusionCoeffs[i], `diffusionCoeffs[${i}]`, 0),
        );
    }
    const days = number(
        input.totalDays,
        result.totalDays,
        "totalDays",
        Number.MIN_VALUE,
    );
    result.startDate = date(input.startDate, result.startDate, "startDate");
    result.startTime = time(input.startTime, result.startTime, "startTime");
    const start = Date.parse(`${result.startDate}T${result.startTime}Z`);
    const defaultEnd = new Date(start + days * DAY);
    if (!Number.isFinite(defaultEnd.getTime())) invalid("totalDays");
    result.endDate = date(
        input.endDate,
        defaultEnd.toISOString().slice(0, 10),
        "endDate",
    );
    result.endTime = time(
        input.endTime,
        input.endDate === undefined
            ? defaultEnd.toISOString().slice(11, 16)
            : result.endTime,
        "endTime",
    );
    const end = Date.parse(`${result.endDate}T${result.endTime}Z`);
    if (!Number.isFinite(end) || end <= start) invalid("endDate/endTime");
    result.totalDays = (end - start) / DAY;
    if (result.forcingModel !== scenarioDefaults.forcingModel)
        result.releases = [
            createDefaultRelease(result.forcingModel, result.tracerType),
        ];
    if (result.tracerType === "sar" && input.releases === undefined)
        result.releases.forEach((release) => {
            release.schedule = [createDefaultSchedule("sar")];
        });
    if (input.releases !== undefined) {
        if (!Array.isArray(input.releases) || input.releases.length === 0)
            invalid("releases");
        result.releases = input.releases.map((value, i) => {
            const path = `releases[${i}]`,
                release = record(value, path),
                fallback = createDefaultRelease(
                    result.forcingModel,
                    result.tracerType,
                );
            return {
                lon: number(
                    release.lon,
                    fallback.lon,
                    `${path}.lon`,
                    -Number.MAX_VALUE,
                ),
                lat: number(release.lat, fallback.lat, `${path}.lat`, -90, 90),
                radius: number(
                    release.radius === undefined
                        ? undefined
                        : number(release.radius, 0, `${path}.radius`, 0) *
                              radiusScale,
                    fallback.radius,
                    `${path}.radius`,
                    0,
                    1e6,
                ),
                schedule: readSchedule(
                    release.schedule,
                    fallback.schedule,
                    `${path}.schedule`,
                ),
            };
        });
    }
    const generic = record(input.generic, "generic"),
        oil = record(input.oil, "oil"),
        sar = record(input.sar, "sar");
    result.generic.windFactor = number(
        generic.windFactor,
        result.generic.windFactor,
        "generic.windFactor",
        0,
        100,
    );
    result.generic.windDeflection = number(
        generic.windDeflection,
        result.generic.windDeflection,
        "generic.windDeflection",
        -90,
        90,
    );
    result.oil.id = string(oil.id, result.oil.id, "oil.id");
    result.oil.query = string(
        oil.query,
        oil.id === undefined ? result.oil.query : result.oil.id,
        "oil.query",
    );
    result.oil.windFactor = number(
        oil.windFactor,
        result.oil.windFactor,
        "oil.windFactor",
        0,
        100,
    );
    result.oil.windDeflection =
        oil.windDeflection === null
            ? null
            : number(
                  oil.windDeflection,
                  result.oil.windDeflection ?? 0,
                  "oil.windDeflection",
                  -90,
                  90,
              );
    result.oil.deflectionScheme = choice(
        oil.deflectionScheme,
        result.oil.deflectionScheme,
        ["constant", "samuels"],
        "oil.deflectionScheme",
    );
    result.oil.emulOnset = choice(
        oil.emulOnset,
        result.oil.emulOnset,
        ["oil", "time", "fraction"],
        "oil.emulOnset",
    );
    result.oil.bullwinkleFrac = number(
        oil.bullwinkleFrac,
        result.oil.bullwinkleFrac,
        "oil.bullwinkleFrac",
        0,
        100,
    );
    result.oil.bulltime = number(
        oil.bulltime,
        result.oil.bulltime,
        "oil.bulltime",
        0,
        1000,
    );
    result.sar.id = string(sar.id, result.sar.id, "sar.id");
    result.sar.query = string(sar.query, result.sar.id, "sar.query");
    result.sar.jibeProbability = number(
        sar.jibeProbability,
        result.sar.jibeProbability,
        "sar.jibeProbability",
        0,
        100,
    );
    if (sar.capsizing !== undefined && typeof sar.capsizing !== "boolean")
        invalid("sar.capsizing");
    if (sar.capsizing !== undefined)
        result.sar.capsizing = sar.capsizing as boolean;
    result.sar.capsizeThreshold = number(
        sar.capsizeThreshold,
        result.sar.capsizeThreshold,
        "sar.capsizeThreshold",
        0,
        1000,
    );
    result.sar.capsizeFraction = number(
        sar.capsizeFraction,
        result.sar.capsizeFraction,
        "sar.capsizeFraction",
        0,
        100,
    );
    result.sar.capsizeSigma = number(
        sar.capsizeSigma,
        result.sar.capsizeSigma,
        "sar.capsizeSigma",
        0,
        1000,
    );
    result.moduleProfiles = createModuleProfiles(result);
    if (input.moduleProfiles !== undefined) {
        const profiles = record(input.moduleProfiles, "moduleProfiles");
        for (const group of ["drift", "sar"] as const) {
            const path = `moduleProfiles.${group}`,
                profile = record(profiles[group], path),
                fallback = result.moduleProfiles[group];
            fallback.diffusionScheme = choice(
                profile.diffusionScheme,
                fallback.diffusionScheme,
                ["constant", "smagorinsky", "none"],
                `${path}.diffusionScheme`,
            );
            if (profile.diffusionCoeffs !== undefined) {
                if (
                    !Array.isArray(profile.diffusionCoeffs) ||
                    profile.diffusionCoeffs.length !== 2
                )
                    invalid(`${path}.diffusionCoeffs`);
                fallback.diffusionCoeffs = profile.diffusionCoeffs.map((v, i) =>
                    number(
                        v,
                        fallback.diffusionCoeffs[i],
                        `${path}.diffusionCoeffs[${i}]`,
                        0,
                    ),
                );
            }
            if (profile.schedules !== undefined) {
                if (
                    !Array.isArray(profile.schedules) ||
                    profile.schedules.length !== result.releases.length
                )
                    invalid(`${path}.schedules`);
                fallback.schedules = profile.schedules.map((schedule, i) =>
                    readSchedule(
                        schedule,
                        fallback.schedules[i],
                        `${path}.schedules[${i}]`,
                    ),
                );
            }
        }
        const active = result.moduleProfiles[moduleGroup(result.tracerType)];
        if (input.diffusionScheme === undefined)
            result.diffusionScheme = active.diffusionScheme;
        if (input.diffusionCoeffs === undefined)
            result.diffusionCoeffs = [...active.diffusionCoeffs];
        result.releases.forEach((release, i) => {
            const original = Array.isArray(input.releases)
                ? (input.releases[i] as Record<string, unknown>)
                : undefined;
            if (original?.schedule === undefined)
                release.schedule = active.schedules[i].map((interval) => ({
                    ...interval,
                }));
        });
        // Top-level fields remain authoritative for the active module and older consumers.
        result.moduleProfiles[moduleGroup(result.tracerType)] =
            createModuleProfiles(result)[moduleGroup(result.tracerType)];
    }
    return result;
}
