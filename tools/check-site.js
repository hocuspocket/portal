#!/usr/bin/env node
'use strict';
/* Browser checks of the site: a built release, or the live one.
 *
 *   node tools/check-site.js <release folder> [--only <sections>] [--shots <folder>]
 *   node tools/check-site.js --live [--only replay,player,pages,a11y]
 *
 * Sections: replay, player, pages, a11y, budget, sealed, stuck, tampered.
 *
 * A release folder holds manifest.json and portal.tar.gz. The archive is
 * verified first, then served to Chromium by tools/lib/live.js as
 * https://hocuspocket.com and https://play.hocus-pocket.com, with the games
 * answered from vendor/starter and the pinned checkouts in sources/ (tools/lib/sources.js)
 * as GitHub's raw host would. No request reaches
 * the network. --live asks the real site instead, and can only run the
 * sections that need no made-up site.
 * Written by Claude (Anthropic) in Claude Code. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');
const { checkRelease } = require('./check-release');
const { build } = require('./build-site');
const { serve, observe, SLOW_4G, PORTAL, PLAY, RAW } = require('./lib/live');
const root = path.resolve(__dirname, '..');
const vendor = path.join(root, 'vendor/starter');
const sources = require('./lib/sources');
const pin = JSON.parse(fs.readFileSync(path.join(root, 'games.json'), 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const GAME_FILES = ['assets.js', 'cart.json', 'game.js', 'tape.json'];
const SAY = { hash: 'The game on GitHub is not the one that was reviewed. It was not played.', fetch: 'GitHub did not send the game. Try again in a minute.',
  stuck: 'The game stopped answering and was shut.' };

// The games as GitHub's raw host would answer for them, keyed by the path after the host name.
function rawGames(change) {
  const games = new Map();
  for (const id of Object.keys(pin.games)) for (const name of sources.filesOf(pin, id)) {
    let bytes = sources.read(pin, id, name);
    if (change) bytes = change(id, name, bytes);
    const game = pin.games[id];
    if (bytes) games.set((game.repository || pin.repository) + '/' + (game.commit || pin.commit) + '/games/' + id + '/' + name, bytes);
  }
  return games;
}

function readTree(dir) {
  const files = new Map();
  (function walk(at) {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const file = path.join(at, entry.name);
      if (entry.isDirectory()) walk(file); else files.set(path.relative(dir, file).split(path.sep).join('/'), fs.readFileSync(file));
    }
  })(dir);
  return files;
}

async function open(browser, files, games, options = {}) {
  const context = await browser.newContext({ viewport: options.viewport || { width: 1440, height: 900 }, reducedMotion: options.reduced ? 'reduce' : 'no-preference' });
  // No files means the live site: nothing is answered here, requests are only written down.
  const log = files ? await serve(context, files, games, options.net) : observe(context);
  if (options.init) await context.addInitScript(options.init);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push('page error: ' + error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push('console: ' + message.text()); });
  return { context, page, log, errors };
}

// A frame that spins for ever can keep a close waiting. Nothing here depends on a tidy close.
const shut = context => Promise.race([context.close().catch(() => {}), new Promise(resolve => setTimeout(resolve, 5000))]);
const state = (page, slot) => page.evaluate(id => window.HocusHost && window.HocusHost.state(id), slot);
const inspect = (page, slot) => page.evaluate(id => window.HocusHost.inspect(id), slot);
async function settled(page, slot) {
  try { await page.waitForFunction(id => { const s = window.HocusHost && window.HocusHost.state(id); return s && (s.loaded || s.failed); }, slot, { timeout: 30000 }); }
  catch (e) { throw new Error(slot + ' did not load in 30 s: ' + JSON.stringify(await state(page, slot).catch(() => null))); }
  return state(page, slot);
}
function onlyOurHosts(log, what) {
  assert.deepEqual(log.outside, [], what + ': a request was made to another host');
  const hosts = new Set(log.requests.map(url => new URL(url).origin));
  for (const host of hosts) assert([PORTAL, PLAY, RAW].includes(host), what + ': unexpected host ' + host);
  return hosts;
}

// Each game's tape, played in the sealed frame, must reach the sums in its golden file. A game that
// draws straight to the browser's canvas has no console picture: its tape must play through clean.
async function replay(browser, files) {
  // One pass of a game's tape in the sealed frame, at the check's rate: what the frame proved.
  async function prove(id) {
    const { context, page, errors } = await open(browser, files, rawGames(), { init: () => {
      window.__HOCUS_CHECK = { rate: 240, proof: true };
      window.addEventListener('hocus:proof', event => { window.__proof = event.detail; });
    } });
    try {
      await page.goto(PORTAL + '/games/' + id + '/');
      try { await page.waitForFunction(() => window.__proof, null, { timeout: 120000 }); } catch (e) {
        throw new Error(id + ': no proof from the sealed frame. Player: ' + JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('.screen[data-game]'), el => window.HocusHost && window.HocusHost.state(el.id))).catch(() => null)) + '. Page: ' + errors.join(' | '));
      }
      return { got: await page.evaluate(() => window.__proof), errors };
    } finally { await shut(context); }
  }
  for (const id of Object.keys(pin.games)) {
    const dir = sources.dirOf(pin, id), SG = require(path.join(dir, 'tools/sim-common.js'));
    const { got, errors } = await prove(id);
    const tape = JSON.parse(sources.read(pin, id, 'tape.json'));
    if (sources.isCanvas(pin, id)) {
      assert.equal(got.audio.context, 'none', id + ': no audio graph during the tape');
      assert(got.rgba.some((v, i) => i % 4 !== 3 && v !== got.rgba[i % 4]), id + ': the canvas shows a picture');
      assert.deepEqual(errors, [], id + ': errors on the page');
      // The frame seeds the game's Math.random from the tape's query, so a second pass draws the same last picture.
      const again = await prove(id);
      assert.deepEqual(again.errors, [], id + ': errors on the page, second pass');
      assert(again.got.rgba.length === got.rgba.length && again.got.rgba.every((v, i) => v === got.rgba[i]), id + ': a second pass of the tape ends on another picture');
      console.log('ok ' + id + ' in the sealed frame: its tape of ' + tape.ticks + ' ticks plays through on the canvas without an error, and twice to the same last picture');
      continue;
    }
    const golden = JSON.parse(fs.readFileSync(path.join(dir, 'games', id, 'golden.json')));
    assert.deepEqual(got.pix, golden.pix, id + ': golden pixel samples');
    assert.equal(got.roll, golden.pixRoll, id + ': golden pixel roll');
    assert.equal(got.audio.context, 'none', id + ': no audio graph during the tape');
    const inst = SG.boot({ scripts: sources.scriptsOf(pin, id), base: 'games/' + id + '/', name: id },
      Object.fromEntries(new URLSearchParams(tape.query)), { text: true });
    SG.run(inst, tape.ticks, tape.tape, 1);
    const final = SG.hashFB(inst), fb = inst.emu.fb(), pal = inst.palette();
    assert.equal(got.hash, final, id + ': final indexed picture');
    for (let i = 0; i < fb.length; i++) {
      for (let c = 0; c < 3; c++) assert.equal(got.rgba[i * 4 + c], pal[fb[i] * 3 + c], id + ': canvas colour at ' + i);
      assert.equal(got.rgba[i * 4 + 3], 255);
    }
    assert.deepEqual(errors, [], id + ': errors on the page');
    console.log('ok ' + id + ' in the sealed frame: golden pixel roll ' + golden.pixRoll + ', frame ' + got.roll + '; final picture ' + final + ', frame ' + got.hash + '; every sample and canvas colour agrees');
  }
}

// The front page: tape, pause, take-over, keys, the drawn pad, Escape, and a still picture for reduced motion.
async function player(browser, files) {
  let { context, page, errors, log } = await open(browser, files, rawGames());
  try {
    await page.goto(PORTAL + '/');
    assert.equal((await settled(page, 'featured')).failed, null);
    assert.equal(await page.textContent('#featured-status'), 'Tape playing. Touch to play.');
    const first = await inspect(page, 'featured');
    assert.equal(first.audio.context, 'none', 'no sound before a touch');
    await page.waitForTimeout(300);
    assert((await inspect(page, 'featured')).tick > first.tick, 'the tape advances');
    await page.click('#featured-pause');
    await page.waitForTimeout(150);
    const stopped = (await inspect(page, 'featured')).tick;
    await page.waitForTimeout(250);
    assert.equal((await inspect(page, 'featured')).tick, stopped, 'pause stops the tape');
    assert.equal(await page.textContent('#featured-pause'), 'Watch');
    await page.click('#featured-pause');
    await page.waitForTimeout(250);
    assert((await inspect(page, 'featured')).tick > stopped, 'the tape carries on');
    assert.equal(await page.textContent('#featured-pause'), 'Pause');
    console.log('ok front page: tape plays silently in the frame, pause and resume');

    await page.click('#featured-play');
    await page.waitForFunction(() => document.getElementById('featured-status').textContent === 'You are playing');
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'IFRAME', 'Play moves focus to the screen');
    assert.equal((await inspect(page, 'featured')).audio.context, 'none', 'Play alone starts no sound in the frame');
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(120);
    let seen = await inspect(page, 'featured');
    assert(seen.held.right, 'a held key reaches the game');
    assert.notEqual(seen.audio.context, 'none', 'sound may start after a key press');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(80);
    assert.equal((await inspect(page, 'featured')).held.right, false);
    const box = await page.locator('#featured-pad [data-btn="left"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(120);
    assert((await inspect(page, 'featured')).held.left, 'the drawn pad reaches the game');
    await page.mouse.up();
    await page.waitForTimeout(80);
    assert.equal((await inspect(page, 'featured')).held.left, false);
    await page.locator('#featured iframe').focus();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('featured-status').textContent === 'Your game is paused');
    assert.equal(await page.textContent('#featured-pause'), 'Resume', 'a game of your own is resumed, a tape is watched');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'featured-pause', 'Escape leaves the screen for the pause button');
    assert.deepEqual(errors, []);
    onlyOurHosts(log, 'front page');
    console.log('ok front page: take-over, keyboard, drawn pad, sound only after a key, Escape leaves the screen');
  } finally { await shut(context); }

  ({ context, page, errors } = await open(browser, files, rawGames(), { reduced: true }));
  try {
    await page.goto(PORTAL + '/');
    await settled(page, 'featured');
    assert.equal(await page.textContent('#featured-status'), 'Still preview. Press Play.');
    assert.equal((await inspect(page, 'featured')).tick, 120);
    await page.waitForTimeout(300);
    assert.equal((await inspect(page, 'featured')).tick, 120, 'reduced motion shows a still picture');
    await page.click('#featured-pause');
    await page.waitForTimeout(250);
    assert((await inspect(page, 'featured')).tick > 120, 'and plays when asked');
    assert.deepEqual(errors, []);
    console.log('ok reduced motion: a still picture until asked');
  } finally { await shut(context); }

  ({ context, page, errors } = await open(browser, files, rawGames()));
  try {
    await page.goto(PORTAL + '/games/');
    const ids = Object.keys(pin.games);
    // Screens further down mount as they come near the window: scroll to each in turn.
    for (const id of ids) {
      await page.locator('#g-' + id).scrollIntoViewIfNeeded();
      assert.equal((await settled(page, 'g-' + id)).failed, null);
    }
    // The site scrolls smoothly, so a click that scrolls first can land before the page stops moving.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.locator('#g-' + ids[0] + ' iframe').click();
    try { await page.waitForFunction(id => window.HocusHost.state(id).live, 'g-' + ids[0], { timeout: 10000 }); }
    catch (e) { throw new Error('g-' + ids[0] + ' did not go live when clicked: ' + JSON.stringify(await state(page, 'g-' + ids[0])) + ' ' + errors.join(' | ')); }
    for (const id of ids.slice(1)) {
      try { await page.waitForFunction(other => window.HocusHost.state(other).paused, 'g-' + id, { timeout: 10000 }); }
      catch (e) { throw new Error('g-' + id + ' did not pause when another screen was taken over: ' + JSON.stringify(await state(page, 'g-' + id))); }
    }
    assert.deepEqual(errors, []);
    console.log('ok gallery: ' + ids.length + ' screens play; taking one over pauses the rest');
  } finally { await shut(context); }
}

// The pages in the sitemap, and the page the web server answers a missing address with.
const PATHS = require('../site/pages.js').paths(pin).concat(['/404.html']);
const SIZES = [['wide', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]];
// Open a page and wait until every screen on it has its game.
async function visit(page, at) {
  const response = await page.goto(PORTAL + at);
  assert.equal(response.status(), 200, at);
  for (const slot of await page.$$eval('.screen[data-game]', nodes => nodes.map(n => n.id))) {
    await page.locator('#' + slot).scrollIntoViewIfNeeded();
    assert.equal((await settled(page, slot)).failed, null, at + ': ' + slot);
  }
}

// Every page: no error, no other host, no cookie, working links, one heading, nothing wider than a phone.
async function pagesCheck(browser, files, shots) {
  const paths = PATHS;
  const reached = new Map();
  for (const [label, viewport] of SIZES) {
    const { context, page, errors, log } = await open(browser, files, rawGames(), { viewport, reduced: true });
    try {
      for (const at of paths) {
        await visit(page, at);
        // The page's own policy lets it frame the player's domain and nothing else.
        const policy = await page.$eval('meta[http-equiv="Content-Security-Policy"]', meta => meta.content);
        assert.equal(/(?:^|; )frame-src ([^;]*)/.exec(policy)[1], PLAY, at + ': frame-src');
        // Pages fetch games from GitHub; the install page fetches the firmware from this site and hands it on as blob: addresses.
        assert.equal(/(?:^|; )connect-src ([^;]*)/.exec(policy)[1], at === '/install/' ? "'self' blob:" : RAW, at + ': connect-src');
        assert.equal(await page.locator('h1').count(), 1, at + ': one main heading');
        // What search engines and link previews read: the production address, and data that parses.
        assert.equal(await page.$eval('link[rel="canonical"]', l => l.href), PORTAL + at, at + ': canonical');
        assert.equal(await page.$eval('meta[property="og:url"]', m => m.content), PORTAL + at, at + ': og:url');
        const data = JSON.parse(await page.$eval('script[type="application/ld+json"]', s => s.textContent));
        assert.equal(data['@context'], 'https://schema.org', at + ': structured data');
        assert.equal(data.url, PORTAL + at, at + ': structured data url');
        assert.match(await page.title(), /Hocus Pocket/, at);
        assert.equal(await page.locator('header nav a').count(), 4, at + ': navigation');
        for (const href of await page.$$eval('a[href^="/"]', links => links.map(a => a.getAttribute('href')))) {
          let name = href.split('#')[0].slice(1);
          if (!name || name.endsWith('/')) name += 'index.html';
          if (!files && !reached.has(name)) reached.set(name, (await context.request.get(PORTAL + '/' + name)).status() === 200);
          assert(files ? files.has(name) : reached.get(name), at + ': link to a missing page: ' + href);
        }
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert(wide <= 0, at + ' (' + label + '): the page is ' + wide + 'px wider than the window');
        if (shots) {
          fs.mkdirSync(shots, { recursive: true });
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({ path: path.join(shots, label + at.replace(/\//g, '_') + '.png'), fullPage: true });
        }
      }
      assert.deepEqual(errors, [], label + ': errors on a page');
      const hosts = onlyOurHosts(log, label);
      assert.deepEqual(await context.cookies(), [], 'no cookie is set');
      assert.match(await (await page.goto(PORTAL + '/')).text(), /Hocus Pocket/);
      console.log('ok ' + paths.length + ' pages (' + label + '): no error, no cookie, links resolve, hosts ' + [...hosts].map(h => new URL(h).host).join(', '));
    } finally { await shut(context); }
  }
  // The player's own files are not served on the portal's domain, and the frame page does nothing when opened by itself.
  const { context, page } = await open(browser, files, rawGames());
  try {
    assert.equal((await page.goto(PORTAL + '/player/frame.html')).status(), 404);
    await page.goto(PLAY + '/frame.html');
    await page.waitForFunction(() => /only runs inside its sealed frame/.test(document.body.textContent));
    console.log('ok the frame page refuses to run outside its sealed frame, and the portal domain does not serve it');
  } finally { await shut(context); }
}

// An accessibility scan of every page and of the player inside each sealed frame.
async function a11y(browser, files) {
  const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  let documents = 0, rules = 0;
  for (const [label, viewport] of SIZES) {
    const { context, page } = await open(browser, files, rawGames(), { viewport, reduced: true });
    try {
      for (const at of PATHS) {
        await visit(page, at);
        // A frame on another site cannot be scanned from its page, so each document is scanned by itself.
        for (const frame of page.frames()) {
          await frame.evaluate(axe);
          const found = await frame.evaluate(() => window.axe.run(document, { iframes: false, resultTypes: ['violations'] }));
          const bad = found.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
            .map(v => v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', '));
          assert.deepEqual(bad, [], at + ' (' + label + ', ' + new URL(frame.url()).host + ')');
          documents++; rules = Math.max(rules, found.passes.length + found.violations.length + found.incomplete.length + found.inapplicable.length);
        }
      }
    } finally { await shut(context); }
  }
  console.log('ok accessibility: ' + documents + ' documents (each page at two sizes, and the player in every frame), ' + rules + ' axe rules, nothing serious or critical');
}

// The front page on a slow phone: from the address to a game that can be played, three times, each within the budget.
async function budget(browser, files) {
  const LIMIT = 5000, times = [];
  for (let pass = 0; pass < 3; pass++) {
    const { context, page } = await open(browser, files, rawGames(), { viewport: SIZES[1][1], net: SLOW_4G });
    try {
      // A processor four times slower, for the page and for the player's frame once it exists.
      const slow = async target => { try { await (await context.newCDPSession(target)).send('Emulation.setCPUThrottlingRate', { rate: 4 }); } catch { /* same process as its page */ } };
      await slow(page);
      page.on('framenavigated', frame => { if (frame !== page.mainFrame()) slow(frame); });
      const from = Date.now();
      await page.goto(PORTAL + '/', { waitUntil: 'commit' });
      await page.waitForFunction(() => { const s = window.HocusHost && window.HocusHost.state('featured'); return s && (s.loaded || s.failed); }, null, { timeout: 30000, polling: 50 });
      times.push(Date.now() - from);
      const now = await state(page, 'featured');
      assert.equal(now.failed, null);
      assert.equal(await page.isDisabled('#featured-play'), false, 'Play can be pressed');
    } finally { await shut(context); }
  }
  assert(times.every(ms => ms <= LIMIT), 'first playable frame took ' + times.join(', ') + ' ms; the budget is ' + LIMIT);
  console.log('ok budget: front page playable in ' + times.join(', ') + ' ms on a modelled slow 4G link (1.6 Mbit/s, 150 ms) with a processor four times slower; the budget is ' + LIMIT);
}

