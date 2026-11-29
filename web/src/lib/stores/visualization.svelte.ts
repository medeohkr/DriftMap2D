import { displayDefaults, readDisplayPreferences, type DisplayPreferences } from "../displaySettings";

export interface Visualization extends DisplayPreferences {
    lastGridUpdate: number;
    visualizationMode: "particles" | "heatmap";
    boundingBox: Float32Array;
    currentMarker: any;
}

export const visualization: Visualization = $state({
    ...readDisplayPreferences(loadPreferences()),
    lastGridUpdate: 0,
    visualizationMode: "particles",
    boundingBox: new Float32Array(),
    currentMarker: null,
});

function loadPreferences(): unknown {
    try { return JSON.parse(localStorage.getItem("driftmap2d.display.v1") ?? "null"); }
    catch { return displayDefaults; }
}
