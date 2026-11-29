# R2-endpoint latency-calibrated comparison

Measured 2026-11-29T21:52:29.666617+00:00. Endpoint: `https://tiles.driftmap2d.com/norkyst`.

## Endpoint latency measurements

A persistent HTTP session performed two connection warmups per mode, followed by 20 full-tile GETs and 20 1 KiB range GETs. Requests rotated over the eight production tile objects required by the selections. Objects were not all prewarmed, so the full-GET sample includes natural cache misses.

Time to first byte (TTFB) includes request/service delay up to receipt of the first body byte. Whole-download time also includes payload transfer; it is reported separately and never used as the injected delay.

| Probe | Samples | Mean TTFB ms | Median TTFB ms | Mean whole-download ms | Cache states |
| --- | ---: | ---: | ---: | ---: | --- |
| Full production tiles | 20 | 90.75 | 17.06 | 145.68 | {'HIT': 14, 'MISS': 6} |
| 1 KiB range GET | 20 | 10.51 | 8.67 | 10.53 | {'HIT': 20} |

Cache-stratified full-GET means:

- HIT: 14 requests, mean TTFB 14.71 ms.
- MISS: 6 requests, mean TTFB 268.19 ms.

These are observations of the public Cloudflare/R2-backed endpoint from this machine. They are not isolated R2-origin latency or a universally applicable network RTT. The mixed-cache mean and warm-range mean represent different cache/access conditions.

## Actual live NKT1 data reads

Five repetitions of each 60x60x24 all-five-field read. Metadata loading is outside the timer; body download, float16 decoding and assembly are inside it.
These reads followed the latency probes, which warmed the selected objects. Recorded live response cache states: `{'HIT': 45}`.

| Selection | Requests | Download MB | Median ms | Min-max ms |
| --- | ---: | ---: | ---: | ---: |
| aligned | 1 | 1.650 | 120.9 | 92.1-174.7 |
| misaligned | 8 | 12.003 | 380.9 | 352.9-435.9 |

## Common-server comparison with measured delays

The local server sleeps for either the measured full-GET mean (90.75 ms) or measured small-range mean (10.51 ms) on every request, with at most four requests serviced concurrently. Both NKT1 and x3d receive the same delay within each cohort. Local zero-delay results are included as a control.

NKT1 objects are captured from the production endpoint, with complete daily tiles and halos. x3d objects are the repacked real source subset from the preceding layout experiment. Both forecast cycles match. Aligned requests use one daily NKT1 tile; misaligned requests cross four spatial tiles and two UTC dates, requiring eight NKT1 objects.

### aligned

| Backend (t,y,x) | Requests | MB | Zero delay ms | Full-GET mean delay ms | Range-GET mean delay ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| tiles | 1 | 1.650 | 15.4 | 107.2 | 26.3 |
| legacy/off | 85 | 3.372 | 35.4 | 2044.2 | 264.6 |
| legacy/adjacent | 10 | 3.372 | 15.7 | 383.5 | 58.2 |
| 24x64x64/off | 10 | 0.481 | 6.5 | 371.8 | 50.7 |
| 24x64x64/adjacent | 10 | 0.481 | 6.6 | 372.0 | 49.2 |
| 24x128x128/off | 10 | 1.828 | 10.9 | 376.3 | 53.9 |
| 24x128x128/adjacent | 10 | 1.828 | 10.8 | 376.5 | 53.2 |

### misaligned

| Backend (t,y,x) | Requests | MB | Zero delay ms | Full-GET mean delay ms | Range-GET mean delay ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| tiles | 8 | 12.003 | 67.4 | 248.2 | 85.9 |
| legacy/off | 130 | 5.250 | 52.6 | 3164.5 | 414.4 |
| legacy/adjacent | 40 | 5.250 | 28.9 | 1033.8 | 146.3 |
| 24x64x64/off | 45 | 3.694 | 22.1 | 1120.0 | 153.4 |
| 24x64x64/adjacent | 10 | 3.694 | 16.2 | 380.4 | 57.9 |
| 24x128x128/off | 15 | 3.467 | 15.8 | 472.9 | 68.9 |
| 24x128x128/adjacent | 10 | 3.467 | 15.7 | 381.9 | 58.5 |

## Interpretation and limits

The comparison accounts for NKT1's much smaller request count as well as its extra payload. A matching small x3d chunk is not automatically faster: five field objects plus separate shard indexes require ten cold requests even when the selection fits one chunk per field. Coalescing becomes important when several inner chunks are selected.
The two measured delays expose sensitivity to cache state rather than establishing one definitive internet speedup. The mixed full-GET mean is elevated by cache misses, while every small-range probe was a cache hit. A fresh set of many tiny cloud objects could have different cache behavior.
Injected delay does not reproduce link bandwidth, congestion, TLS setup or real cache misses. In particular, simulated x3d timings must not be compared directly with live tile timings as if both were measured on R2. Use the common-server table for controlled format comparisons and the live table for observed tile-service performance.
Every x3d output matched its source exactly. NKT1 masks matched and numerical differences remained within the combined float16/scaled-int16 packing bound, including Celsius-to-Kelvin conversion. No production data was uploaded or changed.
NKT1 decoding uses NumPy/native Zstandard rather than Proteus's Rust/ruzstd decoder. Readers start with cold decoded data and fresh x3d Array objects; metadata opening is excluded. MB means decimal response-body megabytes.

## Reproduce

Use the fork environment and source stores from [FORKS.md](FORKS.md), then run:

```powershell
python validation/x3d_access/r2_calibrated.py --probes 20 --repeats 5
python validation/x3d_access/summarize_r2.py validation/x3d_access/runs/r2_calibrated
```

Verbose request traces and captured payloads remain under ignored `runs/`. The archived [results JSON](results/r2-calibrated-2026-11-29.json) includes probe samples, cache states, calibrated summaries, and pinned fork commits.
