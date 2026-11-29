"""Archive and summarize the controlled layout/coalescing experiment."""
import argparse
import json
import subprocess
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    here = Path(__file__).parent
    result = json.loads((args.run / "results.json").read_text())
    forks = {}
    for name, branch in [("x3d", "coalescing-bench"), ("x3d-publisher", "chunk-layout-bench")]:
        repo = here / "forks" / name
        commit = subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
        forks[name] = {"url": f"https://github.com/medeohkr/{name}", "branch": branch, "commit": commit,
                       "local_path": f"validation/x3d_access/forks/{name}"}
    result["forks"] = forks
    archive = here / "results/layout-experiment-2026-11-29.json"
    archive.write_text(json.dumps(result, indent=2) + "\n")
    (here / "forks.json").write_text(json.dumps(forks, indent=2) + "\n")
    def row(case, layout, gap, delay):
        return next(r for r in result["summary"] if
                    (r["selection"], r["layout"], r["gap_bytes"], r["delay_ms_per_request"]) == (case, layout, gap, delay))
    lines = ["# Controlled chunk-layout and read-coalescing experiment", "",
             f"Completed {result['measured_reads']} reads, with {result['repeats']} repetitions per configuration and {result['workers']} workers.",
             "All five variables were read together: both current components, both wind components, and temperature.", "",
             "## Method", "",
             f"Source: real NorKyst run `{result['source']['run']}`, forecast reference `{result['source']['model_run']}`.",
             "Downloaded one 128 x 128 native-grid subset at X=512:640, Y=640:768 across all 169 timestamps. The forked publisher encoded these same values and scales into each candidate layout. All stores were served by one local HTTP server with the same four-request concurrency limit and a warm OS page cache.",
             "The two server settings were no artificial delay and 50 ms of artificial delay per request. The latter is a controlled latency model, not an observed internet or satellite-link measurement.",
             "No data was uploaded to S3, and Driftmap2D's production loaders were not changed.", "",
             "## Read selections", "",
             "Each output is 60 x 60 x 24 samples. In stored `(t,y,x)` indexing:", "",
             "- Aligned: `t=48:72, y=0:60, x=0:60` within the subset.",
             "- Misaligned: `t=61:85, y=53:113, x=53:113`, crossing both temporal and spatial chunk boundaries.", "",
             "The legacy inner chunks are `(169,16,16)` in `(169,128,128)` shards. Candidate chunks are `(24,64,64)`, `(24,128,128)`, and `(48,64,64)`, all inside `(192,128,128)` shards. Partial time edges use Zarr's fill semantics.", "",
             "## Results", "",
             "Times are medians in milliseconds. MB means decimal HTTP response-body megabytes. Adjacent coalescing permits no gap bytes and therefore adds no unrequested compressed payload.", ""]
    for case in ("aligned", "misaligned"):
        lines += [f"### {case}", "", "| Inner chunks (t,y,x) | Coalescing | Requests | MB | No delay ms | 50 ms/request ms |",
                  "| --- | --- | ---: | ---: | ---: | ---: |"]
        for layout in ("legacy", "24x64x64", "24x128x128", "48x64x64"):
            for gap in (None, 0):
                zero, delayed = row(case,layout,gap,0), row(case,layout,gap,50)
                label = "169x16x16" if layout == "legacy" else layout
                mode = "Off" if gap is None else "Adjacent"
                lines.append(f"| {label} | {mode} | {delayed['median_requests']:.0f} | {delayed['median_bytes']/1e6:.3f} | {zero['median_ms']:.1f} | {delayed['median_ms']:.1f} |")
        lines.append("")
    lines += ["## Interpretation", "",
              "Both changes help, for different reasons. Coalescing reduces range-request fan-out without requiring republishing. Bounded time chunks reduce data fetched outside the requested 24 samples.",
              "For the misaligned selection, adjacent coalescing alone reduces the legacy layout from 130 to 40 requests. The 24x64x64 layout alone needs 45 requests; combining it with adjacent coalescing needs 10. The gain from combining them is larger than either change in isolation.",
              "Allowing gaps trades bandwidth for fewer requests. For the misaligned legacy read, a 256 KiB maximum gap reduces requests to 16 but increases transferred bodies from 5.25 MB to 8.20 MB. The raw JSON includes all tested gap settings (off, zero, 64 KiB and 256 KiB).", "",
              "The 64x64 layout has the smallest aligned transfer. The 128x128 candidate is competitive or faster on misaligned local reads, so these results do not establish a universal optimal chunk shape. Five separate field objects and separate index reads still impose a request floor.", "",
              "## Validation and limits", "",
              "Every decoded value from every measured read matched the real source selection exactly, including NaNs. All candidates use the same scaled-int16 packing and Zstd level, removing the precision and codec differences in the earlier NKT1 comparison.",
              "The reader has 11 passing Rust tests and 60 passing offline Python tests after excluding two Windows/xarray URL failures reproduced with the unmodified upstream package. Twelve publisher model/writer tests pass, including a partial-edge custom-chunk round trip. Full publisher conversion uses upstream's POSIX os.pwrite spool and is not validated on this Windows host.",
              "Fresh Array objects are created for each read, keeping shard indexes cold. Metadata loading, source acquisition, encoding, output checks and artifact writes are outside measured read time. The auto-layout cost model still estimates unmerged requests; this experiment explicitly selects layouts.",
              "This controlled comparison is between x3d layouts and reader modes. It does not measure NKT1 under the same server or establish end-to-end browser performance. No live-WAN speedup is claimed.", "",
              "See [FORKS.md](FORKS.md) for source branches, pinned commits and reproduction commands, and [the complete results](results/layout-experiment-2026-11-29.json) for all configurations.", ""]
    (here / "LAYOUT_REPORT.md").write_text("\n".join(lines), encoding="utf-8")
    print("Archived", result["measured_reads"], "validated reads and fork commits")


if __name__ == "__main__":
    main()
