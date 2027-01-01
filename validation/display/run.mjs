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
    import { config, simulation, mapUi, stats, timeline, oilOverrides, releaseConfig } from '$lib/stores/index.svelte';
    import { visualization } from '$lib/stores/visualization.svelte';
    mount(App, { target: document.body });
    const checks = [];
    function check(condition, message) { if (!condition) throw new Error(message); checks.push(message); }
    function row(label) { return [...document.querySelectorAll('.container-secondary, .probability-row')].find(node => node.textContent.includes(label)); }
    function dropdownOptions(input) {
        if (input.getAttribute('aria-expanded') === 'false') {
            input.scrollIntoView({block:'nearest'});
            input.click(); flushSync();
        }
        const menu = document.getElementById(input.getAttribute('aria-controls'));
        check(menu.matches(':popover-open'), input.getAttribute('aria-label') + ' opens the shared top-layer menu');
        return [...menu.querySelectorAll('[role="option"]')];
    }
    function change(input, value) {
        if (input.getAttribute('role') === 'combobox') {
            dropdownOptions(input).find(option => option.value === String(value)).click();
        } else {
            input.value = value;
            input.dispatchEvent(new Event('change', {bubbles: true}));
        }
        flushSync();
    }
    // Wait until Chrome finishes parsing and starts normal focus processing.
    requestAnimationFrame(() => {
    try {
        flushSync();
        check([...document.querySelectorAll('section > details > summary')].map(node => node.textContent).join(',') === 'Map,Overlays,Particles,Heatmap,Trajectory', 'Display includes the Overlays accordion');
        const overlays = row('Stats').closest('details');
        const statsSelect = row('Stats').querySelector('[role="combobox"]');
        const legendSelect = row('Legend').querySelector('[role="combobox"]');
        const timeSelect = row('Computation Time').querySelector('[role="combobox"]');
        check(overlays.querySelectorAll('[role="combobox"]').length === 3 && statsSelect.value === 'automatic' &&
            legendSelect.value === 'automatic' && timeSelect.value === 'hidden', 'overlay defaults');
        check([...overlays.querySelectorAll('.container-secondary > span')].map(node => node.textContent).join(',') === 'Stats,Computation Time,Legend' &&
            dropdownOptions(timeSelect).map(option => option.firstElementChild.textContent).join(',') === 'Show,Hide', 'Computation Time sits below Stats with Show and Hide options');
        change(timeSelect, 'shown');
        check(document.querySelector('#stats-container').textContent.includes('Computation Time'), 'Show adds the timing row');
        const timeRow = document.querySelector('#stats-container .computation-time');
        check(timeRow.previousElementSibling.classList.contains('stats-rows') &&
            getComputedStyle(timeRow).borderTopStyle === 'solid', 'the timing row has a divider below the main stats');
        flushSync(() => { simulation.computationTimeMs = 1234; });
        check(document.querySelector('#stats-container').textContent.includes('1.234 s'), 'timing row displays recorded seconds');
        change(timeSelect, 'hidden');
        check(!document.querySelector('#stats-container').textContent.includes('Computation Time'), 'Hide removes the timing row');
        change(statsSelect, 'shown');
        check(mapUi.statsVisibility === 'shown' && document.getElementById('stats-container').getAttribute('aria-hidden') === 'false', 'Stats can be shown before a run');
        change(statsSelect, 'automatic');
        check(document.getElementById('stats-container').getAttribute('aria-hidden') === 'true', 'Auto hides Stats before a run');
        const help = (label) => document.querySelector('button[aria-label="About ' + label + '"]');
        const hint = (label) => document.getElementById(help(label).getAttribute('aria-describedby'));
        check(hint('Deflection Scheme').textContent.includes('Coriolis') && hint('Evaporated (%)').textContent.includes('initial oil mass'), 'oil help explains the deflection model and evaporation threshold');
        help('Deflection Scheme').dispatchEvent(new PointerEvent('pointerenter')); flushSync();
        check(hint('Deflection Scheme').matches(':popover-open'), 'hover opens the tooltip in the top layer');
        window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'})); flushSync();
        check(!hint('Deflection Scheme').matches(':popover-open'), 'Escape dismisses the tooltip');
        const angleHelp = help('Deflection Angle (°)');
        angleHelp.focus({preventScroll: true}); flushSync();
        check(document.activeElement === angleHelp && hint('Deflection Angle (°)').matches(':popover-open') &&
            /positive.*left in the northern hemisphere/i.test(hint('Deflection Angle (°)').textContent), 'keyboard focus opens the deflection sign tooltip');
        help('Deflection Angle (°)').blur(); flushSync();
        flushSync(() => { config.tracerType = 'generic'; });
        check(help('Windage Factor (%)') && help('Diffusivity (m²/s)'), 'Generic Drift exposes windage and diffusion help');
        const snapshotInput = document.querySelector('[aria-label="Snapshot interval in steps"]');
        const snapshotOutput = document.getElementById('snapshot-duration');
        check(snapshotOutput.textContent === '30 min', 'snapshot duration matches default time step');
        change(snapshotInput, '3');
        check(snapshotOutput.textContent === '45 min', 'snapshot duration follows snapshot interval');
        change(document.querySelector('[aria-label="Time step in minutes"]'), '20');
        flushSync(() => { config.tracerType = 'sar'; });
        check(snapshotOutput.textContent === '60 min' && hint('Jibing Probability (%)').textContent.includes('one hour') &&
            help('Object Can Capsize') && help('Probability Coverage (%)'), 'snapshot duration follows time step and SAR exposes its own help');
        check(!document.querySelector('[aria-label="Probability Reference"]'), 'SAR uses a single probability reference');
        flushSync(() => { config.tracerType = 'oil'; oilOverrides.emulOnset = 'fraction'; });
        check(row('Max Plots').querySelector('input').value === '500', 'maximum plots defaults to 500');
        check(row('Line Thickness').querySelector('input').value === '0.5', 'trajectory thickness defaults to 0.5px');
        check(row('Line Opacity').querySelector('input').value === '30' && row('Line Opacity').textContent.includes('%'), 'trajectory opacity defaults to 30 percent');
        const trajectoryPanel = row('Max Plots').closest('details');
        check(trajectoryPanel.querySelectorAll('[role="combobox"]').length === 1 && !trajectoryPanel.textContent.includes('Color Mode'), 'trajectory age coloring needs no mode selector');
        check(!trajectoryPanel.querySelector('.age-range'), 'age explanation removed from trajectory controls');
        const trajectoryPalette = trajectoryPanel.querySelector('[role="combobox"]');
        check(dropdownOptions(trajectoryPalette).map(option => option.value).join(',') === 'blue,green,orange,purple', 'trajectory palettes match heatmap choices');
        change(trajectoryPalette, 'purple');
        check(visualization.trajectoryPalette === 'purple', 'trajectory palette updates independently');
        check(!document.getElementById('trajectory-toggle').hasAttribute('title'), 'trajectory tooltip removed');
        document.getElementById('trajectory-toggle').click(); flushSync();
        check(visualization.visualizationMode === 'trajectory' && document.getElementById('trajectory-toggle').getAttribute('aria-pressed') === 'true', 'third visualization toggle selects Trajectory');
        change(row('Map Style').querySelector('[role="combobox"]'), 'light');
        check(visualization.mapStyle === 'light', 'Light selection updates preference');
        change(row('Marker Opacity').querySelector('input'), '40');
        change(row('Marker Height').querySelector('input'), '52');
        check(window.markerAppearance.markerOpacity === 40 && window.markerAppearance.markerSize === 52, 'marker preferences reach the map without a reload');
        check(window.mapStyles.at(-1) === 'light', 'minified App applies basemap changes immediately');
        change(row('Map Style').querySelector('[role="combobox"]'), 'satellite');
        check(window.mapStyles.at(-1) === 'satellite', 'satellite switches without reinitializing the map');
        change(row('Map Style').querySelector('[role="combobox"]'), 'dark');
        check(window.mapStyles.at(-1) === 'dark', 'switching back to dark works');
        const opacityMode = row('Opacity Mode').querySelector('[role="combobox"]');
        const opacityRow = () => opacityMode.closest('details').querySelector('#display-particleOpacity')?.closest('.number-row');
        change(opacityRow().querySelector('input'), '35');
        check(visualization.particleOpacity === 35, 'particle opacity is a percentage');
        change(opacityMode, 'auto');
        check(visualization.particleOpacityMode === 'auto' && !opacityRow(), 'Auto selects count-based particle opacity');
        change(opacityMode, 'manual');
        check(opacityRow().querySelector('input').value === '35', 'switching back to Manual restores the chosen opacity');
        check(row('Grid Size').textContent.includes(String.fromCharCode(176)), 'grid units are degrees');
        check(row('Smoothing').querySelector('.parameter-label > span').textContent === 'Gaussian Smoothing' &&
            hint('Gaussian Smoothing').textContent.includes('passes'), 'smoothing units appear in the tooltip');
        change(row('Grid Size').querySelector('input'), '0.02');
        check(visualization.gridSize === 0.02, 'grid size accepts valid decimal steps');
        change(row('Color Bands').querySelector('input'), '7');
        check(visualization.colorBands === 7, 'custom band count');
        check(document.querySelectorAll('.band-item').length === 7, 'band preview follows the number of color bands');
        check(row('Grid Size').closest('details').querySelector('summary').textContent === 'Advanced', 'rendering controls live under Advanced');
        check(row('Color Scale').closest('details').querySelector('summary').textContent === 'Heatmap', 'color controls remain directly visible');
        change(row('Active Color').querySelector('[role="combobox"]'), 'custom');
        document.querySelector('button[aria-label="Choose custom active color"]').click(); flushSync();
        check(document.querySelector('.picker input') !== null, 'color swatch opens the actual picker');
        document.querySelector('.picker input').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); flushSync();
        check(document.querySelector('.picker') !== null, 'clicking inside the picker keeps it open');
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); flushSync();
        check(document.querySelector('.picker') === null, 'outside click closes the picker');
        check(!dropdownOptions(row('Color Palette').querySelector('[role="combobox"]')).some(option => option.value.endsWith('-dark')), 'dark palettes removed');
        change(row('Maximum').querySelector('input'), '1000');
        change(row('Step Factor').querySelector('input'), '10');
        check(visualization.concentrationMax === 1000 && visualization.logFactor === 10, 'maximum and logarithmic factor update');
        change(row('Color Scale').querySelector('[role="combobox"]'), 'linear');
        change(row('Step (').querySelector('input'), '100');
        check(visualization.linearStep === 100, 'linear step updates with concentration units');
        flushSync(() => { simulation.simulationActive = true; });
        const releaseFilter = () => document.querySelector('[aria-label="Filter by release"]');
        check(!releaseFilter(), 'single simulations have no release selector');
        flushSync(() => { releaseConfig.releases.push({}); });
        check(dropdownOptions(releaseFilter()).map(option => option.firstElementChild.textContent).join(',') === 'All releases,Release 1,Release 2', 'multiple releases expose isolation options');
        change(releaseFilter(), 1);
        check(visualization.releaseFilter === 1, 'the release selector isolates Release 2');
        change(releaseFilter(), 'null');
        check(visualization.releaseFilter === null, 'the release selector restores All releases');
        const ages = () => [...document.querySelectorAll('.age-labels span')].map(node => node.textContent).join(',');
        check(document.querySelector('.age-legend strong').textContent === 'Particle age (h)', 'trajectory legend identifies particle age');
        flushSync(()=>{config.direction='backward';});
        check(document.querySelector('.age-legend strong').textContent==='Before observation (h)',
            'backward trajectory colors describe elapsed lookback rather than physical particle age');
        flushSync(()=>{config.direction='forward';});
        check(ages() === '48,24,0', 'trajectory legend spans the requested interval');
        check(document.querySelector('.age-bar').style.background.includes('139, 82, 209'), 'trajectory legend uses the selected purple palette');
        flushSync(() => { config.endDate = '2026-12-03'; });
        check(ages() === '96,48,0', 'legend updates when the simulation interval changes');
        flushSync(() => { config.endDate = '2026-12-01'; });
        change(legendSelect, 'hidden');
        check(!document.querySelector('#concentration-legend'), 'manual legend hiding is preserved');
        flushSync(() => { mapUi.legendVisibility = 'automatic'; });
        check(legendSelect.value === 'automatic', 'Legend selector follows changes to the shared visibility preference');
        document.getElementById('heatmap-toggle').click(); flushSync();
        check(!document.querySelector('.age-legend') && document.querySelector('.legend-labels').textContent.includes('t / km'), 'heatmap restores the concentration legend');
        document.getElementById('particle-toggle').click(); flushSync();
        check(!document.querySelector('#concentration-legend'), 'automatic legend hides in particle mode');
        document.getElementById('trajectory-toggle').click(); flushSync();
        check(ages() === '48,24,0', 'trajectory mode restores the age legend');
        check(!row('Grid Size').querySelector('input').disabled, 'heatmap geometry remains editable during a run');
        change(row('Max Plots').querySelector('input'), '250');
        change(row('Line Thickness').querySelector('input'), '3');
        change(row('Line Opacity').querySelector('input'), '40');
        check(visualization.maxTrajectoryLines === 250 && visualization.trajectoryThickness === 3 && visualization.trajectoryOpacity === 40, 'trajectory settings remain editable during a run');
        check(!row('Particle Size') && !row('Particle Opacity') && !document.querySelector('[aria-label="Choose trajectory particle stroke color"]'),
            'trajectory has no particle appearance controls');
        const maxPlots = row('Max Plots').querySelector('input');
        change(maxPlots, '10000');
        check(maxPlots.max === '10000' && visualization.maxTrajectoryLines === 10000, 'Max Plots accepts the 10,000 limit');
        check(window.trajectoryUpdates > 0, 'live trajectory changes reach the renderer');
        check(!opacityRow().querySelector('input').disabled, 'appearance remains editable during playback');
        const resetButton = document.querySelector('.reset-display');
        check(!resetButton.disabled, 'display reset is enabled during a simulation');
        change(statsSelect, 'hidden');
        change(legendSelect, 'hidden');
        flushSync(() => { config.snapshotInterval = 7; });
        resetButton.click();flushSync();
        check(statsSelect.value === 'automatic' && legendSelect.value === 'automatic' && timeSelect.value === 'hidden', 'display reset restores overlay defaults');
        check(config.snapshotInterval === 7 && simulation.simulationActive && visualization.particleOpacity === 70,
            'display reset during simulation preserves recording settings and resets appearance');
        flushSync(() => { simulation.simulationActive = false; config.tracerType = 'sar'; });
        check(!row('Color Scale'), 'SAR does not expose logarithmic concentration controls');
        change(row('Probability Coverage').querySelector('input'), '90, 25, 60');
        check(visualization.probabilityLevels.join(',') === '0.25,0.6,0.9', 'SAR percentages normalize to sorted fractions');
        resetButton.click(); flushSync();
        check(visualization.particleOpacity === 70 && visualization.colorBands === 4 && visualization.concentrationMax === 1 && visualization.logFactor === 5, 'display reset restores appearance and advanced defaults');
        check(visualization.probabilityLevels.join(',') === '0.25,0.5,0.75,0.95', 'display reset restores SAR coverage defaults');
        check(config.tracerType === 'sar', 'display reset preserves simulation configuration');
        flushSync(()=>{config.tracerType='oil';config.direction='forward';simulation.simulationActive=true;});
        check(document.getElementById('emulsified').textContent.trim()==='15.5%' && document.getElementById('evaporated').textContent.trim()==='8%', 'forward oil shows weathering percentages');
        flushSync(()=>{config.direction='backward';});
        check(document.getElementById('emulsified').textContent.trim()==='-' && document.getElementById('evaporated').textContent.trim()==='-', 'backward oil marks weathering as unavailable');
        flushSync(()=>{timeline.playbackMode=true;});
        check(document.getElementById('emulsified').textContent.trim()==='-' && document.getElementById('evaporated').textContent.trim()==='-', 'backward playback also hides frozen weathering percentages');
        check(stats.emulsified==='15.5' && stats.evaporated==='8', 'backward statistics display preserves the underlying diagnostics');
        flushSync(()=>{config.direction='forward';});
        check(document.getElementById('emulsified').textContent.trim()==='15.5%' && document.getElementById('evaporated').textContent.trim()==='8%', 'forward weathering percentages return when direction changes');
        flushSync(() => { config.tracerType = 'sar'; visualization.visualizationMode = 'heatmap';
            visualization.activeProbabilityShare = 0.8; });
        const coverageLabels = () => [...document.querySelectorAll('.legend-labels > div')].map(node => node.textContent.trim());
        const afloatCaption = () => document.querySelector('.coverage-reference').textContent.trim();
        check(coverageLabels().join(',') === '20.0% Coverage,40.0% Coverage,60.0% Coverage,76.0% Coverage',
            'all probability bands are expressed as percentages of the released pool');
        check(afloatCaption() === '80.0% of particles afloat', 'the caption shows the share of particles afloat');
        flushSync(() => { visualization.activeProbabilityShare = 0.5; });
        check(coverageLabels().at(-1) === '47.5% Coverage' && afloatCaption() === '50.0% of particles afloat',
            'coverage labels and the caption follow the shrinking active pool');
        document.body.innerHTML = '<pre id="results">' + JSON.stringify({passed: true, checks}) + '</pre>';
    } catch (error) {
        document.body.innerHTML = '<pre id="results">' + JSON.stringify({passed: false, error: String(error), checks}) + '</pre>';
    }
    });
