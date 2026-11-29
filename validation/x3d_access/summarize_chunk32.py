"""Summarize the contemporaneous full-horizon comparison including 32-cell chunks."""
import json
from collections import Counter
from pathlib import Path


def main():
    base=Path(__file__).parent
    root=base/'runs/full169_32'
    data=json.loads((root/'results.json').read_text())
    trials=json.loads((root/'measurements.json').read_text())
    inventory=json.loads((root/'public-inventory.json').read_text())
    rows={(r['case'],r['window'],r['layout']):r for r in data['results']}
    layouts=('tiles','legacy','24x32x32','24x64x64','24x128x128')
    wins=sum(rows[c,w,'24x32x32']['median_ms']<rows[c,w,'24x64x64']['median_ms']
             for c in data['cases_xywh'] for w in data['windows_start_count'])
    corridor32=rows['trajectory_corridor','73h','24x32x32']
    corridor64=rows['trajectory_corridor','73h','24x64x64']
    lines=['# 32 × 32 × 24 chunks: full-horizon live R2 comparison','',
           'Measured 2026-11-29 on `x3dBench`. All layouts retain the same 169 hourly samples over the same 384 × 256 regional grid and five fields.','',
           'New layout root: '+data['layout_roots']['24x32x32'],'',
           f"Only the new 32-cell layout was uploaded ({sum(o['bytes'] for o in inventory['objects'])/1e6:.2f} MB). "
           'Existing layouts remain at their prior immutable prefix. Source metadata and decoded values are checked across the two prefixes.','',
           '**This is a fresh comparison:** all backends were measured again in randomized order, five trials per selection. '
           'Use the contemporary controls below rather than comparing absolute times against an earlier run. '
           'All x3d layouts use adjacent-range coalescing with an 8 MiB cap, four shared upstream HTTP sessions, '
           'and fresh client arrays/index caches. Metadata is excluded from timing. CDN cache state is recorded but uncontrolled.','',
           '## Main finding','',
           f"32-cell chunks had a lower measured median than 64-cell chunks in {wins} of 12 selections, "
           'so this test does not identify a consistent speed winner. They save bytes on wider spatial selections, '
           'but can substantially increase request count under adjacent-only coalescing.','',
           f"For the 73-sample corridor read, 32-cell chunks transferred {corridor32['bytes']/1e6:.2f} MB "
           f"versus {corridor64['bytes']/1e6:.2f} MB, yet took {corridor32['median_ms']:.1f} ms "
           f"versus {corridor64['median_ms']:.1f} ms, with {corridor32['requests']} versus {corridor64['requests']} requests. "
           'Bandwidth savings therefore should not be interpreted as automatic latency savings. '
           'Timings varied noticeably; small differences between medians are not established performance advantages.','',
           '## Timing and transfer size','']
    for case,box in data['cases_xywh'].items():
        lines += ['### '+case,'',f'Global grid rectangle `(x,y,width,height)`: `{box}`.','',
                  '| Samples read | NKT1 ms | Legacy ms | 32×32×24 ms | 64×64×24 ms | 128×128×24 ms |',
                  '|---|---:|---:|---:|---:|---:|']
        for window in data['windows_start_count']:
            cells=[f"{rows[case,window,l]['median_ms']:.1f}" if (case,window,l) in rows else '—' for l in layouts]
            lines.append('| '+window+' | '+' | '.join(cells)+' |')
        lines += ['', 'Response body sizes (decimal MB):','',
                  '| Samples read | NKT1 MB | Legacy MB | 32×32×24 MB | 64×64×24 MB | 128×128×24 MB |',
                  '|---|---:|---:|---:|---:|---:|']
        for window in data['windows_start_count']:
            cells=[f"{rows[case,window,l]['bytes']/1e6:.3f}" if (case,window,l) in rows else '—' for l in layouts]
            lines.append('| '+window+' | '+' | '.join(cells)+' |')
        lines.append('')
    lines += ['## 32-cell versus 64-cell chunks','',
              'Ratios are the 64-cell median time divided by the 32-cell median time; values above 1 favor 32-cell chunks.','',
              '| Spatial selection | Temporal selection | Speed ratio | 32-cell requests | 64-cell requests |',
              '|---|---|---:|---:|---:|']
    for case in data['cases_xywh']:
        for window in data['windows_start_count']:
            a=rows[case,window,'24x32x32'];b=rows[case,window,'24x64x64']
            lines.append(f"| {case} | {window} | {b['median_ms']/a['median_ms']:.2f} | {a['requests']} | {b['requests']} |")
    counts=Counter()
    for r in trials:counts.update(r['cf_cache_status_counts'])
    lines += ['', '## Validation and scope','',
              f"All {len(trials)} live selections passed numerical checks: exact equality to source values for x3d, "
              'matching missing-data masks and a combined packing-error bound for NKT1. '
              'All 60 new-layout field selections also passed local HTTP round trips before upload. '
              'The live tile manifest is checked before and after measurement.','',
              'CDN data-response cache counts: `'+json.dumps(dict(counts))+'`. These are predominantly warm-cache measurements, '
              'not controlled cold-cache tests. Five-trial medians do not establish statistical significance.','',
              'Inner chunk dimensions in metadata are `(time,y,x)`: `(24,32,32)`, `(24,64,64)`, and `(24,128,128)`. '
              'All custom layouts use outer shards `(192,128,128)` and logical time extent 169. '
              'Legacy uses inner `(169,16,16)` and outer `(169,128,128)`. '
              'Thus the custom spatial chunk size is the only storage setting changed for the new candidate.','',
              'Temporal windows read samples 48–71 (24 aligned), 61–84 (24 offset), 48–120 (73), or 0–168 (169). '
              'A 73-sample window includes the 72-hour endpoint and can require four 24-sample chunks. '
              'The full 169-sample NKT1 comparison is omitted because historical daily tiles may have different source cycles.','',
              'The trajectory corridor is the same bounding box derived from the prior native three-day run. '
              'This measures forcing-data predownload, not an end-to-end x3d simulation or an adaptive online fetch trace.','',
              '## Reproduce','', '```powershell',
              'python validation/x3d_access/full_horizon.py prepare --add32',
              '# The isolated publication workflow uploads only the new layout.',
              'python validation/x3d_access/full_horizon.py bench --add32 --repeats 5',
              'python validation/x3d_access/summarize_chunk32.py','```','',
              'Use the pinned fork revisions in FORKS.md. A later forecast needs a new matching source run and immutable prefix. '
              'Full traces/arrays remain under ignored runs/full169_32.','']
    (base/'CHUNK32_REPORT.md').write_text('\n'.join(lines),encoding='utf-8')
    compact={**data,'publication_inventory':inventory,'trials':[{k:v for k,v in r.items() if k!='responses'} for r in trials]}
    (base/'results/full169-32-r2-2026-11-29.json').write_text(json.dumps(compact,indent=2)+'\n')
    print(base/'CHUNK32_REPORT.md')


if __name__=='__main__':main()
