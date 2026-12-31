import {
    config,
    releaseConfig,
    oilOverrides,
    objectOverrides,
    genericOverrides,
    simulation,
    simulationTimeState,
} from "./stores/index.svelte";
import {
    createDefaultScenario,
    createDefaultSchedule,
    createModuleProfiles,
    moduleGroup,
    type ScenarioSettings,
    type ModuleProfiles,
} from "./scenarioSettings";
import type { Release, Schedule } from "./stores/releases.svelte";
import { resetReleaseColors } from "./releaseColors";

const cloneSchedule = (schedule: Schedule[]) =>
    schedule.map((interval) => ({ ...interval }));
let profiles = createModuleProfiles({
    ...config,
    releases: releaseConfig.releases,
});
let activeGroup = moduleGroup(config.tracerType);
let schedules = new WeakMap<Release, { drift: Schedule[]; sar: Schedule[] }>();

function initializeSchedules() {
    schedules = new WeakMap();
    releaseConfig.releases.forEach((release, i) =>
        schedules.set(release, {
            drift: cloneSchedule(
                profiles.drift.schedules[i] ?? [
                    createDefaultSchedule("generic"),
                ],
            ),
            sar: cloneSchedule(
                profiles.sar.schedules[i] ?? [createDefaultSchedule("sar")],
            ),
        }),
    );
}
initializeSchedules();

function releaseProfiles(release: Release) {
    let saved = schedules.get(release);
    if (!saved) {
        saved = {
            drift: [createDefaultSchedule("generic")],
            sar: [createDefaultSchedule("sar")],
        };
        schedules.set(release, saved);
    }
    return saved;
}

function captureProfile() {
    profiles[activeGroup].diffusionScheme = config.diffusionScheme;
    profiles[activeGroup].diffusionCoeffs = [...config.diffusionCoeffs];
    for (const release of releaseConfig.releases)
        releaseProfiles(release)[activeGroup] = cloneSchedule(release.schedule);
}

/** Generic and Oil share one profile. SAR has its own; release geometry stays shared. */
export function switchScenarioModule(tracerType: string): boolean {
    if (
        simulation.simulationActive ||
        !["generic", "oil", "sar"].includes(tracerType)
    )
        return false;
    captureProfile();
    const nextGroup = moduleGroup(tracerType);
    if (nextGroup !== activeGroup) {
        config.diffusionScheme = profiles[nextGroup].diffusionScheme;
        config.diffusionCoeffs = [...profiles[nextGroup].diffusionCoeffs];
        for (const release of releaseConfig.releases)
            release.schedule = cloneSchedule(
                releaseProfiles(release)[nextGroup],
            );
    }
    activeGroup = nextGroup;
    config.tracerType = tracerType;
    return true;
}

export function getModuleProfiles(): ModuleProfiles {
    captureProfile();
    const copy = (group: keyof ModuleProfiles) => ({
        diffusionScheme: profiles[group].diffusionScheme,
        diffusionCoeffs: [...profiles[group].diffusionCoeffs],
        schedules: releaseConfig.releases.map((release) =>
            cloneSchedule(releaseProfiles(release)[group]),
        ),
    });
    return { drift: copy("drift"), sar: copy("sar") };
}

/** Apply owned, validated settings while preserving store identity and release-store methods. */
export function applyScenarioSettings(settings: ScenarioSettings) {
    const { releases, oil, sar, generic, moduleProfiles, ...base } = settings;
    Object.assign(config, base);
    releaseConfig.releases = releases;
    releaseConfig.activeReleaseIndex = 0;
    resetReleaseColors(releaseConfig.releases);
    Object.assign(oilOverrides, oil);
    Object.assign(objectOverrides, sar);
    Object.assign(genericOverrides, generic);
    profiles = moduleProfiles ?? createModuleProfiles(settings);
    activeGroup = moduleGroup(settings.tracerType);
    initializeSchedules();
    simulationTimeState.version++;
}

export function resetScenarioConfig(now = new Date()): boolean {
    if (simulation.simulationActive) return false;
    applyScenarioSettings(createDefaultScenario(now));
    return true;
}
