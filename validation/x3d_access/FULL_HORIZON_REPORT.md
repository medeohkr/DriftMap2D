# Full 169-hour stores: live R2 comparison

Measured 2026-11-29 on `x3dBench`.

Published root: https://tiles.driftmap2d.com/experiments/x3d-bench/20261129-full169-v1

All layouts retain **all 169 hourly samples**, from 2026-11-27 00:00 UTC through 2026-12-04 00:00 UTC, over the same 384 × 256 regional grid and five fields as the previous experiment. Combined published data: 214.58 MB.

Legacy x3d uses inner chunks `(169,16,16)` and shards `(169,128,128)`. Custom inner chunks are `(24,64,64)` and `(24,128,128)`, with shards `(192,128,128)`. Dimensions here are `(time,y,x)`. The custom shards round the time extent to a multiple of 24; the logical array still has exactly 169 samples. **All three readers use adjacent-range coalescing**, with an 8 MiB merged-range cap.

## Main finding

For an aligned 60 × 60 × 24 read, 64 × 64 × 24 chunks took 70.4 ms versus legacy's 174.8 ms (2.48× faster), transferring 0.481 MB versus 3.372 MB. For the wider trajectory corridor's aligned 24-sample read, the fastest custom layout was 24x128x128, at 569.5 ms versus legacy's 1685.0 ms.

These results test temporal overfetch directly: legacy chunks fetch all 169 samples even when only 24 are requested. Custom chunks can avoid most of those unused hours. That benefit must still be weighed against spatial overfetch and request count, especially for longer temporal selections. A win over legacy x3d does not automatically mean a win over the existing NKT1 tiles; both comparisons are shown below.

## Timings

Median of five randomized trials per selection/backend, actual HTTPS to the same R2/CDN host through a shared four-session counting proxy. No artificial latency. Metadata is fetched before timing. Every trial creates fresh arrays and shard-index caches; CDN caches are observed, not controlled. The aligned temporal window begins at sample 48; the offset window at sample 61. The 73-sample window begins at sample 48, matching the prior three-day comparison.

### aligned

Global grid rectangle `(x,y,width,height)`: `[512, 640, 60, 60]`.

| Samples read | NKT1 ms | Legacy x3d ms | 64×64×24 ms | 128×128×24 ms |
|---|---:|---:|---:|---:|
| 24h_aligned | 157.3 | 174.8 | 70.4 | 122.0 |
| 24h_offset | 220.4 | 170.0 | 83.8 | 239.3 |
| 73h | 275.1 | 185.6 | 121.6 | 303.6 |
| 169h | — | 179.3 | 177.4 | 491.9 |

Downloaded response bodies in decimal MB:

| Samples read | NKT1 MB | Legacy x3d MB | 64×64×24 MB | 128×128×24 MB |
|---|---:|---:|---:|---:|
| 24h_aligned | 1.650 | 3.372 | 0.481 | 1.828 |
| 24h_offset | 3.206 | 3.372 | 0.908 | 3.467 |
| 73h | 4.911 | 3.372 | 1.710 | 6.654 |
| 169h | — | 3.372 | 3.000 | 11.728 |

### cross_boundaries

Global grid rectangle `(x,y,width,height)`: `[565, 693, 60, 60]`.

| Samples read | NKT1 ms | Legacy x3d ms | 64×64×24 ms | 128×128×24 ms |
|---|---:|---:|---:|---:|
| 24h_aligned | 237.5 | 329.0 | 145.6 | 147.5 |
| 24h_offset | 677.7 | 344.3 | 209.7 | 202.6 |
| 73h | 727.9 | 396.7 | 421.9 | 421.4 |
| 169h | — | 364.7 | 716.4 | 646.3 |

Downloaded response bodies in decimal MB:

| Samples read | NKT1 MB | Legacy x3d MB | 64×64×24 MB | 128×128×24 MB |
|---|---:|---:|---:|---:|
| 24h_aligned | 6.217 | 5.250 | 1.951 | 1.828 |
| 24h_offset | 12.003 | 5.250 | 3.694 | 3.467 |
| 73h | 18.153 | 5.250 | 7.028 | 6.654 |
| 169h | — | 5.250 | 12.337 | 11.728 |

