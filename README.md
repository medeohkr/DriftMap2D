# DriftMap2D

DriftMap2D is a browser-based Lagrangian particle tracking model for ocean drift, oil spills, and search and rescue. Its Rust engine, Proteus, runs in the browser through WebAssembly and is also available as a native command-line tool.

[Open DriftMap2D](https://driftmap2d.com)

![DriftMap2D simulation playback](driftAnimation.gif)

## What you can model

| Module | What it simulates |
| --- | --- |
| **Generic Drift** | Particle transport driven by surface currents and configurable windage, similar to OpenDrift's OceanDrift module. |
| **Oil Weathering** | Oil transport with evaporation and emulsification. It uses ADIOS oil records and parameterizations adapted primarily from [PyGNOME](https://github.com/NOAA-ORR-ERD/PyGnome). |
| **Search and Rescue** | Object drift with downwind and crosswind leeway based on [OpenDrift's Leeway model and object catalog](https://github.com/OpenDrift/opendrift/blob/master/opendrift/models/OBJECTPROP.DAT). |

Set up one or more releases, choose the forcing model and time interval, then view the run as particles, a heatmap, or trajectories. Scenarios can be exported and reopened for playback. Forward runs project drift from a release, while backward runs trace particles back from an observation. Oil weathering is disabled during backward runs.

## Forcing data

- **Global** uses hourly CMEMS Surface Merged Ocean Currents at 1/12° and ECMWF IFS winds and sea-surface temperature at 1/10°. The merged current product includes tidal and Stokes drift. [CMEMS product](https://data.marine.copernicus.eu/product/GLOBAL_ANALYSISFORECAST_PHY_001_024/download?dataset=cmems_mod_glo_phy_anfc_merged-uv_PT1H-i_202211) · [ECMWF Open Data](https://www.ecmwf.int/en/forecasts/datasets/open-data)
- **NorKyst** provides regional forcing on an 800 m grid in Norwegian waters. [NorKyst coverage and validation](validation/norkyst/README.md)

DriftMap2D streams processed forcing tiles from a CDN as the browser needs them. Proteus interpolates the fields, integrates particle motion, and applies tracer physics. The engine uses the requested timestep in minutes and shortens the last step when needed to reach the exact end time.

## Run locally

From the repository root, with Node.js, Rust, and wasm-pack installed:

~~~sh
rustup target add wasm32-unknown-unknown
wasm-pack build crates/proteus-wasm --target web --out-dir ../../web/src/pkg --release
cd web
npm ci
npm run dev
~~~

For native runs, see the [Proteus CLI guide](crates/proteus-cli/README.md) for JSON configuration, forcing selection, and particle output.

## Validation

The repository contains comparisons against OpenDrift, with plots and data for [Generic Drift](validation/generic), [Oil Weathering](validation/oil), and [Search and Rescue](validation/leeway). Separate comparisons cover [NorKyst Generic Drift](validation/norkyst_generic/README.md), [NorKyst Leeway](validation/norkyst_leeway/README.md), and [backward integration](validation/shared/backward_validation.md).

For operational details, see the [forecast scheduler and Cloudflare Worker setup](workers/forecast-scheduler/README.md). Cached engine timing measurements are documented in the [performance benchmark](validation/performance/README.md).
