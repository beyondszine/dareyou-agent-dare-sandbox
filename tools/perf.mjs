// Local performance + smoke procedure using Chrome DevTools Protocol (no npm deps; Node >= 22 for global WebSocket).
// Usage: node tools/perf.mjs [chromePath]   -> writes perf/results.json
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.argv[2] || process.env.CHROME || 'google-chrome';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(p).pipe(res);
}).listen(0);
const port = server.address().port;
const base = `http://127.0.0.1:${port}/index.html`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-perf-'));
const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((res, rej) => {
  let buf = ''; proc.stderr.on('data', d => { buf += d; const m = buf.match(/ws:\/\/\S+/); if (m) res(m[0]); });
  setTimeout(() => rej(new Error('chrome did not start')), 15000);
});
const browserVersion = await (await fetch(wsUrl.replace('ws://', 'http://').replace(/\/devtools.*/, '/json/version'))).json();
const targets = await (await fetch(wsUrl.replace('ws://', 'http://').replace(/\/devtools.*/, '/json/list'))).json();
const page = targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const listeners = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else listeners.forEach(l => l(m)); });
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, m => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
const waitLoad = () => new Promise(r => { const l = m => { if (m.method === 'Page.loadEventFired') { listeners.splice(listeners.indexOf(l), 1); r(); } }; listeners.push(l); });

await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
const out = { date: new Date().toISOString(), browser: browserVersion.Browser, cpu: os.cpus()[0].model, cores: os.cpus().length, os: `${os.type()} ${os.release()}`, notes: 'Headless Chrome via CDP, viewport 1365x768 DPR1, CPU 4x slowdown, no network throttling, cache disabled, fresh profile, no extensions.' };

async function viewport(w, h, scale = 1) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false, scale }); }
async function load(url) { const p = waitLoad(); await send('Page.navigate', { url }); await p; await sleep(100); }

// ---- smoke + overflow at both viewports
await send('Emulation.setCPUThrottlingRate', { rate: 1 });
out.overflow = {};
for (const [w, h] of [[390, 844], [1365, 768]]) {
  await viewport(w, h); await load(base);
  out.overflow[`${w}x${h}`] = await evaluate('document.documentElement.scrollWidth <= window.innerWidth');
}
await viewport(1365, 768); await load(base);
out.smoke = await evaluate(`(async () => {
  const q = s => document.querySelector(s), click = s => q(s).click(), r = {};
  click('[data-act=compare][data-id="1"]'); click('[data-act=compare][data-id="3"]'); click('[data-act=compare][data-id="4"]');
  r.replaceOffered = !!q('[data-act=replace]'); click('[data-act=replace][data-id="1"]');
  r.compareRows = [...document.querySelectorAll('#compare-body tbody th')].map(t => t.textContent);
  click('[data-act=select][data-id="3"]');
  q('#slot-slot-one').click(); q('#party').value = '2'; q('#party').dispatchEvent(new Event('input'));
  r.total = q('#total').getAttribute('data-cents');
  click('#to-review'); click('#confirm'); click('#confirm');
  r.records = window.__dayPassState().reservations.length;
  r.remainingAfterConfirm = q('[data-slot-remaining="slot-one"]').textContent;
  click('[data-act=cancel-res][data-id="R-001"]'); click('#reservations [data-act=cancel-res][data-id="R-001"]');
  r.remainingAfterCancel = q('[data-slot-remaining="slot-one"]').textContent;
  click('#back'); q('#slot-slot-two').click();
  r.slotTwoAlert = q('#alert').textContent; r.partyError = q('#err-party').textContent;
  q('#search').value = 'zzqx'; q('#search').dispatchEvent(new Event('input')); r.emptyShown = !q('#empty').hidden;
  click('#empty-reset'); r.afterReset = q('#result-count').textContent;
  return r;
})()`);

// ---- cold loads (5)
await send('Emulation.setCPUThrottlingRate', { rate: 4 });
out.coldLoadDCLms = [];
const sizes = {};
listeners.push(m => { if (m.method === 'Network.responseReceived') sizes[m.params.requestId] = { url: m.params.response.url, type: m.params.type }; if (m.method === 'Network.loadingFinished' && sizes[m.params.requestId]) sizes[m.params.requestId].bytes = m.params.encodedDataLength; });
for (let i = 0; i < 5; i++) {
  await load('about:blank'); for (const k in sizes) delete sizes[k];
  await load(base);
  out.coldLoadDCLms.push(await evaluate(`(() => { const n = performance.getEntriesByType('navigation')[0]; return Math.round((n.domContentLoadedEventEnd - n.startTime) * 10) / 10; })()`));
}
out.coldLoadMedianMs = median(out.coldLoadDCLms);
out.initialJsCssBytesDecoded = ['logic.js', 'app.js', 'styles.css'].reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0);
out.initialResourcesSeenByNetwork = Object.values(sizes).map(s => ({ url: s.url.replace(/^.*\//, ''), type: s.type, transferBytes: s.bytes }));

// ---- interaction: 240 rows, kind-one filter then type "3" (5 runs)
out.interaction = [];
for (let i = 0; i < 5; i++) {
  await load(base + '?dataset=perf');
  await evaluate(`(() => { window.__ev = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__ev.push({ name: e.name, duration: e.duration }))).observe({ type: 'event', durationThreshold: 16, buffered: true }); return true; })()`);
  // kind-one filter via keyboard on the select
  await evaluate(`(() => { const s = document.getElementById('kind'); s.value = 'kind-one'; s.dispatchEvent(new Event('change')); return true; })()`);
  await evaluate(`document.getElementById('search').focus()`);
  await evaluate(`(() => { window.__t0 = null; document.getElementById('search').addEventListener('keydown', e => { window.__t0 = e.timeStamp; }, { once: true }); return true; })()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: '3', code: 'Digit3', text: '3', windowsVirtualKeyCode: 51 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: '3', code: 'Digit3', windowsVirtualKeyCode: 51 });
  const r = await evaluate(`new Promise(res => requestAnimationFrame(() => setTimeout(() => res({ rafPresentMs: Math.round((performance.now() - window.__t0) * 10) / 10, shown: document.getElementById('result-count').textContent, eventTimingOver16ms: window.__ev }), 0)))`);
  out.interaction.push(r);
}
const keyTimes = out.interaction.map(r => { const k = r.eventTimingOver16ms.filter(e => e.name === 'keydown' || e.name === 'keypress' || e.name === 'keyup'); return k.length ? Math.max(...k.map(e => e.duration)) : 16; });
out.interactionEventTimingMs = keyTimes; // 16 means "below Event Timing's 16ms reporting threshold"
out.interactionEventTimingMedianMs = median(keyTimes);
out.interactionRafMs = out.interaction.map(r => r.rafPresentMs);
out.interactionRafMedianMs = median(out.interactionRafMs);

fs.mkdirSync(path.join(root, 'perf'), { recursive: true });
fs.writeFileSync(path.join(root, 'perf', 'results.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
ws.close(); proc.kill(); server.close();
fs.rmSync(profile, { recursive: true, force: true });
process.exit(0);
