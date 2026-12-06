# OpenDrift backward reference suites

Three independent entry points share the runner and matched forcing generator:

- `validation/generic_backward/run.py`: OceanDrift versus Generic Drift.
- `validation/oil_backward/run.py`: OpenOil versus Oil, including frozen weathering.
- `validation/leeway_backward/run.py`: Leeway versus SAR with fixed object coefficients.

Run in an activated OpenDrift environment, or use `conda run -n opendrift`:

```powershell
cargo build --profile cli -p proteus-cli
conda run -n opendrift --no-capture-output python validation/generic_backward/run.py --skip-build
conda run -n opendrift --no-capture-output python validation/oil_backward/run.py --skip-build
conda run -n opendrift --no-capture-output python validation/leeway_backward/run.py --skip-build
```

OpenDrift, numpy, xarray, netCDF4 and matplotlib must be installed. OpenOil also
needs its NOAA oil dependencies (as in the existing forward oil suite). Oil
properties come from the same installed OpenDrift oil object used for the
reference, without a catalog download or local catalog prerequisite.

The default experiment integrates from **2027-01-01 00:00 UTC back to 2026-12-30
00:00 UTC**, with positive 15-minute CLI steps and negative OpenDrift time steps.
Three offshore points are compared. Generic and Oil exercise Euler, midpoint RK2
and RK4. OpenDrift Leeway applies Euler transport, so SAR comparison is Euler only.
Surface wind is nonzero; currents vary in both space and chronological time.

The runner generates a local CF NetCDF, matching daily PRT3 tiles, and an all-water
raster/polygon landmask inside each suite's ignored `runs/forcing/`. Both readers
use identical float16-quantized source fields. No live data, remote landmask,
GRIB conversion, or network requests are required. These are controlled transport
and backward-clock comparisons, not coastal-stranding or forecast-skill tests.
Small position differences are expected because the models use different position
updates and RK evaluation conventions.

Each comparison requires every decreasing timestamp, all initial/final states,
stable native particle IDs, finite positions and active status. Comparison is
**per particle**, so the two SAR orientations cannot hide errors through centroid
cancellation. Default failure limits are 10 m maximum position separation and
0.1% of cumulative reference path length. Neither incomplete nor failed runs count
as successful comparisons. A failing comparison makes the runner exit nonzero.

`--limit 1` selects the first point; `--scheme euler` selects one integrator;
`--hours 24` selects a shorter interval. `--runs-dir` keeps another experiment
separate. `--dry-run` writes native configs without importing OpenDrift or building
forcing. Its oil/SAR selectors are placeholders for inspecting configs; executed
runs resolve reference properties from OpenDrift. `--max-error-m` and
`--max-relative-error` explicitly override the acceptance thresholds.

Outputs include `config.json`, OpenDrift NetCDF, native JSONL particle snapshots,
centroids, native logs, metadata with OpenDrift version/settings and source SHA-256,
per-step error JSON/CSV, metrics, and a suite summary. Analyze after running:

```powershell
conda run -n opendrift python validation/generic_backward/analyze.py
conda run -n opendrift python validation/oil_backward/analyze.py
conda run -n opendrift python validation/leeway_backward/analyze.py
```

Each analysis creates `runs/error_vs_lookback.png` and reports the maximum error
over successful comparisons from the current summary. Old unselected cases are
excluded. Test missing-output and time-order rejection with:

```powershell
conda run -n opendrift python -m unittest discover -s validation/shared -p test_backward_validation.py
```
