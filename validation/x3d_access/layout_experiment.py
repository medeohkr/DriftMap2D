"""Controlled chunk-layout/coalescing experiment using one real NorKyst subset.

Requires the experimental x3d and x3d-publisher forks documented in FORKS.md.
All layouts are served by the same local HTTP server, with explicit simulated
per-request delays. No data is uploaded and no live-service speed is claimed.
"""
import argparse
import concurrent.futures
import dataclasses
import json
import os
import random
import re
import socket
import statistics
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import requests
import xarray as xr

from benchmark import FIELDS, Traffic, X3D_ROOT, timed

LAYOUTS = {"legacy": None, "24x64x64": (24, 64, 64),
           "24x128x128": (24, 128, 128), "48x64x64": (48, 64, 64)}
SELECTIONS = {"aligned": (48, 0, 0), "misaligned": (61, 53, 53)}


def serve(root, traffic, workers):
    limit = threading.Semaphore(workers)

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def setup(self):
            super().setup()
            self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)

        def log_message(self, *_):
            pass

        def do_GET(self):
            with limit:
                with traffic.lock:
                    traffic.active += 1
                    traffic.peak = max(traffic.peak, traffic.active)
                status, body = 404, b""
                byte_range = self.headers.get("Range")
                try:
                    time.sleep(self.server.delay_ms / 1000)
                    path = (root / self.path.lstrip("/")).resolve()
                    if not path.is_relative_to(root.resolve()):
                        status = 403
                    elif path.is_file():
                        size = path.stat().st_size
                        start, stop, status = 0, size, 200
                        if byte_range:
                            match = re.fullmatch(r"bytes=(\d*)-(\d*)", byte_range)
                            if not match:
                                raise ValueError("unsupported range")
                            lo, hi = match.groups()
                            start = int(lo) if lo else max(0, size-int(hi))
                            stop = min(size, int(hi)+1) if lo and hi else size
                            status = 206
                        with path.open("rb") as file:
                            file.seek(start)
                            body = file.read(stop-start)
                    self.send_response(status)
                    self.send_header("Content-Length", str(len(body)))
                    if status == 206:
                        self.send_header("Content-Range", f"bytes {start}-{stop-1}/{size}")
                    self.end_headers()
                    self.wfile.write(body)
                    self.wfile.flush()
                finally:
                    with traffic.lock:
                        traffic.rows.append({"status": status, "bytes": len(body), "range": byte_range,
                                             "cf_cache_status": None, "path": self.path})
                        traffic.active -= 1

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    server.delay_ms = 0
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def source_subset(directory):
    from x3d._core import Array, Store
    from x3d.backend import open_run
    archive = directory / "source.npz"
    provenance = directory / "source.json"
    if archive.exists():
        info = json.loads(provenance.read_text())
        return dict(np.load(archive)), info
    latest = requests.get(X3D_ROOT + "/latest.json", timeout=30).json()["run"]
    run = open_run(X3D_ROOT, run=latest)
    meta = run.metas["ts"]["consolidated_metadata"]["metadata"]
    nt = len(run.info["times"])
    arrays = {}
    for variable in FIELDS.values():
        node = meta[variable]
        attrs = node["attributes"]
        array = Array(Store(run.layout_location("ts")), variable, json.dumps(node),
                      scale_factor=attrs["scale_factor"], fill_value=attrs["_FillValue"])
        arrays[variable] = np.asarray(array.read_raw([(0, nt, 1), (640, 768, 1), (512, 640, 1)])).view(np.float32).reshape(nt, 128, 128)
        print("Source loaded:", variable, flush=True)
    info = {"root": X3D_ROOT, "run": latest, "model_run": run.info["model_run"],
            "times": run.info["times"], "source_xy_origin": [512, 640],
            "shape_tyx": [nt, 128, 128], "scales": run.info["scales"]}
    np.savez(archive, **arrays)
    provenance.write_text(json.dumps(info, indent=2))
    return arrays, info


