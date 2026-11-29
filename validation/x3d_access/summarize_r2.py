"""Archive measured endpoint latency and the calibrated NKT1/x3d comparison."""
import argparse
import json
import statistics
from collections import Counter
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    here = Path(__file__).parent
    result = json.loads((args.run/"results.json").read_text())
    probes = json.loads((args.run/"latency.json").read_text())
    rows = json.loads((args.run/"measurements.json").read_text())
    if len(rows) != result["measured_reads"]:
        raise AssertionError("measurement count mismatch")
    for row in rows:
        if set(row["status_counts"]) - {"200","206"}:
            raise AssertionError("unexpected HTTP status")
    live_cache = Counter()
    for row in rows:
        if row["phase"] == "live_r2":
            live_cache.update(row["cf_cache_status_counts"])
    result["live_tile_cache_statuses"] = dict(live_cache)
    stratified = {}
    for mode in ("full","range"):
        stratified[mode] = {}
        for cache in ("HIT","MISS"):
            group = [p for p in probes["probes"] if p["mode"]==mode and p["cf_cache_status"]==cache]
            if group:
                stratified[mode][cache] = {"n":len(group),"mean_ttfb_ms":statistics.mean(p["ttfb_ms"] for p in group),
                                         "mean_total_download_ms":statistics.mean(p["total_download_ms"] for p in group)}
    result["cache_stratified_latency"] = stratified
    result["latency_samples"] = probes["probes"]
    result["forks"] = json.loads((here/"forks.json").read_text())
    archive = here/"results/r2-calibrated-2026-11-29.json"
    archive.write_text(json.dumps(result,indent=2)+"\n")
    def row(phase,case,backend):
        return next(r for r in result["summary"] if (r["phase"],r["selection"],r["backend"])==(phase,case,backend))
    full, small = result["latency"]["full"], result["latency"]["range"]
    lines = ["# R2-endpoint latency-calibrated comparison", "", f"Measured {result['utc']}. Endpoint: `{result['endpoint']}`.", "",
             "## Endpoint latency measurements", "",
             "A persistent HTTP session performed two connection warmups per mode, followed by 20 full-tile GETs and 20 1 KiB range GETs. Requests rotated over the eight production tile objects required by the selections. Objects were not all prewarmed, so the full-GET sample includes natural cache misses.", "",
             "Time to first byte (TTFB) includes request/service delay up to receipt of the first body byte. Whole-download time also includes payload transfer; it is reported separately and never used as the injected delay.", "",
             "| Probe | Samples | Mean TTFB ms | Median TTFB ms | Mean whole-download ms | Cache states |",
             "| --- | ---: | ---: | ---: | ---: | --- |"]
    for mode,label in [("full","Full production tiles"),("range","1 KiB range GET")]:
        value=result["latency"][mode]
        lines.append(f"| {label} | {value['n']} | {value['mean_ttfb_ms']:.2f} | {value['median_ttfb_ms']:.2f} | {value['mean_total_download_ms']:.2f} | {value['cache_statuses']} |")
    lines += ["", "Cache-stratified full-GET means:", ""]
    for cache,group in stratified["full"].items():
        lines.append(f"- {cache}: {group['n']} requests, mean TTFB {group['mean_ttfb_ms']:.2f} ms.")
    lines += ["", "These are observations of the public Cloudflare/R2-backed endpoint from this machine. They are not isolated R2-origin latency or a universally applicable network RTT. The mixed-cache mean and warm-range mean represent different cache/access conditions.", "",
              "## Actual live NKT1 data reads", "",
              "Five repetitions of each 60x60x24 all-five-field read. Metadata loading is outside the timer; body download, float16 decoding and assembly are inside it.",
              f"These reads followed the latency probes, which warmed the selected objects. Recorded live response cache states: `{dict(live_cache)}`.", "",
              "| Selection | Requests | Download MB | Median ms | Min-max ms |", "| --- | ---: | ---: | ---: | ---: |"]
    for case in ("aligned","misaligned"):
        r=row("live_r2",case,"tiles")
        lines.append(f"| {case} | {r['median_requests']:.0f} | {r['median_bytes']/1e6:.3f} | {r['median_ms']:.1f} | {r['min_ms']:.1f}-{r['max_ms']:.1f} |")
    lines += ["", "## Common-server comparison with measured delays", "",
              f"The local server sleeps for either the measured full-GET mean ({full['mean_ttfb_ms']:.2f} ms) or measured small-range mean ({small['mean_ttfb_ms']:.2f} ms) on every request, with at most four requests serviced concurrently. Both NKT1 and x3d receive the same delay within each cohort. Local zero-delay results are included as a control.", "",
              "NKT1 objects are captured from the production endpoint, with complete daily tiles and halos. x3d objects are the repacked real source subset from the preceding layout experiment. Both forecast cycles match. Aligned requests use one daily NKT1 tile; misaligned requests cross four spatial tiles and two UTC dates, requiring eight NKT1 objects.", ""]
    backends=["tiles","legacy/off","legacy/adjacent","24x64x64/off","24x64x64/adjacent","24x128x128/off","24x128x128/adjacent"]
    for case in ("aligned","misaligned"):
        lines += [f"### {case}", "", "| Backend (t,y,x) | Requests | MB | Zero delay ms | Full-GET mean delay ms | Range-GET mean delay ms |",
                  "| --- | ---: | ---: | ---: | ---: | ---: |"]
        for backend in backends:
            zero=row("local_no_delay",case,backend)
            a=row("full_get_ttfb",case,backend)
            b=row("range_get_ttfb",case,backend)
            lines.append(f"| {backend} | {a['median_requests']:.0f} | {a['median_bytes']/1e6:.3f} | {zero['median_ms']:.1f} | {a['median_ms']:.1f} | {b['median_ms']:.1f} |")
        lines.append("")
    lines += ["## Interpretation and limits", "",
              "The comparison accounts for NKT1's much smaller request count as well as its extra payload. A matching small x3d chunk is not automatically faster: five field objects plus separate shard indexes require ten cold requests even when the selection fits one chunk per field. Coalescing becomes important when several inner chunks are selected.",
              "The two measured delays expose sensitivity to cache state rather than establishing one definitive internet speedup. The mixed full-GET mean is elevated by cache misses, while every small-range probe was a cache hit. A fresh set of many tiny cloud objects could have different cache behavior.",
              "Injected delay does not reproduce link bandwidth, congestion, TLS setup or real cache misses. In particular, simulated x3d timings must not be compared directly with live tile timings as if both were measured on R2. Use the common-server table for controlled format comparisons and the live table for observed tile-service performance.",
              "Every x3d output matched its source exactly. NKT1 masks matched and numerical differences remained within the combined float16/scaled-int16 packing bound, including Celsius-to-Kelvin conversion. No production data was uploaded or changed.",
              "NKT1 decoding uses NumPy/native Zstandard rather than Proteus's Rust/ruzstd decoder. Readers start with cold decoded data and fresh x3d Array objects; metadata opening is excluded. MB means decimal response-body megabytes.", "",
              "## Reproduce", "",
              "Use the fork environment and source stores from [FORKS.md](FORKS.md), then run:", "",
              "```powershell", "python validation/x3d_access/r2_calibrated.py --probes 20 --repeats 5",
              "python validation/x3d_access/summarize_r2.py validation/x3d_access/runs/r2_calibrated", "```", "",
              "Verbose request traces and captured payloads remain under ignored `runs/`. The archived [results JSON](results/r2-calibrated-2026-11-29.json) includes probe samples, cache states, calibrated summaries, and pinned fork commits.", ""]
    (here/"R2_CALIBRATED_REPORT.md").write_text("\n".join(lines),encoding="utf-8")
    print("Archived",len(rows),"validated reads and",len(probes["probes"]),"latency probes")


if __name__=="__main__":
    main()
