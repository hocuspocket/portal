#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const starter = process.env.HOCUS_STARTER || '/home/komsky/.openclaw/workspace/hocuspocket/hocuspocket';
const { chromium } = require(path.join(starter, 'node_modules/playwright'));
const SG = require(path.join(starter, 'tools/sim-common.js'));
const url = process.argv[2] || 'http://localhost:8137/shared/demo.html';
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.evaluate(() => { Object.values(window.players || {}).forEach(p => p.destroy()); document.querySelector('.games').replaceChildren(); });
    for (const id of ['scarf-trick', 'curtain-call']) {
      const tape = JSON.parse(fs.readFileSync(path.join(starter, 'games', id, 'tape.json')));
      const golden = JSON.parse(fs.readFileSync(path.join(starter, 'games', id, 'golden.json')));
      const got = await page.evaluate(async ({ id, tape }) => {
        const canvas = document.createElement('canvas');
        document.querySelector('.games').append(canvas);
        return await new Promise(resolve => {
          let roll = 0x811c9dc5;
          const pix = [];
          const player = HocusPlayer.mount(canvas, id, { rate: 240, onTick(n) {
            const hash = player.inspect().hash;
            for (let s = 0; s < 32; s += 8) roll = Math.imul(roll ^ ((hash >>> s) & 255), 0x01000193) >>> 0;
            if ((n - 1) % tape.sample === 0) pix.push(hash);
            if (n === tape.ticks) {
              player.pause();
              const rgba = Array.from(canvas.getContext('2d').getImageData(0, 0, 320, 240).data);
              const result = { pix, roll, hash, rgba, audio: player.inspect().audio };
              player.destroy(); canvas.remove(); resolve(result);
            }
          } });
        });
      }, { id, tape });
      assert.deepEqual(got.pix, golden.pix, id + ': golden pixel samples');
      assert.equal(got.roll, golden.pixRoll, id + ': golden pixel roll');
      assert.equal(got.audio.context, 'none', id + ': no audio graph during tape');
      const query = Object.fromEntries(new URLSearchParams(tape.query));
      const inst = SG.boot({ scripts: ['games/' + id + '/assets.js', 'games/' + id + '/game.js'], base: 'games/' + id + '/', name: id }, query, { text: true });
      SG.run(inst, tape.ticks, tape.tape, 1);
      const final = SG.hashFB(inst), fb = inst.emu.fb(), pal = inst.palette();
      assert.equal(got.hash, final, id + ': final indexed picture');
      for (let i = 0; i < fb.length; i++) {
        for (let c = 0; c < 3; c++) assert.equal(got.rgba[i * 4 + c], pal[fb[i] * 3 + c], id + ': canvas colour at ' + i);
        assert.equal(got.rgba[i * 4 + 3], 255);
      }
      console.log('ok ' + id + ': golden pixel roll ' + golden.pixRoll + ', page ' + got.roll + '; final starter frame ' + final + ', page ' + got.hash + '; all samples and canvas RGBA agree');
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(e => { console.error('FAIL ' + e.message); process.exitCode = 1; });
