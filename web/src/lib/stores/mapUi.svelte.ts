import { simulation } from "./simulation.svelte";
import { visualization } from "./visualization.svelte";

type OverlayVisibility = "automatic" | "shown" | "hidden";

export const mapUi = $state({
    pointerCoordinates: null as { lat: number; lon: number } | null,
    showGraticule: false,
    statsVisibility: "automatic" as OverlayVisibility,
    legendVisibility: "automatic" as OverlayVisibility,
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