def main():
    from x3d._core import Array, Store
    from x3d_publisher.convert import write
    from x3d_publisher.model import Model
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(__file__).parent / "runs/layout_experiment")
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    if args.repeats < 1 or args.workers < 1:
        parser.error("positive repeats and workers required")
    os.environ["X3D_THREADS"] = str(args.workers)
    os.environ["X3D_COALESCE_MAX_BYTES"] = str(8 * 1024 * 1024)
    os.environ.pop("X3D_COALESCE_GAP_BYTES", None)
    args.output.mkdir(parents=True, exist_ok=True)
    values, info = source_subset(args.output)
    nt = info["shape_tyx"][0]
    model = Model(name="norkyst_subset", vars=list(values), ov_vars=[], url="local",
                  scales={v: info["scales"][v] for v in values}, y_dim="Y", x_dim="X")
    dataset = xr.Dataset({v: (("time", "Y", "X"), data) for v, data in values.items()})
    root = args.output / "stores"
    metadata, sizes = {}, {}
    for name, shape in LAYOUTS.items():
        target = root / name
        configured = dataclasses.replace(model, ts_chunk_shape=shape,
                                         ts_shard_shape=(192, 128, 128) if shape else None)
        if not (target / "zarr.json").exists():
            chunks, shards = configured.ts_layout(nt)
            write(dataset.copy(deep=False), target, chunks, configured, shards)
        metadata[name] = json.loads((target / "zarr.json").read_text())["consolidated_metadata"]["metadata"]
        sizes[name] = sum(p.stat().st_size for p in target.rglob("*") if p.is_file())
        print("Store ready:", name, sizes[name], flush=True)
    traffic = Traffic(args.workers)
    server = serve(root, traffic, args.workers)
    url = f"http://127.0.0.1:{server.server_port}"
    rows = []
    try:
        for delay in (0, 50):
            server.delay_ms = delay
            for repeat in range(args.repeats):
                jobs = [(case, name, gap) for case in SELECTIONS for name in LAYOUTS for gap in (None, 0, 65536, 262144)]
                random.Random(100+repeat).shuffle(jobs)
                for case, layout, gap in jobs:
                    if gap is None:
                        os.environ.pop("X3D_COALESCE_GAP_BYTES", None)
                    else:
                        os.environ["X3D_COALESCE_GAP_BYTES"] = str(gap)
                    t, y, x = SELECTIONS[case]
                    selection = [(t,t+24,1),(y,y+60,1),(x,x+60,1)]
                    def read(variable):
                        node = metadata[layout][variable]
                        array = Array(Store(f"{url}/{layout}"), variable, json.dumps(node),
                                      scale_factor=node["attributes"]["scale_factor"], fill_value=-32768)
                        return variable, np.asarray(array.read_raw(selection)).view(np.float32).reshape(24,60,60)
                    def operation():
                        with concurrent.futures.ThreadPoolExecutor(args.workers) as pool:
                            return dict(pool.map(read, values))
                    decoded, measurement = timed(traffic, operation)
                    for variable, array in decoded.items():
                        np.testing.assert_array_equal(array, values[variable][t:t+24,y:y+60,x:x+60])
                    rows.append({"delay_ms_per_request":delay,"repeat":repeat,"selection":case,
                                 "layout":layout,"gap_bytes":gap,**measurement})
                    print(delay, repeat+1, case, layout, gap, round(measurement["elapsed_ms"],1), measurement["requests"], flush=True)
        groups = {}
        for row in rows:
            key = (row["delay_ms_per_request"],row["selection"],row["layout"],row["gap_bytes"])
            groups.setdefault(key,[]).append(row)
        summary = [{"delay_ms_per_request":delay,"selection":case,"layout":layout,"gap_bytes":gap,
                    "median_ms":statistics.median(r["elapsed_ms"] for r in group),
                    "median_requests":statistics.median(r["requests"] for r in group),
                    "median_bytes":statistics.median(r["response_body_bytes"] for r in group)}
                   for (delay,case,layout,gap),group in groups.items()]
        result = {"source":info,"repeats":args.repeats,"workers":args.workers,"stored_bytes":sizes,
                  "selections_tyx":SELECTIONS,"summary":summary,"measured_reads":len(rows),
                  "validation":"Every decoded array equals its source selection exactly, including NaNs.",
                  "limitations":["Same local server and warm OS page cache; 50 ms delay is simulated, not a live WAN measurement.",
                                 "Fresh Array objects per read; no decoded cache or warm shard-index cache.",
                                 "Spatial subset preserves real values but excludes the full model grid."]}
        (args.output / "results.json").write_text(json.dumps(result,indent=2)+"\n")
        (args.output / "measurements.json").write_text(json.dumps(rows,indent=2)+"\n")
        print("Completed",len(rows),"validated reads",flush=True)
    finally:
        os.environ.pop("X3D_COALESCE_GAP_BYTES", None)
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
