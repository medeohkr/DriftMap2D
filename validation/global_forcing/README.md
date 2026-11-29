# global forcing tile validation

`global_cron.py` is checked hourly at minute 17 UTC. the workflow first reads
CMEMS catalogue metadata and the published R2 manifest. expensive dependencies
and tile generation are skipped unless a new completed update is available.
`arco_updating_start_date` blocks in-progress updates. `arco_updated_date` must
belong to the current UTC date, and its version and timestamp must differ from
the published `source_update`. this is a publication marker, not a model
forecast reference time. the global manifest also records the ECMWF reference
time separately. data reads reject in-progress CMEMS updates.

workflow concurrency prevents overlapping generators. scheduled generation
passes `--check-for-update` to recheck before downloads or cleanup. omit that
flag when manually regenerating the latest completed update. source failures
remain workflow failures, while stale and unchanged sources are normal skips.

run `python -m unittest discover -s validation/global_forcing` to check hourly
sample validation and the actual cron writer using synthetic data and a fake
uploader. no downloads or R2 writes occur.

new global tiles use `PRT4`: four little-endian float32 grid origins (current
longitude/latitude, then wind longitude/latitude), a float32 wind grid spacing
in degrees, and a uint32 current sample count. the remaining grid and float16
field layout matches `PRT3`. the header including the surface level is 44 bytes.
hourly samples start at midnight; full days have 25 samples and a final partial
day has 2?24 samples. wind and skin temperature share the recorded spacing.

legacy unversioned, `PRT2`, and `PRT3` tiles retain 0.25-degree atmospheric
spacing. the engine reads spacing per tile, so old hindcasts and new forecasts
can coexist, including across midnight. invalid spacing and truncated headers
are rejected. source time intervals remain hourly currents and six-hourly winds.

deploy the rebuilt CLI/WASM reader before enabling the updated producer on
main. verify the site still reads existing tiles, then publish the new producer
and regenerate with `python global_cron.py` (without `--check-for-update`) to
replace an already published source update. confirm the manifest reports
`tile_format: PRT4` and `wind_grid_spacing_degrees: 0.1`. older clients cannot
read PRT4 and need to refresh. existing historical tiles need no regeneration.

ECMWF requests explicitly select IFS `resol="0p1"`, `stream="oper"`,
`type="fc"`, and `levtype="sfc"` for `10u`, `10v`, and `skt`. the workflow
upgrades the download client to support 0p1 surface-file routing. both the
primary ECMWF source and AWS fallback use the same resolution. the cron checks
the complete requested timeline and global 0.1-degree coordinates before tile
uploads or retention cleanup. unavailable steps fail the run for a later retry.

only the current day's 2?5 bracketing wind samples are decoded per field, with
xarray caching disabled. a full day's three float32 atmospheric arrays use
about 371 MiB (5 ? 1801 ? 3600 ? 3 ? 4 bytes), excluding decoding temporaries,
current arrays, and upload buffers. the workflow logs actual peak RSS with `/usr/bin/time -v` on each
Actions run; this is an array-size estimate rather than a measured peak.
longitudes are normalized to -180?180 before geographic tiling. halos wrap
at the antimeridian and tolerate floating-point coordinate roundoff.

scheduler timing is unchanged: the producer uses yesterday's 00 UTC run, which
already accommodates the two-hour additional delay for ECMWF 0.1-degree data.

the cron reads the published SMOC timeline and requests six-hourly ECMWF samples
through the current endpoint, including the next wind sample when needed for
interpolation. ECMWF requests stop at the 00 UTC product's 360-hour horizon.
tiles extend through the last hour covered by both products, including a partial
final day. missing source hours or failed tile uploads stop publication.

`tiles/manifest.json` advertises the generated timestamps after all uploads
succeed. the web time picker uses its endpoint and retains the seven-day
hindcast window. until the first manifest is published, a 404 uses the previous
fixed forecast range.

run `node --test validation/global_forcing/forcing.test.mjs` to check published
availability, partial final days, and compatibility with older deployments.

run `node --test validation/global_forcing/simulationTime.test.mjs` to check
shared interval clipping, imports and resets, stale availability responses,
and preservation of the Norway release location when returning to global.
