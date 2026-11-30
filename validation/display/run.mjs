import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from '../../web/node_modules/vite/dist/node/index.js';
import { svelte } from '../../web/node_modules/@sveltejs/vite-plugin-svelte/src/index.js';


const root = fileURLToPath(new URL('../../web', import.meta.url)).replaceAll('\\', '/');
const entry = `
    import { mount, flushSync } from 'svelte';
    import App from '${root}/src/App.svelte';
    import { config, simulation } from '$lib/stores/index.svelte';
    import { visualization } from '$lib/stores/visualization.svelte';
    mount(App, { target: document.body });
    const checks = [];
    function check(condition, message) { if (!condition) throw new Error(message); checks.push(message); }
    function row(label) { return [...document.querySelectorAll('label')].find(node => node.textContent.includes(label)); }
    function change(input, value) { input.value = value; input.dispatchEvent(new Event('change', {bubbles: true})); flushSync(); }
    try {
        flushSync();
        check([...document.querySelectorAll('section > details > summary')].map(node => node.textContent).join(',') === 'Map,Particles,Heatmap,Playback', 'four display accordions');
        change(row('Map Style').querySelector('select'), 'light');
        check(visualization.mapStyle === 'light', 'Light selection updates preference');
        change(row('Marker Opacity').querySelector('input'), '40');
        change(row('Marker Height').querySelector('input'), '52');
        check(window.markerAppearance.markerOpacity === 40 && window.markerAppearance.markerSize === 52, 'marker preferences reach the map without a reload');
        check(window.mapStyles.at(-1) === 'light', 'minified App applies basemap changes immediately');
        change(row('Map Style').querySelector('select'), 'satellite');
        check(window.mapStyles.at(-1) === 'satellite', 'satellite switches without reinitializing the map');
        change(row('Map Style').querySelector('select'), 'dark');
        check(window.mapStyles.at(-1) === 'dark', 'switching back to dark works');
        change([...document.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === 'Opacity (%)').querySelector('input'), '35');
        check(visualization.particleOpacity === 35, 'particle opacity is a percentage');
        check(row('Grid Size').textContent.includes(String.fromCharCode(176)), 'grid units are degrees');
        check(row('Smoothing').textContent.includes('passes'), 'smoothing units are passes');
        change(row('Grid Size').querySelector('input'), '0.02');
        check(visualization.gridSize === 0.02, 'grid size accepts valid decimal steps');
        change(row('Color Bands').querySelector('input'), '7');
        check(visualization.colorBands === 7, 'custom band count');
        check(document.querySelectorAll('.band-item').length === 7, 'band preview follows the number of color bands');
        check(row('Grid Size').closest('details').querySelector('summary').textContent === 'Advanced', 'rendering controls live under Advanced');
        check(row('Color Scale').closest('details').querySelector('summary').textContent === 'Heatmap', 'color controls remain directly visible');
        change(row('Active Color').querySelector('select'), 'custom');
        document.querySelector('button[aria-label="Choose custom active color"]').click(); flushSync();
        check(document.querySelector('.picker input') !== null, 'color swatch opens the actual picker');
        document.querySelector('.picker input').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); flushSync();
        check(document.querySelector('.picker') !== null, 'clicking inside the picker keeps it open');
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); flushSync();
        check(document.querySelector('.picker') === null, 'outside click closes the picker');
        check(![...row('Color Palette').querySelectorAll('option')].some(option => option.value.endsWith('-dark')), 'dark palettes removed');
        change(row('Maximum').querySelector('input'), '1000');
        change(row('Step Factor').querySelector('input'), '10');
        check(visualization.concentrationMax === 1000 && visualization.logFactor === 10, 'maximum and logarithmic factor update');
        change(row('Color Scale').querySelector('select'), 'linear');
        change(row('Step (').querySelector('input'), '100');
        check(visualization.linearStep === 100, 'linear step updates with concentration units');
        flushSync(() => { simulation.simulationActive = true; });
        check(row('Grid Size').querySelector('input').disabled, 'snapshot geometry settings lock during a run');
        check(![...document.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === 'Opacity (%)').querySelector('input').disabled, 'appearance remains editable during playback');
        const resetButton = document.querySelector('.reset-display');
        check(resetButton.disabled, 'display reset is disabled during a simulation');
        flushSync(() => { simulation.simulationActive = false; config.tracerType = 'sar'; });
        check(!row('Color Scale'), 'SAR does not expose logarithmic concentration controls');
        change(row('Probability Coverage').querySelector('input'), '90, 25, 60');
        check(visualization.probabilityLevels.join(',') === '0.25,0.6,0.9', 'SAR percentages normalize to sorted fractions');
        resetButton.click(); flushSync();
        check(visualization.particleOpacity === 70 && visualization.colorBands === 4 && visualization.concentrationMax === 1 && visualization.logFactor === 5, 'display reset restores appearance and advanced defaults');
        check(visualization.probabilityLevels.join(',') === '0.25,0.5,0.75,0.95', 'display reset restores SAR coverage defaults');
        check(config.tracerType === 'sar', 'display reset preserves simulation configuration');
        document.body.innerHTML = '<pre id="results">' + JSON.stringify({passed: true, checks}) + '</pre>';
    } catch (error) {
        document.body.innerHTML = '<pre id="results">' + JSON.stringify({passed: false, error: String(error), checks}) + '</pre>';
    }
`;
const output = await build({
    root, configFile: false, logLevel: 'error', resolve: {alias: {'$lib': root + '/src/lib'}},
    plugins: [{name: 'display-fixture', enforce: 'pre',
        resolveId(id) { if (id === 'display-fixture') return '\0display-fixture'; },
        load(id) {
            if (id === '\0display-fixture') return entry;
            const normalized = id.replaceAll('\\', '/');
            if (normalized === root + '/src/lib/map.ts') return `
                window.mapStyles = [];
                export function updateMapStyle(style) { if (window.mapStyles.at(-1) !== style) window.mapStyles.push(style); }
                export function setMarkerVisible() {}
                export function updateForcingCoverage() {}
                export function refreshReleaseFootprints() {}
                export function updateMarkerAppearance(appearance) { window.markerAppearance = appearance; }
            `;
            if (normalized === root + '/src/lib/initialize.ts') return 'export async function initialize() {}';
            if (normalized === root + '/src/lib/visualization.ts') return `
                export function updateParticleAppearance() {}
                export function updateConcentrationLayer() {}
                export function updateHeatmapVisualization() {}
            `;
            if (normalized === root + '/src/components/Sidebar.svelte') return `<script>import Controls from './config/VisualizationConfig.svelte';</script><Controls />`;
            if (['TitleHeader','MapView','VisualizationToggles','Stats','Legend','Timeline','CurrentDay','Toast'].some(name => normalized === root + '/src/components/' + name + '.svelte')) return '<div></div>';
            if (id.replaceAll('\\', '/') === root + '/src/lib/stores/index.svelte.ts') return `
                export const config = $state({tracerType: 'oil'});
                export const simulation = $state({simulationActive: false});
                export const sidebarState = $state({collapseStage: 0});
                export const mapUi = $state({showStats: false});
                export {visualization} from './visualization.svelte';
            `;
        }
    }, svelte()],
    build: {write: false, minify: true, rollupOptions: {input: 'display-fixture', output: {format: 'iife'}}}
});
const javascript = output.output.find(item => item.type === 'chunk').code;
const directory = await mkdtemp(path.join(tmpdir(), 'driftmap-display-'));
try {
    const html = path.join(directory, 'test.html');
    await writeFile(html, '<!doctype html><body><script>' + javascript.replaceAll('</script', '<\\/script') + '</script>');
    const browser = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
    const result = spawnSync(browser, ['--headless=new', '--disable-gpu', '--no-first-run',
        `--user-data-dir=${path.join(directory, 'profile')}`, '--dump-dom', '--virtual-time-budget=3000',
        pathToFileURL(html).href], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
    if (result.error) throw result.error;
    const match = result.stdout.match(/<pre id="results">(.*?)<\/pre>/s);
    assert.ok(match, 'browser did not return test results ' + result.stderr.slice(-1000));
    const report = JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
    console.log(JSON.stringify(report, null, 2));
    assert.equal(report.passed, true, report.error);
} finally {
    assert.equal(path.dirname(directory), path.resolve(tmpdir()));
    assert.ok(path.basename(directory).startsWith('driftmap-display-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
