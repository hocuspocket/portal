'use strict';
/* node --test tools/seeded-math.test.js
   The sealed player hands each cartridge a Math whose random() is the console's xorshift32 (con_seed,
   con_next), seeded from seed=N in the tape's query. The games' sims draw the same numbers. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'player', 'frame-core.js'), 'utf8');
const body = /\nfunction seededMath\(query\) \{\n[\s\S]*?\n\}\n/.exec(source);
assert(body, 'player/frame-core.js has no seededMath');
const seededMath = new Function(body[0] + 'return seededMath;')();

// The console's generator, written out again here so the test does not lean on the player's copy.
function reference(seed, n) {
  let s = seed >>> 0 || 0x9E3779B9;
  const out = [];
  for (let i = 0; i < n; i++) {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    out.push(s / 4294967296);
  }
  return out;
}
const draw = (M, n) => Array.from({ length: n }, () => M.random());

test('random() follows the console generator from the seed in the query', () => {
  assert.deepEqual(draw(seededMath('seed=1'), 500), reference(1, 500));
  assert.deepEqual(draw(seededMath('level=2&seed=20260131&nostory=1'), 500), reference(20260131, 500));
  assert.deepEqual(draw(seededMath('seed=4294967295'), 50), reference(4294967295, 50));
});

test('no seed, seed 0 or a seed in another name is the console default', () => {
  const plain = reference(0, 50);
  for (const q of ['', undefined, 'seed=0', 'level=1', 'xseed=5', 'seed=', 'seed=12345678901'])
    assert.deepEqual(draw(seededMath(q), 50), plain, JSON.stringify(q));
});

test('every boot starts the numbers again', () => {
  const a = draw(seededMath('seed=7'), 20), b = draw(seededMath('seed=7'), 20);
  assert.deepEqual(a, b);
});

test('the rest of Math is the browser\'s, and the game cannot change it', () => {
  const M = seededMath('seed=1');
  for (const k of Object.getOwnPropertyNames(Math)) if (k !== 'random') assert.equal(M[k], Math[k], k);
  assert(Object.isFrozen(M));
  assert.throws(() => { 'use strict'; M.random = () => 0; });
  const r = draw(M, 1000);
  assert(r.every(v => v >= 0 && v < 1));
});
