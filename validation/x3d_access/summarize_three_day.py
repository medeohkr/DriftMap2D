"""Write a report from the live three-day experiment's measured results."""
import argparse
import json
from pathlib import Path


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--run",type=Path,default=Path(__file__).parent/"runs/three_day_v2")
    p.add_argument("--report",type=Path,default=Path(__file__).parent/"THREE_DAY_REPORT.md")
    a=p.parse_args()
    result=json.loads((a.run/"results.json").read_text())
    simulation=json.loads((a.run/"simulation-results.json").read_text())
    inventory=json.loads((a.run/"public-inventory.json").read_text())
    rows=result["results"]
    lines=["# Three-day real-R2 data-access comparison", "", "Measured 2026-11-29 on `x3dBench`.", "",
           f"Published root: {result['source']['public_root']}", "",
           "Regional NorKyst forcing, 2026-11-29 00:00 UTC through 2026-12-02 00:00 UTC: "
           "73 hourly samples, 384 × 256 cells (307.2 × 204.8 km), five fields. "
           "Current and wind components are east/north m/s; temperature is Celsius in x3d and Kelvin in NKT1.", "",
           "All three layouts contain the same decoded source samples. Each live read is checked against "
           "that source: exact equality for x3d, matching missing-data masks and a packing-error bound for NKT1.", "",
           f"The published layouts total {sum(e['bytes'] for e in inventory['objects'])/1e6:.2f} MB. "
           "Objects use an isolated immutable experiment prefix; no production manifest, bucket settings or data were changed.", "",
           "## Live HTTP results", "",
           "Median of five randomly ordered trials per case/mode; four shared upstream HTTP sessions. "
           "Fresh x3d arrays/shard-index caches on every trial. Metadata is fetched before timing. "
           "Times include real CDN/R2 requests, response bodies, decompression and assembling the selected fields. "
           "There is no injected latency. `coalesced` merges adjacent byte ranges with an 8 MiB cap.", ""]
    for case,box in result["cases_xywh"].items():
        lines += [f"### {case}", "",f"Global grid rectangle (x, y, width, height): `{box}`; all 73 timestamps.", "",
                  "| Backend | Median ms | Requests | Download MB |", "|---|---:|---:|---:|"]
        for r in sorted((r for r in rows if r['case']==case),key=lambda r:r['median_ms']):
            label=r['layout']+(" coalesced" if r['gap_bytes']==0 else " unmerged" if r['layout']!='tiles' else "")
            lines.append(f"| {label} | {r['median_ms']:.1f} | {r['requests']} | {r['bytes']/1e6:.3f} |")
        lines.append("")
    def selected(case,layout):
        return next(r for r in rows if r['case']==case and r['layout']==layout and (layout=='tiles' or r['gap_bytes']==0))
    aligned=selected('chunk_aligned','tiles')['median_ms']/selected('chunk_aligned','24x64x64')['median_ms']
    crossing=selected('cross_boundaries','tiles')['median_ms']/selected('cross_boundaries','24x64x64')['median_ms']
    corridor=selected('trajectory_corridor','24x64x64')['median_ms']/selected('trajectory_corridor','tiles')['median_ms']
    lines += ["## Measured outcome", "",
              f"The coalesced 64 × 64 × 24 layout was {aligned:.2f}× faster than tiles for the chunk-aligned window "
              f"and {crossing:.2f}× faster for the window crossing native tile boundaries. For the entire trajectory "
              f"corridor it took {corridor:.2f}× the tile download time, with slightly fewer transferred bytes. "
              "The all-time legacy layout with coalescing was approximately level with tiles for that corridor "
              "while transferring about half as much data. These five-trial medians do not establish statistical significance.", "",
              "The larger 128 × 128 × 24 chunks did not give a consistent advantage: spatial overfetch can outweigh "
              "their lower request count. Alignment changes the 64 × 64 layout's transfer size substantially. "
              "The results support continuing the experiment, but do not support claiming one layout wins every workload.", ""]
    lines += ["## Native trajectory validation", "",
              f"Native Proteus completed {simulation['steps']} steps at 15 minutes, {simulation['particles']:,} generic particles, "
              "Euler advection, 2% windage, 50 m²/s constant diffusion and a 500 m Gaussian release spread. "
              f"All {simulation['snapshots']} snapshots fit inside the published region with an interpolation margin; "
              f"{simulation['stranded_final']} particles were stranded at the end.", "",
              f"The single native run took {simulation['wall_seconds']:.3f} s, including downloads, landmask and JSON output. "
              "This is a coverage check and baseline observation, not a repeatable engine performance estimate. "
              "Release/diffusion are stochastic, and the CLI does not expose a seed.", "",
              "## Interpretation and limits", "",
              "These are data-access comparisons. There is no x3d-backed Proteus adapter here, so the measurements "
              "do not establish an end-to-end simulation speedup. The trajectory corridor is an offline predownload "
              "bounding box derived from the completed run; an operational downloader would need a safety envelope "
              "before the trajectory is known. The smaller fixed windows cannot contain this entire trajectory.", "",
              "CDN cache state is observed, not controlled. The first access to new experiment objects may be a MISS, "
              "while production tiles may already be cached. Subsequent trials reuse CDN caches but no client data cache. "
              "Cache-status counts are retained per trial in the archived JSON. Do not label these controlled cold-cache results.", "",
              "Daily NKT1 objects contain 25 hourly samples. The final midnight sample is read from the preceding day's "
              "tile, avoiding an unnecessary fourth daily object. NKT1 downloads/decompresses all five bundled fields. "
              "The x3d legacy comparison uses this same 73-sample regional subset, not upstream's longer 169-hour forecast.", "",
              "Only the time-series layout is published, with consolidated Zarr metadata. This is directly readable "
              "through x3d's core Array/Store API, not a complete viewer-ready model containing map/overview layouts "
              "and dataset/grid metadata. Coastline data still comes from the existing landmask service.", "",
              "An initial smaller v1 experiment was also published and retained; v2 is the region validated against "
              "the completed trajectory. Use the v2 root above for this comparison.", "",
              "## Reproduce", "", "Use the fork revisions in FORKS.md and install pyproj for the native coverage check.", "", "```powershell",
              "python validation/x3d_access/three_day.py prepare",
              "# Upload runs in .github/workflows/x3d_benchmark_publish.yml using existing R2 secrets.",
              "cargo build --profile cli -p proteus-cli",
              "python validation/x3d_access/three_day_simulation.py",
              "python validation/x3d_access/three_day.py bench --repeats 5",
              "python validation/x3d_access/summarize_three_day.py", "```", "",
              "Preparation deliberately refuses a different live tile forecast cycle; choose a matching source run "
              "and new experiment prefix for a later forecast. Full responses, snapshots and source arrays are "
              "retained under the ignored runs/three_day_v2 directory. Compact results are archived in results/.", ""]
    a.report.write_text("\n".join(lines),encoding="utf-8")
    print(a.report)


if __name__=="__main__":main()
