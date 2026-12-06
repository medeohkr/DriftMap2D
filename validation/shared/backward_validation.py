"""One implementation behind the Generic, Oil and SAR backward validation suites."""
import argparse
import csv
import hashlib
import importlib.metadata
import json
import subprocess
import sys
import time
from datetime import timedelta
from pathlib import Path

from shared.backward_forcing import LATER, generate

ROOT = Path(__file__).resolve().parents[2]
SCHEMES = {"euler": "euler", "rk2": "runge-kutta", "rk4": "runge-kutta4"}


def distance(lon1, lat1, lon2, lat2):
    import numpy as np
    phi1, phi2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((phi2-phi1)/2)**2 + np.cos(phi1)*np.cos(phi2)*np.sin(np.radians(lon2-lon1)/2)**2
    return 6371000 * 2 * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


def build_model(module, scheme):
    import numpy as np
    module_settings = {}
    if module == "generic":
        from opendrift.models.oceandrift import OceanDrift
        model = OceanDrift(loglevel=40)
        properties = {"wind_factor": .02, "wind_deflection": 0}
        extra = {"wind_drift_factor": .02}
        variables = []
    elif module == "oil":
        from opendrift.models.openoil import OpenOil
        from oil.reference import oil_properties
        model = OpenOil(loglevel=40, weathering_model="noaa")
        model.set_oiltype("Generic Medium Crude")
        properties = oil_properties(model.oiltype)
        properties.update(wind_factor=.03, wind_deflection=0)
        extra = {"wind_drift_factor": .03, "oil_film_thickness": .001, "mass_oil": 1000}
        variables = ["mass_oil", "mass_evaporated", "water_fraction"]
        module_settings = {"processes:evaporation": True, "processes:emulsification": True,
                           "processes:dispersion": False, "processes:biodegradation": False,
                           "processes:update_oilfilm_thickness": False}
    else:
        from opendrift.models.leeway import Leeway
        model = Leeway(loglevel=40)
        prop = model.leewayprop[1].copy()
        for key in ("DWSTD", "CWRSTD", "CWLSTD"):
            model.leewayprop[1][key] = 0
        properties = {"downwind": [prop["DWSLOPE"], prop["DWOFFSET"], 0],
                      "right": [prop["CWRSLOPE"], prop["CWROFFSET"], 0],
                      "left": [prop["CWLSLOPE"], prop["CWLOFFSET"], 0],
                      "jibe_probability": 0, "capsizing": True,
                      "capsize_threshold": 0, "capsize_fraction": .4, "capsize_sigma": 1}
        # OpenDrift can un-capsize already capsized particles in reverse. Our
        # matched transport case starts uncapsized; neither model capsizes them.
        module_settings = {"processes:capsizing": True, "capsizing:wind_threshold": 0,
                           "capsizing:wind_threshold_sigma": 1}
        extra = {"object_type": 1, "jibe_probability": 0}
        variables = ["capsized", "orientation"]
    settings = {"drift:advection_scheme": SCHEMES[scheme], "drift:current_uncertainty": 0,
                "drift:current_uncertainty_uniform": 0, "drift:wind_uncertainty": 0,
                "drift:stokes_drift": False, "general:use_auto_landmask": False,
                "environment:constant:land_binary_mask": 0}
    if module != "sar":
        settings.update({"drift:vertical_mixing": False, "drift:vertical_advection": False,
                         "drift:wind_drift_depth": 0, "environment:constant:horizontal_diffusivity": 0})
    settings.update(module_settings)
    for key, value in settings.items():
        model.set_config(key, value)
    np.random.seed(20261201)
    return model, properties, extra, variables, settings


