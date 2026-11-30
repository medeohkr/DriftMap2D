# Display controls

Run preference, palette, and renderer checks from `web`:

```sh
npm run test:display
npm run test:particles
```

Run the Svelte controls in headless Chrome from the repository root:

```sh
node validation/display/run.mjs
```

The browser fixture mounts the actual App, accordions, and color picker in a
minified build, with isolated simulation state and a map adapter that records
basemap changes. It checks units, decimal inputs, live map style selection, custom
bands, SAR percentages, and which controls stay editable during playback.
Set `CHROME_PATH` to override the default Chrome executable.

Preferences are stored under `driftmap2d.display.v1` and included in scenario
configuration. Older files receive defaults, including the existing 70% particle
opacity and four logarithmically spaced concentration thresholds. Concentration thresholds start at the selected maximum. Lower bands subtract
the linear step (t/km²) or divide by the logarithmic factor.

Map style, particle appearance, heatmap palette/opacity, release footprint
visibility, auto-zoom, and heatmap update interval can change during a run or
playback. Grid size, smoothing passes, concentration thresholds, probability
coverage levels, and snapshot interval are fixed for that run. Saved snapshots
contain contours computed with those settings; reset before changing them.

Concentration bands use linear differences or logarithmic ratios, with positive
thresholds and transparent values below the first threshold. SAR instead uses
explicit coverage percentages, retaining reversed colors for nested coverage
regions. The map and legend use the same colors and thresholds.

Changing the basemap restores the heatmap, particle layer, release footprints,
forcing coverage, and graticule. The particle layer retains its owned CPU
positions while recreating GPU resources. The renderer unit test checks that
appearance edits avoid position uploads and basemap reloads retain particles.

Map choices are Dark (default), Light (CARTO Positron with pale blue water), and Esri World Imagery satellite.
The old `voyager` preference migrates to Light. Heatmap palettes are Blue, Green,
Orange, and Purple, fading from white to the selected hue. Removed dark palette
preferences migrate to the corresponding hue; Viridis/Inferno fall back to Orange.
Orange is the default palette. Automatic active particle color is black on Light
and white on Dark or Satellite. Custom colors are saved separately from that mode.
Older concentration endpoints migrate to equivalent steps where possible.
