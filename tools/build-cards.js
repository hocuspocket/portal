#!/usr/bin/env node
'use strict';
/* The share pictures: one 1200 by 630 card per game, for link previews, made by
 * the starter's own clip tool (vendor/starter/tools/clip.js) from each game's
 * tape at the pinned commit.
 *
 *   node tools/build-cards.js           write site/cards/<id>.png
 *   node tools/build-cards.js --check   make them again and refuse any card that differs
 *
 * A card shows the middle of the game's tape. The pictures are committed, so the
 * site's build needs no game; npm test runs --check, so a card that does not come
 * from the pinned game cannot pass. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const clip = require('../vendor/starter/tools/clip.js');
const pin = JSON.parse(fs.readFileSync(path.join(root, 'games.json'), 'utf8'));

// The tick a card shows: the middle of the tape, on an even tick, which the clip tool keeps.
function tickOf(id) {
  const tape = JSON.parse(fs.readFileSync(path.join(root, 'vendor/starter/games', id, 'tape.json'), 'utf8'));
  return Math.floor(tape.ticks / 4) * 2;
}

function make(id, file) {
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
