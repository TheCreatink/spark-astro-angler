#!/usr/bin/env node
// Renders every sound in the songbook offline in headless Chromium and checks it: not silent, not clipping,
// no NaN, ends cleanly. It cannot judge how a sound SOUNDS; open bard.html and listen for that.
//   node tools/check-sounds.mjs        Needs: npm install && npx playwright install chromium
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pw;
try { pw = await import('playwright'); } catch { try { pw = createRequire(import.meta.url)('playwright'); } catch { console.error('Playwright is not installed. Run:  npm install && npx playwright install chromium'); process.exit(2); } }
const { chromium } = pw.chromium ? pw : pw.default;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(root) || !existsSync(file) || file === root) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/bard.html`);
await page.waitForFunction(() => window.__bardStage && window.__bardStage.report.length >= Object.keys(window.__bardStage.book.sounds).length, null, { timeout: 180000 });
const { report, issues } = await page.evaluate(() => ({ report: window.__bardStage.report, issues: window.__bardStage.issues }));
let bad = issues.length + errors.length;
for (const i of issues) console.log('songbook: ' + i);
for (const e of errors) console.log('page error: ' + e);
for (const r of report.sort((a, b) => a.name.localeCompare(b.name))) {
  const db = 20 * Math.log10(Math.max(r.peak, 1e-6)), why = r.nan ? 'has NaN' : r.peak > 0.95 ? 'clips' : r.peak < 0.03 ? 'is nearly silent (under -30 dB)' : '';
  console.log(`${why ? 'FAIL' : 'ok  '} ${r.name.padEnd(24)} peak ${db.toFixed(1).padStart(6)} dB  ${r.seconds.toFixed(2)} s ${why}`);
  if (why) bad++;
}
await browser.close(); server.close();
console.log(bad ? `\n${bad} problem(s)` : `\n${report.length} sounds fine`);
process.exit(bad ? 1 : 0);