// A site built around the hostile fixture, as if that game had been listed and its hashes recorded.
function hostileSite(scratch, mode, rtcPort = 9) {
  const hostile = {
    'assets.js': Buffer.from('var HOSTILE_ASSETS = 1;\n'),
    'game.js': Buffer.from(fs.readFileSync(path.join(__dirname, 'fixtures/hostile-game.js'), 'utf8').replace('"__MODE__"', JSON.stringify(mode)).replaceAll('__RTC_PORT__', String(rtcPort))),
    'tape.json': fs.readFileSync(path.join(vendor, 'games', pin.featured, 'tape.json')),
    'cart.json': fs.readFileSync(path.join(vendor, 'games', pin.featured, 'cart.json'))
  };
  const bad = JSON.parse(JSON.stringify(pin));
  bad.games = { [pin.featured]: bad.games[pin.featured] };
  for (const name of GAME_FILES) bad.games[pin.featured].files[name] = sha(hostile[name]);
  const dir = path.join(scratch, 'hostile-' + mode);
  build(dir, PLAY, bad);
  const games = new Map(GAME_FILES.map(name => [pin.repository + '/' + pin.commit + '/games/' + pin.featured + '/' + name, hostile[name]]));
  return { files: readTree(dir), games };
}

async function sealed(browser, scratch) {
  // Part one: every way out, tried from inside the frame.
  // A UDP listener on loopback stands in for a STUN server: anything it receives left the frame.
  const udp = require('node:dgram').createSocket('udp4'), heard = [];
  udp.on('message', (bytes, from) => heard.push(from.address + ':' + from.port + ' ' + bytes.length + ' bytes'));
  await new Promise(resolve => udp.bind(0, '127.0.0.1', resolve));
  const site = hostileSite(scratch, 'escape', udp.address().port);
  const { context, page, log } = await open(browser, site.files, site.games);
  try {
    await page.goto(PORTAL + '/');
    assert.equal((await settled(page, 'featured')).failed, null);
    const frame = page.frames().find(f => f.url().startsWith(PLAY));
    assert(frame, 'the player frame exists');
    await frame.waitForFunction(() => window.__tried && window.__tried.done, null, { timeout: 15000 });
    await page.waitForTimeout(1200);
    const tried = await frame.evaluate(() => window.__tried);
    for (const [name, result] of Object.entries(tried)) {
      if (name === 'done') continue;
      assert(!/ANSWERED|STORED|OPENED|READ|SET/.test(String(result)), 'the hostile game got through with ' + name + ': ' + result);
    }
    for (const name of ['fetch', 'xhr', 'beacon', 'socket', 'rtc', 'childAppend', 'childHTML', 'childRange', 'topLocation', 'parentRead', 'localStorage', 'cookie', 'open']) {
      assert.match(String(tried[name]), /^refused/, name + ' was not refused: ' + tried[name]);
    }
    assert.equal(page.url(), PORTAL + '/', 'the portal page was not moved');
    assert.equal(context.pages().length, 1, 'no window was opened');
    assert.deepEqual(log.outside, [], 'no request left for another host');
    await page.waitForTimeout(1500);
    assert.deepEqual(heard, [], 'WebRTC sent packets out of the frame');
    console.log('ok hostile game, part one: ' + Object.entries(tried).filter(([k]) => k !== 'done').map(([k, v]) => k + ' ' + v).join('; '));

    // Then it points the frame itself at another address. The page's own policy lets the frame show the player and nothing else.
    await frame.evaluate(() => { window.location.href = 'https://evil.example/navigate'; }).catch(() => {});
    await page.waitForTimeout(1500);
    const urls = page.frames().map(f => f.url());
    assert(!urls.some(url => url.includes('evil.example')), 'the frame never shows another site: ' + urls.join(', '));
    assert.deepEqual(log.outside, [], 'the navigation made no request');
    assert.equal(await page.locator('#featured iframe').getAttribute('src'), PLAY + '/frame.html', 'the frame element still names the player');
    console.log('ok hostile game, part two: asked to navigate itself away, no request left and no other site was shown (frames now: ' + urls.join(', ') + ')');
  } finally { await shut(context); udp.close(); }
}

