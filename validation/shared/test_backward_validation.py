"""Reject misleading backward comparisons, rather than aligning/truncating bad output."""
import json
import sys
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path

import numpy as np
import xarray as xr

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from shared.backward_forcing import LATER
from shared.backward_validation import compare


class BackwardComparisonTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='proteus-backward-tests-')
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)
        self.times = [LATER, LATER - timedelta(minutes=15)]
        self.native = [{'step': i, 'time': t.strftime('%Y-%m-%dT%H:%M:%SZ'),
                        'particles': [{'id': 0, 'lon': 5-i*.01, 'lat': 5, 'stranded': False}]}
                       for i, t in enumerate(self.times)]
        self.save_native()
        self.save_reference()
        (self.directory / 'proteus_centroids.json').write_text(json.dumps(
            [{'evaporation_percent': 0, 'emulsification_percent': 0}] * 2))

    def save_native(self):
        (self.directory / 'proteus_particles.jsonl').write_text('\n'.join(map(json.dumps, self.native)))

    def save_reference(self, *, ascending=False, mass_loss=False, capsized=False):
        dataset = xr.Dataset({
            'lon': (('trajectory', 'time'), [[5, 4.99]]),
            'lat': (('trajectory', 'time'), [[5, 5]]),
            'status': (('trajectory', 'time'), [[0, 0]]),
            'mass_oil': (('trajectory', 'time'), [[1000, 999 if mass_loss else 1000]]),
            'mass_evaporated': (('trajectory', 'time'), [[0, 0]]),
            'water_fraction': (('trajectory', 'time'), [[0, 0]]),
            'capsized': (('trajectory', 'time'), [[0, int(capsized)]]),
            'orientation': (('trajectory', 'time'), [[0, 0]])},
            coords={'trajectory': [0], 'time': np.array(self.times, dtype='datetime64[ns]')})
        if ascending:
            dataset = dataset.isel(time=slice(None, None, -1))
        dataset.to_netcdf(self.directory / 'opendrift_output.nc')
        dataset.close()

    def check(self, module='generic'):
        return compare(self.directory, module, self.times, 1, 10, .001)

    def test_complete_decreasing_timestamps_pass(self):
        self.assertTrue(self.check()['success'])

    def test_missing_final_output_cannot_pass(self):
        self.native.pop(); self.save_native()
        with self.assertRaisesRegex(ValueError, 'timestamps'):
            self.check()

    def test_ascending_reference_is_not_silently_realigned(self):
        self.save_reference(ascending=True)
        with self.assertRaisesRegex(ValueError, 'timestamps'):
            self.check()

    def test_changed_particle_ids_cannot_pass(self):
        self.native[1]['particles'][0]['id'] = 1; self.save_native()
        with self.assertRaisesRegex(ValueError, 'identities'):
            self.check()

    def test_nonfinite_positions_cannot_pass(self):
        self.native[1]['particles'][0]['lon'] = None; self.save_native()
        with self.assertRaisesRegex(ValueError, 'non-finite'):
            self.check()

    def test_tolerance_failure_is_recorded(self):
        self.native[1]['particles'][0]['lon'] += .01; self.save_native()
        with self.assertRaisesRegex(ValueError, 'tolerances'):
            self.check()
        self.assertFalse(json.loads((self.directory / 'metrics.json').read_text())['success'])

    def test_oil_weathering_must_stay_frozen(self):
        self.assertTrue(self.check('oil')['success'])
        self.save_reference(mass_loss=True)
        with self.assertRaisesRegex(ValueError, 'weathering'):
            self.check('oil')

    def test_sar_must_not_newly_capsize(self):
        self.assertTrue(self.check('sar')['success'])
        self.save_reference(capsized=True)
        with self.assertRaisesRegex(ValueError, 'capsizing'):
            self.check('sar')


if __name__ == '__main__':
    unittest.main()
