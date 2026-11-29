"""Publish and measure an isolated, real-data 72-hour NorKyst forcing window.

This measures data access, not an x3d-backed Proteus integration. The separate
native trajectory run verifies that the published spatial extent is sufficient.
"""
import argparse
import concurrent.futures
import dataclasses
import hashlib
import json
import os
import random
import statistics
import struct
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import requests
import xarray as xr
import zstandard as zstd

from benchmark import FIELDS, HEADERS, TILE_ROOT, X3D_ROOT, Traffic, forwarding_server, timed
from r2_calibrated import check_tiles

RUN = "20261129T063634Z"
START = "2026-11-29T00:00:00Z"
PREFIX = "experiments/x3d-bench/20261129-three-day-v2"
PUBLIC = "https://tiles.driftmap2d.com/" + PREFIX
ORIGIN = (512, 640)
SHAPE = (73, 256, 384)
LAYOUTS = {"legacy": None, "24x64x64": (24, 64, 64), "24x128x128": (24, 128, 128)}
CASES = {"interior": (520, 650, 60, 60), "cross_boundaries": (565, 693, 60, 60),
         "chunk_aligned": (512, 640, 60, 60)}


def dump(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def manifest():
    response = requests.get(TILE_ROOT + "/manifest.json", headers=HEADERS, timeout=60)
    response.raise_for_status()
    result = response.json()
    if datetime.fromisoformat(result["grid"]["source_forecast_reference_time"]) != datetime.fromisoformat(START.replace("Z", "+00:00")):
        raise RuntimeError("The live tiles have changed forecast cycle; select a new matching source run")
    return result


def prepare(root):
    from x3d._core import Array, Store
    from x3d.backend import open_run
    from x3d_publisher.convert import write
    from x3d_publisher.model import Model

    root.mkdir(parents=True, exist_ok=True)
    baseline = manifest()
    run = open_run(X3D_ROOT, run=RUN)
    if run.info["model_run"] != START:
        raise RuntimeError("Unexpected x3d forecast cycle")
    start = run.info["times"].index(START)
    times = run.info["times"][start:start+73]
    stamps = [datetime.fromisoformat(t.replace("Z", "+00:00")).timestamp() for t in times]
    if len(times) != 73 or np.any(np.diff(stamps) != 3600):
        raise RuntimeError("Need 73 contiguous hourly samples")
    info = {"source_root": X3D_ROOT, "run": RUN, "model_run": START,
            "times": times, "source_xy_origin": list(ORIGIN), "shape_tyx": list(SHAPE),
            "scales": run.info["scales"], "public_root": PUBLIC,
            "scope": "Regional 72-hour forcing data; no landmask or production x3d engine integration"}
    archive = root / "source.npz"
    if archive.exists():
        if json.loads((root/"source.json").read_text()) != info:
            raise RuntimeError("Cached source provenance differs")
        values = dict(np.load(archive))
    else:
        values = {}
        meta = run.metas["ts"]["consolidated_metadata"]["metadata"]
        for variable in FIELDS.values():
            node = meta[variable]
            array = Array(Store(run.layout_location("ts")), variable, json.dumps(node),
                          scale_factor=node["attributes"]["scale_factor"], fill_value=-32768)
            values[variable] = np.asarray(array.read_raw([(start,start+73,1),
                (ORIGIN[1],ORIGIN[1]+SHAPE[1],1),(ORIGIN[0],ORIGIN[0]+SHAPE[2],1)])).view(np.float32).reshape(SHAPE)
            print("Acquired", variable, flush=True)
        np.savez(archive, **values)
        dump(root/"source.json", info)
    target = root/"publish"
    target.mkdir(exist_ok=True)
    dump(target/"source.json", info)
    dump(root/"baseline-manifest.json", baseline)
    dataset = xr.Dataset({v: (("time","Y","X"), data) for v,data in values.items()})
    model = Model(name="three_day_bench", vars=list(values), ov_vars=[], url="local",
                  scales={v: info["scales"][v] for v in values}, y_dim="Y", x_dim="X")
    for name, shape in LAYOUTS.items():
        configured = dataclasses.replace(model, ts_chunk_shape=shape,
                                         ts_shard_shape=(96,128,128) if shape else None)
        store = target/name
        if not (store/"zarr.json").exists():
            chunks, shards = configured.ts_layout(73)
            write(dataset.copy(deep=False),store,chunks,configured,shards)
        print("Prepared",name,sum(p.stat().st_size for p in store.rglob("*") if p.is_file()),flush=True)
    manifest()
    inventory = [{"path": p.relative_to(target).as_posix(), "bytes":p.stat().st_size,
                  "sha256":hashlib.sha256(p.read_bytes()).hexdigest()}
                 for p in sorted(target.rglob("*")) if p.is_file() and p.name != "inventory.json"]
    dump(target/"inventory.json", {"prefix": PREFIX, "objects":inventory})


def publish(root, prefix=PREFIX):
    import boto3
    from botocore.config import Config
    target = root/"publish"
    inventory = json.loads((target/"inventory.json").read_text())
    if inventory["prefix"] != prefix or not prefix.startswith("experiments/x3d-bench/"):
        raise RuntimeError("Refusing an unexpected upload prefix")
    client = boto3.client("s3", endpoint_url=f"https://{os.environ['ACCOUNT_ID']}.r2.cloudflarestorage.com",
                          aws_access_key_id=os.environ["ACCESS_KEY"], aws_secret_access_key=os.environ["SECRET_KEY"],
                          region_name="auto", config=Config(retries={"max_attempts":5}))
    # New isolated objects only. Never alter bucket configuration or delete data.
    for entry in inventory["objects"] + [{"path":"inventory.json"}]:
        path = target/entry["path"]
        body = path.read_bytes()
        key = prefix+"/"+entry["path"]
        try:
            client.put_object(Bucket="driftmap-tiles",Key=key,Body=body,IfNoneMatch="*",
                              ContentType="application/json" if path.suffix==".json" else "application/octet-stream",
                              CacheControl="public, max-age=31536000, immutable")
        except client.exceptions.ClientError as error:
            if error.response["ResponseMetadata"]["HTTPStatusCode"] != 412:
                raise
            # An interrupted run can resume only if existing contents are identical.
            old = client.get_object(Bucket="driftmap-tiles",Key=key)["Body"].read()
            if old != body:
                raise RuntimeError("Existing experiment object differs: "+key) from error
        print("Published",entry["path"],len(body),flush=True)
    dump(root/"publication.json", {"root":"https://tiles.driftmap2d.com/"+prefix,"objects":len(inventory["objects"])+1,
         "bytes":sum(e["bytes"] for e in inventory["objects"]),"completed_utc":datetime.now(timezone.utc).isoformat()})


def tile_read(proxy, info, x, y, width, height):
    """Read all five fields, 73 samples, and the requested spatial window.

    Assign midnight endpoints to the preceding daily tile when available, as
    each daily object contains 25 samples. This avoids an unnecessary fourth day.
    """
    stamps = [int(datetime.fromisoformat(t.replace("Z","+00:00")).timestamp()) for t in info["times"]]
    nt = len(stamps)
    days = {t[:10]:[] for t in info["times"][:-1]}
    for i,stamp in enumerate(stamps):
        day = info["times"][min(i,nt-2)][:10]
        days[day].append((i,stamp))
    output = {v:np.full((nt,height,width),np.nan,dtype=np.float32) for v in FIELDS}
    jobs = [(date,col,row) for date in days for col in range(x//120,(x+width-1)//120+1)
            for row in range(y//120,(y+height-1)//120+1)]
    def load(job):
        date,col,row=job
        r=requests.get(f"{proxy}/tiles/{date.replace('-','/')}/{col:03}_{row:03}.bin",timeout=90)
        r.raise_for_status()
        raw=zstd.ZstdDecompressor().decompress(r.content,max_output_size=8_000_000)
        if raw[:4]!=b"NKT1": raise ValueError("Invalid tile")
        n,=struct.unpack_from("<I",raw,4)
        h=json.loads(raw[8:8+n])
        if h["fields"]!=list(FIELDS) or h["tile_index"]!=[col,row]:raise ValueError("Unexpected tile metadata")
        data=np.frombuffer(raw,dtype="<f2",offset=8+n).astype(np.float32).reshape((5,*h["shape"]))
        x0,x1=max(x,col*120),min(x+width,(col+1)*120)
        y0,y1=max(y,row*120),min(y+height,(row+1)*120)
        for i,stamp in days[date]:
            for f,name in enumerate(FIELDS):
                output[name][i,y0-y:y1-y,x0-x:x1-x]=data[f,h["timestamps"].index(stamp),y0-row*120+1:y1-row*120+1,x0-col*120+1:x1-col*120+1]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:list(pool.map(load,jobs))
    return output


def bench(root, repeats, only_case=None, append=False):
    from x3d._core import Array,Store
    # Earlier publication-status probes can cache a 404. A metadata-only query
    # avoids that negative cache without warming any timed shard/tile requests.
    inventory=requests.get(PUBLIC+"/inventory.json?published=1",headers=HEADERS,timeout=60)
    inventory.raise_for_status();inventory=inventory.json()
    if inventory["prefix"]!=PREFIX:raise ValueError("Wrong published inventory")
    dump(root/"public-inventory.json",inventory)
    info=requests.get(PUBLIC+"/source.json?published=1",headers=HEADERS,timeout=60)
    info.raise_for_status();info=info.json()
    before=manifest()
    source=dict(np.load(root/"source.npz"))
    metadata={}
    for layout in LAYOUTS:
        r=requests.get(PUBLIC+"/"+layout+"/zarr.json?published=1",headers=HEADERS,timeout=60)
        r.raise_for_status();metadata[layout]=r.json()["consolidated_metadata"]["metadata"]
    traffic=Traffic(4)
    server=forwarding_server({"tiles":TILE_ROOT,"x3d":PUBLIC},traffic)
    proxy=f"http://127.0.0.1:{server.server_port}"
    rows=[]
    cases=dict(CASES)
    simulation_path=root/"simulation-results.json"
    if simulation_path.exists():
        simulation=json.loads(simulation_path.read_text())
        lo=np.floor(simulation["grid_xy_min"]).astype(int)-1
        hi=np.ceil(simulation["grid_xy_max"]).astype(int)+2
        cases["trajectory_corridor"]=(int(lo[0]),int(lo[1]),int(hi[0]-lo[0]),int(hi[1]-lo[1]))
    if only_case:
        cases={only_case:cases[only_case]}
    if append:
        rows=json.loads((root/"measurements.json").read_text())
        if any(r["case"] in cases for r in rows):raise ValueError("Append only new benchmark cases")
        previous=json.loads((root/"results.json").read_text())
        if previous["repeats"]!=repeats or previous["source"]!=info:raise ValueError("Cannot append a different experiment")
    try:
        for repeat in range(repeats):
            jobs=[(case,layout,gap) for case in cases for layout in LAYOUTS for gap in (None,0)]
            jobs += [(case,"tiles",None) for case in cases]
            random.Random(200+repeat).shuffle(jobs)
            for case,layout,gap in jobs:
                if gap is None:os.environ.pop("X3D_COALESCE_GAP_BYTES",None)
                else:os.environ["X3D_COALESCE_GAP_BYTES"]=str(gap)
                x,y,width,height=cases[case];lx,ly=x-ORIGIN[0],y-ORIGIN[1]
                if min(lx,ly)<0 or lx+width>SHAPE[2] or ly+height>SHAPE[1]:raise ValueError("Window outside published region")
                expected={v:a[:,ly:ly+height,lx:lx+width] for v,a in source.items()}
                def operation():
                    if layout=="tiles":return tile_read(proxy,info,x,y,width,height)
                    def read(variable):
                        node=metadata[layout][variable]
                        array=Array(Store(f"{proxy}/x3d/{layout}"),variable,json.dumps(node),
                                    scale_factor=node["attributes"]["scale_factor"],fill_value=-32768)
                        return variable,np.asarray(array.read_raw([(0,73,1),(ly,ly+height,1),(lx,lx+width,1)])).view(np.float32).reshape(73,height,width)
                    with concurrent.futures.ThreadPoolExecutor(4) as pool:return dict(pool.map(read,FIELDS.values()))
                arrays,measurement=timed(traffic,operation)
                if layout=="tiles":check_tiles(arrays,expected,info)
                else:
                    for v,a in arrays.items():np.testing.assert_array_equal(a,expected[v])
                row={"repeat":repeat,"case":case,"layout":layout,"gap_bytes":gap,**measurement}
                rows.append(row)
                dump(root/"measurements.json",rows)
                print(repeat+1,case,layout,gap,round(row["elapsed_ms"],1),row["requests"],row["response_body_bytes"],flush=True)
        after=manifest()
        if before!=after:raise RuntimeError("Tile manifest changed during measurements")
    finally:server.shutdown();server.server_close()
    groups={}
    for row in rows:groups.setdefault((row["case"],row["layout"],row["gap_bytes"]),[]).append(row)
    summary=[{"case":key[0],"layout":key[1],"gap_bytes":key[2],
              "median_ms":statistics.median(r["elapsed_ms"] for r in group),
              "requests":group[0]["requests"],"bytes":group[0]["response_body_bytes"],
              "cache_status_counts":[r["cf_cache_status_counts"] for r in group]} for key,group in groups.items()]
    all_cases={**previous["cases_xywh"],**cases} if append else cases
    dump(root/"results.json",{"source":info,"repeats":repeats,"workers":4,"cases_xywh":all_cases,"results":summary,
         "method":"Live HTTP through a shared counting proxy, fresh client-side arrays each trial; CDN cache state recorded, not controlled. All 73 hourly samples, all five fields. Metadata fetched before timing. The trajectory corridor is an offline predownload bounding box derived from the completed native run, not an online fetch trace. Not an end-to-end x3d simulation."})


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("prepare","publish","bench"))
    p.add_argument("--output",type=Path,default=Path(__file__).parent/"runs/three_day_v2")
    p.add_argument("--repeats",type=int,default=5)
    p.add_argument("--case",choices=(*CASES,"trajectory_corridor"))
    p.add_argument("--append",action="store_true",help="Append a new case to the same experiment")
    a=p.parse_args()
    if a.repeats<1:p.error("repeats must be positive")
    os.environ["X3D_THREADS"]="4"
    os.environ["X3D_COALESCE_MAX_BYTES"]=str(8*1024*1024)
    os.environ["X3D_COALESCE_GAP_BYTES"]="0"
    if a.mode=="prepare":prepare(a.output)
    elif a.mode=="publish":publish(a.output)
    else:bench(a.output,a.repeats,a.case,a.append)
