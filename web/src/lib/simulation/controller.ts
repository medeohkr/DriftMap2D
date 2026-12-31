import {
    simulation,
    config,
    visualization,
    timeline,
    stats,
    history,
} from "../stores/index.svelte";
import {
    map,
    zoom,
    updateReleaseFootprints,
    cancelMarkerPreloads,
} from "$lib/map";
import {
    updateHeatmapVisualization,
    updateParticleVisualization,
    updateTrajectoryVisualization,
    updateConcentrationLayer,
    captureSnapshot,
    resetVisualizationCaches,
    getParticleFrame,
} from "$lib/visualization";
import { particleLayer } from "../map/layers/particle";
import { SimulationLoop } from "./loop";
import { Proteus, clear_preloads } from "../../pkg/proteus_wasm";
import { showToast } from "../stores/toast.svelte";
import {
    getTotalDays,
    startDateTime,
    releasesToJson,
    getCentroidPosition,
} from "$lib/utils";
import { getTracerJson } from "$lib/tracers/config";
import { validateSimulationStart } from "./validation";
import { engineWork } from "./engineWork";

export function createProteus() {
    resetVisualizationCaches();
    simulation.proteus = new Proteus(
        config.tracerType,
        getTracerJson(),
        startDateTime(),
        releasesToJson(),
        config.particleCount,
        config.timeStepMin,
        config.advectionScheme,
        config.diffusionScheme,
        new Float32Array(config.diffusionCoeffs),
        config.forcingModel,
        config.direction === "backward",
        getTotalDays(),
    );
}

let loop: SimulationLoop | null = null;
let loopVersion = -1;
let loopEngine: Proteus | null = null;

export function simulationStep(version: number): Promise<void> {
    const engine = simulation.proteus;
    if (
        !simulation.simulationRunning ||
        version !== simulation.simulationVersion ||
        !engine
    )
        return Promise.resolve();
    if (loop && loopVersion === version && loopEngine === engine)
        return loop.start();
    loop?.cancel();
    loopVersion = version;
    loopEngine = engine;
    const current = () =>
        version === simulation.simulationVersion &&
        simulation.proteus === engine;
    let finishedEarly = false;
    loop = new SimulationLoop({
        isCurrent: current,
        advance: async () => {
            const step = simulation.stepCount;
            simulation.stepInFlight = true;
            try {
                await engineWork.run(engine, () => engine.step(step));
            } finally {
                if (simulation.proteus === engine)
                    simulation.stepInFlight = false;
            }
            if (!current()) return true;
            simulation.computationTimeMs = engine.computation_time_ms();
            simulation.stepCount = step + 1;
            const finalStep =
                step >= getTotalDays() * Math.floor(1440 / config.timeStepMin);
            const frame = getParticleFrame();
            // All allocated particles must have been released, including delayed releases.
            finishedEarly =
                !finalStep &&
                frame !== null &&
                frame.activePositions.length === 0 &&
                frame.strandedPositions.length / 2 >= config.particleCount;
            if (
                step % config.snapshotInterval === 0 ||
                finalStep ||
                finishedEarly
            ) {
                captureSnapshot(engine.current_day());
            }
            return finalStep || finishedEarly;
        },
        render: (force) => {
            if (!current()) return;
            updateStats();
            if (visualization.visualizationMode === "heatmap") {
                if (
                    force ||
                    performance.now() - visualization.lastGridUpdate >
                        visualization.gridUpdateInterval
                ) {
                    updateHeatmapVisualization();
                    visualization.lastGridUpdate = performance.now();
                }
            } else if (visualization.visualizationMode === "trajectory") {
                updateTrajectoryVisualization();
            } else {
                updateParticleVisualization();
            }
            simulation.currentTime = engine.current_time_str();
        },
        complete: () => {
            simulation.simulationRunning = false;
            timeline.playbackMode = true;
            if (finishedEarly)
                showToast(
                    "Simulation finished early: no active particles or pending releases.",
                );
            console.log(
                `total computation time: ${((simulation.computationTimeMs ?? 0) / 1000).toFixed(3)} s`,
            );
            console.log("centroid:", getCentroidPosition());
        },
        error: (error) => {
            if (!current()) return;
            void resetSimulation();
            showToast(String(error), 7000, "error");
        },
    });
    return loop.start();
}

let startInFlight = false;
export async function startSimulation(): Promise<boolean> {
    if (simulation.simulationRunning || startInFlight) return false;

    startInFlight = true;
    simulation.computationTimeMs = null;
    const version = ++simulation.simulationVersion;
    let activated = false;
    let started = false;
    try {
        if (!(await validateSimulationStart())) return false;
        createProteus();
        simulation.simulationActive = true;
        simulation.simulationRunning = true;
        activated = true;
        visualization.lastGridUpdate = 0;
        particleLayer.setRadius(visualization.particleRadius);
        updateConcentrationLayer();
        updateReleaseFootprints(true);
        zoom();
        started = true;
        simulationStep(version);
        return true;
    } catch (error) {
        if (simulation.simulationVersion === version)
            showToast(String(error), 7000, "error");
        return false;
    } finally {
        startInFlight = false;
        if (activated && !started && simulation.simulationVersion === version) {
            stopSimulation();
            simulation.simulationActive = false;
            updateReleaseFootprints(false);
        }
    }
}

export function stopSimulation() {
    simulation.simulationRunning = false;
    loop?.pause();
}

export function resumeSimulation() {
    if (simulation.simulationRunning) return;
    simulation.simulationRunning = true;
    if (!simulation.simulationActive || timeline.playbackMode) {
        simulation.simulationRunning = false;
        return;
    }
    void simulationStep(simulation.simulationVersion);
}

export async function resetSimulation() {
    loop?.cancel();
    loop = null;
    loopEngine = null;
    cancelMarkerPreloads();
    clear_preloads();
    resetVisualizationCaches();

    simulation.simulationActive = false;
    simulation.simulationRunning = false;
    simulation.simulationVersion++;
    simulation.stepCount = 0;
    simulation.computationTimeMs = null;
    history.simulationHistory = [];
    history.particleReleaseIndices = undefined;
    visualization.releaseFilter = null;
    timeline.playbackMode = false;
    updateReleaseFootprints(false);

    particleLayer.clear();
    map?.getSource("concentration")?.setData({
        type: "FeatureCollection",
        features: [],
    });
}

export function updateStats() {
    const frame = getParticleFrame();
    if (frame)
        Object.assign(
            stats,
            frame.releaseStats?.[visualization.releaseFilter ?? -1] ??
                frame.stats,
        );
}
