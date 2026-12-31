import { createDefaultScenario, createDefaultRelease, createDefaultSchedule } from "../scenario/settings";
import { config } from "./config.svelte";

export interface Release {
    lat: number;
    lon: number;
    /** gaussian release standard deviation in meters */
    radius: number;
    schedule: Schedule[];
}

export interface Schedule {
    amount: number;
    duration: number;
}

export const releaseConfig = $state({
    releases: createDefaultScenario().releases,
    activeReleaseIndex: 0,

    get activeRelease() {
        return this.releases[this.activeReleaseIndex];
    },

    addRelease(release: any) {
        releaseConfig.releases.push({
            ...createDefaultRelease(undefined, config.tracerType),
            lat: releaseConfig.activeRelease.lat - 0.2,
            lon: releaseConfig.activeRelease.lon - 0.2,
            radius: releaseConfig.activeRelease.radius,
            ...release,
        });
        releaseConfig.activeReleaseIndex = releaseConfig.releases.length - 1;
    },

    removeRelease(index: number) {
        if (releaseConfig.releases.length <= 1) return;
        if (index === releaseConfig.activeReleaseIndex) {
            releaseConfig.activeReleaseIndex = Math.max(0, index - 1);
        } else if (index < releaseConfig.activeReleaseIndex) {
            releaseConfig.activeReleaseIndex--;
        }
        releaseConfig.releases.splice(index, 1);
    },

    addInterval(interval: any) {
        releaseConfig.activeRelease.schedule.push({
            ...createDefaultSchedule(config.tracerType),
            ...interval,
        });
    },

    removeInterval(index: number) {
        if (releaseConfig.activeRelease.schedule.length <= 1) return;
        releaseConfig.activeRelease.schedule.splice(index, 1);
    },
});
