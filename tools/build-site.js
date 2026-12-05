#!/usr/bin/env node
'use strict';
/* Build the site into a folder: the portal's pages and the sealed player.
 *
 *   node tools/build-site.js <folder> [--play <origin of the player domain>]
 *
 * The same inputs give the same bytes. Nothing is fetched and no package is
 * needed. The folder ends up with two parts: everything outside player/ is
 * served on the portal's domain, and player/ is served on the player's domain.
 * No game is written: pages name the commit and the hashes in games.json, and
 * the visitor's browser fetches the games from GitHub. The firmware for the
 * install page is the one exception: it is the starter's release, copied into
 * vendor/firmware/ by tools/sync-firmware.sh, because the installer must read
 * it from this site. */
const fs = require('node:fs');
const path = require('node:path');
const pages = require('../site/pages.js');
const root = path.resolve(__dirname, '..');
const PLAY = 'https://play.hocus-pocket.com';

// `pin` replaces games.json. The checks use it to build a site around a game of their own.
function build(target, play, pin, firmware) {
  pin = pin || JSON.parse(fs.readFileSync(path.join(root, 'games.json'), 'utf8'));
  firmware = firmware || JSON.parse(fs.readFileSync(path.join(root, 'vendor/firmware/firmware.json'), 'utf8'));
  if (!/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(firmware.release) || !/^[a-f0-9]{40}$|^[a-f0-9]{64}$/.test(firmware.commit)) throw new Error('vendor/firmware: no release and commit');
  for (const [id, board] of Object.entries(firmware.boards)) {
    if (!pages.BOARDS[id]) throw new Error('vendor/firmware: no description for the board ' + id);
    for (const part of board.parts) {
      if (!/^[a-z-]+\.bin$/.test(part.file) || !/^[a-f0-9]{64}$/.test(part.sha256) || !Number.isInteger(part.offset)) throw new Error('vendor/firmware: bad part for ' + id);
    }
  }
  const ewt = /^Version: ([0-9.]+)$/m.exec(fs.readFileSync(path.join(root, 'vendor/esp-web-tools/SOURCE.txt'), 'utf8'))[1];
  if (!/^https?:\/\/[a-z0-9.-]+(:[0-9]+)?$/.test(play)) throw new Error('--play must be an origin, like ' + PLAY);
  if (!/^[a-f0-9]{40}$|^[a-f0-9]{64}$/.test(pin.commit)) throw new Error('games.json must pin a full commit id');
  if (!pin.games[pin.featured]) throw new Error('games.json: the featured game is not listed');
  for (const [id, entry] of Object.entries(pin.games)) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || entry.cart.id !== id) throw new Error('games.json: bad game id ' + id);
    if (entry.repository !== undefined && !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(entry.repository)) throw new Error('games.json: ' + id + ' names a bad repository');
    if (entry.commit !== undefined && !/^[a-f0-9]{40}$|^[a-f0-9]{64}$/.test(entry.commit)) throw new Error('games.json: ' + id + ' must pin a full commit id');
    if ((entry.repository === undefined) !== (entry.commit === undefined)) throw new Error('games.json: ' + id + ' names a repository and a commit, or neither');
    const x = entry.cart.files || {}, names = ['game.js', 'tape.json'].concat(entry.files['assets.js'] ? ['assets.js'] : [], x.scripts || [], x.load || [], x.media || []);
    for (const name of names) {
      if (!/^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9._-]*)*\.[a-z0-9]+$/.test(name) && !/^[a-z0-9][a-z0-9._-]*$/.test(name)) throw new Error('games.json: ' + id + ' names a bad file ' + name);
      if (!/^[a-f0-9]{64}$/.test(entry.files[name] || '')) throw new Error('games.json: ' + id + ' has no hash for ' + name);
    }
    for (const name of x.media || []) if (!/\.(mp3|ogg|wav|png)$/.test(name)) throw new Error('games.json: ' + id + ' lists ' + name + ' as media');
  }
  // The style attributes in the installer's templates, by hash, for the install page's policy.
  const ewtStyles = [...new Set(fs.readdirSync(path.join(root, 'vendor/esp-web-tools/web')).sort().flatMap(name =>
    [...fs.readFileSync(path.join(root, 'vendor/esp-web-tools/web', name), 'utf8').matchAll(/style="([^"]*)"/g)].map(m => m[1])))]
    .map(css => require('node:crypto').createHash('sha256').update(css).digest('base64')).sort();
  const news = JSON.parse(fs.readFileSync(path.join(root, 'site/news.json'), 'utf8'));
  const site = { play, pin, firmware, ewt, ewtStyles, news }, made = [];
  const write = (name, text) => {
    const file = path.join(target, name);
    // Set the modes outright: the archive records them, and a umask must not change its bytes.
    for (let dir = path.dirname(file); !fs.existsSync(dir); dir = path.dirname(dir)) made.unshift(dir);
    for (const dir of made.splice(0)) { fs.mkdirSync(dir); fs.chmodSync(dir, 0o755); }
    fs.writeFileSync(file, text);
    fs.chmodSync(file, 0o644);
  };
  const copy = (from, name) => write(name, fs.readFileSync(path.join(root, from)));
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  fs.chmodSync(target, 0o755);
  write('index.html', pages.home(site));
  write('games/index.html', pages.gallery(site));
  for (const id of Object.keys(pin.games)) write('games/' + id + '/index.html', pages.game(site, id));
  write('made-with-ai/index.html', pages.madeWithAi(site));
  write('404.html', pages.notFound(site));
  write('press/index.html', pages.press(site));
  write('install/index.html', pages.install(site));
  write('news/index.html', pages.news(site));
  write('news/feed.xml', pages.feed(site));
  copy('site/install.js', 'install/install.js');
  // The firmware, checked again in the browser against vendor/firmware/firmware.json; refuse a copy that already differs.
  for (const [id, board] of Object.entries(firmware.boards)) {
    for (const part of board.parts) {
      const bytes = fs.readFileSync(path.join(root, 'vendor/firmware', id, part.file));
      if (require('node:crypto').createHash('sha256').update(bytes).digest('hex') !== part.sha256) throw new Error('vendor/firmware/' + id + '/' + part.file + ' is not the file firmware.json names');
      write('install/' + id + '/' + part.file, bytes);
    }
  }
  copy('vendor/firmware/LICENSE', 'install/LICENSE.txt');
  copy('vendor/firmware/NOTICE', 'install/NOTICE.txt');
  const ewtDir = 'vendor/esp-web-tools/';
  for (const name of fs.readdirSync(path.join(root, ewtDir, 'web')).sort()) copy(ewtDir + 'web/' + name, 'install/esp-web-tools/' + name);
  copy(ewtDir + 'LICENSE.txt', 'install/esp-web-tools/LICENSE.txt');
  for (const name of fs.readdirSync(path.join(root, ewtDir, 'licences')).sort()) copy(ewtDir + 'licences/' + name, 'install/esp-web-tools/licences/' + name);
  write('robots.txt', pages.robots(site));
  write('sitemap.xml', pages.sitemap(site));
  write('llms.txt', pages.llms(site));
  // The pin, published as it was used, without the notes that only the pages need.
  write('games.json', JSON.stringify({ repository: pin.repository, commit: pin.commit,
    games: Object.fromEntries(Object.entries(pin.games).map(([id, g]) => [id,
      Object.assign(g.repository ? { repository: g.repository, commit: g.commit } : {}, { files: g.files })])) }, null, 2) + '\n');
  for (const name of ['style.css', 'host.js', 'favicon.svg', 'fonts/Commissioner-latin.woff2', 'fonts/OFL.txt']) copy('site/' + name, name);
  for (const id of Object.keys(pin.games)) copy('site/cards/' + id + '.png', 'cards/' + id + '.png');
  copy('LICENSE', 'LICENSE.txt');
  // The player: the starter's console shim and font table, then the frame's own code, in one file.
  const vendor = 'vendor/starter/';
  const shim = fs.readFileSync(path.join(root, vendor, 'runtime/console-shim.js'), 'utf8');
  const glyphs = fs.readFileSync(path.join(root, vendor, 'glyphs.json'), 'utf8').trim();
  const core = fs.readFileSync(path.join(root, 'player/frame-core.js'), 'utf8');
  write('player/frame.js', '/* Generated by tools/build-site.js. Edit player/frame-core.js.\n' +
    ' * The console shim is the starter\'s, unchanged (Apache-2.0: see licences/ beside this file). */\n' +
    '(function () {\n"use strict";\nconst GLYPHS = ' + glyphs + ';\nfunction SHIM(window, location, localStorage) {\n' + shim + '\n}\n' + core + '\n})();\n');
  copy('player/frame.html', 'player/frame.html');
  copy('player/frame.css', 'player/frame.css');
  for (const name of ['LICENSE', 'NOTICE']) copy(vendor + name, 'player/licences/' + name + '.txt');
  return site;
}

module.exports = { build, PLAY };
if (require.main === module) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--play');
  const play = at >= 0 ? args.splice(at, 2)[1] : PLAY;
  if (args.length !== 1) { console.error('Usage: node tools/build-site.js <folder> [--play <origin>]'); process.exit(2); }
  build(path.resolve(args[0]), play);
  console.log('ok site built for the player at ' + play);
}
