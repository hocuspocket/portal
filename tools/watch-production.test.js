'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { sha256 } = require('./check-release');
const { watchProduction } = require('./watch-production');
const now = Date.UTC(2026, 11, 2, 22);
const latestFiles = { 'index.html': '<h1>Latest</h1>', 'app.js': 'latest();', 'style.css': 'body{}' };
const previousFiles = { 'index.html': '<h1>Previous</h1>', 'app.js': 'previous();', 'old.txt': 'still needed' };
function makeManifest(release, files) {
  return { schema: 1, release, sequence: Number(release.slice(1)), commit: 'a'.repeat(40), commit_time: 0,
    archive: { name: 'portal.tar.gz', bytes: 0, sha256: sha256('') },
    files: Object.fromEntries(Object.entries(files).map(([name, text]) => [name, sha256(text)])) };
}
async function fixture(t, options = {}) {
  const requests = [];
  const served = { ...(options.behind ? previousFiles : latestFiles), ...options.files };
  const latest = makeManifest('r4', latestFiles), previous = makeManifest('r2', previousFiles);
  let origin;
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    const url = new URL(req.url, origin);
    const sendJSON = value => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); };
    if (url.pathname === '/hocuspocket/portal/releases/latest/download/manifest.json') return sendJSON(latest);
    if (url.pathname === '/hocuspocket/portal/releases/download/r2/manifest.json') return sendJSON(previous);
    if (url.pathname === '/repos/hocuspocket/portal/releases/tags/r4') return sendJSON({ tag_name: 'r4', published_at: new Date(now - (options.age ?? 5) * 60000).toISOString() });
    if (url.pathname === '/repos/hocuspocket/portal/releases') return sendJSON([
      { tag_name: 'r5', prerelease: true }, { tag_name: 'r4' }, { tag_name: 'r3', draft: true }, { tag_name: 'r2' }, { tag_name: 'r1' }
    ]);
    if (url.pathname === '/plain/') {
      if (options.noRedirect) return res.end('No redirect');
      res.writeHead(301, { Location: origin.replace('http:', 'https:') + '/site/' }).end(); return;
    }
    if (url.pathname.startsWith('/site/')) {
      const name = url.pathname.slice('/site/'.length) || 'index.html';
      if (!Object.hasOwn(served, name) || served[name] === null) { res.writeHead(404).end('Not found'); return; }
      for (const [key, value] of Object.entries({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-cache' })) {
        if (key !== options.missingHeader) res.setHeader(key, value);
      }
      res.end(options.wrongRoot && url.pathname === '/site/' ? 'wrong root' : served[name]); return;
    }
    res.writeHead(404).end('Not found');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const lines = [];
  return { origin, requests, latest, lines, run: () => watchProduction({ base: origin + '/site/', httpBase: origin + '/plain/',
    githubBase: origin, apiBase: origin, noBrowser: true, now: () => now, print: line => lines.push(line) }) };
}
test('all files and root equal, with one JSON result last', async t => {
  const f = await fixture(t), result = await f.run();
  assert.equal(result.ok, true); assert.equal(result.served, 'r4'); assert.equal(result.pending, false);
  assert.deepEqual(JSON.parse(f.lines.at(-1)), result);
  assert(f.requests.includes('/site/index.html')); assert(f.requests.includes('/site/'));
  assert(!f.requests.some(url => url.startsWith('/repos/')), 'no API call needed for a matching release');
});
test('one changed byte fails even within the update window', async t => {
  const f = await fixture(t, { files: { 'app.js': 'Latest();' } }), result = await f.run();
  assert.equal(result.ok, false); assert.deepEqual(result.differences, ['app.js']);
  assert(f.requests.includes('/site/style.css'), 'checks the rest of the release');
});
test('previous release and latest five minutes old passes, pending', async t => {
  const result = await (await fixture(t, { behind: true })).run();
  assert.equal(result.ok, true); assert.equal(result.pending, true); assert.equal(result.served, 'r2');
  assert.match(result.checks[0].detail, /update pending/);
});
for (const age of [20, 60, -5]) test('previous release with latest age ' + age + ' minutes fails', async t => {
  const result = await (await fixture(t, { behind: true, age })).run();
  assert.equal(result.ok, false); assert.equal(result.pending, false);
});
test('previous release must include files removed from latest', async t => {
  const result = await (await fixture(t, { behind: true, files: { 'old.txt': null } })).run();
  assert.equal(result.ok, false); assert.match(result.checks[0].detail, /old.txt/);
});
for (const missingHeader of ['x-content-type-options', 'referrer-policy', 'cache-control']) {
  test('missing header ' + missingHeader + ' fails', async t => {
    const result = await (await fixture(t, { missingHeader })).run();
    assert.equal(result.ok, false); assert.match(result.checks.find(c => c.name === 'headers').detail, new RegExp(missingHeader));
  });
}
test('missing HTTP redirect fails', async t => {
  const result = await (await fixture(t, { noRedirect: true })).run();
  assert.equal(result.ok, false); assert.equal(result.checks.find(c => c.name === 'http redirect').ok, false);
});
test('root must match index.html too', async t => {
  const result = await (await fixture(t, { wrongRoot: true })).run();
  assert.equal(result.ok, false); assert.deepEqual(result.differences, ['/']);
});
test('empty manifest cannot pass', async t => {
  const f = await fixture(t); f.latest.files = {};
  const result = await f.run();
  assert.equal(result.ok, false); assert.match(result.checks[0].detail, /index.html/);
});
test('invalid CLI arguments exit one and end in JSON without network', async () => {
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'watch-production.js'), '--unknown']);
    let output = '';
    child.stdout.on('data', data => { output += data; });
    child.on('error', reject); child.on('exit', code => resolve({ code, output }));
  });
  assert.equal(result.code, 1); assert.equal(JSON.parse(result.output.trim().split('\n').at(-1)).ok, false);
});