def compare(directory, module, expected, particles, max_error, max_relative):
    """Strict timestamp and per-particle comparison; missing outputs never pass."""
    import numpy as np
    import xarray as xr
    native = [json.loads(line) for line in (directory / "proteus_particles.jsonl").read_text().splitlines()]
    expected_strings = [value.strftime('%Y-%m-%dT%H:%M:%SZ') for value in expected]
    if [row['time'] for row in native] != expected_strings:
        raise ValueError("Proteus timestamps are incomplete or not in decreasing integration order")
    if [row['step'] for row in native] != list(range(len(expected))):
        raise ValueError("Proteus step sequence is incomplete")
    if any([p['id'] for p in row['particles']] != list(range(particles)) for row in native):
        raise ValueError("Particle identities/counts differ from the initial ensemble")
    if any(p['stranded'] for row in native for p in row['particles']):
        raise ValueError("Unexpected stranding in the all-water fixture")
    native_lon = np.array([[p['lon'] for p in row['particles']] for row in native], dtype=float)
    native_lat = np.array([[p['lat'] for p in row['particles']] for row in native], dtype=float)
    if not np.isfinite(native_lon).all() or not np.isfinite(native_lat).all():
        raise ValueError("Proteus particle positions are non-finite")
    with xr.open_dataset(directory / "opendrift_output.nc") as raw:
        times = np.array(expected, dtype='datetime64[ns]')
        if raw.sizes.get('time') != len(expected) or not np.array_equal(raw.time.values, times):
            raise ValueError("OpenDrift timestamps are incomplete or not in decreasing integration order")
        dataset = raw.transpose('time', 'trajectory')
        lon, lat = dataset.lon.values, dataset.lat.values
        if lon.shape != native_lon.shape or not np.isfinite(lon).all() or not np.isfinite(lat).all():
            raise ValueError("OpenDrift particle positions are incomplete")
        if not np.all(dataset.status.values == 0):
            raise ValueError("OpenDrift deactivated particles in the all-water fixture")
        if module == 'oil':
            for name in ('mass_oil', 'mass_evaporated', 'water_fraction'):
                values = dataset[name].values
                if not np.isfinite(values).all() or not np.allclose(values, values[0], rtol=0, atol=1e-6):
                    raise ValueError(f"OpenDrift backward weathering changed {name}")
            budgets = json.loads((directory / "proteus_centroids.json").read_text())
            if any(row[key] != 0 for row in budgets for key in ('evaporation_percent', 'emulsification_percent')):
                raise ValueError("Proteus applied weathering in reverse time")
        if module == 'sar' and (not np.all(dataset.capsized.values == 0) or
                               not np.all(dataset.orientation.values == dataset.orientation.values[0])):
            raise ValueError("SAR reference changed capsizing or orientation in deterministic backward transport")
        errors = distance(lon, lat, native_lon, native_lat)
        path = np.vstack([np.zeros((1, particles)), np.cumsum(distance(lon[:-1], lat[:-1], lon[1:], lat[1:]), axis=0)])
    if not np.isfinite(errors).all():
        raise ValueError("Non-finite trajectory separation")
    relative = np.divide(errors, path, out=np.zeros_like(errors), where=path > 1)
    rows = [{"step": i, "time": expected_strings[i], "mean_error_m": float(errors[i].mean()),
             "max_particle_error_m": float(errors[i].max()), "max_relative_error": float(relative[i].max())}
            for i in range(len(expected))]
    metrics = {"success": bool(errors.max() <= max_error and relative.max() <= max_relative),
               "max_particle_error_m": float(errors.max()), "final_mean_error_m": float(errors[-1].mean()),
               "max_relative_error": float(relative.max()), "samples": len(expected), "particles": particles,
               "max_error_m_limit": max_error, "max_relative_error_limit": max_relative}
    (directory / 'errors.json').write_text(json.dumps(rows, indent=2))
    (directory / 'metrics.json').write_text(json.dumps(metrics, indent=2))
    with (directory / 'errors.csv').open('w', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0]); writer.writeheader(); writer.writerows(rows)
    if not metrics['success']:
        raise ValueError(f"Trajectory comparison exceeded tolerances: {metrics}")
    return metrics


