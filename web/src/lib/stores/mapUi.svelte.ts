import { simulation } from "./simulation.svelte";
import { visualization } from "./visualization.svelte";

type ManualVisibility = "shown" | "hidden";
type OverlayVisibility = "automatic" | ManualVisibility;

export const mapUi = $state({
    webglUnavailable: false,
    pointerCoordinates: null as { lat: number; lon: number } | null,
    showGraticule: false,
    statsVisibility: "automatic" as OverlayVisibility,
    legendVisibility: "automatic" as OverlayVisibility,
    computationTimeVisibility: "hidden" as ManualVisibility,
    get showStats() {
        return this.statsVisibility === "automatic"
            ? simulation.simulationActive
            : this.statsVisibility === "shown";
    },
    get showLegend() {
        return this.legendVisibility === "automatic"
            ? simulation.simulationActive && (visualization.visualizationMode === "heatmap" || visualization.visualizationMode === "trajectory")
            : this.legendVisibility === "shown";
    },
});
