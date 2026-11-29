"""Run the native tile-backed engine and check the published region's coverage."""
import argparse
import json
import subprocess
import time
from pathlib import Path

import numpy as np
from pyproj import Transformer

from benchmark import TILE_ROOT, Traffic, forwarding_server
from three_day import ORIGIN, SHAPE, dump, manifest

PROJECTION = "+proj=stere +lat_0=90 +lat_ts=60 +lon_0=70 +x_0=3369600 +y_0=1844800 +a=6378137 +b=6356752.3142 +units=m +no_defs +type=crs"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(__file__).parent/"runs/three_day_v2")
    parser.add_argument("--executable",type=Path,default=Path("target/cli/proteus.exe"))
    args=parser.parse_args()
    root=args.output.resolve();root.mkdir(parents=True,exist_ok=True)
    before=manifest()
    traffic=Traffic(4)
    server=forwarding_server({"tiles":TILE_ROOT,"land":"https://tiles.driftmap2d.com/roaring_landmask"},traffic)
    proxy=f"http://127.0.0.1:{server.server_port}"
    geographic=Transformer.from_crs(PROJECTION,"EPSG:4326",always_xy=True)
    lon,lat=geographic.transform(565*800,693*800)
    config={"start_date":"2026-11-29 00:00","forcing_model":"norkyst","tracer_type":"generic",
            "tracer_json":{"wind_factor":0.02,"wind_deflection":0},
            "releases":[{"lon":lon,"lat":lat,"radius":500,"schedule":[{"amount":1000,"duration":0}]}],
            "particles":1000,"time_step_minutes":15,"steps":288,"advection":"euler","diffusion":"constant","diffusion_coeffs":[50,0.1],
            "tile_url":proxy+"/tiles","landmask_url":proxy+"/land","output":"centroids.json",
            "particle_output":"particles.jsonl","snapshot_every":1}
    dump(root/"simulation-config.json",config)
    start=time.perf_counter()
    try:
        with (root/"simulation.log").open("w") as log:
            result=subprocess.run([str(args.executable.resolve()),str(root/"simulation-config.json")],stdout=log,stderr=log,timeout=600)
        elapsed=time.perf_counter()-start
        if result.returncode:raise RuntimeError("Native simulation failed; see "+str(root/"simulation.log"))
    finally:
        server.shutdown();server.server_close()
        deadline=time.monotonic()+95
        while traffic.active and time.monotonic()<deadline:time.sleep(0.05)
        if traffic.active:raise RuntimeError("Native traffic accounting did not settle")
    after=manifest()
    if before!=after:raise RuntimeError("Forcing manifest changed during simulation")
    snapshots=[json.loads(line) for line in (root/"particles.jsonl").read_text().splitlines()]
    if len(snapshots)!=289 or snapshots[-1]["time"]!="2026-12-02T00:00:00Z":
        raise RuntimeError("Simulation did not complete all 72 hours")
    positions=np.array([(p["lon"],p["lat"]) for s in snapshots for p in s["particles"]],dtype=np.float64)
    if not np.all(np.isfinite(positions)):raise RuntimeError("Nonfinite trajectory")
    projected=Transformer.from_crs("EPSG:4326",PROJECTION,always_xy=True)
    x,y=np.asarray(projected.transform(positions[:,0],positions[:,1]))/800
    minimum=[float(x.min()),float(y.min())];maximum=[float(x.max()),float(y.max())]
    # Leave an extra cell for bilinear interpolation.
    if not (minimum[0]>=ORIGIN[0]+1 and minimum[1]>=ORIGIN[1]+1 and
            maximum[0]<ORIGIN[0]+SHAPE[2]-2 and maximum[1]<ORIGIN[1]+SHAPE[1]-2):
        raise RuntimeError("Trajectories leave the published data region")
    summary={"engine":"Native Proteus, current NKT1 architecture","steps":288,"particles":1000,
             "hours":72,"wall_seconds":elapsed,"snapshots":len(snapshots),"start":snapshots[0]["time"],
             "end":snapshots[-1]["time"],"grid_xy_min":minimum,"grid_xy_max":maximum,
             "stranded_final":sum(p["stranded"] for p in snapshots[-1]["particles"]),
             "published_region_covers_trajectory":True,"traffic":traffic.snapshot(),
             "limitation":"Coverage validation and native baseline; no x3d engine adapter. Timing includes landmask, output, HTTP and speculative tile prefetch."}
    dump(root/"simulation-results.json",summary)
    print(json.dumps({k:v for k,v in summary.items() if k!="traffic"},indent=2))


if __name__=="__main__":main()
