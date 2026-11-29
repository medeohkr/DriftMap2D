import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from '../../web/node_modules/vite/dist/node/index.js';

const root = fileURLToPath(new URL('../../web', import.meta.url)).replaceAll('\\', '/');
const wasm = await readFile(new URL('../../web/src/pkg/proteus_wasm_bg.wasm', import.meta.url));
const entry = `
import init, { Proteus, preload_forcing, cancel_marker_preloads, clear_preloads } from '${root}/src/pkg/proteus_wasm.js';
(async () => {
    const checks = [];
    const requests = [];
    const check = (condition, label) => { if (!condition) throw new Error(label); checks.push(label); };
    const flush = () => new Promise(resolve => setTimeout(resolve, 0));
    const until = async predicate => {
        for (let i = 0; i < 100 && !predicate(); i++) await flush();
        if (!predicate()) throw new Error('Timed out waiting for request lifecycle');
    };
    // Inspect real AbortSignals passed by the rebuilt WASM/Gloo transport.
    window.fetch = (request, options) => new Promise((resolve, reject) => {
        const signal = request instanceof Request ? request.signal : options?.signal;
        requests.push({ url: String(request.url ?? request), signal });
        if (!signal) return reject(new Error('Missing AbortSignal'));
        const abort = () => reject(new DOMException('Aborted', 'AbortError'));
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
    });
    try {
        const bytes = Uint8Array.from(atob('${wasm.toString('base64')}'), c => c.charCodeAt(0));
        await init({ module_or_path: bytes });
        await preload_forcing(new Float32Array([4.5, 60]), 20261129, 'global');
        await until(() => requests.length > 0);
        const obsolete = requests.slice();
        cancel_marker_preloads();
        await until(() => obsolete.every(request => request.signal.aborted));
        check(true, 'Moving a marker aborts obsolete browser downloads');

        const count = requests.length;
        await preload_forcing(new Float32Array([-125, 48.4]), 20261129, 'global');
        await until(() => requests.length > count);
        check(requests.slice(count).some(request => !request.signal.aborted), 'The new location starts fresh, live downloads');
        clear_preloads();
        await until(() => requests.every(request => request.signal.aborted));
        check(true, 'Reset aborts queued and active preload requests');

        const releases = JSON.stringify([{ lon: 4.5, lat: 60, radius: 500, schedule: [{ amount: 100, duration: 0 }] }]);
        const engine = new Proteus('generic', '{"wind_factor":0.02,"wind_deflection":0}',
            '2026-11-29 00:00', releases, 10, 15, 'euler', 'constant', new Float32Array([10, 0.1]), 'global');
        const beforeLandmask = requests.length;
        const landmask = engine.load_landmask_tiles(new Float32Array([4.5, 60])).then(() => 'resolved', error => error.name);
        await until(() => requests.length > beforeLandmask);
        cancel_marker_preloads();
        check(await landmask === 'AbortError', 'Marker cancellation unwinds pending landmask loading');
        check(typeof engine.is_on_land(4.5, 60) === 'boolean', 'The engine is readable after landmask cancellation');

        await engine.step(0);
        const beforeStep = requests.length;
        let settled = false;
        const step = engine.step(1).then(() => { settled = true; return 'resolved'; }, error => { settled = true; return error.name; });
        await until(() => requests.length > beforeStep);
        cancel_marker_preloads();
        await flush();
        check(!settled && requests.slice(beforeStep).some(request => !request.signal.aborted),
            'Marker cancellation preserves a running simulation demand');
        clear_preloads();
        check(await step === 'AbortError', 'Reset unwinds a tile-loading simulation step');
        await until(() => requests.every(request => request.signal.aborted));
        check(Number.isFinite(engine.current_day()), 'The cancelled step releases the Rust engine borrow');
        engine.free();
        document.body.innerHTML = '<pre id="results">' + JSON.stringify({ passed: true, checks, requests: requests.length }) + '</pre>';
    } catch (error) {
        document.body.innerHTML = '<pre id="results">' + JSON.stringify({ passed: false, checks, error: String(error) }) + '</pre>';
    }
})();
`;
const output = await build({
    root, configFile: false, logLevel: 'error',
    plugins: [{
        name: 'tile-cancellation-fixture',
        resolveId(id) { if (id === 'tile-cancellation-fixture') return '\0tile-cancellation-fixture'; },
        load(id) { if (id === '\0tile-cancellation-fixture') return entry; },
    }],
    build: { write: false, minify: false, rollupOptions: { input: 'tile-cancellation-fixture', output: { format: 'iife' } } },
});
const javascript = output.output.find(item => item.type === 'chunk').code;
const directory = await mkdtemp(path.join(tmpdir(), 'driftmap-cancellation-'));
try {
    const html = path.join(directory, 'test.html');
    await writeFile(html, '<!doctype html><body><script>' + javascript.replaceAll('</script', '<\\/script') + '</script>');
    const browser = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
    const result = spawnSync(browser, ['--headless=new', '--disable-gpu', '--no-first-run',
        '--disable-background-networking', '--disable-extensions',
        '--user-data-dir=' + path.join(directory, 'profile'), '--dump-dom', '--virtual-time-budget=5000',
        pathToFileURL(html).href], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
    if (result.error) throw result.error;
    const match = result.stdout.match(/<pre id="results">(.*?)<\/pre>/s);
    assert.ok(match, 'Browser did not return results: ' + result.stderr.slice(-1500));
    const report = JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
    console.log(JSON.stringify(report, null, 2));
    assert.equal(report.passed, true, report.error);
} finally {
    assert.equal(path.dirname(directory), path.resolve(tmpdir()));
    assert.ok(path.basename(directory).startsWith('driftmap-cancellation-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