### trajectory_corridor

Global grid rectangle `(x,y,width,height)`: `[562, 690, 274, 107]`.

| Samples read | NKT1 ms | Legacy x3d ms | 64×64×24 ms | 128×128×24 ms |
|---|---:|---:|---:|---:|
| 24h_aligned | 415.1 | 1685.0 | 689.5 | 569.5 |
| 24h_offset | 700.6 | 1560.8 | 843.2 | 892.2 |
| 73h | 1181.9 | 1648.4 | 1486.1 | 1882.0 |
| 169h | — | 1750.1 | 2629.2 | 2772.8 |

Downloaded response bodies in decimal MB:

| Samples read | NKT1 MB | Legacy x3d MB | 64×64×24 MB | 128×128×24 MB |
|---|---:|---:|---:|---:|
| 24h_aligned | 8.792 | 27.783 | 8.077 | 10.383 |
| 24h_offset | 17.009 | 27.783 | 15.523 | 19.957 |
| 73h | 25.605 | 27.783 | 29.672 | 38.554 |
| 169h | — | 27.783 | 52.055 | 67.840 |

## Custom versus legacy x3d

Ratios below are legacy median time divided by the custom median time. Values above 1 favor custom chunks.

| Spatial selection | Temporal selection | 64×64×24 speed ratio | 128×128×24 speed ratio |
|---|---|---:|---:|
| aligned | 24h_aligned | 2.48 | 1.43 |
| aligned | 24h_offset | 2.03 | 0.71 |
| aligned | 73h | 1.53 | 0.61 |
| aligned | 169h | 1.01 | 0.36 |
| cross_boundaries | 24h_aligned | 2.26 | 2.23 |
| cross_boundaries | 24h_offset | 1.64 | 1.70 |
| cross_boundaries | 73h | 0.94 | 0.94 |
| cross_boundaries | 169h | 0.51 | 0.56 |
| trajectory_corridor | 24h_aligned | 2.44 | 2.96 |
| trajectory_corridor | 24h_offset | 1.85 | 1.75 |
| trajectory_corridor | 73h | 1.11 | 0.88 |
| trajectory_corridor | 169h | 0.67 | 0.63 |

## Validation and limits

All decoded x3d selections must equal the matching source values exactly, including missing-data masks. NKT1 selections must match masks and the combined float16/scaled-int16 packing-error bound. Before uploading, all 180 field selections also passed a local HTTP round-trip check, including the final partial temporal chunk at sample 168. The live tile manifest is checked before and after measurement.

NKT1 is compared only for the 24- and 73-sample windows in the matching current forecast cycle. Its older daily tiles may have a different cycle, so no NKT1 timing or accuracy comparison is claimed for the full 169-sample hindcast-plus-forecast window. The 169-sample comparison is an x3d-only control.

The trajectory corridor uses the same bounding box derived from the previous native 72-hour run. This is a forcing-window predownload benchmark, not an online trajectory fetch trace or an end-to-end x3d-backed simulation. All layouts use the same packed values and forecast; production data and bucket settings are unchanged.

The previous three-day stores contained only 73 samples; these contain 169. The custom shard time extent is consequently 192 rather than 96. Within this experiment all custom stores share that extent. Results should be interpreted alongside request counts, bytes and CDN cache states in the JSON, not as controlled cold-cache performance or statistically established differences.

Reading 73 samples includes the final simulation endpoint. In the full store that endpoint falls in another 24-sample chunk containing later forecast data, so custom layouts can fetch 96 samples to return 73. In the cropped 73-sample experiment, the remainder of that final chunk was fill. Consequently the earlier cropping also reduced custom-layout payloads, not just legacy payloads.

## Reproduce

Use the pinned experimental reader/publisher revisions in FORKS.md.

```powershell
python validation/x3d_access/full_horizon.py prepare
# The isolated publication workflow uploads using existing R2 secrets.
python validation/x3d_access/full_horizon.py bench --repeats 5
python validation/x3d_access/summarize_full_horizon.py
```

The prepare/benchmark commands refuse a different live tile forecast cycle. A later forecast needs a matching source run and a new immutable experiment prefix. Full per-request measurements and arrays remain under ignored runs/full169; compact results are archived under results/.
