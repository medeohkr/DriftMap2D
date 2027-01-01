# DriftMap2D

DriftMap2D is a browser-based Lagrangian particle tracking model for ocean drift, oil spills, and search and rescue. Its Rust simulation engine, Proteus, runs locally in the browser through WebAssembly and is also available as a native command-line tool.

DriftMap2D is designed to make scientific drift modelling accessible without requiring a dedicated simulation server, specialized software installation, or large local environmental datasets.

**[Launch DriftMap2D](https://driftmap2d.com)**

![DriftMap2D simulation playback](driftAnimation.gif)

## Simulation modules

| Module | Description |
| --- | --- |
| **Generic Drift** | Particle transport driven by surface currents and configurable windage, similar to OpenDrift's OceanDrift module. |
| **Oil Weathering** | Oil transport with evaporation and emulsification, using ADIOS oil records and parameterizations adapted primarily from [PyGNOME](https://github.com/NOAA-ORR-ERD/PyGnome). |
| **Search and Rescue** | Object drift with downwind and crosswind leeway, based on [OpenDrift's Leeway model and object catalog](https://github.com/OpenDrift/opendrift/blob/master/opendrift/models/OBJECTPROP.DAT). |

Users can configure multiple releases, select environmental forcing, adjust integration and diffusion parameters, and visualize simulations as particles, heatmaps, or trajectories.

Scenarios can be exported and reopened for playback. Forward simulations project drift from a release, while backward simulations trace particles back from an observation. Oil weathering is disabled during backward integration.

## Environmental forcing

| Model | Spatial resolution | Coverage |
| --- | --- | --- |
| CMEMS Surface Merged Ocean Currents | 1/12° | Global |
| ECMWF IFS winds and sea-surface temperature | 1/10° | Global |
| NorKyst | 800 m | Regional Norwegian waters |

The global current product includes tidal and Stokes drift. NorKyst provides higher-resolution regional ocean forcing.

- [CMEMS merged current product](https://data.marine.copernicus.eu/product/GLOBAL_ANALYSISFORECAST_PHY_001_024/download?dataset=cmems_mod_glo_phy_anfc_merged-uv_PT1H-i_202211)
- [ECMWF Open Data](https://www.ecmwf.int/en/forecasts/datasets/open-data)
- [NorKyst coverage and validation](validation/norkyst/README.md)

Environmental fields are processed into compressed spatial tiles and distributed through a CDN. The engine retrieves and preloads the tiles required by the simulation rather than downloading entire environmental datasets.

## Architecture

DriftMap2D separates environmental data retrieval, numerical integration, tracer physics, and visualization.

```mermaid
flowchart TD
    A[Environmental forecasts] --> B[Forcing processing]
    B --> C[Compressed tiles / CDN]
    C --> D[Asynchronous preloader]
    D --> E[Proteus - Rust engine]
    E --> F[Native CLI]
    E --> G[WebAssembly]
    G --> H[WebGL particle rendering]
    G --> I[Heatmaps and trajectories]
    G --> J[Scenario export and playback]
```

### Simulation engine

- Shared Rust implementation for native and browser execution.
- Euler, second-order Runge–Kutta, and fourth-order Runge–Kutta integration.
- Spatial and temporal interpolation of environmental fields.
- Constant and Smagorinsky diffusion.
- Raster and polygon coastline handling.
- Extensible tracer architecture for transport, oil weathering, and leeway physics.
- Configurable timesteps, with the final step shortened when necessary to reach the requested end time.

### Data streaming

- Spatially tiled and compressed environmental fields.
- Asynchronous, forcing-aware background preloading.
- Shared in-flight requests and reusable tile caches.
- Cross-tile interpolation and missing-data handling.
- Reuse of projected coordinates for regional forcing.

### Memory and visualization

- Structure-of-arrays particle storage and SIMD-enabled integration kernels.
- Reusable sampling, integration, diffusion, and weathering buffers.
- Instanced WebGL particle rendering with reusable buffers.
- Typed-array particle snapshots shared between rendering, statistics, and playback.
- Stitched marching-squares contours that eliminate redundant internal polygon boundaries.

## Performance

Performance optimizations are evaluated using reproducible native and browser benchmarks, alongside numerical regression tests.

### Selected benchmark results

| Workload | Before | After | Speedup |
| --- | ---: | ---: | ---: |
| Particle visualization update, 100,000 particles | 533.6 ms | 16.9 ms | 31.6× |
| Dense heatmap contour generation and serialization | 85.5 ms | 0.8 ms | 106.9× |
| Native Generic Drift Euler update, 100,000 particles | 60.83 ms | 30.41 ms | 2.00× |
| Native Leeway Euler update, 100,000 particles | 55.58 ms | 30.56 ms | 1.82× |
| WASM engine update with shared sampling | 121.1 ms | 81.1 ms | 1.49× |
| NorKyst browser Euler engine and preload work | 130.9 ms | 51.0 ms | 2.57× |
| NorKyst browser RK4 engine and preload work | 275.8 ms | 132.2 ms | 2.09× |

Shared field sampling and reusable buffers reduced allocation traffic during a warmed 100,000-particle Euler physics update from 32,171,664 bytes to 24 bytes.

In a synthetic filled 100 × 100 heatmap grid with four contour levels, contour stitching reduced the number of polygon rings from 39,204 to 4 and serialized geometry from approximately 7.15 MB to 773 bytes.

These results describe separate, workload-specific benchmarks, not cumulative application speedups. Allocation traffic is distinct from peak or retained memory, and engine timings exclude visualization and network downloads unless otherwise specified.

Deterministic regression tests verify that performance optimizations preserve particle trajectories and tracer diagnostics across forcing models, integration schemes, and native and browser implementations.

See the [performance report](validation/performance/README.md) for benchmark methodology, hardware specifications, numerical comparisons, and limitations.

## Numerical validation

DriftMap2D is evaluated through model-to-model comparisons against [OpenDrift](https://github.com/OpenDrift/opendrift), synthetic forcing experiments, and deterministic regression tests.

### Generic Drift

Mean centroid separation from OpenDrift at the final 48-hour sample: **39 m** across 64 runs.

![Generic Drift validation](validation/generic/error_vs_step.png)

[Validation methodology and results](validation/generic)

### Oil Weathering

Mean absolute errors against OpenOil, averaged over the 49 plotted hourly samples (hours 0-48) across 64 runs:

- Evaporation: **0.00981 percentage points**
- Emulsification: **0.00227 percentage points**

![Oil Weathering validation](validation/oil/error_vs_step.png)

[Validation methodology and results](validation/oil)

### Search and Rescue

Mean centroid separation from OpenDrift's Leeway model at the final 48-hour sample: **61 m** across 64 runs.

![Search and Rescue validation](validation/leeway/error_vs_step.png)

[Validation methodology and results](validation/leeway)

### Additional validation

- [NorKyst Generic Drift](validation/norkyst_generic/README.md)
- [NorKyst Leeway](validation/norkyst_leeway/README.md)
- [Backward integration](validation/shared/backward_validation.md)

These comparisons evaluate numerical and implementation consistency between models. They do not establish predictive accuracy against observed ocean trajectories.

## Experimental research

Development of DriftMap2D has also involved investigations into alternative computational and data storage architectures.

### Spatiotemporal chunking

Experiments with x3d/Zarr storage layouts investigated the effects of spatial and temporal chunk dimensions, HTTP request overhead, byte-range coalescing, and environmental data overfetch.

For an aligned 60 × 60 spatial selection containing 24 hourly samples from a 169-sample forecast, a proposed 64 × 64 × 24 chunk layout achieved:

| Metric | Legacy x3d | Proposed layout |
| --- | ---: | ---: |
| Retrieval latency | 174.8 ms | 70.4 ms |
| Downloaded data | 3.372 MB | 0.481 MB |

This represents a 2.48× retrieval speedup and an 85.7% reduction in transferred data for this workload.

Additional experiments with 32 × 32 × 24 and 128 × 128 × 24 chunks explored the trade-off between request count and spatial overfetch. No single layout was optimal across all tested access patterns.

See the [169-hour x3d comparison](validation/x3d_access/FULL_HORIZON_REPORT.md) and the [32-cell follow-up](validation/x3d_access/CHUNK32_REPORT.md) for timings, request counts, and transfer sizes.

### WebGPU advection

Equivalent Rust/WASM and WebGPU advection kernels were compared on a synthetic resident velocity grid.

For 100,000 particles over 24 RK4 integration steps:

| Readback frequency | Rust/WASM | WebGPU |
| --- | ---: | ---: |
| Once per batch | 137.7 ms | 6.0 ms |
| Every four steps | 139.5 ms | 45.8 ms |
| Every step | 146.0 ms | 187.9 ms |

Although batched GPU integration demonstrated substantial potential, frequent synchronization and readback made WebGPU less suitable for the existing interactive simulation architecture.

The production engine therefore retains Rust/WASM integration. The experiment does not rule out future GPU-resident or batched simulation modes.

See the [WebGPU advection benchmark](validation/gpubench/README.md) for the full timings and methodology.

### SIMD and memory layout

Native LLVM IR and optimized WebAssembly were inspected to verify vectorized integration instructions. Component arrays yielded modest native performance improvements, while browser benchmarks did not establish a consistent throughput advantage.

Field sampling, coordinate transformations, and data movement remain more significant optimization targets than integration arithmetic alone.

## Run locally

### Prerequisites

- Node.js
- Rust
- wasm-pack

From the repository root:

```sh
rustup target add wasm32-unknown-unknown
wasm-pack build crates/proteus-wasm --target web --out-dir ../../web/src/pkg --release

cd web
npm ci
npm run dev
```

### Native command-line interface

Proteus can also run independently of the browser.

See the [Proteus CLI guide](crates/proteus-cli/README.md) for JSON configuration, forcing selection, and particle output.

### Forecast infrastructure

See the [forecast scheduler and Cloudflare Worker setup](workers/forecast-scheduler/README.md) for environmental data processing and automated forecast updates.

## Project background

DriftMap2D began as an independent investigation into ocean transport modelling, motivated by simulations of radionuclide dispersion following the Fukushima nuclear accident.

The project subsequently expanded into a general-purpose ocean drift simulator, with an emphasis on computational efficiency and accessibility.

In November 2026, DriftMap2D was presented to researchers at the Norwegian Meteorological Institute (MET Norway). It was subsequently demonstrated at a workshop in Tanzania.

The project continues to explore ways of making scientific modelling accessible in environments with limited computational resources, network connectivity, or specialized technical infrastructure.

## Acknowledgments

DriftMap2D builds upon scientific research, open environmental datasets, and existing ocean drift modelling software.

- [OpenDrift](https://github.com/OpenDrift/opendrift) — drift modelling, leeway parameterizations, object catalog, and numerical comparisons.
- [NOAA PyGNOME](https://github.com/NOAA-ORR-ERD/PyGnome) and ADIOS — oil weathering parameterizations and oil properties.
- The Smagorinsky diffusion implementation is based on a code snippet from [OceanParcels' diffusion tutorial](https://docs.parcels-code.org/en/latest/user_guide/example_diffusion.html).
- [Roaring Landmask](https://github.com/gauteh/roaring-landmask) — coastline handling.
- Copernicus Marine Service, ECMWF, and MET Norway — environmental forcing data.

Special thanks to researchers at MET Norway for technical discussions, feedback, and insights into practical applications of ocean drift modelling.

## Development and AI assistance

DriftMap2D is an independently directed project developed using both manual programming and AI-assisted implementation.

From the project's inception through approximately October 21, 2026, most implementation was written manually, with occasional guidance and code snippets from conversational AI tools. Since then, development has primarily used OpenAI Codex to generate and modify code under my direction, with my review and manual adjustments where necessary.

The project's scientific objectives, architectural decisions, optimization strategies, and experimental questions are my own. I use AI as an implementation tool to translate these ideas into code, investigate technical problems, and accelerate development and testing.