#!/usr/bin/env node
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const starter = process.env.HOCUS_STARTER || path.resolve(__dirname, '../../../hocuspocket');
const { chromium } = require(path.join(starter, 'node_modules/playwright'));
const args = process.argv.slice(2), url = args[0];
if (!url || !/^https?:\/\//.test(url)) { console.error('usage: node tools/check-look.js <url> [--out <dir>]'); process.exit(1); }
const outIndex = args.indexOf('--out');
if (outIndex >= 0 && !args[outIndex + 1]) { console.error('--out needs a directory'); process.exit(1); }
const out = outIndex >= 0 ? path.resolve(args[outIndex + 1]) : fs.mkdtempSync(path.join(os.tmpdir(), 'hocus-look-'));
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const context = await browser.newContext({ viewport, reducedMotion: 'no-preference', serviceWorkers: 'block' });
      const page = await context.newPage(), errors = [], foreign = [];
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', e => errors.push(e.message));
      const origin = new URL(url).origin;
      await context.route('**/*', route => {
        if (new URL(route.request().url()).origin !== origin) {
          foreign.push(route.request().url()); return route.abort();
        }
        return route.continue();
      });
      page.on('websocket', socket => foreign.push('WebSocket: ' + socket.url()));
      await page.goto(url, { waitUntil: 'networkidle' });
      const capture = () => page.locator('canvas').evaluateAll(canvases => canvases.map(c => c.toDataURL()));
      const before = await capture();
      await page.waitForTimeout(2000);
      const after = await capture();
      const moving = before.findIndex((pixels, i) => after[i] && pixels !== after[i]);
      if (moving < 0) throw new Error(viewport.width + ': no canvas changed pixels over two seconds');
      console.log('ok ' + viewport.width + ': a game canvas changes pixels');
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth)) {
        throw new Error(viewport.width + ': the page scrolls sideways');
      }
      console.log('ok ' + viewport.width + ': no sideways scroll');
      await page.screenshot({ path: path.join(out, 'look-' + viewport.width + '.png'), fullPage: true });
      await page.evaluate(() => { window.__hocusTookOver = false; });
      await page.locator('canvas').nth(moving).click();
      await page.keyboard.press('ArrowRight');
      if (!await page.evaluate(() => window.__hocusTookOver === true)) throw new Error(viewport.width + ': the game did not report take-over');
      console.log('ok ' + viewport.width + ': pointer and key take-over');
      await page.waitForTimeout(100);
      if (foreign.length) throw new Error(viewport.width + ': request left the page origin: ' + foreign[0]);
      console.log('ok ' + viewport.width + ': every request stays on the page origin');
      if (errors.length) throw new Error(viewport.width + ': browser error: ' + errors[0]);
      console.log('ok ' + viewport.width + ': no console or page errors');
      console.log('ok ' + viewport.width + ': screenshot ' + path.join(out, 'look-' + viewport.width + '.png'));
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error('FAIL ' + e.message); process.exitCode = 1; });
