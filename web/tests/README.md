# visualization and simulation checks

Naive backward integration is available for Generic Drift, Oil and SAR under Setup → Time interval.
Backward Start is the later time and appears above the earlier End. Stored bounds remain
chronological for forcing validation. All release schedules seed immediately in backward mode and
are retained for forward runs. Advection/RK stage times reverse; diffusion continues
spreading. SAR jibing uses positive elapsed time and capsizing stays disabled; Oil
weathering state is frozen. Forward tracer settings are preserved. Coastal stranding
remains absorbing; this is not Bayesian source inference. Scenario format 0.8 saves the direction; older files
default forward. Snapshot days remain positive elapsed run time while their date strings
decrease, keeping playback and trajectories in integration order.

Run `node validation/backtrack/run.mjs` after rebuilding WASM for actual browser/WASM
tests of all three integrators across midnight and year boundaries, historical tile
selection, observation seeding, and exact partial final steps. Rust tests cover uniform
and time-varying flow recovery and positive diffusion variance in reverse time.

Scenario defaults live in `src/lib/scenario/settings.ts`. Startup, release/schedule creation,
and Reset Config share these values; reset creates fresh nested settings and dates in UTC
at the time it is clicked. Imports fill missing settings from these defaults and reject
invalid supplied values before resetting the current setup. Exports retain the complete
configured scenario and derive its duration from the stored start/end timestamps.

Snapshot Interval belongs to the simulation configuration and appears below Time Step
in Parameters. It stays locked during a run. Display reset is available during a run
and preserves recording settings. Old scenarios migrate `visualization.snapshotInterval`
to the scenario-level `snapshotInterval`; Reset Config restores the default of two steps.

Run `npm run test:scenario` for defaults, resets, validation, legacy-radius migration and
configuration round trips. Run `node validation/scenario/run.mjs` from the repository root
for browser checks of the real Svelte stores, Reset Config button and module selection.

Generic and Oil share diffusion settings and release schedules. SAR remembers a separate
profile, defaulting to zero diffusion and instantaneous releases. Release geometry and
selection remain shared. Scenario format 0.6 saves both profiles; older files initialize
the active profile from their existing settings and the other profile from defaults.

Scenario format 0.7 and display storage `driftmap2d.display.v2` store trajectory opacity
as a percentage (30 means 30%). Imports of older scenarios and v1 display preferences
convert fractional trajectory opacity to percentages; current values such as 1% remain
unchanged. The trajectory WebGL layer receives the normalized fraction at the render boundary.

Trajectory dots use a fixed 3px radius, full opacity and a 1px inverted-color border.
Their fill follows the configured active/stranded particle colors. Trajectory controls
only adjust lines, their palette and the plot count, capped at 10,000.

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

Scenario format 0.4 also saves stable particle IDs in each active and stranded group.
Trajectory mode joins these IDs through saved snapshots, with a temporary live endpoint
between snapshots. Tracks stop at stranding, respect the playback cursor, and split at
the antimeridian. Older files without IDs support particles and heatmaps; their Trajectory
toggle is disabled because exact tracks cannot be reconstructed.

Format 0.5 includes release times in days since simulation start. Trajectory segments
and current-position dots share an age palette normalized to the requested simulation
duration. Older ID-based snapshots without release times use first saved appearance as
the birth time. Current dots include the sampled particles before they have a drawable
trail and remain at the stranding location after stranding.

Trajectory mode automatically shows a continuous particle-age legend, from zero to the
selected simulation duration in hours. The same legend control retains manual show/hide
preferences and switches back to concentration or probability in heatmap mode.

Trajectory lines now use a custom WebGL layer with append-only position/time buffers.
Playback, age colors and width changes use shader uniforms; only the live tips and sampled
position dots need fresh data. Dots use the same WebGL particle renderer: normal particles
have borderless edges, while trajectory dots have borders that invert their fill color.
`npm run test:trajectory` checks buffer
reuse, incremental uploads and GPU resource lifecycle in addition to trajectory identity.
Run `node validation/trajectory/run.mjs` from the repository root for real WebGL pixel
checks and a synthetic CPU playback-preparation comparison with the previous GeoJSON path.

Run `npm run test:trajectory` for identity, sampling, playback and dateline checks, and
`node validation/display/run.mjs` from the repository root for browser checks of the
Trajectory toggle, accordion and live display controls.

Run `npm run test:releases` to check release footprint radii in meters, marker colors,
source replacement, reset during deferred loading, and style reloads.

Run `npm run test:tile-cancellation` after rebuilding WASM to check actual browser
request cancellation and Rust borrow cleanup. See
[`validation/tile-cancellation`](../../validation/tile-cancellation/README.md).

the simulation checks cover animation-frame scheduling, pending-step pause and resume, cancellation, errors, final rendering, queued-frame cancellation, and sharing owned frames without changing earlier snapshots. They also check that resetting during tile loading blocks a new start with the loading toast, preloads cannot overlap an engine borrow, validation never reads a borrowed engine, and failed requests release the loading guard. Rust heatmap tests compare direct particle binning, smoothing, probability thresholds, and contours with the previous exported-array pipeline. run them with `cargo test -p proteus-wasm heatmap` from the repository root.
