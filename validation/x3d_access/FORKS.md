# x3d experiment forks

The fork checkouts live under `validation/x3d_access/forks/`, which is ignored by
the Driftmap2D repository. They are independent Git repositories, with `origin`
pointing to the user-owned fork and `upstream` pointing to Gaute Hope's original.

- Reader: <https://github.com/medeohkr/x3d/tree/coalescing-bench>
- Publisher: <https://github.com/medeohkr/x3d-publisher/tree/chunk-layout-bench>
- Exact source commits: [forks.json](forks.json).
- Measured outcome: [LAYOUT_REPORT.md](LAYOUT_REPORT.md).

## Reproduce

From the Driftmap2D root, clone missing repositories:

```powershell
git clone -b coalescing-bench https://github.com/medeohkr/x3d.git validation/x3d_access/forks/x3d
git clone -b chunk-layout-bench https://github.com/medeohkr/x3d-publisher.git validation/x3d_access/forks/x3d-publisher
```

Check out the commits in `forks.json` for the exact experiment. In an isolated
Python environment outside this repository, with a Rust toolchain available:

```powershell
python -m pip install numpy requests zstandard xarray "zarr>=3" dask netCDF4
python -m pip install --no-deps ./validation/x3d_access/forks/x3d
python -m pip install --no-deps -e ./validation/x3d_access/forks/x3d-publisher
python validation/x3d_access/layout_experiment.py --repeats 3
python validation/x3d_access/summarize_layout.py validation/x3d_access/runs/layout_experiment
```

The actual environment for this run was
`$env:TEMP/driftmap-x3d-fork-venv`. The original live-service benchmark retains
its separate environment and upstream reader installation.

On its first run, the experiment anonymously downloads a bounded real NorKyst
subset (all times, 128x128 grid samples, five variables). It writes a local
`source.npz` and provenance so subsequent runs can reuse exactly those source
values without new downloads. The source store has finite retention; a fresh
download later may resolve a newer forecast. Data and encoded stores remain in
the ignored `runs/` directory; no S3 publication is performed.

The layout experiment uses the publisher's `write()` function. Its full model
conversion spool uses POSIX `os.pwrite`, which is unavailable on Windows. That
upstream limitation is documented rather than folded into this experiment.

## Reader options

`X3D_COALESCE_GAP_BYTES` is unset for the upstream-style request pattern. A value
of `0` merges adjacent or overlapping selected ranges within the same shard;
positive values also permit gaps. `X3D_COALESCE_MAX_BYTES` caps merged spans
(8 MiB by default). Index reads remain separate and the existing per-Array
index cache remains available. The experiment creates fresh Arrays per read.

The controlled experiment tests gap settings off, 0, 65536 and 262144 bytes,
with both zero and 50 ms artificial per-request delay. It explicitly selects
layouts because the auto-layout cost estimator still uses unmerged cold-read
request counts. No production defaults were changed in either fork.

## Publisher options

The optional `[layout]` keys `ts_chunk_shape` and `ts_shard_shape` specify
`(time,y,x)` dimensions. Both must be present, positive integer triples, with
shard dimensions divisible by the chunk dimensions. Existing configurations
retain their original all-time layout. The fork includes a standalone example:
`examples/norkyst800_access_bench.toml`.
