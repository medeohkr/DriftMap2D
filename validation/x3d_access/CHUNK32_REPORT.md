# 32 × 32 × 24 chunks: full-horizon live R2 comparison

Measured 2026-11-29 on `x3dBench`. All layouts retain the same 169 hourly samples over the same 384 × 256 regional grid and five fields.

New layout root: https://tiles.driftmap2d.com/experiments/x3d-bench/20261129-full169-32-v1

Only the new 32-cell layout was uploaded (73.77 MB). Existing layouts remain at their prior immutable prefix. Source metadata and decoded values are checked across the two prefixes.

**This is a fresh comparison:** all backends were measured again in randomized order, five trials per selection. Use the contemporary controls below rather than comparing absolute times against an earlier run. All x3d layouts use adjacent-range coalescing with an 8 MiB cap, four shared upstream HTTP sessions, and fresh client arrays/index caches. Metadata is excluded from timing. CDN cache state is recorded but uncontrolled.

## Main finding

32-cell chunks had a lower measured median than 64-cell chunks in 6 of 12 selections, so this test does not identify a consistent speed winner. They save bytes on wider spatial selections, but can substantially increase request count under adjacent-only coalescing.

For the 73-sample corridor read, 32-cell chunks transferred 18.86 MB versus 29.67 MB, yet took 3405.3 ms versus 2286.3 ms, with 290 versus 105 requests. Bandwidth savings therefore should not be interpreted as automatic latency savings. Timings varied noticeably; small differences between medians are not established performance advantages.

## Timing and transfer size

### aligned

Global grid rectangle `(x,y,width,height)`: `[512, 640, 60, 60]`.

| Samples read | NKT1 ms | Legacy ms | 32×32×24 ms | 64×64×24 ms | 128×128×24 ms |
|---|---:|---:|---:|---:|---:|
| 24h_aligned | 157.5 | 233.6 | 108.0 | 88.6 | 156.6 |
| 24h_offset | 351.5 | 283.8 | 97.9 | 88.3 | 226.7 |
| 73h | 399.6 | 285.1 | 148.0 | 138.3 | 471.1 |
| 169h | — | 217.0 | 228.3 | 258.6 | 894.1 |

Response body sizes (decimal MB):

| Samples read | NKT1 MB | Legacy MB | 32×32×24 MB | 64×64×24 MB | 128×128×24 MB |
|---|---:|---:|---:|---:|---:|
| 24h_aligned | 1.650 | 3.372 | 0.521 | 0.481 | 1.828 |
| 24h_offset | 3.206 | 3.372 | 0.982 | 0.908 | 3.467 |
| 73h | 4.911 | 3.372 | 1.839 | 1.710 | 6.654 |
| 169h | — | 3.372 | 3.218 | 3.000 | 11.728 |

### cross_boundaries

Global grid rectangle `(x,y,width,height)`: `[565, 693, 60, 60]`.

| Samples read | NKT1 ms | Legacy ms | 32×32×24 ms | 64×64×24 ms | 128×128×24 ms |
|---|---:|---:|---:|---:|---:|
| 24h_aligned | 368.9 | 494.9 | 231.4 | 193.6 | 172.9 |
| 24h_offset | 736.5 | 491.6 | 212.5 | 230.6 | 269.9 |
| 73h | 1127.8 | 451.0 | 451.8 | 534.7 | 457.0 |
| 169h | — | 543.0 | 759.3 | 854.1 | 861.1 |

Response body sizes (decimal MB):

| Samples read | NKT1 MB | Legacy MB | 32×32×24 MB | 64×64×24 MB | 128×128×24 MB |
|---|---:|---:|---:|---:|---:|
| 24h_aligned | 6.217 | 5.250 | 1.188 | 1.951 | 1.828 |
| 24h_offset | 12.003 | 5.250 | 2.218 | 3.694 | 3.467 |
| 73h | 18.153 | 5.250 | 4.199 | 7.028 | 6.654 |
| 169h | — | 5.250 | 7.330 | 12.337 | 11.728 |

### trajectory_corridor

