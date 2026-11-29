/**
 * Visual regression: are the key pages still where they were?
 *
 *   node scripts/visual.mjs            compare against test/visual/
 *   node scripts/visual.mjs --update   rewrite the baselines
 *
 * Screenshots are JPEG (small enough to commit) and compared by decoding both images in the
 * browser and counting pixels that differ. A small tolerance is allowed for antialiasing;
 * anything above it means a layout moved, which is exactly the class of change the other
 * checks cannot see: overflow tests pass, links resolve, and the page looks wrong.
 *
 * Requires the preview server (node scripts/serve.mjs) like the other browser checks.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.AUDIT_URL || 'http://127.0.0.1:4173';
const PORT = Number(process.env.VISUAL_PORT || 9351);
const DIR = path.join(ROOT, 'test', 'visual');
const UPDATE = process.argv.includes('--update');
const TOLERANCE = Number(process.env.VISUAL_TOLERANCE || 0.003);   // 0.3% of pixels

// Deterministic pages only. The game page draws a random tree on every load, so comparing it
// pixel by pixel reports a regression every time the RNG picks a different species; its
// layout is covered by the page audit and its behaviour by the interaction tests instead.
const PAGES = [
  ['home', '/'],
  ['tools', '/tools/'],
  ['changelog', '/changelog/'],
];
const VIEWPORTS = [
  ['desktop', 1280, 800],
  ['mobile', 390, 844],
];

const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (url) => new Promise((res, rej) => http.get(url, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => res(d)); }).on('error', rej));

function cdp(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const pending = new Map();
    ws.addEventListener('open', () => resolve({
      send(method, params = {}) {
        const mine = ++id;
        return new Promise((res, rej) => { pending.set(mine, { res, rej }); ws.send(JSON.stringify({ id: mine, method, params })); });
      },
      close: () => ws.close(),
    }));
    ws.addEventListener('error', reject);
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const { res, rej } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
      }
    });
  });
}

const fileOf = (page, vp) => path.join(DIR, `${page}-${vp}.jpg`);

async function main() {
  if (!CHROME) { console.error('  no Chrome found'); process.exit(1); }
  try { await get(BASE + '/robots.txt'); } catch {
    console.error(`  the preview server is not answering on ${BASE}`);
    process.exit(1);
  }
  fs.mkdirSync(DIR, { recursive: true });

  const profile = path.join(process.env.TEMP || '/tmp', 'ealoong-visual');
  fs.rmSync(profile, { recursive: true, force: true });
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--hide-scrollbars', '--force-device-scale-factor=1', '--no-first-run', 'about:blank'], { stdio: 'ignore' });

  let c;
  try {
    for (let i = 0; i < 40; i++) { try { await get(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(150); } }
    const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
    c = await cdp(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await c.send('Page.enable');
    await c.send('Runtime.enable');
    const evaluate = async (expr) => {
      const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'evaluate failed');
      return r.result.value;
    };

    console.log('');
    console.log(`  Visual regression${UPDATE ? ' (updating baselines)' : ''}  ${BASE}`);
    console.log('  ' + '─'.repeat(66));

    let failures = 0;
    for (const [name, url] of PAGES) {
      for (const [vp, width, height] of VIEWPORTS) {
        await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: vp === 'mobile' });
        await c.send('Page.navigate', { url: BASE + url });
        await sleep(900);
        const shot = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 82, captureBeyondViewport: false });
        const current = shot.data;
        const file = fileOf(name, vp);

        if (UPDATE) {
          fs.writeFileSync(file, Buffer.from(current, 'base64'));
          console.log(`  ✓ ${name}-${vp}  baseline written (${(Buffer.from(current, 'base64').length / 1024).toFixed(0)} KB)`);
          continue;
        }
        if (!fs.existsSync(file)) {
          console.log(`  ! ${name}-${vp}  no baseline (run --update)`);
          continue;
        }
        const baseline = fs.readFileSync(file).toString('base64');

        // Compare inside the browser: decode both images, count pixels that differ.
        await c.send('Page.navigate', { url: 'about:blank' });
        await sleep(80);
        const ratio = await evaluate(`(async () => {
          const load = (b64) => new Promise((res, rej) => {
            const img = new Image();
            img.onload = () => res(img);
            img.onerror = rej;
            img.src = 'data:image/jpeg;base64,' + b64;
          });
          const [a, b] = await Promise.all([load(${JSON.stringify(baseline)}), load(${JSON.stringify(current)})]);
          if (a.width !== b.width || a.height !== b.height) return 1;
          const canvas = document.createElement('canvas');
          canvas.width = a.width; canvas.height = a.height;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(a, 0, 0);
          const da = ctx.getImageData(0, 0, a.width, a.height).data;
          ctx.clearRect(0, 0, a.width, a.height);
          ctx.drawImage(b, 0, 0);
          const db = ctx.getImageData(0, 0, a.width, a.height).data;
          let different = 0;
          for (let i = 0; i < da.length; i += 4) {
            if (Math.abs(da[i] - db[i]) > 6 || Math.abs(da[i + 1] - db[i + 1]) > 6 || Math.abs(da[i + 2] - db[i + 2]) > 6) different++;
          }
          return different / (a.width * a.height);
        })()`);

        const ok = ratio <= TOLERANCE;
        if (!ok) failures++;
        console.log(`  ${ok ? '✓' : '✗'} ${name}-${vp}  ${(ratio * 100).toFixed(3)}% pixels differ (limit ${(TOLERANCE * 100).toFixed(1)}%)`);
      }
    }

    console.log('  ' + '─'.repeat(66));
    if (!UPDATE) console.log(`  ${failures ? `${failures} page(s) moved` : 'no visual regressions'}`);
    console.log('');
    process.exitCode = failures ? 1 : 0;
  } finally {
    if (c) c.close();
    chrome.kill();
  }
}

main().catch((e) => { console.error(`  ${e.message}`); process.exit(1); });
