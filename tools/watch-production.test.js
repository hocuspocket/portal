'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { sha256 } = require('./check-release');
const { watchProduction } = require('./watch-production');
const { HEADERS } = require('./lib/headers');
const now = Date.UTC(2026, 11, 2, 22);
const latestFiles = { 'index.html': '<h1>Latest</h1>', 'app.js': 'latest();', 'style.css': 'body{}',
  'player/frame.html': '<canvas></canvas>', 'player/frame.js': 'frame();', 'robots.txt': 'User-agent: *\nDisallow:\n' };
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
    // Two folders stand in for the two domains: /site/ is the portal's, /play/ is the player's.
    const answer = (set, name, missing, wrong) => {
      if (!Object.hasOwn(served, name) || served[name] === null) { res.writeHead(404).end('Not found'); return; }
      for (const [key, value] of Object.entries(set)) if (key !== missing) res.setHeader(key, key === wrong ? 'something else' : value);
      res.end(options.wrongRoot && url.pathname === '/site/' ? 'wrong root' : served[name]);
    };
    if (url.pathname.startsWith('/site/')) {
      const name = url.pathname.slice('/site/'.length) || 'index.html';
      if (name.startsWith('player/') && !options.playerOnPortal) { res.writeHead(404).end('Not found'); return; }
      return answer(HEADERS.portal, name, options.missingHeader, options.wrongHeader);
    }
    if (url.pathname.startsWith('/play/')) {
      const name = url.pathname.slice('/play/'.length);
      if (!name && !options.playerFrontPage) { res.writeHead(404).end('Not found'); return; }
      return answer(HEADERS.play, 'player/' + (name || 'frame.html'), options.missingSeal);
    }
    res.writeHead(404).end('Not found');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const lines = [];
  return { origin, requests, latest, lines, run: (more = {}) => watchProduction({ base: origin + '/site/', play: origin + '/play/', httpBase: origin + '/plain/',
    githubBase: origin, apiBase: origin, noBrowser: true, now: () => now, print: line => lines.push(line), ...more }) };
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
const NOTICE = '# As a condition of accessing this website...\n\n#   search: building a search index\n\n';
test('robots.txt with comment lines in front of it, as Cloudflare serves it, passes', async t => {
  const f = await fixture(t, { files: { 'robots.txt': NOTICE + latestFiles['robots.txt'] } }), result = await f.run();
  assert.equal(result.ok, true, JSON.stringify(result.differences));
});
for (const [what, text] of [
  ['a rule in front', NOTICE + 'User-agent: GPTBot\nDisallow: /\n\n' + latestFiles['robots.txt']],
  ['a rule after', NOTICE + latestFiles['robots.txt'] + 'Disallow: /\n'],
  ['a changed rule', NOTICE + 'User-agent: *\nDisallow: /\n'],
  ['a rule hidden in a comment by a lone carriage return', '# x\rUser-agent: *\rDisallow: /\n' + latestFiles['robots.txt']]
]) {
  test('robots.txt with ' + what + ' fails', async t => {
    const f = await fixture(t, { files: { 'robots.txt': text } }), result = await f.run();
    assert.equal(result.ok, false); assert.deepEqual(result.differences, ['robots.txt']);
  });
}
test('comment lines in front of any other file fail', async t => {
  const f = await fixture(t, { files: { 'style.css': '# note\n' + latestFiles['style.css'] } }), result = await f.run();
  assert.equal(result.ok, false); assert.deepEqual(result.differences, ['style.css']);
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
for (const missingHeader of Object.keys(HEADERS.portal)) {
  test('missing header ' + missingHeader + ' fails', async t => {
    const result = await (await fixture(t, { missingHeader })).run();
    assert.equal(result.ok, false); assert.match(result.checks.find(c => c.name === 'headers').detail, new RegExp(missingHeader));
  });
}
test('a header with another value fails', async t => {
  const result = await (await fixture(t, { wrongHeader: 'content-security-policy' })).run();
  assert.equal(result.ok, false); assert.match(result.checks.find(c => c.name === 'headers').detail, /content-security-policy: frame-ancestors 'none'/);
});
test('player files are read on the player domain, and the portal domain refuses them', async t => {
  const f = await fixture(t), result = await f.run();
  assert.equal(result.ok, true);
  assert(f.requests.includes('/play/frame.html') && f.requests.includes('/play/frame.js'), 'reads the player domain');
  assert.match(result.checks.find(c => c.name === 'player domain').detail, /2 files served on the player domain only/);
});
test('one changed byte on the player domain fails', async t => {
  const result = await (await fixture(t, { files: { 'player/frame.js': 'Frame();' } })).run();
  assert.equal(result.ok, false); assert.deepEqual(result.differences, ['player/frame.js']);
});
test('a player file answered on the portal domain fails', async t => {
  const result = await (await fixture(t, { playerOnPortal: true })).run();
  assert.equal(result.ok, false); assert.match(result.checks.find(c => c.name === 'player domain').detail, /portal domain answers 200 for player\/frame/);
});
for (const missingSeal of Object.keys(HEADERS.play)) {
  test('player domain without ' + missingSeal + ' fails', async t => {
    const result = await (await fixture(t, { missingSeal })).run();
    assert.equal(result.ok, false); assert.match(result.checks.find(c => c.name === 'player domain').detail, new RegExp('Missing ' + missingSeal));
  });
}
test('a front page on the player domain fails', async t => {
  const result = await (await fixture(t, { playerFrontPage: true })).run();
  assert.equal(result.ok, false); assert.match(result.checks.find(c => c.name === 'player domain').detail, /answers 200 for \//);
});
test('a release without a player passes the player check', async t => {
  const f = await fixture(t, { behind: true }), result = await f.run();
  assert.equal(result.ok, true); assert.match(result.checks.find(c => c.name === 'player domain').detail, /r2 has no player/);
});
test('the browser is not started for other domains or a pending update', async t => {
  const f = await fixture(t), result = await f.run({ noBrowser: false });
  assert.equal(result.ok, true); assert.equal(result.browserSkipped, true);
  assert(f.lines.includes('skip browser: not the real domains'));
  const behind = await fixture(t, { behind: true });
  assert.equal((await behind.run({ noBrowser: false })).browserSkipped, true);
  assert(behind.lines.includes('skip browser: an update is pending'));
});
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
