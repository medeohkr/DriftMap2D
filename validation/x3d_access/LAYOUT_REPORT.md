# Controlled chunk-layout and read-coalescing experiment

Completed 192 reads, with 3 repetitions per configuration and 4 workers.
All five variables were read together: both current components, both wind components, and temperature.

## Method

Source: real NorKyst run `20261129T063634Z`, forecast reference `2026-11-29T00:00:00Z`.
Downloaded one 128 x 128 native-grid subset at X=512:640, Y=640:768 across all 169 timestamps. The forked publisher encoded these same values and scales into each candidate layout. All stores were served by one local HTTP server with the same four-request concurrency limit and a warm OS page cache.
The two server settings were no artificial delay and 50 ms of artificial delay per request. The latter is a controlled latency model, not an observed internet or satellite-link measurement.
No data was uploaded to S3, and Driftmap2D's production loaders were not changed.

## Read selections

Each output is 60 x 60 x 24 samples. In stored `(t,y,x)` indexing:

- Aligned: `t=48:72, y=0:60, x=0:60` within the subset.
- Misaligned: `t=61:85, y=53:113, x=53:113`, crossing both temporal and spatial chunk boundaries.

The legacy inner chunks are `(169,16,16)` in `(169,128,128)` shards. Candidate chunks are `(24,64,64)`, `(24,128,128)`, and `(48,64,64)`, all inside `(192,128,128)` shards. Partial time edges use Zarr's fill semantics.

## Results

Times are medians in milliseconds. MB means decimal HTTP response-body megabytes. Adjacent coalescing permits no gap bytes and therefore adds no unrequested compressed payload.

### aligned

| Inner chunks (t,y,x) | Coalescing | Requests | MB | No delay ms | 50 ms/request ms |
| --- | --- | ---: | ---: | ---: | ---: |
| 169x16x16 | Off | 85 | 3.372 | 41.1 | 1147.4 |
| 169x16x16 | Adjacent | 10 | 3.372 | 16.6 | 217.5 |
| 24x64x64 | Off | 10 | 0.481 | 10.8 | 209.4 |
| 24x64x64 | Adjacent | 10 | 0.481 | 7.3 | 208.4 |
| 24x128x128 | Off | 10 | 1.828 | 12.6 | 212.1 |
| 24x128x128 | Adjacent | 10 | 1.828 | 10.9 | 212.6 |
| 48x64x64 | Off | 10 | 0.879 | 12.0 | 210.4 |
| 48x64x64 | Adjacent | 10 | 0.879 | 8.5 | 208.9 |

### misaligned

| Inner chunks (t,y,x) | Coalescing | Requests | MB | No delay ms | 50 ms/request ms |
| --- | --- | ---: | ---: | ---: | ---: |
| 169x16x16 | Off | 130 | 5.250 | 62.7 | 1775.7 |
| 169x16x16 | Adjacent | 40 | 5.250 | 30.4 | 584.7 |
| 24x64x64 | Off | 45 | 3.694 | 27.9 | 628.8 |
| 24x64x64 | Adjacent | 10 | 3.694 | 27.0 | 217.6 |
| 24x128x128 | Off | 15 | 3.467 | 17.2 | 268.0 |
| 24x128x128 | Adjacent | 10 | 3.467 | 17.3 | 218.3 |
| 48x64x64 | Off | 25 | 3.586 | 19.4 | 370.7 |
| 48x64x64 | Adjacent | 25 | 3.586 | 19.7 | 368.7 |

## Interpretation

Both changes help, for different reasons. Coalescing reduces range-request fan-out without requiring republishing. Bounded time chunks reduce data fetched outside the requested 24 samples.
For the misaligned selection, adjacent coalescing alone reduces the legacy layout from 130 to 40 requests. The 24x64x64 layout alone needs 45 requests; combining it with adjacent coalescing needs 10. The gain from combining them is larger than either change in isolation.
Allowing gaps trades bandwidth for fewer requests. For the misaligned legacy read, a 256 KiB maximum gap reduces requests to 16 but increases transferred bodies from 5.25 MB to 8.20 MB. The raw JSON includes all tested gap settings (off, zero, 64 KiB and 256 KiB).

The 64x64 layout has the smallest aligned transfer. The 128x128 candidate is competitive or faster on misaligned local reads, so these results do not establish a universal optimal chunk shape. Five separate field objects and separate index reads still impose a request floor.

## Validation and limits

Every decoded value from every measured read matched the real source selection exactly, including NaNs. All candidates use the same scaled-int16 packing and Zstd level, removing the precision and codec differences in the earlier NKT1 comparison.
The reader has 11 passing Rust tests and 60 passing offline Python tests after excluding two Windows/xarray URL failures reproduced with the unmodified upstream package. Twelve publisher model/writer tests pass, including a partial-edge custom-chunk round trip. Full publisher conversion uses upstream's POSIX os.pwrite spool and is not validated on this Windows host.
Fresh Array objects are created for each read, keeping shard indexes cold. Metadata loading, source acquisition, encoding, output checks and artifact writes are outside measured read time. The auto-layout cost model still estimates unmerged requests; this experiment explicitly selects layouts.
This controlled comparison is between x3d layouts and reader modes. It does not measure NKT1 under the same server or establish end-to-end browser performance. No live-WAN speedup is claimed.

See [FORKS.md](FORKS.md) for source branches, pinned commits and reproduction commands, and [the complete results](results/layout-experiment-2026-11-29.json) for all configurations.
