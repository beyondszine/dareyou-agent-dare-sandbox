// Local performance sampler (dependency-free, Node 22+ built-in WebSocket + Chrome DevTools Protocol).
// Usage: start a local preview (python3 -m http.server 8799), then:
//   node tools/perf.mjs [chromePath] [baseUrl]
// Settings: viewport 1365x768, DPR 1, CPU 4x slowdown, no network throttling, cache disabled, fresh profile.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const chrome = process.argv[2] || 'google-chrome';
const base = process.argv[3] || 'http://localhost:8799/index.html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

const port = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-extensions', '--remote-debugging-port=' + port,
  '--user-data-dir=' + mkdtempSync(join(tmpdir(), 'dyperf-')), 'about:blank'], { stdio: 'ignore' });

let target;
for (let i = 0; i < 50 && !target; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch { await sleep(200); }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const listeners = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else listeners.forEach(f => f(m)); });
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.result.value;
const loaded = () => new Promise(r => { const f = m => { if (m.method === 'Page.loadEventFired') { listeners.splice(listeners.indexOf(f), 1); r(); } }; listeners.push(f); });

await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: 1365, height: 768, deviceScaleFactor: 1, mobile: false });
await send('Emulation.setCPUThrottlingRate', { rate: 4 });
const version = (await send('Browser.getVersion')).result.product;

const bytes = {};
listeners.push(m => { if (m.method === 'Network.responseReceived') bytes[m.params.requestId] = { url: m.params.response.url, type: m.params.type }; });
listeners.push(m => { if (m.method === 'Network.loadingFinished' && bytes[m.params.requestId]) bytes[m.params.requestId].size = m.params.encodedDataLength; });

const dcl = [];
for (let i = 0; i < 5; i++) {
  await send('Network.clearBrowserCache');
  const l = loaded(); await send('Page.navigate', { url: base + '?dataset=perf' }); await l; await sleep(200);
  dcl.push(await evalJs(`(()=>{const n=performance.getEntriesByType('navigation')[0];return +(n.domContentLoadedEventEnd-n.startTime).toFixed(1)})()`));
}
const uniq = await evalJs(`Object.fromEntries(performance.getEntriesByType('resource').filter(r=>/\\.(js|css)(\\?|$)/.test(r.name)).map(r=>[r.name.split('/').pop(), r.decodedBodySize]))`);

// Interaction: apply kind-one filter then type "3" in search; time from input dispatch to next painted frame.
const inter = [];
for (let i = 0; i < 5; i++) {
  inter.push(await evalJs(`(()=>{
    const k=document.getElementById('kind'), s=document.getElementById('search');
    k.value='all'; k.dispatchEvent(new Event('change')); s.value=''; s.dispatchEvent(new Event('input'));
    document.body.offsetHeight;
    const t0=performance.now();
    k.value='kind-one'; k.dispatchEvent(new Event('change'));
    s.value='3'; s.dispatchEvent(new Event('input'));
    document.body.offsetHeight; // force style+layout of the new results
    return +(performance.now()-t0).toFixed(1);
  })()`));
}

const count = await evalJs(`document.getElementById('result-count').textContent`);
console.log(JSON.stringify({ browser: version, settings: 'viewport 1365x768, DPR 1, CPU 4x, no network throttling, cache disabled, headless', url: base + '?dataset=perf',
  domContentLoadedMs: { samples: dcl, median: median(dcl), targetMs: 1500 },
  filterKindOneSearch3Ms: { samples: inter, median: median(inter), targetMs: 100, resultCount: count },
  initialJsCssBytes: { files: uniq, totalDecodedBytes: Object.values(uniq).reduce((a, b) => a + b, 0), targetBytes: 350 * 1024 } }, null, 2));
ws.close(); proc.kill();
