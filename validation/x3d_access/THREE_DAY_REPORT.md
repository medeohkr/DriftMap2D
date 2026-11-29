# Three-day real-R2 data-access comparison

Measured 2026-11-29 on `x3dBench`.

Published root: https://tiles.driftmap2d.com/experiments/x3d-bench/20261129-three-day-v2

Regional NorKyst forcing, 2026-11-29 00:00 UTC through 2026-12-02 00:00 UTC: 73 hourly samples, 384 × 256 cells (307.2 × 204.8 km), five fields. Current and wind components are east/north m/s; temperature is Celsius in x3d and Kelvin in NKT1.

All three layouts contain the same decoded source samples. Each live read is checked against that source: exact equality for x3d, matching missing-data masks and a packing-error bound for NKT1.

The published layouts total 95.59 MB. Objects use an isolated immutable experiment prefix; no production manifest, bucket settings or data were changed.

## Live HTTP results

Median of five randomly ordered trials per case/mode; four shared upstream HTTP sessions. Fresh x3d arrays/shard-index caches on every trial. Metadata is fetched before timing. Times include real CDN/R2 requests, response bodies, decompression and assembling the selected fields. There is no injected latency. `coalesced` merges adjacent byte ranges with an 8 MiB cap.

### interior

Global grid rectangle (x, y, width, height): `[520, 650, 60, 60]`; all 73 timestamps.

| Backend | Median ms | Requests | Download MB |
|---|---:|---:|---:|
| legacy coalesced | 218.5 | 40 | 2.378 |
| 24x128x128 coalesced | 280.0 | 10 | 5.175 |
| 24x128x128 unmerged | 338.7 | 25 | 5.175 |
| tiles | 357.4 | 3 | 4.911 |
| 24x64x64 coalesced | 370.9 | 10 | 5.488 |
| legacy unmerged | 469.1 | 130 | 2.378 |
| 24x64x64 unmerged | 519.0 | 85 | 5.488 |

### cross_boundaries

Global grid rectangle (x, y, width, height): `[565, 693, 60, 60]`; all 73 timestamps.

| Backend | Median ms | Requests | Download MB |
|---|---:|---:|---:|
| legacy coalesced | 269.3 | 40 | 2.387 |
| 24x128x128 unmerged | 271.5 | 25 | 5.175 |
| 24x64x64 coalesced | 290.2 | 10 | 5.488 |
| 24x128x128 coalesced | 303.3 | 10 | 5.175 |
| 24x64x64 unmerged | 472.8 | 85 | 5.488 |
| legacy unmerged | 473.1 | 130 | 2.387 |
| tiles | 893.2 | 12 | 18.153 |

### trajectory_corridor

Global grid rectangle (x, y, width, height): `[562, 690, 274, 107]`; all 73 timestamps.

| Backend | Median ms | Requests | Download MB |
|---|---:|---:|---:|
| legacy coalesced | 1115.3 | 185 | 12.530 |
| tiles | 1151.5 | 18 | 25.605 |
| 24x64x64 coalesced | 1296.9 | 105 | 23.142 |
| 24x128x128 coalesced | 1525.7 | 60 | 29.984 |
| 24x128x128 unmerged | 1634.3 | 150 | 29.984 |
| 24x64x64 unmerged | 2196.8 | 390 | 23.142 |
| legacy unmerged | 2406.5 | 655 | 12.530 |

### chunk_aligned

Global grid rectangle (x, y, width, height): `[512, 640, 60, 60]`; all 73 timestamps.

| Backend | Median ms | Requests | Download MB |
|---|---:|---:|---:|
| 24x64x64 coalesced | 111.1 | 15 | 1.338 |
| legacy coalesced | 111.4 | 10 | 1.531 |
| 24x64x64 unmerged | 137.6 | 25 | 1.338 |
| 24x128x128 coalesced | 250.6 | 10 | 5.175 |
| tiles | 257.7 | 3 | 4.911 |
| 24x128x128 unmerged | 311.2 | 25 | 5.175 |
| legacy unmerged | 337.9 | 85 | 1.531 |

## Measured outcome

The coalesced 64 × 64 × 24 layout was 2.32× faster than tiles for the chunk-aligned window and 3.08× faster for the window crossing native tile boundaries. For the entire trajectory corridor it took 1.13× the tile download time, with slightly fewer transferred bytes. The all-time legacy layout with coalescing was approximately level with tiles for that corridor while transferring about half as much data. These five-trial medians do not establish statistical significance.

The larger 128 × 128 × 24 chunks did not give a consistent advantage: spatial overfetch can outweigh their lower request count. Alignment changes the 64 × 64 layout's transfer size substantially. The results support continuing the experiment, but do not support claiming one layout wins every workload.

## Native trajectory validation

Native Proteus completed 288 steps at 15 minutes, 1,000 generic particles, Euler advection, 2% windage, 50 m²/s constant diffusion and a 500 m Gaussian release spread. All 289 snapshots fit inside the published region with an interpolation margin; 0 particles were stranded at the end.

The single native run took 1.795 s, including downloads, landmask and JSON output. This is a coverage check and baseline observation, not a repeatable engine performance estimate. Release/diffusion are stochastic, and the CLI does not expose a seed.

## Interpretation and limits

These are data-access comparisons. There is no x3d-backed Proteus adapter here, so the measurements do not establish an end-to-end simulation speedup. The trajectory corridor is an offline predownload bounding box derived from the completed run; an operational downloader would need a safety envelope before the trajectory is known. The smaller fixed windows cannot contain this entire trajectory.

CDN cache state is observed, not controlled. The first access to new experiment objects may be a MISS, while production tiles may already be cached. Subsequent trials reuse CDN caches but no client data cache. Cache-status counts are retained per trial in the archived JSON. Do not label these controlled cold-cache results.

Daily NKT1 objects contain 25 hourly samples. The final midnight sample is read from the preceding day's tile, avoiding an unnecessary fourth daily object. NKT1 downloads/decompresses all five bundled fields. The x3d legacy comparison uses this same 73-sample regional subset, not upstream's longer 169-hour forecast.

Only the time-series layout is published, with consolidated Zarr metadata. This is directly readable through x3d's core Array/Store API, not a complete viewer-ready model containing map/overview layouts and dataset/grid metadata. Coastline data still comes from the existing landmask service.

An initial smaller v1 experiment was also published and retained; v2 is the region validated against the completed trajectory. Use the v2 root above for this comparison.

## Reproduce

Use the fork revisions in FORKS.md and install pyproj for the native coverage check.

```powershell
python validation/x3d_access/three_day.py prepare
# Upload runs in .github/workflows/x3d_benchmark_publish.yml using existing R2 secrets.
cargo build --profile cli -p proteus-cli
python validation/x3d_access/three_day_simulation.py
python validation/x3d_access/three_day.py bench --repeats 5
python validation/x3d_access/summarize_three_day.py
```

Preparation deliberately refuses a different live tile forecast cycle; choose a matching source run and new experiment prefix for a later forecast. Full responses, snapshots and source arrays are retained under the ignored runs/three_day_v2 directory. Compact results are archived in results/.
