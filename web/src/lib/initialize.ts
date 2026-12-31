import { initMap, updateMarker } from "./map";
import { initGridLayer } from "./visualization";
import { loadOilCatalog } from "./tracers/oils";
import { createProteus } from "./simulation";
import { mapUi } from "./stores/mapUi.svelte";
import { showToast } from "./stores/toast.svelte";
import init, { setup_panic_hook } from "../pkg/proteus_wasm";

export async function initialize() {
    await init();
    setup_panic_hook();
    try {
        initMap();
    } catch (error) {
        if (
            !(error instanceof Error) ||
            error.name !== "GPUInitializationError"
        )
            throw error;
        mapUi.webglUnavailable = true;
        showToast(
            "The map requires WebGL2. Enable graphics acceleration in your browser settings or use a browser and device that support WebGL2.",
            null,
            "error",
        );
        return;
    }
    initGridLayer();
    loadOilCatalog();
    createProteus();
    updateMarker();
}
