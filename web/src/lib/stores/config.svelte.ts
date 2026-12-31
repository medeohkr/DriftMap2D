import { createDefaultScenario } from "../scenario/settings";

export interface Config {
    particleCount: number;
    timeStepMin: number;
    snapshotInterval: number;
    advectionScheme: string;
    diffusionScheme: string;
    diffusionCoeffs: number[];
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
    totalDays: number;
    tracerType: string;
    forcingModel: "global" | "norkyst"
    direction: "forward" | "backward";
}

export const simulationTimeState = $state({ version: 0 });

const { releases: _releases, oil: _oil, sar: _sar, generic: _generic, moduleProfiles: _profiles, ...defaults } = createDefaultScenario();
export const config: Config = $state(defaults);
