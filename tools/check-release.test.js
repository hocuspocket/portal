'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { sha256, checkRelease } = require('./check-release');
// Synthetic ustar fixtures, independent of the build and its tar command.
function tar(entries) {
  const chunks = [];
  for (const [name, text, type = '0'] of entries) {
    const data = Buffer.from(text), h = Buffer.alloc(512);
    const field = (value, start, length) => h.write(value, start, length, 'ascii');
    field(name, 0, 100); field('0000644\0', 100, 8);
    field('0000000\0', 108, 8); field('0000000\0', 116, 8);
    field(data.length.toString(8).padStart(11, '0') + '\0', 124, 12);
    field('00000000000\0', 136, 12); field('        ', 148, 8);
    field(type, 156, 1); field('ustar\0', 257, 6); field('00', 263, 2);
    field(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148, 8);
    chunks.push(h, data, Buffer.alloc((512 - data.length % 512) % 512));
  }
  return gzipSync(Buffer.concat([...chunks, Buffer.alloc(1024)]), { mtime: 0 });
}
const good = [
  ['index.html', '<link rel="stylesheet" href="style.css"><script src="../shared/app.js"></script><a href="https://example.com">Go</a>'],
  ['shared/', '', '5'], ['shared/app.js', 'console.log("fixture");'], ['style.css', 'body { color: black; }']
];
function fixture(t, entries = good, change = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hocus-release-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const archive = tar(entries);
  const manifest = { schema: 1, release: 'r1', sequence: 1, commit: 'a'.repeat(64), commit_time: 0,
    archive: { name: 'portal.tar.gz', sha256: sha256(archive), bytes: archive.length },
    files: Object.fromEntries(entries.filter(e => !e[2] || e[2] === '0').map(([name, text]) => [name, sha256(Buffer.from(text))]).sort()) };
  change(manifest, archive);
  fs.writeFileSync(path.join(dir, 'portal.tar.gz'), archive);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest) + '\n');
  return dir;
}
test('good archive and public CLI', t => {
  const dir = fixture(t);
  assert.equal(checkRelease(dir).files.size, 3);
  const result = spawnSync(process.execPath, [path.join(__dirname, 'check-release.js'), dir], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});
test('changed archive byte and public CLI fail', t => {
  const dir = fixture(t, good, (m, bytes) => { bytes[bytes.length - 1] ^= 1; });
  assert.throws(() => checkRelease(dir), /Archive SHA-256 mismatch/);
  const result = spawnSync(process.execPath, [path.join(__dirname, 'check-release.js'), dir], { encoding: 'utf8' });
  assert.equal(result.status, 1); assert.match(result.stderr, /Archive SHA-256 mismatch/);
});
test('extra file', t => {
  const dir = fixture(t, [...good, ['extra.txt', 'extra']], m => { delete m.files['extra.txt']; });
  assert.throws(() => checkRelease(dir), /file set/);
});
for (const name of ['../escape', '/absolute', 'shared/../escape', 'C:\\escape']) {
  test('unsafe path ' + name, t => {
    const dir = fixture(t, [...good, [name, 'bad']], m => { delete m.files[name]; });
    assert.throws(() => checkRelease(dir), /Unsafe archive path/);
  });
}
for (const type of ['1', '2', '3', '6', 'x', 'g', 'L']) {
  test('forbidden archive type ' + type, t => {
    const dir = fixture(t, [...good, ['bad', '', type]]);
    assert.throws(() => checkRelease(dir), /Forbidden archive entry type/);
  });
}
for (const html of [
  '<script src="https://example.com/x.js"></script>',
  '<script src="//example.com/x.js"></script>',
  '<script src="https&colon;//example.com/x.js"></script>',
  '<script src="&#104;ttps://example.com/x.js"></script>',
  '<link rel="preload" as="font" href="https://example.com/font.woff2">',
  '<link rel="canonical stylesheet" href="https://example.com/x.css">',
  '<link rel="canonical" href="https://hocuspocket.com/" imagesrcset="https://example.com/image.png 1x">',
  '<img src="data:image/png;base64,AA">',
  '<img srcset="/shared/app.js 1x, https://example.com/image.png 2x">',
  '<style>body { background: url(https://example.com/image.png); }</style>'
]) {
  test('foreign resource: ' + html, t => {
    const dir = fixture(t, [['index.html', html], ...good.slice(1)]);
    assert.throws(() => checkRelease(dir), /resource leaves the page origin/);
  });
}
test('a canonical link may name the public address', t => {
  const dir = fixture(t, [['index.html', '<link rel="canonical" href="https://hocuspocket.com/games/">'], ...good.slice(1)]);
  assert.equal(checkRelease(dir).files.size, 3);
});
for (const href of ['javascript:alert(1)', 'http://hocuspocket.com/', '/games/', 'https://hocuspocket.com', 'https://example.com/', 'https://hocuspocket.com.example.com/', 'https://hocuspocket.com@example.com/']) {
  test('a canonical link that is not an address on the portal: ' + href, t => {
    const dir = fixture(t, [['index.html', '<link rel="canonical" href="' + href + '">'], ...good.slice(1)]);
    assert.throws(() => checkRelease(dir), /a canonical link must be an address on https:\/\/hocuspocket\.com/);
  });
}
test('missing resource in nested HTML', t => {
  const dir = fixture(t, [...good, ['nested/page.html', '<script src="missing.js"></script>']]);
  assert.throws(() => checkRelease(dir), /nested\/page.html: missing resource/);
});
test('missing index', t => {
  const dir = fixture(t, good.slice(1));
  assert.throws(() => checkRelease(dir), /Missing index.html/);
});
test('file hash mismatch', t => {
  const dir = fixture(t, good, m => { m.files['index.html'] = '0'.repeat(64); });
  assert.throws(() => checkRelease(dir), /File SHA-256 mismatch/);
});
test('archive size mismatch', t => {
  const dir = fixture(t, good, m => { m.archive.bytes++; });
  assert.throws(() => checkRelease(dir), /Archive size mismatch/);
});
for (const [label, change] of [
  ['unknown key', m => { m.extra = 1; }], ['missing key', m => { delete m.commit; }],
  ['array files', m => { m.files = []; }], ['string sequence', m => { m.sequence = '1'; }],
  ['zero sequence', m => { m.sequence = 0; }], ['short commit', m => { m.commit = 'abc'; }],
  ['bad schema', m => { m.schema = 2; }], ['string time', m => { m.commit_time = '0'; }],
  ['extra archive key', m => { m.archive.extra = true; }]
]) test('invalid manifest: ' + label, t => {
  const dir = fixture(t, good, change);
  assert.throws(() => checkRelease(dir));
});
test('duplicate archive path', t => {
  const dir = fixture(t, [...good, good[0]]);
  assert.throws(() => checkRelease(dir), /Duplicate archive path/);
});
// The portal hosts no game: the pin travels in the archive, the game files never do.
const gameFile = 'function tick() {}', pinned = JSON.stringify({ repository: 'o/r', commit: 'b'.repeat(64),
  games: { 'one-game': { files: { 'game.js': sha256(Buffer.from(gameFile)) } } } });
const withPin = [...good, ['games.json', pinned], ['games/', '', '5'], ['games/one-game/', '', '5'], ['games/one-game/index.html', '<p>One game</p>']];
test('pinned games and none of their files', t => {
  assert.equal(checkRelease(fixture(t, withPin)).games, 1);
  assert.equal(checkRelease(fixture(t)).games, 0);
});
test('a pinned game file anywhere in the archive', t => {
  const dir = fixture(t, [...withPin, ['shared/copy.js', gameFile]]);
  assert.throws(() => checkRelease(dir), /shared\/copy.js: the archive carries a game file \(one-game\/game.js\)/);
});
test('a second file in a game folder', t => {
  const dir = fixture(t, [...withPin, ['games/one-game/extra.js', 'let other = 1;']]);
  assert.throws(() => checkRelease(dir), /a game folder holds its page and nothing else/);
});
for (const [label, pin] of [
  ['no games', { commit: 'b'.repeat(64), games: {} }], ['short commit', { commit: 'abc', games: { a: { files: { 'game.js': 'c'.repeat(64) } } } }],
  ['bad hash', { commit: 'b'.repeat(64), games: { a: { files: { 'game.js': 'xyz' } } } }],
  ['bad id', { commit: 'b'.repeat(64), games: { '../a': { files: { 'game.js': 'c'.repeat(64) } } } }]
]) test('invalid pin: ' + label, t => {
  const dir = fixture(t, [...good, ['games.json', JSON.stringify(pin)]]);
  assert.throws(() => checkRelease(dir), /games\.json/);
});
test('a game folder holds its page even without games.json', t => {
  const dir = fixture(t, [...good, ['games/', '', '5'], ['games/a/', '', '5'], ['games/a/game.js', 'x']]);
  assert.throws(() => checkRelease(dir), /a game folder holds its page and nothing else/);
});
test('a release with a player needs games.json', t => {
  const dir = fixture(t, [...good, ['player/', '', '5'], ['player/frame.html', '<p>frame</p>']]);
  assert.throws(() => checkRelease(dir), /A release with a player needs games.json/);
});
