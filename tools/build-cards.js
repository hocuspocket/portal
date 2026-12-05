#!/usr/bin/env node
'use strict';
/* The share pictures: one 1200 by 630 card per game, for link previews, made by
 * clip tool of the repository the game comes from (vendor/starter/tools/clip.js,
 * or tools/clip.js in its checkout under sources/) from each game's tape at the
 * pinned commit. A game that draws straight to the browser's canvas is played
 * in its own sim by its repository's clip tool, seeded as its tape says.
 *
 *   node tools/build-cards.js           write site/cards/<id>.png
 *   node tools/build-cards.js --check   make them again and refuse any card that differs
 *
 * A card shows the middle of the game's tape, or the tick games.json names as its "card". The pictures are committed, so the
 * site's build needs no game; npm test runs --check, so a card that does not come
 * from the pinned game cannot pass. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const vendor = path.join(root, 'vendor/starter');
const pin = JSON.parse(fs.readFileSync(path.join(root, 'games.json'), 'utf8'));
const sources = require('./lib/sources');
const { spawnSync } = require('node:child_process');

/* Before anything of the starter's runs: each game's files must be the pinned ones
 * (games.json), and every other vendored file the bytes SOURCE.txt records. */
function pinned() {
  const sha = file => createHash('sha256').update(fs.readFileSync(path.join(vendor, file))).digest('hex');
  const wrong = [];
  for (const [id, game] of Object.entries(pin.games)) {
    if (game.repository) {
      // A checkout of the game's own repository: at the pinned commit, and every game file the pinned one.
      const dir = sources.dirOf(pin, id);
      const head = spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
      if (head !== game.commit) wrong.push(dir + ' is at ' + (head || 'no commit') + ', not ' + game.commit + '. Run bash tools/fetch-sources.sh');
      else for (const name of sources.filesOf(pin, id)) { try { sources.read(pin, id, name); } catch (e) { wrong.push(e.message); } }
      continue;
    }
    for (const [name, hash] of Object.entries(game.files)) if (sha('games/' + id + '/' + name) !== hash) wrong.push('games/' + id + '/' + name + ' (games.json)');
  }
  const source = fs.readFileSync(path.join(vendor, 'SOURCE.txt'), 'utf8');
  for (const [, hash, file] of source.matchAll(/^([0-9a-f]{64}) {2}(\S+)$/gm)) if (sha(file) !== hash) wrong.push(file + ' (SOURCE.txt)');
  for (const file of ['tools/clip.js', 'tools/sim-common.js', 'runtime/console-shim.js', 'hocus.json'])
    if (!new RegExp('^[0-9a-f]{64} {2}' + file.replace(/\./g, '\\.') + '$', 'm').test(source)) wrong.push(file + ' (no hash in SOURCE.txt)');
  return wrong;
}
const wrong = pinned();
if (wrong.length) {
  for (const w of wrong) console.error(w.startsWith('/') ? w : 'vendor/starter/' + w + ' is not the recorded file. Run bash tools/sync-starter.sh');
  process.exit(1);
}
const clipOf = id => require(path.join(sources.dirOf(pin, id), 'tools/clip.js'));

// The tick a card shows: the one games.json names for the game (its "card"), or the middle of the
// tape; always an even tick inside the tape, which the clip tool keeps.
function tickOf(id) {
  const tape = JSON.parse(sources.read(pin, id, 'tape.json')), chosen = pin.games[id].card;
  if (chosen === undefined) return Math.floor(tape.ticks / 4) * 2;
  if (!Number.isInteger(chosen) || chosen < 0 || chosen >= tape.ticks || chosen % 2) {
    console.error('games.json: the card tick of ' + id + ' must be an even tick inside its tape of ' + tape.ticks + ', not ' + JSON.stringify(chosen));
    process.exit(1);
  }
  return chosen;
}

function make(id, file) {
  const clip = clipOf(id);
  const at = tickOf(id);
  const run = clip.play(id, at, 1);
  clip.poster(clip.LAYOUTS.card, run, at, file);
}

const check = process.argv.includes('--check');
const dir = path.join(root, 'site/cards');
const scratch = check ? fs.mkdtempSync(path.join(os.tmpdir(), 'hocus-cards-')) : null;
let bad = 0;
try {
  if (!check) fs.mkdirSync(dir, { recursive: true });
  for (const id of Object.keys(pin.games)) {
    const target = path.join(check ? scratch : dir, id + '.png');
    make(id, target);
    if (!check) { console.log('wrote site/cards/' + id + '.png, tick ' + tickOf(id)); continue; }
    const committed = path.join(dir, id + '.png');
    if (!fs.existsSync(committed) || !fs.readFileSync(committed).equals(fs.readFileSync(target))) {
      console.error('site/cards/' + id + '.png is not what the clip tool makes from the pinned game. Run node tools/build-cards.js');
      bad++;
    }
  }
  const extra = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => !pin.games[f.replace(/\.png$/, '')]) : [];
  for (const f of extra) { console.error('site/cards/' + f + ' belongs to no pinned game'); bad++; }
  if (check && !bad) console.log('ok ' + Object.keys(pin.games).length + ' share pictures match what the clip tool makes from the pinned games');
} finally { if (scratch) fs.rmSync(scratch, { recursive: true, force: true }); }
process.exit(bad ? 1 : 0);
