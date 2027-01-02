import { simulation } from "./simulation.svelte";
import { visualization } from "./visualization.svelte";

export const mapUi = $state({
    webglUnavailable: false,
    pointerCoordinates: null as { lat: number; lon: number } | null,
    showGraticule: false,
    get showStats() {
        return visualization.statsVisibility === "automatic"
            ? simulation.simulationActive
            : visualization.statsVisibility === "shown";
    },
    get showLegend() {
        return visualization.legendVisibility === "automatic"
            ? simulation.simulationActive && (visualization.visualizationMode === "heatmap" || visualization.visualizationMode === "trajectory")
            : visualization.legendVisibility === "shown";
    },
});
