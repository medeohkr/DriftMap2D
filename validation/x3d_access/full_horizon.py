"""Compare partial-time reads from identical 169-hour stores on real R2."""
import argparse
import concurrent.futures
import dataclasses
import hashlib
import json
import os
import random
import statistics
from pathlib import Path

import numpy as np
import requests
import xarray as xr

from benchmark import FIELDS, HEADERS, TILE_ROOT, X3D_ROOT, Traffic, forwarding_server, timed
from r2_calibrated import check_tiles
from three_day import RUN, START, ORIGIN, LAYOUTS, dump, manifest, publish, tile_read

PREFIX = "experiments/x3d-bench/20261129-full169-v1"
PUBLIC = "https://tiles.driftmap2d.com/"+PREFIX
PREFIX32 = "experiments/x3d-bench/20261129-full169-32-v1"
SHAPE = (169,256,384)
CASES = {"aligned":(512,640,60,60), "cross_boundaries":(565,693,60,60),
         "trajectory_corridor":(562,690,274,107)}
WINDOWS = {"24h_aligned":(48,24), "24h_offset":(61,24), "73h":(48,73), "169h":(0,169)}


def prepare(root, add32=False):
    from x3d._core import Array,Store
    from x3d.backend import open_run
    from x3d_publisher.convert import write
    from x3d_publisher.model import Model
    root.mkdir(parents=True,exist_ok=True)
    baseline=manifest()
    run=open_run(X3D_ROOT,run=RUN)
    if run.info["model_run"]!=START or len(run.info["times"])!=169:
        raise ValueError("Unexpected source forecast")
    public="https://tiles.driftmap2d.com/"+(PREFIX32 if add32 else PREFIX)
    info={"source_root":X3D_ROOT,"run":RUN,"model_run":START,"times":run.info["times"],
          "source_xy_origin":list(ORIGIN),"shape_tyx":list(SHAPE),"scales":run.info["scales"],
          "public_root":public,"scope":"Full 169-hour regional forcing; time-series layouts only"}
    archive=root/"source.npz"
    cached=root.parent/"full169"
    if add32 and not archive.exists() and (cached/"source.npz").exists():
        cached_info=json.loads((cached/"source.json").read_text())
        if {k:v for k,v in cached_info.items() if k!='public_root'}!={k:v for k,v in info.items() if k!='public_root'}:
            raise ValueError("Existing 169-hour source differs")
        import shutil
        shutil.copyfile(cached/"source.npz",archive)
        dump(root/"source.json",info)
    if archive.exists():
        if json.loads((root/"source.json").read_text())!=info:raise ValueError("Cached source provenance differs")
        values=dict(np.load(archive))
    else:
        values={}
        metadata=run.metas["ts"]["consolidated_metadata"]["metadata"]
        for v in FIELDS.values():
            node=metadata[v]
            array=Array(Store(run.layout_location("ts")),v,json.dumps(node),
                        scale_factor=node["attributes"]["scale_factor"],fill_value=-32768)
            values[v]=np.asarray(array.read_raw([(0,169,1),(640,896,1),(512,896,1)])).view(np.float32).reshape(SHAPE)
            print("Acquired",v,flush=True)
        np.savez(archive,**values)
        dump(root/"source.json",info)
    target=root/"publish";target.mkdir(exist_ok=True)
    dump(target/"source.json",info)
    dump(root/"baseline-manifest.json",baseline)
    dataset=xr.Dataset({v:(("time","Y","X"),a) for v,a in values.items()})
    model=Model(name="full169_bench",vars=list(values),ov_vars=[],url="local",
                scales={v:info["scales"][v] for v in values},y_dim="Y",x_dim="X")
    layouts={"24x32x32":(24,32,32)} if add32 else LAYOUTS
    for name,shape in layouts.items():
        configured=dataclasses.replace(model,ts_chunk_shape=shape,ts_shard_shape=(192,128,128) if shape else None)
        store=target/name
        if not (store/"zarr.json").exists():
            chunks,shards=configured.ts_layout(169)
            write(dataset.copy(deep=False),store,chunks,configured,shards)
        print("Prepared",name,sum(p.stat().st_size for p in store.rglob("*") if p.is_file()),flush=True)
    manifest()
    inventory=[{"path":p.relative_to(target).as_posix(),"bytes":p.stat().st_size,
                "sha256":hashlib.sha256(p.read_bytes()).hexdigest()} for p in sorted(target.rglob("*"))
               if p.is_file() and p.name!="inventory.json"]
    dump(target/"inventory.json",{"prefix":PREFIX32 if add32 else PREFIX,"objects":inventory})


