'use strict';
/* The files the build writes for crawlers, agents and link previews, read as text. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { build } = require('./build-site');
const { PORTAL } = require('./lib/headers');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hocus-site-test-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const site = build(dir, 'https://play.hocus-pocket.com');
const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
// Every page the build wrote on the portal's domain, by path.
const pages = [];
(function walk(at) {
  for (const entry of fs.readdirSync(path.join(dir, at), { withFileTypes: true })) {
    const name = path.posix.join(at, entry.name);
    if (entry.isDirectory() && name !== 'player') walk(name);
    else if (entry.name === 'index.html') pages.push('/' + (at ? at + '/' : ''));
  }
})('');

test('the sitemap lists every page and nothing else', () => {
  const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => m[1]);
  assert.deepEqual([...locs].sort(), pages.map(at => PORTAL + at).sort());
  assert.match(read('sitemap.xml'), /^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">\n/);
});

test('robots.txt allows everything in one group and names the sitemap', () => {
  const lines = read('robots.txt').split('\n');
  // A blank line ends a group, so the rule must sit directly under its User-agent line.
  assert.deepEqual(lines.slice(0, 2), ['User-agent: *', 'Disallow:']);
  assert(lines.includes('Sitemap: ' + PORTAL + '/sitemap.xml'));
  assert(!lines.some(line => /^Allow:/i.test(line)));
});

test('llms.txt has the format, every game, and links that resolve', () => {
  const text = read('llms.txt');
  assert.match(text, /^# Hocus Pocket\n\n> \S/);
  for (const { cart } of Object.values(site.pin.games)) assert(text.includes(`[${cart.title}](${PORTAL}/games/${cart.id}/)`), cart.id);
  for (const [, url] of text.matchAll(/\]\(([^)]+)\)/g)) {
    assert.match(url, /^https:\/\//, url);
    if (!url.startsWith(PORTAL + '/')) continue;
    const name = url.slice(PORTAL.length + 1);
    assert(fs.existsSync(path.join(dir, name.endsWith('/') || !name ? name + 'index.html' : name)), 'missing: ' + url);
  }
});

test('the files for crawlers are plain ASCII', () => {
  // The web server sends text/plain and text/xml without a character set.
  for (const name of ['robots.txt', 'sitemap.xml', 'llms.txt']) assert.match(read(name), /^[\x09\x0a\x20-\x7e]*$/, name);
});

test('every page names its public address and carries structured data', () => {
  for (const at of pages) {
    const html = read(at.slice(1) + 'index.html'), url = PORTAL + at;
    assert(html.includes(`<link rel="canonical" href="${url}">`), at + ': canonical');
    assert(html.includes(`<meta property="og:url" content="${url}">`), at + ': og:url');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)];
    assert.equal(blocks.length, 1, at + ': one structured data block');
    const data = JSON.parse(blocks[0][1]);
    assert.equal(data['@context'], 'https://schema.org', at);
    assert.equal(data.url, url, at);
    assert(data['@type'] && data.description, at);
  }
});

test('every page has a share picture of 1200 by 630 that the build wrote', () => {
  for (const at of pages) {
    const html = read(at.slice(1) + 'index.html');
    const image = /<meta property="og:image" content="([^"]+)">/.exec(html)[1];
    assert(image.startsWith(PORTAL + '/cards/'), at + ': ' + image);
    const png = fs.readFileSync(path.join(dir, image.slice(PORTAL.length + 1)));
    assert.equal(png.toString('latin1', 1, 4), 'PNG', at);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630], at);
    assert(html.includes('<meta name="twitter:card" content="summary_large_image">'), at);
    if (at.startsWith('/games/') && at !== '/games/') assert(image.endsWith(at.split('/')[2] + '.png'), at + ': its own game');
  }
});

test('a game page says what its cart says', () => {
  for (const { cart } of Object.values(site.pin.games)) {
    const html = read('games/' + cart.id + '/index.html');
    const data = JSON.parse(/<script type="application\/ld\+json">([^<]*)<\/script>/.exec(html)[1]);
    assert.equal(data['@type'], 'VideoGame');
    assert.equal(data.name, cart.title);
    assert.equal(data.description, cart.tagline);
    assert.deepEqual(data.author.map(a => a.name), [].concat(cart.by));
    assert.equal(data.license, 'https://spdx.org/licenses/' + cart.license + '.html');
  }
});
