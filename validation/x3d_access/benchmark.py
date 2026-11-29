"""Compare real NKT1 tiles with the real x3d Rust reader on identical samples.

A local, non-caching forwarding server measures actual HTTP request bodies for
both readers. No fixture, data upload, or production configuration is changed.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import importlib.metadata
import json
import os
import platform
import random
import queue
import socket
import statistics
import struct
import threading
import time
from collections import Counter
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import requests
import zstandard as zstd

TILE_ROOT = "https://tiles.driftmap2d.com/norkyst"
X3D_ROOT = "https://rgw.met.no/079d3efebae2494db2a13c49766989ab:norkyst800m-v3/norkyst800"
HEADERS = {"Origin": "https://driftmap2d.com", "User-Agent": "DriftMap2D-x3dBench/1.0", "Accept-Encoding": "identity"}
FIELDS = {"u": "u_eastward", "v": "v_northward", "wind_u": "Uwind_eastward",
          "wind_v": "Vwind_northward", "temperature_k": "temperature"}
CASES = {"interior": (520, 650), "cross_boundaries": (100, 100)}


class Traffic:
    def __init__(self, workers):
        self.lock = threading.Lock()
        self.sessions = queue.LifoQueue()
        for _ in range(workers):
            self.sessions.put(requests.Session())
        self.captured = {}
        self.replay = False
        self.rows = []
        self.active = self.peak = 0

    def reset(self):
        with self.lock:
            if self.active:
                raise RuntimeError("previous requests are still running")
            self.rows = []
            self.peak = 0

    def snapshot(self):
        with self.lock:
            rows = list(self.rows)
            return {"requests": len(rows), "response_body_bytes": sum(r["bytes"] for r in rows),
                    "range_requests": sum(r["range"] is not None for r in rows),
                    "peak_in_flight": self.peak,
                    "status_counts": dict(Counter(str(r["status"]) for r in rows)),
                    "cf_cache_status_counts": dict(Counter(r["cf_cache_status"] for r in rows if r["cf_cache_status"])),
                    "responses": rows}


def forwarding_server(roots, traffic):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def setup(self):
            super().setup()
            # Avoid adding TCP delayed-ACK latency to small range responses.
            self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)

        def log_message(self, *_):
            pass

        def handle(self):
            try:
                super().handle()
            except (ConnectionResetError, ConnectionAbortedError):
                pass  # A native prefetch client may close an idle keepalive.

        def do_GET(self):
            prefix, _, suffix = self.path.lstrip("/").partition("/")
            if prefix not in roots:
                self.send_error(404)
                return
            upstream = roots[prefix] + "/" + suffix
            headers = dict(HEADERS)
            byte_range = self.headers.get("Range")
            if byte_range:
                headers["Range"] = byte_range
            start = time.perf_counter()
            with traffic.lock:
                traffic.active += 1
                traffic.peak = max(traffic.peak, traffic.active)
            try:
                key = (self.path, byte_range)
                if traffic.replay:
                    with traffic.lock:
                        status, response_headers, body = traffic.captured[key]
                else:
                    session = traffic.sessions.get()
                    try:
                        response = session.get(upstream, headers=headers, timeout=90)
                        body, status = response.content, response.status_code
                        response_headers = requests.structures.CaseInsensitiveDict(response.headers)
                        with traffic.lock:
                            traffic.captured[key] = (status, response_headers, body)
                    finally:
                        traffic.sessions.put(session)
                row = {"path": self.path, "range": byte_range, "status": status,
                       "bytes": len(body), "upstream_ms": (time.perf_counter() - start) * 1000,
                       "cf_cache_status": response_headers.get("CF-Cache-Status"),
                       "etag": response_headers.get("ETag"),
                       "last_modified": response_headers.get("Last-Modified"),
                       "content_range": response_headers.get("Content-Range")}
                self.send_response(status)
                self.send_header("Content-Length", str(len(body)))
                for name in ("Content-Type", "Content-Range", "Accept-Ranges"):
                    if name in response_headers:
                        self.send_header(name, response_headers[name])
                self.end_headers()
                self.wfile.write(body)
                self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                # The native engine cancels speculative prefetches on exit. The
                # upstream body was already downloaded and remains traffic.
                row["client_disconnected"] = True
            except Exception as error:
                body = str(error).encode()
                row = {"path": self.path, "range": byte_range, "status": 502,
                       "bytes": 0, "error": str(error), "cf_cache_status": None}
                self.send_response(502)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            finally:
                with traffic.lock:
                    traffic.rows.append(row)
                    traffic.active -= 1

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def get_json(url):
    response = requests.get(url, headers=HEADERS, timeout=60)
    response.raise_for_status()
    return response.json()


def timed(traffic, operation):
    traffic.reset()
    start = time.perf_counter()
    result = operation()
    elapsed = (time.perf_counter() - start) * 1000
    # wfile.flush and client completion may precede the proxy's finally block.
    deadline = time.monotonic() + 5
    while traffic.active and time.monotonic() < deadline:
        time.sleep(0.001)
    if traffic.active:
        raise RuntimeError("request accounting did not settle")
    return result, {"elapsed_ms": elapsed, **traffic.snapshot()}


class Tiles:
    def __init__(self, root, workers):
        self.root, self.workers = root, workers
        self.manifest = get_json(root + "/manifest.json")

    def read(self, case, timestamps, fields):
        x, y = CASES[case]
        output = {name: np.full((24, 60, 60), np.nan, dtype=np.float32) for name in fields}
        core = self.manifest["grid"]["core_cells"]
        halo = self.manifest["grid"]["halo_cells"]
        requests_by_day = {}
        # Each timestamp belongs to its UTC day, even where daily tiles overlap.
        for index, stamp in enumerate(timestamps):
            date = datetime.fromtimestamp(stamp, timezone.utc).strftime("%Y-%m-%d")
            requests_by_day.setdefault(date, []).append((index, stamp))
        jobs = [(date, col, row) for date in requests_by_day
                for col in range(x // core, (x + 59) // core + 1)
                for row in range(y // core, (y + 59) // core + 1)]

        def load(job):
            date, col, row = job
            url = f"{self.root}/{date.replace('-', '/')}/{col:03}_{row:03}.bin"
            response = requests.get(url, timeout=90)
            response.raise_for_status()
            raw = zstd.ZstdDecompressor().decompress(response.content, max_output_size=8_000_000)
            if raw[:4] != b"NKT1":
                raise ValueError("not an NKT1 tile")
            length, = struct.unpack_from("<I", raw, 4)
            header = json.loads(raw[8:8 + length])
            if header["tile_index"] != [col, row] or header["fields"] != list(FIELDS):
                raise ValueError("unexpected tile layout")
            expected_day = next(d for d in self.manifest["days"] if d["date"] == date)
            if header["timestamps"] != expected_day["timestamps"]:
                raise ValueError("tile disagrees with the pinned manifest")
            # Decode all five fields, matching the production loader, then subset.
            values = np.frombuffer(raw, dtype="<f2", offset=8 + length).astype(np.float32)
            values = values.reshape((5, *header["shape"]))
            x0, x1 = max(x, col * core), min(x + 60, (col + 1) * core)
            y0, y1 = max(y, row * core), min(y + 60, (row + 1) * core)
            for output_t, stamp in requests_by_day[date]:
                local_t = header["timestamps"].index(stamp)
                for name in fields:
                    field = header["fields"].index(name)
                    output[name][output_t, y0-y:y1-y, x0-x:x1-x] = values[
                        field, local_t, y0-row*core+halo:y1-row*core+halo,
                        x0-col*core+halo:x1-col*core+halo]

        with concurrent.futures.ThreadPoolExecutor(self.workers) as pool:
            list(pool.map(load, jobs))
        return output, {"tiles": len(jobs)}


class X3d:
    def __init__(self, root, run_id, mode, workers):
        from x3d.backend import open_run
        self.run = open_run(root, run=run_id)
        self.mode, self.workers = mode, workers

    def read(self, case, timestamps, fields):
        from x3d._core import Array, Store
        from x3d.layout import choose
        times = [int(datetime.fromisoformat(t.replace("Z", "+00:00")).timestamp()) for t in self.run.info["times"]]
        time_indices = [times.index(stamp) for stamp in timestamps]
        if time_indices != list(range(time_indices[0], time_indices[0] + 24)):
            raise ValueError("x3d time selection is not contiguous")
        x, y = CASES[case]
        selection = [(time_indices[0], time_indices[-1] + 1, 1), (y, y+60, 1), (x, x+60, 1)]
        layouts = ("ts", "map") if self.mode == "auto" else (self.mode,)
        output, details = {}, {}

        def load(name):
            variable = FIELDS[name]
            arrays = {}
            for layout in layouts:
                meta = self.run.metas[layout]["consolidated_metadata"]["metadata"][variable]
                attrs = meta["attributes"]
                arrays[layout] = Array(Store(self.run.layout_location(layout)), variable, json.dumps(meta),
                                       scale_factor=attrs["scale_factor"], fill_value=attrs["_FillValue"])
            plans = {layout: array.plan(selection) for layout, array in arrays.items()}
            layout = choose(plans) if self.mode == "auto" else self.mode
            raw, profile = arrays[layout].read_profiled(selection)
            values = np.asarray(raw).view(np.float32).reshape(24, 60, 60)
            if name == "temperature_k":
                values = values + np.float32(273.15)
            output[name] = values
            details[name] = {"layout": layout, "plans": plans, "profile": dict(profile)}

        with concurrent.futures.ThreadPoolExecutor(self.workers) as pool:
            list(pool.map(load, fields))
        return output, details


def compare(reference, candidate):
    result = {}
    for name, left in reference.items():
        right = candidate[name]
        valid = np.isfinite(left) & np.isfinite(right)
        delta = np.abs(left[valid] - right[valid])
        result[name] = {"samples": left.size, "valid_fraction": float(np.isfinite(left).mean()),
                        "mask_disagreements": int(np.count_nonzero(np.isfinite(left) != np.isfinite(right))),
                        "max_abs_difference": float(delta.max()) if delta.size else None,
                        "mean_abs_difference": float(delta.mean()) if delta.size else None}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tile-root", default=TILE_ROOT)
    parser.add_argument("--x3d-root", default=X3D_ROOT)
    parser.add_argument("--date", help="UTC day; default is the newest common forecast cycle day")
    parser.add_argument("--repeats", type=int, default=5)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--cases", nargs="+", choices=CASES, default=list(CASES))
    parser.add_argument("--backends", nargs="+", choices=["tiles", "x3d-auto", "x3d-ts", "x3d-map"],
                        default=["tiles", "x3d-auto", "x3d-ts", "x3d-map"])
    parser.add_argument("--output", type=Path, default=Path(__file__).parent / "runs" / "latest")
    args = parser.parse_args()
    if args.repeats < 1 or args.workers < 1 or "tiles" not in args.backends:
        parser.error("positive repeats/workers and the tiles reference backend are required")
    os.environ["X3D_THREADS"] = str(args.workers)
    args.output.mkdir(parents=True, exist_ok=True)
    traffic = Traffic(args.workers)
    server = forwarding_server({"tiles": args.tile_root.rstrip("/"), "x3d": args.x3d_root.rstrip("/")}, traffic)
    local = f"http://127.0.0.1:{server.server_port}"
    try:
        latest = get_json(args.x3d_root + "/latest.json")
        backend, opening = {}, {}
        for name in args.backends:
            if name == "tiles":
                backend[name], opening[name] = timed(traffic, lambda: Tiles(local+"/tiles", args.workers))
            else:
                backend[name], opening[name] = timed(traffic, lambda n=name: X3d(local+"/x3d", latest["run"], n.split("-", 1)[1], args.workers))
        tiles = backend["tiles"]
        x3d_backend = next((b for b in backend.values() if isinstance(b, X3d)), None)
        if x3d_backend is None:
            raise ValueError("at least one x3d backend is required")
        info = x3d_backend.run.info
        tile_cycle = tiles.manifest["grid"]["source_forecast_reference_time"]
        if datetime.fromisoformat(tile_cycle) != datetime.fromisoformat(info["model_run"].replace("Z", "+00:00")):
            raise ValueError("forecast cycles differ; choose a matching run before benchmarking")
        if tiles.manifest["grid"]["grid_shape"] != [info["ny"], info["nx"]]:
            raise ValueError("grid shapes differ")
        if tiles.manifest["grid"]["projection"]["proj4"] != info["crs"]["proj4"]:
            raise ValueError("grid projections differ")
        date = args.date or tile_cycle[:10]
        stamp = int(datetime.fromisoformat(date).replace(tzinfo=timezone.utc).timestamp())
        timestamps = [stamp + 3600*i for i in range(24)]
        # Check axis coordinates too; equal shapes alone do not establish equal cells.
        from x3d._core import Array, Store
        for axis, size, origin in [("X", info["nx"], tiles.manifest["grid"]["grid_origin_m"][0]),
                                   ("Y", info["ny"], tiles.manifest["grid"]["grid_origin_m"][1])]:
            meta = x3d_backend.run.metas["ts"]["consolidated_metadata"]["metadata"][axis]
            array = Array(Store(x3d_backend.run.layout_location("ts")), axis, json.dumps(meta))
            coords = np.asarray(array.read_raw([(0, size, 1)])).view(meta["data_type"])
            if not np.allclose(coords, origin + np.arange(size)*800, rtol=0, atol=0.01):
                raise ValueError(f"{axis} coordinates differ")
        environment = {"utc": datetime.now(timezone.utc).isoformat(), "platform": platform.platform(),
                       "python": platform.python_version(), "cpu_count": os.cpu_count(),
                       "packages": {p: importlib.metadata.version(p) for p in ["numpy", "requests", "zstandard", "x3d"]},
                       "x3d_install": json.loads(importlib.metadata.distribution("x3d").read_text("direct_url.json") or "{}")}
        metadata = {"tile_root": args.tile_root, "x3d_root": args.x3d_root, "x3d_run": latest["run"],
                    "forecast_reference_time": tile_cycle, "date": date, "timestamps": timestamps,
                    "sample_shape_tyx": [24, 60, 60], "cases_xy_origin": {c: CASES[c] for c in args.cases},
                    "workers": args.workers, "repeats": args.repeats, "environment": environment,
                    "tile_manifest": tiles.manifest, "x3d_dataset": info,
                    "x3d_array_metadata": x3d_backend.run.metas}
        (args.output/"metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
        measurements, reference, comparisons = [], {}, {}
        group_fields = {"current_u": ["u"], "all_five": list(FIELDS)}
        rng = random.Random(42)
        for phase in ("network", "local_replay"):
            traffic.replay = phase == "local_replay"
            for repeat in range(args.repeats):
                jobs = [(case, group, name) for case in args.cases for group in group_fields for name in args.backends]
                rng.shuffle(jobs)
                for case, group, name in jobs:
                    (values, details), measurement = timed(traffic, lambda: backend[name].read(case, timestamps, group_fields[group]))
                    record = {"phase": phase, "repeat": repeat, "case": case, "fields": group, "backend": name,
                              "useful_float32_bytes": sum(a.nbytes for a in values.values()),
                              "reader_details": details, **measurement}
                    measurements.append(record)
                    key = (case, group)
                    if phase == "network":
                        if name == "tiles":
                            reference[key] = values
                        for field, array in values.items():
                            np.save(args.output/f"{case}_{group}_{name}_{field}.npy", array)
                    else:
                        for field, array in values.items():
                            original = np.load(args.output/f"{case}_{group}_{name}_{field}.npy")
                            if not np.array_equal(original, array, equal_nan=True):
                                raise ValueError("local replay differs from network output")
                    print(f"{phase:12} {repeat+1}/{args.repeats} {case:17} {group:9} {name:9}: {measurement['elapsed_ms']:8.1f} ms  {measurement['response_body_bytes']:9,d} bytes  {measurement['requests']:3} requests", flush=True)
                    (args.output/"measurements.json").write_text(json.dumps(measurements, indent=2), encoding="utf-8")
        for case in args.cases:
            for group, fields in group_fields.items():
                for name in args.backends:
                    values = {f: np.load(args.output/f"{case}_{group}_{name}_{f}.npy") for f in fields}
                    comparisons[f"{case}/{group}/{name}"] = compare(reference[(case, group)], values)
        if get_json(args.tile_root + "/manifest.json") != tiles.manifest:
            raise ValueError("tile manifest changed during benchmark; rerun against a stable cycle")
        summaries = []
        for phase in ("network", "local_replay"):
            for case in args.cases:
                for group in group_fields:
                    for name in args.backends:
                        rows = [m for m in measurements if (m["phase"],m["case"],m["fields"],m["backend"]) == (phase,case,group,name)]
                        summaries.append({"phase": phase, "case": case, "fields": group, "backend": name,
                                          "median_ms": statistics.median(r["elapsed_ms"] for r in rows),
                                          "min_ms": min(r["elapsed_ms"] for r in rows), "max_ms": max(r["elapsed_ms"] for r in rows),
                                          "median_bytes": statistics.median(r["response_body_bytes"] for r in rows),
                                          "median_requests": statistics.median(r["requests"] for r in rows)})
        result = {"summary": summaries, "opening": opening, "value_comparisons": comparisons}
        (args.output/"results.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        print(json.dumps(summaries, indent=2))
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
