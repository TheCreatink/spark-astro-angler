#!/usr/bin/env node
// Renders a contact sheet (front, right, back, left, top, iso) of armoury models to PNG, so a model can be
// looked at, judged and fixed without opening a browser. Needs: npm install && npx playwright install chromium
//   node tools/sheet.mjs cottage              one model
//   node tools/sheet.mjs cottage barrel       several
//   node tools/sheet.mjs --all                every model in index.json
//   node tools/sheet.mjs cottage --view iso   a single large view instead of the six-view sheet
//   --scale            include the human scale figure and a metre ruler (hidden by default)
//   --size 1800x1100   image size     --out tools/out   output folder
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const withScale = args.includes('--scale');
const flagValues = new Set(['--view', '--size', '--out'].flatMap((n) => { const i = args.indexOf(n); return i >= 0 ? [i + 1] : []; }));
const names = args.filter((a, i) => !a.startsWith('--') && !flagValues.has(i));
const [W, H] = opt('--size', '1800x1100').split('x').map(Number);
const view = opt('--view');
const outDir = path.resolve(root, opt('--out', 'tools/out'));

let playwright;
try { playwright = await import('playwright'); } catch {
  try { playwright = createRequire(import.meta.url)('playwright'); } catch {
    console.error('Playwright is not installed. Run:  npm install && npx playwright install chromium');
    process.exit(2);
  }
}
const { chromium } = playwright.chromium ? playwright : playwright.default;

const ids = flagsAll() ? JSON.parse(readFileSync(path.join(root, 'grimoire/armoury/index.json'), 'utf8')).models : names;
function flagsAll() { return args.includes('--all'); }
if (!ids.length) { console.error('Name a model (for example: node tools/sheet.mjs cottage) or use --all.'); process.exit(2); }

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.jpg': 'image/jpeg', '.bin': 'application/octet-stream' };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(root) || !existsSync(file) || file === root) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
let code = 0;
for (const id of ids) {
  const q = (view ? `view=${view}` : 'sheet=1') + (withScale ? '&scale=1' : '');
  await page.goto(`http://127.0.0.1:${port}/forge.html?${q}&model=${encodeURIComponent(id)}`, { waitUntil: 'load' });
  try { await page.waitForFunction(() => window.__benchReady, null, { timeout: 60000 }); } catch { console.error(`${id}: the bench did not finish loading`); code = 1; continue; }
  await page.waitForTimeout(500);
  const file = path.join(outDir, `${id}${view ? '-' + view : '-sheet'}.png`);
  await page.screenshot({ path: file });
  console.log(path.relative(process.cwd(), file));
}
if (problems.length) { console.error('Page errors:\n  ' + problems.join('\n  ')); code = 1; }
await browser.close();
server.close();
process.exit(code);
