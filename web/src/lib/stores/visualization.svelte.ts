import { DISPLAY_STORAGE_KEY, readDisplayPreferences, type DisplayPreferences } from "../visualization/displaySettings";

export interface Visualization extends DisplayPreferences {
    lastGridUpdate: number;
    visualizationMode: "particles" | "heatmap" | "trajectory";
    currentMarker: any;
    releaseFilter: number | null;
    activeProbabilityShare: number | null;
}

export const visualization: Visualization = $state({
    ...loadPreferences(),
    lastGridUpdate: 0,
    visualizationMode: "particles",
    currentMarker: null,
    releaseFilter: null,
    activeProbabilityShare: null,
});

function loadPreferences(): DisplayPreferences {
    try {
        const saved = localStorage.getItem(DISPLAY_STORAGE_KEY);
        return readDisplayPreferences(JSON.parse(saved ?? localStorage.getItem("driftmap2d.display.v1") ?? "null"), saved === null);
    }
    catch { return readDisplayPreferences(null); }
}
