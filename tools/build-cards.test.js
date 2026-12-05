'use strict';
/* node --test tools/build-cards.test.js */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');

// A copy of what build-cards.js reads, with one file changed by the caller.
function copy(t, change) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const p of ['tools/build-cards.js', 'tools/lib/sources.js', 'games.json', 'vendor/starter', 'site/cards'])
    fs.cpSync(path.join(root, p), path.join(dir, p), { recursive: true });
  change(dir);
  // The games from other repositories are read from this checkout's sources/ (tools/fetch-sources.sh).
  const env = { ...process.env, HOCUS_SOURCES: process.env.HOCUS_SOURCES || path.join(root, 'sources') };
  return spawnSync(process.execPath, [path.join(dir, 'tools/build-cards.js'), '--check'], { encoding: 'utf8', env });
}

test('the committed cards pass', t => {
  const r = copy(t, () => {});
  assert.equal(r.status, 0, r.stderr);
});

for (const [file, why] of [['games/scarf-trick/tape.json', 'games.json'], ['tools/clip.js', 'SOURCE.txt'], ['tools/sim-common.js', 'SOURCE.txt']]) {
  test('a vendored ' + file + ' that is not the recorded file is refused before it runs', t => {
    const r = copy(t, dir => fs.appendFileSync(path.join(dir, 'vendor/starter', file), file.endsWith('.js') ? '\nthrow new Error("ran");\n' : ' '));
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp(file.replace(/[./]/g, '\\$&') + ' \\(' + why.replace('.', '\\.') + '\\) is not the recorded file'));
    assert.doesNotMatch(r.stderr, /ran/);
  });
}

for (const tick of [2401, -2, 999999, '2400']) {
  test('a card tick of ' + JSON.stringify(tick) + ' in games.json is refused', t => {
    const r = copy(t, dir => {
      const file = path.join(dir, 'games.json'), pin = JSON.parse(fs.readFileSync(file, 'utf8'));
      pin.games['scarf-trick'].card = tick;
      fs.writeFileSync(file, JSON.stringify(pin));
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /the card tick of scarf-trick must be an even tick inside its tape/);
  });
}
