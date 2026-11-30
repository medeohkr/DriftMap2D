# visualization and simulation checks

run the array conversion, projection, buffer reuse, and resource lifecycle tests with Node 24 or newer

```sh
npm run test:particles
```

run `npm run dev` and open `http://localhost:8080/tests/particles.html` for real WebGL checks. the page checks colors, rotation, pitch, high zoom precision, repeated worlds, visibility, reset, and context recovery. it draws all 100,000 particles and compares update-to-idle latency against a GeoJSON circle layer on the same blank Mercator map. results appear below the map. the browser requires access to the same MapLibre CDN used by the app.

the benchmark includes projection, buffer upload, drawing, and frame scheduling. the GeoJSON case includes feature construction and source processing. it does not measure physics, heatmap generation, or full application performance. headless results can differ from an interactive browser.

heatmap caching and shared particle frames have separate checks

```sh
npm run test:heatmap
npm run test:simulation
```

`test:heatmap` also exercises the compiled WASM generator. Rebuild it after Rust changes
with `wasm-pack build crates/proteus-wasm --target web --out-dir ../../web/src/pkg --release`
from the repository root.

Scenario format 0.3 saves active and stranded particle masses alongside their coordinates,
and excludes heatmap contours. Live frames and playback snapshots generate contours on demand
with the current grid, smoothing and contour levels; only four recent results are cached.
Older scenario files remain importable; missing particle masses are estimated.

Run `npm run test:releases` to check release footprint radii in meters, marker colors,
source replacement, reset during deferred loading, and style reloads.

Run `npm run test:tile-cancellation` after rebuilding WASM to check actual browser
request cancellation and Rust borrow cleanup. See
[`validation/tile-cancellation`](../../validation/tile-cancellation/README.md).

the simulation checks cover animation-frame scheduling, pending-step pause and resume, cancellation, errors, final rendering, queued-frame cancellation, and sharing owned frames without changing earlier snapshots. They also check that resetting during tile loading blocks a new start with the loading toast, preloads cannot overlap an engine borrow, validation never reads a borrowed engine, and failed requests release the loading guard. Rust heatmap tests compare direct particle binning, smoothing, probability thresholds, and contours with the previous exported-array pipeline. run them with `cargo test -p proteus-wasm heatmap` from the repository root.
