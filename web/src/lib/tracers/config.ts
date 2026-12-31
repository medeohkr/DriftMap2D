import { config, genericOverrides } from "../stores/index.svelte";
import { getObjectJson } from "./objects";
import { getOilJson } from "./oils";

export function getTracerJson() {
    if (config.tracerType === "oil") {
        return getOilJson();
    } else if (config.tracerType === "sar") {
        return getObjectJson();
    } else {
        return JSON.stringify({
            "wind_factor": genericOverrides.windFactor / 100,
            "wind_deflection": genericOverrides.windDeflection
        });
    }
}
