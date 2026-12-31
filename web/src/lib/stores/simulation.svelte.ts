import type { Proteus } from "../../pkg/proteus_wasm";

export interface Simulation {
    proteus: Proteus | null;
    simulationActive: boolean;
    simulationRunning: boolean;
    simulationVersion: number;
    stepInFlight: boolean;
    stepCount: number;
    currentTime: string;
    computationTimeMs: number | null;
}

export const simulation: Simulation = $state({
    proteus: null,
    simulationActive: false,
    simulationRunning: false,
    simulationVersion: 0,
    stepInFlight: false,
    stepCount: 0,
    currentTime: "",
    computationTimeMs: null,
});
