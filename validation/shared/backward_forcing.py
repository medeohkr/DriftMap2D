"""Matched local CF/PRT3 fields for offline backward reference comparisons."""
import json
import struct
from datetime import datetime, timedelta
from pathlib import Path

EARLIER = datetime(2026, 12, 30)
LATER = datetime(2027, 1, 1)


def generate(directory):
    import numpy as np
    import xarray as xr

    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    coordinates = np.arange(121, dtype=np.float32) / 12
    x, y = np.meshgrid(coordinates, coordinates)
    # Quantize both references to the same source samples. Spatial and temporal
    # variation catches wrong RK stage times and wrong daily tiles in reverse.
    u = np.stack([(.25 + h / 192 + (y - 5) / 32) for h in range(49)]).astype('<f2')
    v = np.stack([(.125 + h / 384 + (x - 5) / 64) for h in range(49)]).astype('<f2')
    shape = u.shape
    fields = {"x_sea_water_velocity": u.astype('f4'), "y_sea_water_velocity": v.astype('f4'),
              "x_wind": np.full(shape, 5, dtype='f4'), "y_wind": np.full(shape, 2, dtype='f4'),
              "sea_water_temperature": np.full(shape, 288, dtype='f4')}
    dataset = xr.Dataset({name: (("time", "latitude", "longitude"), values,
                          {"standard_name": name, "units": "K" if name == "sea_water_temperature" else "m s-1"})
                          for name, values in fields.items()}, coords={
        "time": np.array([np.datetime64(EARLIER + timedelta(hours=h)) for h in range(49)]),
        "longitude": ("longitude", coordinates, {"standard_name": "longitude", "units": "degrees_east"}),
        "latitude": ("latitude", coordinates, {"standard_name": "latitude", "units": "degrees_north"})})
    source = directory / "forcing.nc"
    dataset.to_netcdf(source)
    dataset.close()
    for day in range(2):
        target = directory / "tiles" / (EARLIER + timedelta(days=day)).strftime("%Y/%m/%d")
        target.mkdir(parents=True, exist_ok=True)
        with (target / "018_008.bin").open('wb') as stream:
            stream.write(b'PRT3' + struct.pack('<4f4If', 0, 0, 0, 0, 25, 121, 121, 1, 0))
            for h in range(day * 24, day * 24 + 25):
                stream.write(u[h].tobytes()); stream.write(v[h].tobytes())
            stream.write(struct.pack('<3I', 41, 41, 5))
            for _ in range(5):
                for value in (5, 2, 288):
                    stream.write(np.full((41, 41), value, dtype='<f2').tobytes())
    land = directory / "landmask"
    (land / "polygons").mkdir(parents=True, exist_ok=True)
    (land / "landmask_018_009.bin").write_bytes(struct.pack('<4I', 2400, 2400, 12346, 0))
    polygon = {"version": 1, "tile_index": [18, 9], "cell_size": .25, "cells": [[] for _ in range(1600)]}
    # A valid single-segment Zstandard frame with one raw block. Avoid requiring
    # a compressor package just to write this tiny, all-water test fixture.
    payload = b'LMP1' + json.dumps(polygon).encode()
    assert len(payload) < 128 * 1024
    frame = b'\x28\xb5\x2f\xfd\xa0' + struct.pack('<I', len(payload))
    frame += ((len(payload) << 3) | 1).to_bytes(3, 'little') + payload
    (land / "polygons/landmask_018_009.bin.zst").write_bytes(frame)
    return source, directory / "tiles", land
