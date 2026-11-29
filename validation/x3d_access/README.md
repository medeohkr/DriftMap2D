# NorKyst data-access benchmark

Follow-up: [experimental forks and setup](FORKS.md) and the
[controlled layout/coalescing results](LAYOUT_REPORT.md).
The [R2-calibrated comparison](R2_CALIBRATED_REPORT.md) adds actual production
tiles and measured endpoint latency to that controlled experiment.

Compare **60 x 60 horizontal samples x 24 consecutive hourly samples** from
DriftMap2D's existing NKT1 tiles and the actual upstream x3d Rust reader. This is
a data-access experiment; it does not replace either production forcing loader.

## Reproduce

Use an isolated Python environment with a Rust toolchain available. Installing
the pinned x3d dependency compiles its Python extension with maturin.

```powershell
python -m venv --system-site-packages .venv-x3d
.venv-x3d/Scripts/python -m pip install -r validation/x3d_access/requirements.txt
.venv-x3d/Scripts/python validation/x3d_access/benchmark.py --repeats 5
python validation/x3d_access/summarize.py validation/x3d_access/runs/latest
```

Keep the virtual environment outside the repository, or exclude it locally.
The experiment that produced the checked-in report used an isolated environment
under the operating system's temporary directory.

Optional arguments:

```text
--date YYYY-MM-DD
--cases interior cross_boundaries
--backends tiles x3d-auto x3d-ts x3d-map
--workers 4
--repeats 5
--tile-root URL
--x3d-root URL
--output validation/x3d_access/runs/my-experiment
```

Live endpoints have finite forecast retention. The script resolves the current
x3d run, requires matching forecast cycles, and checks the complete X/Y axes,
projection, and grid shape. A future rerun is a new experiment, not a recreation
of the exact archived forecast. No credentials, uploads, or production changes
are needed. Tile requests use the application's public Origin header.

## Selections

Selections use native NorKyst grid indices, not geographic degree boxes:

| Case | X slice | Y slice | Daily NKT1 tiles | x3d time-series shards per variable |
| --- | --- | --- | --- | --- |
| interior | 520:580 | 650:710 | 1 | 1 |
| cross_boundaries | 100:160 | 100:160 | 4 | 4 |

The cases occupy different geographic areas; compare backends **within** a case.
The first is offshore western Norway, the second is in the southeastern North
Sea. Compression and the fraction of valid water cells can differ between cases.
Both selections may cross smaller inner-chunk boundaries.

There are 86,400 output values per variable, returned as float32 in `(t,y,x)`
order. `current_u` requests eastward current only. `all_five` requests eastward
and northward current, both wind components, and temperature. All selections use
00:00 through 23:00 UTC: 24 samples, without an extra interpolation endpoint.
Temperature is converted from Celsius in x3d to Kelvin for comparison with NKT1.

## What is measured

- **Network phase:** every read fetches its compressed data again. There is no
  local response or decoded-array cache. Connection pools and remote server/CDN
  caches may already be warm. Cases, field groups, and backends are shuffled
  within each repetition with a fixed random seed.
- **Local replay:** the same reader receives the previously captured compressed
  HTTP responses from memory through the same local forwarding server. There is
  no upstream traffic. Data is still decoded and subset on each read. This
  includes local HTTP/request overhead; it is not a pure codec microbenchmark.
- **Metadata opening:** reported separately, not included in data-read timings.
  x3d opening uses a pinned run (dataset metadata plus both exact layouts). The
  initial `latest.json` resolution and coordinate verification are untimed.
- **Requests and bytes:** counted at a common local forwarding server. Bytes are
  HTTP response bodies, excluding HTTP/TLS headers. Upstream `Accept-Encoding`
  is `identity`; Zstandard data chunks remain compressed on the wire. Status
  codes, requested ranges, ETags, and Cloudflare cache status are logged.
- **Concurrency:** the same configured upstream connection-pool limit applies
  to both formats. x3d's Rust pool uses `X3D_THREADS`; independent variables and
  NKT1 tiles may also be scheduled concurrently up to the configured limit.
- **Timing:** includes data acquisition, decoding, float32 conversion, subsetting,
  and assembly. Array comparisons and artifact writes are outside the timer.

NKT1 decoding follows the production format: decompress each required whole
daily tile, decode all five float16 fields, and copy the requested cells/times.
This harness uses Python's native Zstandard/NumPy extensions for that operation,
not Proteus's Rust/`ruzstd` decoder. x3d uses its actual `_core.Array` reader and
its own `layout.choose` function for auto mode. Thus these results compare data
access and formats, not end-to-end browser or Proteus execution speed.

## Correctness and interpretation

The script verifies that tiles agree with the opening manifest, rejects a
forecast-cycle mismatch, and checks that the tile manifest did not change during
the experiment. It reports valid-cell fractions, missing-value disagreements,
and absolute numerical differences for every variable. Local replay must return
exactly the same values, including NaNs, as the corresponding network read.

The two formats use different quantization: existing tiles store float16 and
the x3d store uses scaled int16. x3d's `ts` and `map` are exact relative to that
packed store; neither is guaranteed bit-identical to the original source model
or to NKT1. The lossy `ov` layout is deliberately excluded.

The two live services also have different hosting and network paths: the current
tiles are behind Cloudflare, while the public x3d bucket is served by MET Norway.
A network-time difference alone cannot establish a format's intrinsic speed.
The local replay is included to make that distinction visible.

## Artifacts

The 32-cell candidate is documented in [CHUNK32_REPORT.md](CHUNK32_REPORT.md).
Use `full_horizon.py prepare --add32` to build only that additional layout and
`full_horizon.py bench --add32` to measure it alongside fresh readings of all
existing backends. It uses a separate immutable prefix with identical source
data; the current upload workflow publishes only this new candidate.

The full-forecast follow-up is in [FULL_HORIZON_REPORT.md](FULL_HORIZON_REPORT.md).
`full_horizon.py` retains all 169 hourly samples in every layout, then measures
24-, 73-, and 169-sample reads using coalescing for all x3d layouts. This removes
the temporal-cropping advantage of the earlier 73-sample legacy store. The
current isolated publication workflow runs this full-horizon experiment.

The real-R2 three-day follow-up is documented in [THREE_DAY_REPORT.md](THREE_DAY_REPORT.md).
`three_day.py` prepares and publishes a bounded immutable experiment prefix and
compares all 73 hourly samples with the current daily tiles over live HTTP.
`three_day_simulation.py` runs the native engine for 72 hours and checks that
its trajectories stay inside that region. This validates coverage; it does not
add an x3d backend to the production engine. Publishing uses the isolated
`x3d_benchmark_publish.yml` workflow and existing R2 secrets, with no bucket
configuration changes or pruning.

`runs/` is ignored because it contains downloaded metadata, decoded arrays, and
verbose per-request traces. Each run produces:

- `metadata.json`: pinned forecast, grid, array codecs, environment and x3d commit.
- `measurements.json`: every repetition, request trace, selected layout and x3d
  profiler output.
- `results.json`: summary timings, opening costs and value comparisons.
- `.npy` files: the decoded selections for independent inspection.

The checked-in `results/` directory contains compact results and provenance;
`REPORT.md` explains the measured outcome and its limitations.

`summarize.py` also checks shape/dtype, matching missing-value masks, agreement
between x3d layouts, and differences against a combined float16/scaled-int16
rounding bound. It requires NumPy, requests and zstandard through its benchmark
imports, but does not make network requests or require x3d to be installed.
