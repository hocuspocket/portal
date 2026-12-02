#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const path = require('path');
const starter = process.env.HOCUS_STARTER || path.resolve(__dirname, '../../../hocuspocket');
const { chromium } = require(path.join(starter, 'node_modules/playwright'));
const url = process.argv[2] || 'http://localhost:8137/shared/demo.html';
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.waitForTimeout(500);
    let state = await page.evaluate(() => Object.fromEntries(Object.entries(players).map(([k, p]) => [k, p.inspect()])));
    assert(state.scarf.tick > state.slow.tick * 3, 'quarter speed advances fewer ticks');
    assert.equal(state.scarf.audio.context, 'none');
    const stopped = await page.evaluate(() => { players.scarf.pause(); return players.scarf.tick; });
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => players.scarf.tick), stopped);
    assert(await page.evaluate(n => players.curtain.tick > n, state.curtain.tick));
    await page.evaluate(() => players.scarf.resume());
    await page.waitForTimeout(150);
    assert(await page.evaluate(n => players.scarf.tick > n, stopped));
    console.log('ok independent players, quarter speed, pause and resume');

    await page.evaluate(() => { document.querySelector('#scarf').style.position = 'absolute'; document.querySelector('#scarf').style.top = '4000px'; });
    await page.waitForTimeout(150);
    const offscreen = await page.evaluate(() => players.scarf.tick);
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => players.scarf.tick), offscreen);
    await page.evaluate(() => { document.querySelector('#scarf').style.position = ''; document.querySelector('#scarf').style.top = ''; });
    await page.waitForTimeout(150);
    assert(await page.evaluate(n => players.scarf.tick > n, offscreen));
    // Simulate the browser's visibility signal; headless tabs stay visible.
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
    const hidden = await page.evaluate(() => players.scarf.tick);
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => players.scarf.tick), hidden);
    await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
    console.log('ok off-screen pause and resume, simulated hidden-document pause');

    await page.evaluate(() => { players.scarf.pause(); window.beforeTakeOver = players.scarf.inspect(); players.scarf.takeOver(); });
    const takeover = await page.evaluate(() => players.scarf.inspect());
    assert.equal(takeover.audio.context, 'none', 'programmatic take-over is silent');
    // No restart: the first tick remains near the previous position.
    assert(takeover.tick >= stopped);
    await page.locator('#scarf').focus();
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(70);
    assert(await page.evaluate(() => players.scarf.inspect().held.right));
    assert.notEqual(await page.evaluate(() => players.scarf.inspect().audio.context), 'none');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => players.scarf.inspect().held.right), false);
    const button = page.locator('#curtain-pad [data-btn="left"]');
    const box = await button.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(70);
    assert(await page.evaluate(() => players.curtain.inspect().held.left));
    await page.mouse.up();
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => players.curtain.inspect().held.left), false);
    console.log('ok live keyboard and touch pad, gesture-gated audio');

    await page.evaluate(() => {
      Object.values(players).forEach(p => p.destroy());
      window.loopFrames = [];
      let cycles = 0;
      window.loopPlayer = HocusPlayer.mount(document.querySelector('#scarf'), 'scarf-trick', { rate: 240, onTick(n) {
        if (n === 120) {
          loopFrames.push(loopPlayer.inspect().hash);
          if (++cycles === 2) loopPlayer.pause();
        }
      } });
    });
    await page.waitForFunction(() => loopFrames.length === 2, null, { timeout: 30000 });
    const loopFrames = await page.evaluate(() => loopFrames);
    assert.equal(loopFrames[0], loopFrames[1], 'loop resets the game and save state');
    await page.evaluate(() => { loopPlayer.destroy(); window.remount = HocusPlayer.mount(document.querySelector('#scarf'), 'curtain-call'); remount.destroy(); });
    console.log('ok exact loop reset, destroy and remount');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    assert.equal(await page.evaluate(() => players.scarf.tick), 120);
    const still = await page.locator('#scarf').evaluate(c => c.toDataURL());
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(() => players.scarf.tick), 120);
    assert.equal(await page.locator('#scarf').evaluate(c => c.toDataURL()), still);
    await page.locator('#scarf-resume').click();
    await page.waitForTimeout(150);
    assert(await page.evaluate(() => players.scarf.tick > 120));
    await page.evaluate(() => Object.values(players).forEach(p => p.destroy()));
    assert.deepEqual(errors, []);
    console.log('ok fixed reduced-motion picture, explicit resume, no page errors');
  } finally { await browser.close(); }
})().catch(e => { console.error('FAIL ' + e.message); process.exitCode = 1; });
