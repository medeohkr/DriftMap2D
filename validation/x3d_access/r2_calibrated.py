"""Compare actual NKT1 tiles and x3d layouts with measured R2-endpoint TTFB.

Records live tile/range GET timing, then serves captured NKT1 objects and the
real-data x3d layouts from one local server with identical injected delays.
Payload bandwidth, TLS and CDN cache dynamics are not simulated.
"""
import argparse
import concurrent.futures
import json
import os
import random
import statistics
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import requests

import benchmark as original
from benchmark import FIELDS, HEADERS, TILE_ROOT, Tiles, Traffic, forwarding_server, timed
from layout_experiment import SELECTIONS, serve


def required_tiles(info):
    jobs = set()
    for t, y, x in SELECTIONS.values():
        gx, gy = info["source_xy_origin"][0] + x, info["source_xy_origin"][1] + y
        dates = {stamp[:10] for stamp in info["times"][t:t+24]}
        for date in dates:
            for col in range(gx//120, (gx+59)//120+1):
                for row in range(gy//120, (gy+59)//120+1):
                    jobs.add(f"{date.replace('-', '/')}/{col:03}_{row:03}.bin")
    return sorted(jobs)


def probe(session, path, mode):
    headers = {**HEADERS, **({"Range": "bytes=0-1023"} if mode == "range" else {})}
    start = time.perf_counter()
    response = session.get(TILE_ROOT + "/" + path, headers=headers, stream=True, timeout=90)
    response.raise_for_status()
    first = response.raw.read(1)
    ttfb = (time.perf_counter()-start)*1000
    body = first + response.raw.read()
    elapsed = (time.perf_counter()-start)*1000
    if mode == "range" and response.status_code != 206:
        raise ValueError("server did not honor the small range probe")
    row = {"mode": mode, "path": path, "status": response.status_code,
           "headers_ms": response.elapsed.total_seconds()*1000, "ttfb_ms": ttfb,
           "total_download_ms": elapsed, "body_bytes": len(body),
           "cf_cache_status": response.headers.get("CF-Cache-Status"),
           "cf_ray": response.headers.get("CF-Ray"), "etag": response.headers.get("ETag")}
    response.close()
    return body, row


def check_tiles(actual, expected, info):
    for name, array in actual.items():
        right = expected[FIELDS[name]]
        if name == "temperature_k":
            right = right + np.float32(273.15)
        np.testing.assert_array_equal(np.isfinite(array), np.isfinite(right))
        good = np.isfinite(array)
        half_ulp = np.abs(np.spacing(array[good].astype(np.float16))).astype(np.float32)*0.5
        scale = info["scales"][FIELDS[name]]
        bound = half_ulp + scale*0.5 + np.finfo(np.float32).eps*(np.abs(array[good])+np.abs(right[good])+1)*2
        if np.any(np.abs(array[good]-right[good]) > bound):
            raise AssertionError(f"{name}: live tiles differ beyond the packing-error bound")


def main():
    from x3d._core import Array, Store
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-run", type=Path, default=Path(__file__).parent / "runs/layout_experiment")
    parser.add_argument("--output", type=Path, default=Path(__file__).parent / "runs/r2_calibrated")
    parser.add_argument("--probes", type=int, default=20, help="measured GETs per mode, excluding warmups")
    parser.add_argument("--repeats", type=int, default=5)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    if min(args.probes,args.repeats,args.workers) < 1:
        parser.error("positive probes, repeats and workers required")
    args.output.mkdir(parents=True, exist_ok=True)
    info = json.loads((args.source_run / "source.json").read_text())
    source = dict(np.load(args.source_run / "source.npz"))
    root = args.source_run / "stores"
    session = requests.Session()
    response = session.get(TILE_ROOT+"/manifest.json",headers=HEADERS,timeout=60)
    response.raise_for_status()
    manifest = response.json()
    cycle = datetime.fromisoformat(manifest["grid"]["source_forecast_reference_time"])
    if cycle != datetime.fromisoformat(info["model_run"].replace("Z","+00:00")):
        raise ValueError("live tile cycle differs from the saved x3d subset; acquire a matching subset first")
    paths = required_tiles(info)
    tile_dir = root / "tiles"
    tile_dir.mkdir(exist_ok=True)
    (tile_dir / "manifest.json").write_text(json.dumps(manifest))
    probes, warmups = [], []
    for mode in ("full", "range"):
        for n in range(2):
            _, row = probe(session, paths[n % len(paths)], mode)
            warmups.append(row)
        for n in range(args.probes):
            path = paths[n % len(paths)]
            body, row = probe(session, path, mode)
            probes.append(row)
            if mode == "full":
                target = tile_dir / path
                target.parent.mkdir(parents=True,exist_ok=True)
                target.write_bytes(body)
            print("probe",mode,n+1,round(row["ttfb_ms"],2),round(row["total_download_ms"],2),row["cf_cache_status"],flush=True)
    # Ensure every required object was captured even when --probes is small.
    for path in paths:
        if not (tile_dir/path).exists():
            body, _ = probe(session,path,"full")
            (tile_dir/path).parent.mkdir(parents=True,exist_ok=True)
            (tile_dir/path).write_bytes(body)
    latency = {}
    for mode in ("full","range"):
        rows = [p for p in probes if p["mode"] == mode]
        latency[mode] = {"n":len(rows),"mean_ttfb_ms":statistics.mean(p["ttfb_ms"] for p in rows),
                         "median_ttfb_ms":statistics.median(p["ttfb_ms"] for p in rows),
                         "min_ttfb_ms":min(p["ttfb_ms"] for p in rows),"max_ttfb_ms":max(p["ttfb_ms"] for p in rows),
                         "mean_total_download_ms":statistics.mean(p["total_download_ms"] for p in rows),
                         "mean_body_bytes":statistics.mean(p["body_bytes"] for p in rows),
                         "cache_statuses":{s:sum(p["cf_cache_status"]==s for p in rows) for s in {p["cf_cache_status"] for p in rows}}}
    (args.output / "latency.json").write_text(json.dumps({"endpoint":TILE_ROOT,"latency":latency,"warmups":warmups,"probes":probes},indent=2))
    print("Measured means:",json.dumps(latency),flush=True)
    os.environ["X3D_THREADS"] = str(args.workers)
    os.environ["X3D_COALESCE_MAX_BYTES"] = str(8*1024*1024)
    for case, (_, y, x) in SELECTIONS.items():
        original.CASES[case] = (info["source_xy_origin"][0]+x,info["source_xy_origin"][1]+y)
    traffic = Traffic(args.workers)
    local_server = serve(root,traffic,args.workers)
    local_root = f"http://127.0.0.1:{local_server.server_port}"
    tiles = Tiles(local_root+"/tiles",args.workers)
    live_traffic = Traffic(args.workers)
    live_server = forwarding_server({"tiles":TILE_ROOT},live_traffic)
    live_tiles = Tiles(f"http://127.0.0.1:{live_server.server_port}/tiles",args.workers)
    metadata = {name:json.loads((root/name/"zarr.json").read_text())["consolidated_metadata"]["metadata"]
                for name in ("legacy","24x64x64","24x128x128")}
    rows = []
    expected = {}
    timestamps = {}
    for case,(t,y,x) in SELECTIONS.items():
        expected[case] = {v:a[t:t+24,y:y+60,x:x+60] for v,a in source.items()}
        timestamps[case] = [int(datetime.fromisoformat(v.replace("Z","+00:00")).timestamp()) for v in info["times"][t:t+24]]
    def read(case,backend):
        if backend in ("tiles","live_tiles"):
            return (live_tiles if backend=="live_tiles" else tiles).read(case,timestamps[case],list(FIELDS))[0]
        layout, mode = backend.split("/")
        if mode == "off":os.environ.pop("X3D_COALESCE_GAP_BYTES",None)
        else:os.environ["X3D_COALESCE_GAP_BYTES"] = "0"
        t,y,x = SELECTIONS[case]
        def field(variable):
            node = metadata[layout][variable]
            array = Array(Store(f"{local_root}/{layout}"),variable,json.dumps(node),
                          scale_factor=node["attributes"]["scale_factor"],fill_value=-32768)
            return variable,np.asarray(array.read_raw([(t,t+24,1),(y,y+60,1),(x,x+60,1)])).view(np.float32).reshape(24,60,60)
        with concurrent.futures.ThreadPoolExecutor(args.workers) as pool:return dict(pool.map(field,source))
    try:
        for repeat in range(args.repeats):
            for case in SELECTIONS:
                arrays,measurement = timed(live_traffic,lambda c=case:read(c,"live_tiles"))
                check_tiles(arrays,expected[case],info)
                rows.append({"phase":"live_r2","repeat":repeat,"selection":case,"backend":"tiles",**measurement})
                print("live_r2",repeat+1,case,round(measurement["elapsed_ms"],2),flush=True)
        backends = ["tiles","legacy/off","legacy/adjacent","24x64x64/off","24x64x64/adjacent","24x128x128/off","24x128x128/adjacent"]
        for phase,delay in [("local_no_delay",0),("full_get_ttfb",latency["full"]["mean_ttfb_ms"]),("range_get_ttfb",latency["range"]["mean_ttfb_ms"])]:
            local_server.delay_ms = delay
            for repeat in range(args.repeats):
                jobs = [(case,b) for case in SELECTIONS for b in backends]
                random.Random(200+repeat).shuffle(jobs)
                for case,backend in jobs:
                    arrays,measurement = timed(traffic,lambda c=case,b=backend:read(c,b))
                    if backend=="tiles":check_tiles(arrays,expected[case],info)
                    else:
                        for v,a in arrays.items():np.testing.assert_array_equal(a,expected[case][v])
                    rows.append({"phase":phase,"injected_delay_ms":delay,"repeat":repeat,"selection":case,"backend":backend,**measurement})
                    print(phase,repeat+1,case,backend,round(measurement["elapsed_ms"],2),measurement["requests"],flush=True)
        groups = {}
        for row in rows:groups.setdefault((row["phase"],row["selection"],row["backend"]),[]).append(row)
        summary = [{"phase":p,"selection":c,"backend":b,"median_ms":statistics.median(r["elapsed_ms"] for r in group),
                    "min_ms":min(r["elapsed_ms"] for r in group),"max_ms":max(r["elapsed_ms"] for r in group),
                    "median_bytes":statistics.median(r["response_body_bytes"] for r in group),
                    "median_requests":statistics.median(r["requests"] for r in group)} for (p,c,b),group in groups.items()]
        after = session.get(TILE_ROOT+"/manifest.json",headers=HEADERS,timeout=60).json()
        if after!=manifest:raise ValueError("tile manifest changed during measurement")
        result = {"utc":datetime.now(timezone.utc).isoformat(),"endpoint":TILE_ROOT,"source":info,"latency":latency,
                  "repeats":args.repeats,"workers":args.workers,"measured_reads":len(rows),"summary":summary,
                  "validation":"Matching forecast cycles; all masks and samples pass exact or packing-error checks.",
                  "limitations":["Measured endpoint is the public Cloudflare/R2-backed CDN, not isolated R2 origin latency.",
                                 "Injected TTFB models fixed request delay; bandwidth, TLS and cache misses are not emulated.",
                                 "NKT1 is actual downloaded production data, decoded with NumPy/Zstandard rather than Proteus/ruzstd.",
                                 "Small-range and full-GET latency are separate calibrations; neither uses whole-download time as delay."]}
        (args.output/"results.json").write_text(json.dumps(result,indent=2)+"\n")
        (args.output/"measurements.json").write_text(json.dumps(rows,indent=2)+"\n")
        print("Completed",len(rows),"validated reads",flush=True)
    finally:
        os.environ.pop("X3D_COALESCE_GAP_BYTES",None)
        local_server.shutdown();local_server.server_close()
        live_server.shutdown();live_server.server_close()


if __name__ == "__main__":
    main()
