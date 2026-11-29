"""Summarize the live-R2 169-hour store experiment without additional requests."""
import argparse
import json
from pathlib import Path


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--run",type=Path,default=Path(__file__).parent/"runs/full169")
    a=p.parse_args()
    data=json.loads((a.run/"results.json").read_text())
    rows={(r['case'],r['window'],r['layout']):r for r in data['results']}
    inventory=json.loads((a.run/"public-inventory.json").read_text())
    def row(case,window,layout):return rows[case,window,layout]
    small_legacy=row('aligned','24h_aligned','legacy')
    small_custom=row('aligned','24h_aligned','24x64x64')
    broad_legacy=row('trajectory_corridor','24h_aligned','legacy')
    broad_custom=min((row('trajectory_corridor','24h_aligned',layout) for layout in ('24x64x64','24x128x128')),key=lambda r:r['median_ms'])
    lines=["# Full 169-hour stores: live R2 comparison", "", "Measured 2026-11-29 on `x3dBench`.", "",
           f"Published root: {data['source']['public_root']}", "",
           "All layouts retain **all 169 hourly samples**, from 2026-11-27 00:00 UTC through "
           "2026-12-04 00:00 UTC, over the same 384 × 256 regional grid and five fields as the previous experiment. "
           f"Combined published data: {sum(o['bytes'] for o in inventory['objects'])/1e6:.2f} MB.", "",
           "Legacy x3d uses inner chunks `(169,16,16)` and shards `(169,128,128)`. "
           "Custom inner chunks are `(24,64,64)` and `(24,128,128)`, with shards `(192,128,128)`. "
           "Dimensions here are `(time,y,x)`. The custom shards round the time extent to a multiple of 24; "
           "the logical array still has exactly 169 samples. **All three readers use adjacent-range coalescing**, "
           "with an 8 MiB merged-range cap.", "",
           "## Main finding", "",
           f"For an aligned 60 × 60 × 24 read, 64 × 64 × 24 chunks took {small_custom['median_ms']:.1f} ms "
           f"versus legacy's {small_legacy['median_ms']:.1f} ms ({small_legacy['median_ms']/small_custom['median_ms']:.2f}× faster), "
           f"transferring {small_custom['bytes']/1e6:.3f} MB versus {small_legacy['bytes']/1e6:.3f} MB. "
           f"For the wider trajectory corridor's aligned 24-sample read, the fastest custom layout was "
           f"{broad_custom['layout']}, at {broad_custom['median_ms']:.1f} ms versus legacy's {broad_legacy['median_ms']:.1f} ms.", "",
           "These results test temporal overfetch directly: legacy chunks fetch all 169 samples even when only "
           "24 are requested. Custom chunks can avoid most of those unused hours. That benefit must still be "
           "weighed against spatial overfetch and request count, especially for longer temporal selections. "
           "A win over legacy x3d does not automatically mean a win over the existing NKT1 tiles; both comparisons "
           "are shown below.", "",
           "## Timings", "",
           "Median of five randomized trials per selection/backend, actual HTTPS to the same R2/CDN host "
           "through a shared four-session counting proxy. No artificial latency. Metadata is fetched before timing. "
           "Every trial creates fresh arrays and shard-index caches; CDN caches are observed, not controlled. "
           "The aligned temporal window begins at sample 48; the offset window at sample 61. "
           "The 73-sample window begins at sample 48, matching the prior three-day comparison.", ""]
    layouts=('tiles','legacy','24x64x64','24x128x128')
    for case,box in data['cases_xywh'].items():
        lines += [f"### {case}", "",f"Global grid rectangle `(x,y,width,height)`: `{box}`.", "",
                  "| Samples read | NKT1 ms | Legacy x3d ms | 64×64×24 ms | 128×128×24 ms |",
                  "|---|---:|---:|---:|---:|"]
        for window in data['windows_start_count']:
            cells=[f"{rows[case,window,layout]['median_ms']:.1f}" if (case,window,layout) in rows else "—" for layout in layouts]
            lines.append("| "+window+" | "+" | ".join(cells)+" |")
        lines += ["", "Downloaded response bodies in decimal MB:", "",
                  "| Samples read | NKT1 MB | Legacy x3d MB | 64×64×24 MB | 128×128×24 MB |",
                  "|---|---:|---:|---:|---:|"]
        for window in data['windows_start_count']:
            cells=[f"{rows[case,window,layout]['bytes']/1e6:.3f}" if (case,window,layout) in rows else "—" for layout in layouts]
            lines.append("| "+window+" | "+" | ".join(cells)+" |")
        lines.append("")
    lines += ["## Custom versus legacy x3d", "",
              "Ratios below are legacy median time divided by the custom median time. Values above 1 favor custom chunks.", "",
              "| Spatial selection | Temporal selection | 64×64×24 speed ratio | 128×128×24 speed ratio |",
              "|---|---|---:|---:|"]
    for case in data['cases_xywh']:
        for window in data['windows_start_count']:
            legacy=rows[case,window,'legacy']['median_ms']
            lines.append(f"| {case} | {window} | {legacy/rows[case,window,'24x64x64']['median_ms']:.2f} | {legacy/rows[case,window,'24x128x128']['median_ms']:.2f} |")
    lines += ["", "## Validation and limits", "",
              "All decoded x3d selections must equal the matching source values exactly, including missing-data masks. "
              "NKT1 selections must match masks and the combined float16/scaled-int16 packing-error bound. "
              "Before uploading, all 180 field selections also passed a local HTTP round-trip check, including "
              "the final partial temporal chunk at sample 168. The live tile manifest is checked before and after measurement.", "",
              "NKT1 is compared only for the 24- and 73-sample windows in the matching current forecast cycle. "
              "Its older daily tiles may have a different cycle, so no NKT1 timing or accuracy comparison is claimed "
              "for the full 169-sample hindcast-plus-forecast window. The 169-sample comparison is an x3d-only control.", "",
              "The trajectory corridor uses the same bounding box derived from the previous native 72-hour run. "
              "This is a forcing-window predownload benchmark, not an online trajectory fetch trace or an end-to-end "
              "x3d-backed simulation. All layouts use the same packed values and forecast; production data and bucket settings are unchanged.", "",
              "The previous three-day stores contained only 73 samples; these contain 169. The custom shard time "
              "extent is consequently 192 rather than 96. Within this experiment all custom stores share that "
              "extent. Results should be interpreted alongside request counts, bytes and CDN cache states in the JSON, "
              "not as controlled cold-cache performance or statistically established differences.", "",
              "Reading 73 samples includes the final simulation endpoint. In the full store that endpoint falls "
              "in another 24-sample chunk containing later forecast data, so custom layouts can fetch 96 samples "
              "to return 73. In the cropped 73-sample experiment, the remainder of that final chunk was fill. "
              "Consequently the earlier cropping also reduced custom-layout payloads, not just legacy payloads.", "",
              "## Reproduce", "", "Use the pinned experimental reader/publisher revisions in FORKS.md.", "", "```powershell",
              "python validation/x3d_access/full_horizon.py prepare",
              "# The isolated publication workflow uploads using existing R2 secrets.",
              "python validation/x3d_access/full_horizon.py bench --repeats 5",
              "python validation/x3d_access/summarize_full_horizon.py", "```", "",
              "The prepare/benchmark commands refuse a different live tile forecast cycle. A later forecast needs "
              "a matching source run and a new immutable experiment prefix. Full per-request measurements and arrays "
              "remain under ignored runs/full169; compact results are archived under results/.", ""]
    report=Path(__file__).parent/"FULL_HORIZON_REPORT.md"
    report.write_text("\n".join(lines),encoding="utf-8")
    compact={**data,"publication_inventory":inventory}
    compact['trials']=[{k:v for k,v in r.items() if k!='responses'} for r in json.loads((a.run/'measurements.json').read_text())]
    (Path(__file__).parent/'results/full169-r2-2026-11-29.json').write_text(json.dumps(compact,indent=2)+'\n')
    print(report)


if __name__=="__main__":main()