Global grid rectangle `(x,y,width,height)`: `[562, 690, 274, 107]`.

| Samples read | NKT1 ms | Legacy ms | 32×32×24 ms | 64×64×24 ms | 128×128×24 ms |
|---|---:|---:|---:|---:|---:|
| 24h_aligned | 497.3 | 2033.4 | 868.4 | 850.4 | 1050.1 |
| 24h_offset | 1244.8 | 2104.8 | 1005.8 | 1146.1 | 1376.4 |
| 73h | 1520.8 | 2471.1 | 3405.3 | 2286.3 | 2122.9 |
| 169h | — | 2476.7 | 3667.3 | 4402.2 | 4282.6 |

Response body sizes (decimal MB):

| Samples read | NKT1 MB | Legacy MB | 32×32×24 MB | 64×64×24 MB | 128×128×24 MB |
|---|---:|---:|---:|---:|---:|
| 24h_aligned | 8.792 | 27.783 | 5.164 | 8.077 | 10.383 |
| 24h_offset | 17.009 | 27.783 | 9.888 | 15.523 | 19.957 |
| 73h | 25.605 | 27.783 | 18.858 | 29.672 | 38.554 |
| 169h | — | 27.783 | 32.907 | 52.055 | 67.840 |

## 32-cell versus 64-cell chunks

Ratios are the 64-cell median time divided by the 32-cell median time; values above 1 favor 32-cell chunks.

| Spatial selection | Temporal selection | Speed ratio | 32-cell requests | 64-cell requests |
|---|---|---:|---:|---:|
| aligned | 24h_aligned | 0.82 | 25 | 10 |
| aligned | 24h_offset | 0.90 | 10 | 10 |
| aligned | 73h | 0.93 | 15 | 15 |
| aligned | 169h | 1.13 | 15 | 25 |
| cross_boundaries | 24h_aligned | 0.84 | 50 | 25 |
| cross_boundaries | 24h_offset | 1.08 | 30 | 10 |
| cross_boundaries | 73h | 1.18 | 55 | 10 |
| cross_boundaries | 169h | 1.12 | 85 | 10 |
| trajectory_corridor | 24h_aligned | 0.98 | 230 | 120 |
| trajectory_corridor | 24h_offset | 1.14 | 160 | 75 |
| trajectory_corridor | 73h | 0.67 | 290 | 105 |
| trajectory_corridor | 169h | 1.20 | 470 | 165 |

## Validation and scope

All 285 live selections passed numerical checks: exact equality to source values for x3d, matching missing-data masks and a combined packing-error bound for NKT1. All 60 new-layout field selections also passed local HTTP round trips before upload. The live tile manifest is checked before and after measurement.

CDN data-response cache counts: `{"HIT": 16675, "MISS": 30}`. These are predominantly warm-cache measurements, not controlled cold-cache tests. Five-trial medians do not establish statistical significance.

Inner chunk dimensions in metadata are `(time,y,x)`: `(24,32,32)`, `(24,64,64)`, and `(24,128,128)`. All custom layouts use outer shards `(192,128,128)` and logical time extent 169. Legacy uses inner `(169,16,16)` and outer `(169,128,128)`. Thus the custom spatial chunk size is the only storage setting changed for the new candidate.

Temporal windows read samples 48–71 (24 aligned), 61–84 (24 offset), 48–120 (73), or 0–168 (169). A 73-sample window includes the 72-hour endpoint and can require four 24-sample chunks. The full 169-sample NKT1 comparison is omitted because historical daily tiles may have different source cycles.

The trajectory corridor is the same bounding box derived from the prior native three-day run. This measures forcing-data predownload, not an end-to-end x3d simulation or an adaptive online fetch trace.

## Reproduce

```powershell
python validation/x3d_access/full_horizon.py prepare --add32
# The isolated publication workflow uploads only the new layout.
python validation/x3d_access/full_horizon.py bench --add32 --repeats 5
python validation/x3d_access/summarize_chunk32.py
```

Use the pinned fork revisions in FORKS.md. A later forecast needs a new matching source run and immutable prefix. Full traces/arrays remain under ignored runs/full169_32.