def run_suite(module, suite):
    parser = argparse.ArgumentParser(description=f"Offline OpenDrift backward reference validation: {module}")
    parser.add_argument('--runs-dir', type=Path, default=Path(suite) / 'runs')
    parser.add_argument('--limit', type=int, help='number of release points (default: three)')
    parser.add_argument('--scheme', choices=SCHEMES, help='default: all schemes, Euler only for SAR')
    parser.add_argument('--hours', type=int, default=48)
    parser.add_argument('--max-error-m', type=float, default=10)
    parser.add_argument('--max-relative-error', type=float, default=.001)
    parser.add_argument('--skip-build', action='store_true')
    parser.add_argument('--dry-run', action='store_true', help='write native configs and settings without OpenDrift or forcing generation')
    args = parser.parse_args()
    if args.hours < 1 or args.hours > 48 or (args.limit is not None and args.limit < 1) or args.max_error_m <= 0 or not 0 < args.max_relative_error < 1:
        parser.error('hours must be 1..48, limit positive, and tolerances positive (relative below 1)')
    if module == 'sar' and args.scheme not in (None, 'euler'):
        parser.error('OpenDrift Leeway uses Euler transport; SAR parity supports --scheme euler')
    runs = args.runs_dir.resolve(); runs.mkdir(parents=True, exist_ok=True)
    # Invalidate an earlier suite result before imports, builds or fixture loading
    # can fail. Persist each completed case so interruptions cannot revive it.
    (runs / 'summary.json').write_text('[]')
    schemes = [args.scheme] if args.scheme else ['euler'] if module == 'sar' else list(SCHEMES)
    points = [(4.5, 5), (5, 5), (5.5, 5)][:args.limit]
    steps = args.hours * 4; particles = 2 if module == 'sar' else 1
    if not args.dry_run and not args.skip_build:
        subprocess.run(['cargo', 'build', '--profile', 'cli', '-p', 'proteus-cli'], cwd=ROOT, check=True)
    if not args.dry_run:
        from opendrift.readers import reader_netCDF_CF_generic
        source, tiles, land = generate(runs / 'forcing')
        source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
    else:
        source, tiles, land = (runs / 'forcing' / name for name in ('forcing.nc', 'tiles', 'landmask'))
        source_hash = None
    binary = ROOT / 'target/cli' / ('proteus.exe' if sys.platform == 'win32' else 'proteus')
    expected = [LATER - timedelta(minutes=15*i) for i in range(steps+1)]
    summaries = []
    for scheme in schemes:
        for index, (lon, lat) in enumerate(points):
            directory = runs / f'{scheme}_{index:03d}'; directory.mkdir(parents=True, exist_ok=True)
            meta = {'module': module, 'scheme': scheme, 'start': LATER.isoformat(), 'end': expected[-1].isoformat(),
                    'observation': [lon, lat], 'particles': particles, 'source_sha256': source_hash,
                    'case': directory.name,
                    'success': False, 'dry_run': args.dry_run}
            # Clear status before reruns, so stale paired files cannot count as success.
            (directory / 'meta.json').write_text(json.dumps(meta, indent=2))
            try:
                if args.dry_run:
                    props = {'wind_factor': .02, 'wind_deflection': 0} if module == 'generic' else {'oil_id': 'GN00007'} if module == 'oil' else {'object_id': 'PIW-1'}
                else:
                    model, props, extra, variables, settings = build_model(module, scheme)
                    meta.update(opendrift_version=importlib.metadata.version('opendrift'), opendrift_config=settings)
                config = {'start_date': LATER.strftime('%Y-%m-%d %H:%M'), 'direction': 'backward',
                          'tracer_type': module, 'tracer_json': props, 'forcing_model': 'global',
                          'releases': [{'lon': lon, 'lat': lat, 'radius': 0, 'schedule': [{'amount': 1000, 'duration': 0}]}],
                          'particles': particles, 'steps': steps, 'time_step_minutes': 15, 'advection': scheme,
                          'diffusion': 'constant', 'diffusion_coeffs': [0, 0], 'tile_url': tiles.as_uri(),
                          'landmask_url': land.as_uri(), 'output': 'proteus_centroids.json',
                          'particle_output': 'proteus_particles.jsonl', 'snapshot_every': 1}
                (directory / 'config.json').write_text(json.dumps(config, indent=2))
                if args.dry_run:
                    print(f'Wrote {directory / "config.json"}', flush=True); continue
                model.add_reader(reader_netCDF_CF_generic.Reader(str(source)))
                model.seed_elements(lon=lon, lat=lat, radius=0, number=particles, time=LATER, z=0, **extra)
                started = time.perf_counter()
                model.run(steps=steps, time_step=-900, time_step_output=900,
                          export_variables=['lon', 'lat', 'status'] + variables,
                          outfile=str(directory / 'opendrift_output.nc'))
                meta['opendrift_seconds'] = time.perf_counter() - started
                result = subprocess.run([str(binary), str(directory / 'config.json')], cwd=ROOT,
                                        capture_output=True, text=True, encoding='utf-8', errors='replace')
                (directory / 'proteus.log').write_text(result.stdout + result.stderr, encoding='utf-8')
                if result.returncode:
                    raise RuntimeError(result.stderr[-2000:])
                meta.update(compare(directory, module, expected, particles, args.max_error_m, args.max_relative_error))
                print(f'{module} {scheme} point {index}: PASS, max separation {meta["max_particle_error_m"]:.2f} m', flush=True)
            except Exception as error:
                meta.update(success=False, error=str(error)); print(f'{module} {scheme} point {index}: FAIL: {error}', flush=True)
            finally:
                (directory / 'meta.json').write_text(json.dumps(meta, indent=2))
                summaries.append(meta)
                (runs / 'summary.json').write_text(json.dumps(summaries, indent=2))
    (runs / 'summary.json').write_text(json.dumps(summaries, indent=2))
    if not args.dry_run and any(not row['success'] for row in summaries):
        raise SystemExit(1)


def analyze_suite(suite):
    parser = argparse.ArgumentParser(description='Analyze complete backward comparisons only')
    parser.add_argument('--runs-dir', type=Path, default=Path(suite) / 'runs')
    args = parser.parse_args()
    rows = json.loads((args.runs_dir / 'summary.json').read_text())
    valid = [row for row in rows if row.get('success') and not row.get('dry_run')]
    if not valid:
        raise SystemExit('No successful completed backward comparisons')
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, axis = plt.subplots()
    selected = {row['case'] for row in valid}
    for directory in sorted(args.runs_dir.iterdir()):
        if directory.is_dir() and (directory / 'meta.json').is_file():
            meta = json.loads((directory / 'meta.json').read_text())
            if directory.name not in selected or not meta.get('success') or meta.get('dry_run'): continue
            errors = json.loads((directory / 'errors.json').read_text())
            axis.plot([row['step']/4 for row in errors], [row['max_particle_error_m'] for row in errors], label=directory.name)
    axis.set(xlabel='Hours backward from observation', ylabel='Maximum particle separation (m)')
    axis.legend(); axis.grid(alpha=.3); fig.tight_layout(); fig.savefig(args.runs_dir / 'error_vs_lookback.png'); plt.close(fig)
    print(json.dumps({'completed_comparisons': len(valid), 'max_particle_error_m': max(row['max_particle_error_m'] for row in valid)}, indent=2))