// The hostile game spins for ever. The page must stay usable and shut the frame.
async function stuck(browser, scratch) {
  const site = hostileSite(scratch, 'loop');
  const { context, page, log } = await open(browser, site.files, site.games);
  try {
    await page.goto(PORTAL + '/');
    assert.equal((await settled(page, 'featured')).failed, null);
    await page.waitForFunction(() => window.HocusHost.state('featured').beatAge > 1200, null, { timeout: 20000 });
    const before = Date.now();
    await page.click('#featured-pause', { timeout: 2000 });
    assert.equal(await page.textContent('#featured-pause'), 'Watch', 'the page answered the click');
    const took = Date.now() - before;
    assert(took < 2000, 'the page took ' + took + ' ms to answer a click');
    await page.waitForFunction(() => window.HocusHost.state('featured').failed === 'stuck', null, { timeout: 10000 });
    assert.equal(await page.textContent('#featured-status'), SAY.stuck);
    assert.equal(await page.locator('#featured iframe').count(), 0, 'the stuck frame was removed');
    assert.deepEqual(log.outside, []);
    console.log('ok hostile game, endless loop: the page answered a click in ' + took + ' ms and shut the frame');
  } finally { await shut(context); }
}

// A file that differs from its recorded hash is never handed to the frame; a missing one says so too.
async function tampered(browser, files) {
  for (const [what, change, expect] of [
    ['one changed byte', (id, name, bytes) => name === 'game.js' ? Buffer.concat([bytes, Buffer.from(' ')]) : bytes, 'hash'],
    ['a file GitHub does not have', (id, name, bytes) => name === 'assets.js' ? null : bytes, 'fetch']
  ]) {
    const { context, page } = await open(browser, files, rawGames(change), { init: () => {
      window.__handed = 0;
      const post = Window.prototype.postMessage;
      Window.prototype.postMessage = function (message, ...rest) { if (message && message.t === 'load') window.__handed++; return post.call(this, message, ...rest); };
    } });
    try {
      await page.goto(PORTAL + '/');
      assert.equal((await settled(page, 'featured')).failed, expect, what);
      assert.equal(await page.textContent('#featured-status'), SAY[expect]);
      assert.equal(await page.evaluate(() => window.__handed), 0, what + ': nothing was handed to the frame');
      assert.equal(await page.locator('#featured iframe').count(), 0);
      assert.equal(await page.isDisabled('#featured-play'), true);
      console.log('ok ' + what + ': not played, and the page says "' + SAY[expect] + '"');
    } finally { await shut(context); }
  }
}