def bench(root,repeats,add32=False):
    from x3d._core import Array,Store
    public="https://tiles.driftmap2d.com/"+(PREFIX32 if add32 else PREFIX)
    def get(path,base=public):
        r=requests.get(base+"/"+path+"?published=1",headers=HEADERS,timeout=60)
        r.raise_for_status();return r.json()
    inventory=get("inventory.json")
    if inventory["prefix"]!=(PREFIX32 if add32 else PREFIX):raise ValueError("Wrong published prefix")
    dump(root/"public-inventory.json",inventory)
    info=get("source.json")
    if info!=json.loads((root/"source.json").read_text()):raise ValueError("Published source differs")
    layouts={**LAYOUTS,**({"24x32x32":(24,32,32)} if add32 else {})}
    roots={layout:(public if layout=='24x32x32' else PUBLIC) for layout in layouts}
    if add32:
        original=get('source.json',PUBLIC)
        if {k:v for k,v in original.items() if k!='public_root'}!={k:v for k,v in info.items() if k!='public_root'}:
            raise ValueError("Published comparison layouts have different sources")
    metadata={layout:get(layout+"/zarr.json",roots[layout])["consolidated_metadata"]["metadata"] for layout in layouts}
    source=dict(np.load(root/"source.npz"))
    before=manifest()
    traffic=Traffic(4)
    server=forwarding_server({"tiles":TILE_ROOT,**{layout:base for layout,base in roots.items()}},traffic)
    proxy=f"http://127.0.0.1:{server.server_port}"
    rows=[]
    try:
        for repeat in range(repeats):
            jobs=[(case,window,layout) for case in CASES for window in WINDOWS for layout in layouts]
            # The older daily tiles need not share the current forecast cycle.
            # Compare NKT1 only in the verified current-cycle forecast window.
            jobs += [(case,window,"tiles") for case in CASES for window in WINDOWS if window!="169h"]
            random.Random(500+repeat).shuffle(jobs)
            for case,window,layout in jobs:
                x,y,width,height=CASES[case];t,nt=WINDOWS[window]
                lx,ly=x-ORIGIN[0],y-ORIGIN[1]
                expected={v:a[t:t+nt,ly:ly+height,lx:lx+width] for v,a in source.items()}
                selected={**info,"times":info["times"][t:t+nt]}
                def operation():
                    if layout=="tiles":return tile_read(proxy,selected,x,y,width,height)
                    def read(v):
                        node=metadata[layout][v]
                        array=Array(Store(f"{proxy}/{layout}/{layout}"),v,json.dumps(node),
                                    scale_factor=node["attributes"]["scale_factor"],fill_value=-32768)
                        a=np.asarray(array.read_raw([(t,t+nt,1),(ly,ly+height,1),(lx,lx+width,1)])).view(np.float32).reshape(nt,height,width)
                        return v,a
                    with concurrent.futures.ThreadPoolExecutor(4) as pool:return dict(pool.map(read,FIELDS.values()))
                arrays,measurement=timed(traffic,operation)
                if layout=="tiles":check_tiles(arrays,expected,info)
                else:
                    for v,a in arrays.items():np.testing.assert_array_equal(a,expected[v])
                rows.append({"repeat":repeat,"case":case,"window":window,"layout":layout,**measurement})
                dump(root/"measurements.json",rows)
                print(repeat+1,case,window,layout,round(measurement["elapsed_ms"],1),measurement["requests"],measurement["response_body_bytes"],flush=True)
        if manifest()!=before:raise RuntimeError("Manifest changed during measurement")
    finally:server.shutdown();server.server_close()
    groups={}
    for row in rows:groups.setdefault((row["case"],row["window"],row["layout"]),[]).append(row)
    summary=[{"case":k[0],"window":k[1],"layout":k[2],"median_ms":statistics.median(r["elapsed_ms"] for r in rs),
              "requests":rs[0]["requests"],"bytes":rs[0]["response_body_bytes"],
              "cache_status_counts":[r["cf_cache_status_counts"] for r in rs]} for k,rs in groups.items()]
    dump(root/"results.json",{"source":info,"repeats":repeats,"workers":4,"cases_xywh":CASES,"windows_start_count":WINDOWS,
         "results":summary,"layout_roots":roots,"inner_shapes_tyx":layouts,"coalescing_gap_bytes":0,"coalescing_max_bytes":8*1024*1024,
         "method":"Actual HTTP via shared four-session proxy; metadata excluded; fresh client arrays/index caches per read; CDN state observed, not controlled. All layouts retain all 169 hours. Legacy inner/shard shape (169,16,16)/(169,128,128); custom inner shapes recorded separately, shards (192,128,128). No native x3d simulation integration. NKT1 omitted for 169h because historical daily tiles may have a different source cycle."})


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("prepare","publish","bench"))
    p.add_argument("--output",type=Path)
    p.add_argument("--add32",action="store_true",help="Publish only new 32-cell layout; benchmark it alongside existing layouts")
    p.add_argument("--repeats",type=int,default=5)
    a=p.parse_args()
    if a.output is None:a.output=Path(__file__).parent/"runs"/("full169_32" if a.add32 else "full169")
    if a.repeats<1:p.error("Positive repeats required")
    os.environ.update(X3D_THREADS="4",X3D_COALESCE_GAP_BYTES="0",X3D_COALESCE_MAX_BYTES=str(8*1024*1024))
    if a.mode=="prepare":prepare(a.output,a.add32)
    elif a.mode=="publish":publish(a.output,prefix=PREFIX32 if a.add32 else PREFIX)
    else:bench(a.output,a.repeats,a.add32)
