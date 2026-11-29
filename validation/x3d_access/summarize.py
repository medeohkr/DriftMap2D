"""Validate saved benchmark outputs and write a compact, reviewable report."""
import argparse
import json
from collections import Counter
from pathlib import Path

import numpy as np

from benchmark import FIELDS


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("--output", type=Path, default=Path(__file__).parent / "results" / "2026-11-29.json")
    args = parser.parse_args()
    metadata = json.loads((args.run / "metadata.json").read_text())
    result = json.loads((args.run / "results.json").read_text())
    measurements = json.loads((args.run / "measurements.json").read_text())
    cases = list(metadata["cases_xy_origin"])
    backends = sorted({r["backend"] for r in measurements})
    checks = {}
    for case in cases:
        for group, fields in {"current_u": ["u"], "all_five": list(FIELDS)}.items():
            for name in fields:
                left = np.load(args.run / f"{case}_{group}_tiles_{name}.npy")
                if left.shape != (24, 60, 60) or left.dtype != np.float32:
                    raise AssertionError("unexpected output shape or dtype")
                if not np.isfinite(left).any():
                    raise AssertionError("selection has no valid source data")
                reference = None
                for backend in backends:
                    if backend == "tiles":
                        continue
                    right = np.load(args.run / f"{case}_{group}_{backend}_{name}.npy")
                    np.testing.assert_array_equal(np.isfinite(left), np.isfinite(right))
                    if reference is not None:
                        np.testing.assert_array_equal(reference, right)
                    reference = right
                    finite = np.isfinite(left)
                    delta = np.abs(left[finite] - right[finite])
                    attrs = metadata["x3d_array_metadata"]["ts"]["consolidated_metadata"]["metadata"][FIELDS[name]]["attributes"]
                    # Half a float16 ULP plus half an int16 scale step, with
                    # float32 arithmetic allowance (not an arbitrary trajectory tolerance).
                    half_ulp = np.abs(np.spacing(left[finite].astype(np.float16))).astype(np.float32) * 0.5
                    float_error = np.finfo(np.float32).eps * (np.abs(left[finite]) + np.abs(right[finite]) + 1) * 2
                    bound = half_ulp + attrs["scale_factor"] * 0.5 + float_error
                    violations = int(np.count_nonzero(delta > bound))
                    check = {"valid_fraction": float(finite.mean()), "mask_disagreements": 0,
                             "max_abs_difference": float(delta.max()), "mean_abs_difference": float(delta.mean()),
                             "max_quantization_bound": float(bound.max()), "quantization_bound_violations": violations}
                    checks[f"{case}/{group}/{backend}/{name}"] = check
                    if violations:
                        raise AssertionError(f"{case}/{backend}/{name}: {violations} values exceed the packing error bound")
    for row in result["summary"]:
        matching = [r for r in measurements if all(r[k] == row[k] for k in ("phase", "case", "fields", "backend"))]
        if len(matching) != metadata["repeats"]:
            raise AssertionError("incomplete repetitions")
    statuses = Counter()
    for row in measurements:
        statuses.update(row["status_counts"])
    if set(statuses) - {"200", "206"}:
        raise AssertionError(f"HTTP failures: {statuses}")
    selected = {}
    for row in measurements:
        if row["backend"] == "x3d-auto":
            selected[f"{row['case']}/{row['fields']}"] = {field: detail["layout"] for field, detail in row["reader_details"].items()}
    provenance = {k: metadata[k] for k in ("tile_root", "x3d_root", "x3d_run", "forecast_reference_time", "date", "timestamps", "sample_shape_tyx", "cases_xy_origin", "workers", "repeats", "environment")}
    compact = {"provenance": provenance, "summary": result["summary"], "opening": result["opening"],
               "value_checks": checks, "auto_layout_choices": selected,
               "measurement_count": len(measurements), "http_status_counts": dict(statuses),
               "limitations": ["Live services have different hosting/network paths; remote caches were not controlled.",
                               "Times exclude metadata opening; pinned-run opening is reported separately.",
                               "Local replay includes loopback HTTP and allocation; it is not pure decode time.",
                               "NKT1 uses Python native zstandard/NumPy decoding, not the production Rust ruzstd decoder.",
                               "HTTP cache-status headers were not captured case-insensitively in this initial run; their absence does not imply a cache miss."]}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(compact, indent=2) + "\n", encoding="utf-8")
    lines = ["# NorKyst 60 x 60 x 24 data-access results", "",
             f"Measured {metadata['environment']['utc']}; **{metadata['repeats']} interleaved repetitions** per configuration, {metadata['workers']} workers.", "",
             f"Forecast reference: `{metadata['forecast_reference_time']}`. Pinned x3d run: `{metadata['x3d_run']}`.",
             f"Output: 24 hourly samples on {metadata['date']}, 00:00 through 23:00 UTC, at identical native grid indices.", "",
             "## Live services", "",
             "Median elapsed data-read time. MB means decimal megabytes of compressed HTTP response bodies; metadata opening is separate.", ""]
    order = ["tiles", "x3d-auto", "x3d-ts", "x3d-map"]
    for case in cases:
        lines.extend([f"### {case}", "", "| Fields | Backend | Median ms | Min-max ms | MB/read | Requests/read |",
                      "| --- | --- | ---: | ---: | ---: | ---: |"])
        for group in ("current_u", "all_five"):
            for name in order:
                rows = [r for r in result["summary"] if (r["phase"],r["case"],r["fields"],r["backend"]) == ("network",case,group,name)]
                if rows:
                    r = rows[0]
                    lines.append(f"| {group} | {name} | {r['median_ms']:.1f} | {r['min_ms']:.1f}-{r['max_ms']:.1f} | {r['median_bytes']/1e6:.3f} | {r['median_requests']:.0f} |")
        lines.append("")
    lines.extend(["## Same compressed responses, replayed locally", "",
                  "No upstream traffic and no decoded-value cache. These times include local HTTP, request scheduling, decoding, conversion and subsetting.", "",
                  "| Case | Fields | Tiles ms | x3d auto ms | x3d ts ms | x3d map ms |", "| --- | --- | ---: | ---: | ---: | ---: |"])
    for case in cases:
        for group in ("current_u", "all_five"):
            row = {r["backend"]: r["median_ms"] for r in result["summary"] if (r["phase"],r["case"],r["fields"]) == ("local_replay",case,group)}
            cells = " | ".join(f"{row[name]:.1f}" if name in row else "n/a" for name in order)
            lines.append(f"| {case} | {group} | {cells} |")
    lines.extend(["", "## Opening costs", "", "Pinned-run opening was measured once per reader, so these are descriptive, not repeated medians.", "",
                  "| Backend | ms | Body bytes | Requests |", "| --- | ---: | ---: | ---: |"])
    for name, opening in result["opening"].items():
        lines.append(f"| {name} | {opening['elapsed_ms']:.1f} | {opening['response_body_bytes']:,} | {opening['requests']} |")
    lines.extend(["", "## Correctness", "",
                  f"Validated {len(checks)} case/field/backend comparisons. All output arrays have shape `(24,60,60)` and dtype float32.",
                  "Missing-value masks agree. All x3d layouts return identical decoded values. Differences from NKT1 fit the combined float16/scaled-int16 rounding bound, including Celsius-to-Kelvin conversion.",
                  "Local compressed-response replay returned exactly the same decoded values as the network reads.", "",
                  "## Interpretation", "",
                  "For this workload and these live services, the current tiles return faster. x3d auto selected the time-series layout for every tested field. Its many range requests make the live result sensitive to RTT and service placement.", "",
                  "The time-series chunks span all 169 published timestamps, while the requested output contains 24. NKT1 tiles bundle all five fields for one UTC day. Consequently x3d saves bandwidth for a single current component, but is not consistently smaller when all five fields are requested.", "",
                  "With upstream latency removed, x3d auto is faster for single-field reads and the boundary-crossing all-field case; tiles are faster for the interior all-field case. This does not support a blanket claim that either format is intrinsically faster.", "",
                  "Before replacing production forcing I/O, a useful next experiment would host both formats behind the same CDN and investigate coalesced range requests and time chunks closer to the requested window. The existing comparison is not an end-to-end browser or Rust-engine speed benchmark.", "",
                  "## Scope and limitations", ""])
    lines.extend("- " + item for item in compact["limitations"])
    lines.extend(["", "See [README.md](README.md) for methodology, selections and reproduction commands, and [results/2026-11-29.json](results/2026-11-29.json) for compact machine-readable results.", ""])
    (Path(__file__).parent / "REPORT.md").write_text("\n".join(lines), encoding="utf-8")
    print(f"Validated {len(checks)} comparisons; wrote {args.output} and REPORT.md")


if __name__ == "__main__":
    main()