// The install page hands the installer only firmware whose every file matched its SHA-256, and says so.
async function installCheck(browser, files) {
  const firmware = JSON.parse(fs.readFileSync(path.join(root, 'vendor/firmware/firmware.json'), 'utf8'));
  const boards = Object.keys(firmware.boards);
  const { context, page, errors } = await open(browser, files, rawGames());
  try {
    await page.goto(PORTAL + '/install/');
    await page.waitForFunction(() => customElements.get('esp-web-install-button'));
    for (const id of boards) {
      await page.click('button.check[data-board="' + id + '"]');
      await page.waitForFunction(b => /Every file matches/.test(document.getElementById('status-' + b).textContent), id, { timeout: 30000 });
      assert.equal(await page.isVisible('#install-' + id), true, id + ': the installer is shown');
      // The manifest the installer reads: the release's offsets, and parts that are the checked bytes.
      const handed = await page.evaluate(async b => {
        const manifest = await (await fetch(document.getElementById('install-' + b).getAttribute('manifest'))).json();
        const parts = [];
        for (const part of manifest.builds[0].parts) {
          const bytes = await (await fetch(part.path)).arrayBuffer();
          parts.push({ offset: part.offset, blob: part.path.startsWith('blob:'), sha256: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), x => x.toString(16).padStart(2, '0')).join('') });
        }
        return { chip: manifest.builds[0].chipFamily, erase: manifest.new_install_prompt_erase, parts };
      }, id);
      assert.deepEqual(handed, { chip: 'ESP32-S3', erase: true, parts: firmware.boards[id].parts.map(p => ({ offset: p.offset, blob: true, sha256: p.sha256 })) }, id + ': the manifest handed on');
    }
    // Pressing Install with no board to pick opens the installer's own help, with nothing blocked by the page's policy.
    await page.click('#install-' + boards[0] + ' [slot="activate"]');
    await page.waitForFunction(() => { const d = document.querySelector('ewt-no-port-picked-dialog'); return d && /No port selected/.test(d.shadowRoot.textContent); });
    assert.deepEqual(errors, [], 'errors on the install page');
    console.log('ok install page: ' + boards.join(', ') + ' checked in the browser and handed on as the release\'s bytes at its offsets; Install with no board opens the installer\'s help');
  } finally { await shut(context); }
  if (!files) return;
  // A file that is not the release's: refused, and the installer never appears.
  const changed = new Map(files), file = 'install/' + boards[0] + '/hocuspocket.bin';
  changed.set(file, Buffer.concat([files.get(file).subarray(0, 4096), Buffer.from([files.get(file)[4096] ^ 1]), files.get(file).subarray(4097)]));
  const bad = await open(browser, changed, rawGames());
  try {
    await bad.page.goto(PORTAL + '/install/');
    await bad.page.click('button.check[data-board="' + boards[0] + '"]');
    await bad.page.waitForFunction(b => /is not the released file/.test(document.getElementById('status-' + b).textContent), boards[0], { timeout: 30000 });
    assert.equal(await bad.page.isVisible('#install-' + boards[0]), false, 'no installer for a changed file');
    assert.equal(await bad.page.getAttribute('#install-' + boards[0], 'manifest'), null, 'no manifest for a changed file');
    console.log('ok install page: one changed bit in ' + file + ' is refused, and nothing is offered to install');
  } finally { await shut(bad.context); }
}

