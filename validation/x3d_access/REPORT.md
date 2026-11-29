# NorKyst 60 x 60 x 24 data-access results

Measured 2026-11-29T21:12:10.310782+00:00; **5 interleaved repetitions** per configuration, 4 workers.

Forecast reference: `2026-11-29T00:00:00+00:00`. Pinned x3d run: `20261129T063634Z`.
Output: 24 hourly samples on 2026-11-29, 00:00 through 23:00 UTC, at identical native grid indices.

## Live services

Median elapsed data-read time. MB means decimal megabytes of compressed HTTP response bodies; metadata opening is separate.

### interior

| Fields | Backend | Median ms | Min-max ms | MB/read | Requests/read |
| --- | --- | ---: | ---: | ---: | ---: |
| current_u | tiles | 149.6 | 111.1-171.0 | 1.650 | 1 |
| current_u | x3d-auto | 1378.3 | 1359.7-1407.8 | 1.066 | 26 |
| current_u | x3d-ts | 1385.1 | 1350.3-1429.9 | 1.066 | 26 |
| current_u | x3d-map | 2081.9 | 2068.7-2192.5 | 1.198 | 48 |
| all_five | tiles | 114.5 | 92.8-177.3 | 1.650 | 1 |
| all_five | x3d-auto | 5851.4 | 5768.1-5978.1 | 5.227 | 130 |
| all_five | x3d-ts | 5852.2 | 5787.7-5893.9 | 5.227 | 130 |
| all_five | x3d-map | 10856.4 | 10205.7-11148.9 | 6.312 | 240 |

### cross_boundaries

| Fields | Backend | Median ms | Min-max ms | MB/read | Requests/read |
| --- | --- | ---: | ---: | ---: | ---: |
| current_u | tiles | 147.8 | 136.3-234.7 | 3.579 | 4 |
| current_u | x3d-auto | 854.4 | 846.7-884.8 | 0.583 | 18 |
| current_u | x3d-ts | 856.5 | 849.9-863.8 | 0.583 | 18 |
| current_u | x3d-map | 2063.8 | 2026.6-2702.7 | 0.807 | 48 |
| all_five | tiles | 205.2 | 139.0-496.9 | 3.579 | 4 |
| all_five | x3d-auto | 4025.3 | 3928.3-4111.2 | 3.012 | 90 |
| all_five | x3d-ts | 4053.4 | 3946.7-4271.0 | 3.012 | 90 |
| all_five | x3d-map | 10478.8 | 10274.4-10863.6 | 4.627 | 240 |

## Same compressed responses, replayed locally

No upstream traffic and no decoded-value cache. These times include local HTTP, request scheduling, decoding, conversion and subsetting.

| Case | Fields | Tiles ms | x3d auto ms | x3d ts ms | x3d map ms |
| --- | --- | ---: | ---: | ---: | ---: |
| interior | current_u | 13.4 | 5.4 | 5.5 | 6.8 |
| interior | all_five | 13.9 | 20.1 | 21.2 | 30.1 |
| cross_boundaries | current_u | 22.0 | 3.6 | 3.6 | 7.1 |
| cross_boundaries | all_five | 22.0 | 14.1 | 13.3 | 28.7 |

## Opening costs

Pinned-run opening was measured once per reader, so these are descriptive, not repeated medians.

| Backend | ms | Body bytes | Requests |
| --- | ---: | ---: | ---: |
| tiles | 84.6 | 9,103 | 1 |
| x3d-auto | 1575.6 | 56,746 | 3 |
| x3d-ts | 171.9 | 56,746 | 3 |
| x3d-map | 168.7 | 56,746 | 3 |

## Correctness

Validated 36 case/field/backend comparisons. All output arrays have shape `(24,60,60)` and dtype float32.
Missing-value masks agree. All x3d layouts return identical decoded values. Differences from NKT1 fit the combined float16/scaled-int16 rounding bound, including Celsius-to-Kelvin conversion.
Local compressed-response replay returned exactly the same decoded values as the network reads.

## Interpretation

For this workload and these live services, the current tiles return faster. x3d auto selected the time-series layout for every tested field. Its many range requests make the live result sensitive to RTT and service placement.

The time-series chunks span all 169 published timestamps, while the requested output contains 24. NKT1 tiles bundle all five fields for one UTC day. Consequently x3d saves bandwidth for a single current component, but is not consistently smaller when all five fields are requested.

With upstream latency removed, x3d auto is faster for single-field reads and the boundary-crossing all-field case; tiles are faster for the interior all-field case. This does not support a blanket claim that either format is intrinsically faster.

Before replacing production forcing I/O, a useful next experiment would host both formats behind the same CDN and investigate coalesced range requests and time chunks closer to the requested window. The existing comparison is not an end-to-end browser or Rust-engine speed benchmark.

## Scope and limitations

- Live services have different hosting/network paths; remote caches were not controlled.
- Times exclude metadata opening; pinned-run opening is reported separately.
- Local replay includes loopback HTTP and allocation; it is not pure decode time.
- NKT1 uses Python native zstandard/NumPy decoding, not the production Rust ruzstd decoder.
- HTTP cache-status headers were not captured case-insensitively in this initial run; their absence does not imply a cache miss.

See [README.md](README.md) for methodology, selections and reproduction commands, and [results/2026-11-29.json](results/2026-11-29.json) for compact machine-readable results.
