// Retakes the student area pictures used on the website. Run from the repository, with Playwright and Python's Pillow installed:
//   node portal-setup/screenshots/take.js
// For the science website's pictures, say where they should go:
//   node portal-setup/screenshots/take.js science <folder>
// It opens the real portal.html with the made-up student in demo.js, so the pictures always match the live design.
const { chromium } = require('playwright'), { execFileSync } = require('child_process');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), SCIENCE = process.argv[2] === 'science', OUT = SCIENCE ? path.resolve(process.argv[3]) : path.join(ROOT, 'images', 'student-area'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = http.createServer((q, r) => {
  let p = q.url.split('?')[0]; if (p === '/portal') p = '/portal.html';
  const file = p === '/vendor/supabase.js' ? path.join(__dirname, 'demo.js') : path.join(ROOT, path.normalize(p));
  fs.readFile(file, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); r.end(b); });
}).listen(0, async () => {
  const browser = await chromium.launch();
  const open = async (width, height, tab) => {
    const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, timezoneId: 'Europe/London', locale: 'en-GB' })).newPage();
    page.on('pageerror', (e) => { console.error('PAGE ERROR', e.message); process.exitCode = 1; });
    await page.clock.setFixedTime(new Date('2027-01-15T16:20:00Z'));
    await page.goto(`http://localhost:${server.address().port}/portal${SCIENCE ? '?for=science' : ''}`);
    await page.waitForSelector('.next-lesson');
    if (tab) await page.evaluate((t) => document.querySelector(`#student-tabs [data-tab=${t}]`).click(), tab);
    // The bar along the bottom of a phone would sit on top of the close-ups
    if (width < 900) await page.addStyleTag({ content: '.app-tabs{display:none!important}' });
    await page.addStyleTag({ content: '.site-header{position:static!important} *{animation:none!important;transition:none!important}' });
    await page.waitForTimeout(150);
    return page;
  };
  // A picture of everything from the top of one element to the bottom of another, with a little space round it
  const shot = async (page, name, from, to, pad = 14, below = pad) => {
    const a = await page.locator(from).first().boundingBox(), b = await page.locator(to || from).last().boundingBox(), v = page.viewportSize();
    const x = Math.max(0, Math.min(a.x, b.x) - pad), y = Math.max(0, a.y - pad), right = Math.min(v.width, Math.max(a.x + a.width, b.x + b.width) + pad);
    await page.screenshot({ path: path.join(TMP, name + '.png'), fullPage: true, clip: { x, y, width: right - x, height: b.y + b.height + below - y } });
    await page.context().close();
  };
  let p = await open(430, 900); await shot(p, 'lesson', '.next-lesson');
  p = await open(430, 900, 'homework'); await p.click('[data-filter=marked]'); await p.waitForTimeout(100); await shot(p, 'homework', '#hw-h1 > summary', '#hw-h1 .hw-feedback', 14);
  p = await open(430, 900, 'messages'); await p.addStyleTag({ content: '.thread-list{max-height:none!important;height:auto!important}' }); await shot(p, 'messages', '.convo .window-bar', '.convo .thread-list', 0, 14);
  p = await open(430, 900, 'payments'); await p.addStyleTag({ content: '.window:has(.pay-box){visibility:hidden}' }); await shot(p, 'payments', '.portal-section-title:has(+ .pay-list)', '.pay-list', 18);
  p = await open(430, 900); await p.click('#bell'); await p.waitForTimeout(100); await shot(p, 'reminders', '#notif-panel', null, 0);
  p = await open(1100, 820); await p.screenshot({ path: path.join(TMP, 'home.png') });
  await browser.close(); server.close();
  fs.mkdirSync(OUT, { recursive: true });
  console.log(execFileSync('python3', ['-c', `
import sys, glob, os
from PIL import Image
for f in sorted(glob.glob(sys.argv[1] + '/*.png')):
    im = Image.open(f).convert('RGB'); n = os.path.basename(f)[:-4]; o = os.path.join(sys.argv[2], n + '.webp')
    im.save(o, 'WEBP', quality=86, method=6); print(n, im.size[0] // 2, im.size[1] // 2, os.path.getsize(o))
`, TMP, OUT]).toString());
  fs.rmSync(TMP, { recursive: true });
});