(async () => {
  const args = process.argv.slice(2);
  const take = flag => { const at = args.indexOf(flag); return at >= 0 ? args.splice(at, 2)[1] : null; };
  const all = ['replay', 'player', 'pages', 'install', 'a11y', 'budget', 'sealed', 'stuck', 'tampered'], onLive = ['replay', 'player', 'pages', 'install', 'a11y'];
  const chosen = take('--only'), shots = take('--shots');
  const live = args[0] === '--live' && args.length === 1;
  const only = chosen ? chosen.split(',') : live ? onLive : all;
  let browser, scratch;
  try {
    if (!live && args.length !== 1) throw new Error('Usage: node tools/check-site.js <release folder> | --live  [--only ' + all.join(',') + '] [--shots <folder>]');
    for (const name of only) if (!(live ? onLive : all).includes(name)) throw new Error((live ? 'Not a section that can run on the live site: ' : 'No such section: ') + name);
    const files = live ? null : checkRelease(args[0]).files;
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'hocus-site-'));
    browser = await chromium.launch({ headless: true });
    if (only.includes('replay')) await replay(browser, files);
    if (only.includes('player')) await player(browser, files);
    if (only.includes('pages')) await pagesCheck(browser, files, shots);
    if (only.includes('install')) await installCheck(browser, files);
    if (only.includes('a11y')) await a11y(browser, files);
    if (only.includes('budget')) await budget(browser, files);
    if (only.includes('sealed')) await sealed(browser, scratch);
    if (only.includes('stuck')) await stuck(browser, scratch);
    if (only.includes('tampered')) await tampered(browser, files);
    console.log(live ? 'ok browser checks used the live site, ' + PORTAL + ' and ' + PLAY
      : 'ok browser checks used the verified release archive on its real origins, with no network');
  } catch (error) {
    console.error('FAIL ' + (process.env.HOCUS_STACK ? error.stack : error.message));
    process.exitCode = 1;
  } finally {
    if (browser) await Promise.race([browser.close().catch(() => {}), new Promise(resolve => setTimeout(resolve, 5000))]);
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
    process.exit();
  }
})();