`;
const output = await build({
    root, configFile: false, logLevel: 'error', resolve: {alias: {'$lib': root + '/src/lib'}},
    plugins: [{name: 'display-fixture', enforce: 'pre',
        resolveId(id) { if (id === 'display-fixture') return '\0display-fixture'; },
        load(id) {
            if (id === '\0display-fixture') return entry;
            const normalized = id.replaceAll('\\', '/');
            if (normalized === root + '/src/lib/map/index.ts') return `
                window.mapStyles = [];
                export function updateMapStyle(style) { if (window.mapStyles.at(-1) !== style) window.mapStyles.push(style); }
                export function setMarkerVisible() {}
                export function updateForcingCoverage() {}
                export function refreshReleaseFootprints() {}
                export function updateMarkerAppearance(appearance) { window.markerAppearance = appearance; }
            `;
            if (normalized === root + '/src/lib/app/initialize.ts') return 'export async function initialize() {}';
            if (normalized === root + '/src/lib/utils/index.ts') return `
                import {config} from '$lib/stores/index.svelte';
                export {formatNumber, roundToSigFigs} from '${root}/src/lib/utils/numbers.ts';
                export function numberInput() {}
                export function getTotalDays() { return (Date.parse(config.endDate + 'T' + config.endTime + 'Z') - Date.parse(config.startDate + 'T' + config.startTime + 'Z')) / 86400000; }
            `;
            if (normalized === root + '/src/lib/visualization/index.ts') return `
                import { visualization } from '$lib/stores/visualization.svelte';
                window.trajectoryUpdates = 0;
                export function updateParticleAppearance() {}
                export function updateConcentrationLayer() {}
                export function updateHeatmapVisualization() {}
                export function updateTrajectoryAppearance() {}
                export function updateTrajectoryVisualization() { window.trajectoryUpdates++; }
                export function toggleVisualizationMode() {}
                export function updateSnapshotVisualization() {}
                export function getHeatmapColors() { return ['#fff', '#f80', '#f00']; }
                export function getScaledConcentrations() { return [0.1, 0.5, 1]; }
                export function toggleParticleMode() { visualization.visualizationMode = 'particles'; }
                export function toggleHeatmapMode() { visualization.visualizationMode = 'heatmap'; }
                export function toggleTrajectoryMode() { visualization.visualizationMode = 'trajectory'; }
            `;
            if (normalized === root + '/src/components/Sidebar.svelte') return `<script>
                import Controls from './config/VisualizationConfig.svelte';
                import AdvancedConfig from './config/AdvancedConfig.svelte';
                import TracerConfig from './config/TracerConfig.svelte';
            </script><Controls /><details open><AdvancedConfig /></details><details open><TracerConfig /></details>`;
            if (['TitleHeader','MapView','Timeline','CurrentDay','Toast'].some(name => normalized === root + '/src/components/' + name + '.svelte')) return '<div></div>';
            if (normalized === root + '/src/lib/stores/config.svelte.ts') return 'export { config } from "./index.svelte";';
            if (normalized === root + '/src/lib/stores/simulation.svelte.ts') return 'export { simulation } from "./index.svelte";';
            if (id.replaceAll('\\', '/') === root + '/src/lib/stores/index.svelte.ts') return `
                import {visualization} from './visualization.svelte';
                export const config = $state({tracerType: 'oil', startDate: '2026-11-29', startTime: '00:00', endDate: '2026-12-01', endTime: '00:00', timeStepMin: 15,
                    snapshotInterval: 2, particleCount: 10000, diffusionScheme: 'constant', diffusionCoeffs: [10, 0.1], advectionScheme: 'euler'});
                export const simulation = $state({simulationActive: false, computationTimeMs: null});
                export const oilOverrides = $state({id: 'fixture', windFactor: 2, deflectionScheme: 'constant', windDeflection: 0, emulOnset: 'fraction', bullwinkleFrac: 1});
                export const genericOverrides = $state({windFactor: 2, windDeflection: 0});
                export const objectOverrides = $state({jibeProbability: 4, capsizing: false});
                export const stats = $state({activeParticles:'10',stranded:'20',emulsified:'15.5',evaporated:'8',totalMass:'100'});
                export const sidebarState = $state({collapseStage: 0});
                export const mapUi = $state({statsVisibility: 'automatic', legendVisibility: 'automatic', computationTimeVisibility: 'hidden',
                get showStats() {
                    return this.statsVisibility === 'automatic' ? simulation.simulationActive : this.statsVisibility === 'shown';
                }, get showLegend() {
                    return this.legendVisibility === 'automatic' ? simulation.simulationActive && ['heatmap', 'trajectory'].includes(visualization.visualizationMode) : this.legendVisibility === 'shown';
                }});
                export const timeline = $state({playbackMode: false});
                export const history = {simulationHistory: []};
                export const releaseConfig = $state({releases: [{}]});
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
