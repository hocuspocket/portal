'use strict';
/* Where a pinned game's files are on this machine, for the checks and the cards.
 *
 * A game from the starter is read from vendor/starter, which tools/sync-starter.sh
 * writes. A game whose pin names a repository of its own (games.json: repository
 * and commit on the game) is read from a checkout of that repository at that
 * commit: sources/<name>/, or $HOCUS_SOURCES/<name>/. tools/fetch-sources.sh makes
 * those checkouts. Every file is held to the hash in games.json before it is used,
 * so a checkout at another commit fails here rather than in a page. */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '../..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function sourcesDir() { return path.resolve(process.env.HOCUS_SOURCES || path.join(root, 'sources')); }

// The folder that holds games/<id>/ for this game, and its tools.
function dirOf(pin, id) {
  const game = pin.games[id];
  if (!game.repository) return path.join(root, 'vendor/starter');
  return path.join(sourcesDir(), game.repository.split('/')[1]);
}

// Every file the portal hands the player for this game, in the pin's names.
function filesOf(pin, id) {
  const game = pin.games[id], x = game.cart.files || {};
  return ['assets.js', 'cart.json', 'game.js', 'tape.json'].filter(n => game.files[n])
    .concat(x.scripts || [], x.load || [], x.media || []);
}

// The scripts the player runs, in order, as paths under the game's folder.
function scriptsOf(pin, id) {
  const game = pin.games[id], x = game.cart.files || {};
  return (x.scripts || []).concat(game.files['assets.js'] ? ['assets.js'] : [], ['game.js'], x.load || [])
    .map(n => 'games/' + id + '/' + n);
}

// A game file's bytes, checked against the pin. golden.json is not in the pin; it is read as is.
function read(pin, id, name) {
  const bytes = fs.readFileSync(path.join(dirOf(pin, id), 'games', id, name));
  const want = pin.games[id].files[name];
  if (want && sha(bytes) !== want) {
    throw new Error(path.join(dirOf(pin, id), 'games', id, name) + ' is not the pinned file. ' +
      (pin.games[id].repository ? 'Run bash tools/fetch-sources.sh' : 'Run bash tools/sync-starter.sh'));
  }
  return bytes;
}

// Whether the game draws straight to the browser's canvas, so it has no console picture to check.
const isCanvas = (pin, id) => pin.games[id].canvas === true;

module.exports = { sourcesDir, dirOf, filesOf, scriptsOf, read, isCanvas, sha };
