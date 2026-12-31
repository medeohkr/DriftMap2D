import { initMap, updateMarker } from "$lib/map";
import { initGridLayer } from "$lib/visualization";
import { loadOilCatalog } from "$lib/tracers/oils";
import { createProteus } from "$lib/simulation";
import { mapUi } from "$lib/stores/mapUi.svelte";
import { showToast } from "$lib/stores/toast.svelte";
import init, { setup_panic_hook } from "../../pkg/proteus_wasm";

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
