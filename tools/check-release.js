#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const { PORTAL } = require('./lib/headers.js');
const CANONICAL = new RegExp('^' + PORTAL.replace(/[.]/g, '\\.') + '/[^\\s"\'<>]*$');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
function need(ok, message) { if (!ok) throw new Error(message); }
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function keys(value, expected, name) {
  need(object(value) && Object.keys(value).sort().join(',') === [...expected].sort().join(','), name + ': unexpected keys');
}
function safePath(name) {
  need(typeof name === 'string' && name.length > 0 && !name.startsWith('/') && !name.includes('\\') &&
    !name.includes('\0') && !/^[A-Za-z]:/.test(name) &&
    name.split('/').every(part => part && part !== '.' && part !== '..'), 'Unsafe archive path: ' + name);
}
function checkManifest(m) {
  keys(m, ['schema', 'release', 'sequence', 'commit', 'commit_time', 'archive', 'files'], 'manifest');
  need(m.schema === 1, 'manifest.schema must be 1');
  need(typeof m.release === 'string' && /^r(?:0|[1-9][0-9]*)$/.test(m.release), 'manifest.release must be an r tag');
  need(Number.isSafeInteger(m.sequence) && (m.sequence > 0 || (m.sequence === 0 && m.release === 'r0')), 'manifest.sequence must be positive (or r0 local)');
  need(typeof m.commit === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(m.commit), 'manifest.commit must be a full commit id');
  need(Number.isSafeInteger(m.commit_time) && m.commit_time >= 0, 'manifest.commit_time must be epoch seconds');
  keys(m.archive, ['name', 'sha256', 'bytes'], 'manifest.archive');
  need(m.archive.name === 'portal.tar.gz', 'manifest.archive.name must be portal.tar.gz');
  need(typeof m.archive.sha256 === 'string' && /^[a-f0-9]{64}$/.test(m.archive.sha256), 'Invalid archive SHA-256');
  need(Number.isSafeInteger(m.archive.bytes) && m.archive.bytes >= 0, 'Invalid archive size');
  need(object(m.files), 'manifest.files must be an object');
  for (const [name, hash] of Object.entries(m.files)) {
    safePath(name);
    need(typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash), 'Invalid file SHA-256: ' + name);
  }
}
// Read the small, plain ustar format emitted by the build. Never extract a link
// or let an external tar implementation interpret extended header paths.
function readTar(archive) {
  const tar = gunzipSync(archive);
  need(tar.length % 512 === 0, 'Truncated tar blocks');
  const files = new Map(), entries = new Map();
  const field = (h, start, size) => h.subarray(start, start + size).toString('utf8').replace(/\0.*$/s, '');
  const octal = (h, start, size) => {
    const value = field(h, start, size).trim();
    need(/^[0-7]+$/.test(value), 'Invalid tar numeric field');
    const number = parseInt(value, 8);
    need(Number.isSafeInteger(number), 'Tar number is too large');
    return number;
  };
  let offset = 0, ended = false;
  while (offset + 512 <= tar.length) {
    const h = tar.subarray(offset, offset + 512);
    if (h.every(byte => byte === 0)) {
      need(offset + 1024 <= tar.length && tar.subarray(offset).every(byte => byte === 0), 'Invalid tar end markers');
      ended = true; break;
    }
    const checksum = octal(h, 148, 8);
    const actual = h.reduce((sum, byte, i) => sum + (i >= 148 && i < 156 ? 32 : byte), 0);
    need(actual === checksum, 'Tar header checksum mismatch');
    need(field(h, 257, 6) === 'ustar', 'Expected ustar header');
    const type = field(h, 156, 1);
    need(type === '' || type === '0' || type === '5', 'Forbidden archive entry type: ' + type);
    need(field(h, 157, 100) === '', 'Archive link target is forbidden');
    const prefix = field(h, 345, 155);
    let name = (prefix ? prefix + '/' : '') + field(h, 0, 100);
    if (type === '5') name = name.replace(/\/$/, '');
    safePath(name);
    need(!entries.has(name), 'Duplicate archive path: ' + name);
    entries.set(name, type === '5' ? 'directory' : 'file');
    const size = octal(h, 124, 12);
    need(type !== '5' || size === 0, 'Directory contains data: ' + name);
    offset += 512;
    need(size <= tar.length - offset, 'Truncated file: ' + name);
    if (type !== '5') files.set(name, tar.subarray(offset, offset + size));
    offset += Math.ceil(size / 512) * 512;
  }
  need(ended, 'Missing tar end markers');
  for (const name of entries.keys()) {
    const parts = name.split('/');
    while (parts.length > 1) {
      parts.pop();
      need(entries.get(parts.join('/')) !== 'file', 'File is used as a directory: ' + name);
    }
  }
  return files;
}
function entities(value) {
  const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', colon: ':', sol: '/', bsol: '\\', Tab: '\t', NewLine: '\n' };
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);?/gi, (all, key) => {
    if (key[0] === '#') return String.fromCodePoint(key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1)));
    need(Object.hasOwn(named, key), 'Unsupported HTML entity in resource URL: ' + all);
    return named[key];
  });
}
function checkResources(files) {
  const origin = 'https://portal.invalid';
  function resource(value, file) {
    const url = new URL(value, origin + '/' + file);
    need(url.origin === origin && !url.username && !url.password, file + ': resource leaves the page origin: ' + value);
    const target = decodeURIComponent(url.pathname).slice(1);
    need(files.has(target), file + ': missing resource: ' + value + ' (' + target + ')');
  }
  function css(text, file) {
    for (const m of text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]*))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')/gi)) {
      const url = m.slice(1).find(value => value !== undefined);
      need(!url.includes('\\'), file + ': escaped CSS URLs are not supported');
      resource(url, file);
    }
  }
  for (const [file, bytes] of files) {
    if (/\.css$/i.test(file)) css(bytes.toString('utf8'), file);
    if (!/\.html?$/i.test(file)) continue;
    const html = bytes.toString('utf8');
    // Skip comments and raw script text, but still inspect each opening tag.
    const tokens = /<!--[\s\S]*?-->|<([a-z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
    let m;
    while ((m = tokens.exec(html))) {
      if (!m[1]) continue;
      const tag = m[1].toLowerCase(), attrs = new Map();
      for (const a of m[2].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
        const name = a[1].toLowerCase();
        need(!attrs.has(name), file + ': duplicate HTML attribute: ' + name);
        attrs.set(name, a[2] ?? a[3] ?? a[4] ?? '');
      }
      need(tag !== 'base', file + ': base elements are not supported');
      need(!attrs.has('srcdoc'), file + ': srcdoc is not supported');
      // A canonical link names the page's public address and loads nothing. Only rel="canonical" alone
      // is let through: any other relation beside it (stylesheet, preload, icon...) can load a file.
      const canonical = tag === 'link' && (attrs.get('rel') || '').trim().toLowerCase() === 'canonical';
      if (canonical) need(CANONICAL.test(entities(attrs.get('href') || '')), file + ': a canonical link must be an address on ' + PORTAL);
      for (const [name, raw] of attrs) {
        if (canonical && name === 'href') continue;
        if (name === 'src' || name === 'poster' || ((name === 'href' || name === 'xlink:href') && tag !== 'a')) resource(entities(raw), file);
        if (name === 'srcset' || name === 'imagesrcset') {
          for (const candidate of entities(raw).split(',')) resource(candidate.trim().split(/\s+/)[0], file);
        }
        if (name === 'style') css(entities(raw), file);
      }
      if (tag === 'script' || tag === 'style') {
        const closing = new RegExp('</' + tag + '\\s*>', 'gi');
        closing.lastIndex = tokens.lastIndex;
        const end = closing.exec(html);
        need(end, file + ': unclosed ' + tag);
        if (tag === 'style') css(html.slice(tokens.lastIndex, end.index), file);
        tokens.lastIndex = closing.lastIndex;
      }
    }
  }
}
// The portal hosts no game. An archive that carries the pin (games.json) may hold
// none of the pinned files, and a game's folder holds its page and nothing else.
function checkGames(files) {
  for (const name of files.keys()) {
    const inside = /^games\/[^/]+\/(.+)$/.exec(name);
    need(!inside || inside[1] === 'index.html', name + ': a game folder holds its page and nothing else');
  }
  // A release with a player plays games, so it must say which ones.
  need(files.has('games.json') || ![...files.keys()].some(name => name.startsWith('player/')), 'A release with a player needs games.json');
  if (!files.has('games.json')) return 0;
  const pin = JSON.parse(files.get('games.json').toString('utf8'));
  need(object(pin) && object(pin.games) && Object.keys(pin.games).length > 0, 'games.json: games must list at least one game');
  need(typeof pin.commit === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(pin.commit), 'games.json: commit must be a full commit id');
  const pinned = new Map();
  for (const [id, game] of Object.entries(pin.games)) {
    need(/^[a-z0-9][a-z0-9-]*$/.test(id), 'games.json: bad game id ' + id);
    need(object(game) && object(game.files) && Object.keys(game.files).length > 0, 'games.json: ' + id + ' lists no files');
    if (game.repository !== undefined || game.commit !== undefined) {
      need(typeof game.repository === 'string' && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(game.repository), 'games.json: ' + id + ' names a bad repository');
      need(typeof game.commit === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(game.commit), 'games.json: ' + id + ' must pin a full commit id');
    }
    for (const [name, hash] of Object.entries(game.files)) {
      safePath(name);
      need(typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash), 'games.json: bad SHA-256 for ' + id + '/' + name);
      pinned.set(hash, id + '/' + name);
    }
  }
  for (const [name, bytes] of files) {
    const game = pinned.get(sha256(bytes));
    need(!game, name + ': the archive carries a game file (' + game + ')');
  }
  return Object.keys(pin.games).length;
}
function checkRelease(folder) {
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
  checkManifest(manifest);
  const archive = fs.readFileSync(path.join(folder, 'portal.tar.gz'));
  need(archive.length === manifest.archive.bytes, 'Archive size mismatch');
  need(sha256(archive) === manifest.archive.sha256, 'Archive SHA-256 mismatch');
  const files = readTar(archive);
  need(JSON.stringify([...files.keys()].sort()) === JSON.stringify(Object.keys(manifest.files).sort()), 'Archive file set differs from manifest.files');
  for (const [name, bytes] of files) need(sha256(bytes) === manifest.files[name], 'File SHA-256 mismatch: ' + name);
  need(files.has('index.html'), 'Missing index.html');
  checkResources(files);
  const games = checkGames(files);
  return { manifest, files, games };
}
module.exports = { sha256, checkManifest, readTar, checkRelease };
if (require.main === module) {
  try {
    need(process.argv.length === 3, 'Usage: node tools/check-release.js <release folder>');
    const { files, games } = checkRelease(process.argv[2]);
    console.log('ok archive size, SHA-256, paths and file hashes');
    console.log('ok ' + files.size + ' files, index.html and local page resources');
    if (games) console.log('ok ' + games + ' games pinned and none of their files is in the archive');
  } catch (error) { console.error('FAIL ' + error.message); process.exitCode = 1; }
}
