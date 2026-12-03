#!/usr/bin/env node
'use strict';
// Built with GPT-6 (OpenAI) in Codex for Hocus Pocket.
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { checkManifest, sha256 } = require('./check-release');
const { PORTAL, PLAY, HEADERS } = require('./lib/headers');

function baseURL(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Base must be an HTTP or HTTPS address without credentials, query or fragment');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}
async function get(url, redirect = 'follow') {
  // A failed scheduled run sends an email, so a dropped connection or a
  // gateway error is tried twice more before it counts.
  for (let attempt = 0; ; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
    try {
      const response = await fetch(url, { redirect, signal: AbortSignal.timeout(15000),
        headers: { 'User-Agent': 'hocuspocket-production-watch', 'Cache-Control': 'no-cache' } });
      if (response.status < 500 || attempt === 2) return response;
      await response.body?.cancel();
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
}
async function json(url) {
  const response = await get(url);
  if (!response.ok) throw new Error(url + ': HTTP ' + response.status);
  return response.json();
}
async function manifest(url) {
  const value = await json(url);
  checkManifest(value);
  if (!Object.hasOwn(value.files, 'index.html') || value.release !== 'r' + value.sequence) {
    throw new Error('Manifest needs index.html and a release matching its sequence');
  }
  return value;
}
// A release is served on two domains: everything under player/ on the player's, the rest on the portal's.
const onPlayer = name => name.startsWith('player/');
// Cloudflare puts its own text (the content-signal notice) in front of robots.txt. Accept lines of
// comment or blank in front of the release's exact bytes there, and nothing else: a rule added at
// the edge is still a difference.
function matches(name, body, expected) {
  if (sha256(body) === expected) return true;
  if (name !== 'robots.txt') return false;
  let rest = body.toString('utf8');
  // A lone carriage return ends a line for a crawler (RFC 9309), so a comment line may not hold one.
  for (let line; (line = /^[ \t]*(?:#[^\r\n]*)?\r?\n/.exec(rest)); ) {
    rest = rest.slice(line[0].length);
    if (sha256(Buffer.from(rest)) === expected) return true;
  }
  return false;
}
async function compareFiles(value, base, play) {
  const entries = Object.entries(value.files).map(([name, hash]) => onPlayer(name) ? [name, name.slice('player/'.length), hash, play] : [name, name, hash, base]);
  entries.push(['/', '', value.files['index.html'], base]);
  const differences = [];
  // Bound concurrent requests, but read every listed file even after a mismatch.
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(6, entries.length) }, async () => {
    while (next < entries.length) {
      const [name, resource, expected, host] = entries[next++];
      try {
        const url = new URL(resource.split('/').map(encodeURIComponent).join('/'), host);
        const response = await get(url, 'manual');
        if (response.status !== 200) {
          await response.body?.cancel();
          differences.push(name + ' (HTTP ' + response.status + ')');
        } else if (!matches(name, Buffer.from(await response.arrayBuffer()), expected)) differences.push(name);
      } catch (error) { differences.push(name + ' (' + error.message + ')'); }
    }
  }));
  return differences.sort();
}
async function previousRelease(latest, api) {
  // Tags use increasing release sequences. Do not assume there are no gaps.
  let previous;
  for (let page = 1; ; page++) {
    const releases = await json(api + '/releases?per_page=100&page=' + page);
    if (!Array.isArray(releases)) throw new Error('GitHub releases response is not a list');
    for (const release of releases) {
      if (release.draft || release.prerelease || !/^r[1-9][0-9]*$/.test(release.tag_name)) continue;
      const sequence = Number(release.tag_name.slice(1));
      if (sequence < latest.sequence && (!previous || sequence > previous.sequence)) {
        previous = { tag: release.tag_name, sequence };
      }
    }
    if (releases.length < 100) return previous;
    if (page === 100) throw new Error('Too many releases to find the previous release');
  }
}
function browserChecks() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'check-site.js'), '--live'], { stdio: 'inherit' });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Browser checks timed out')); }, 420000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error('Browser checks exited ' + code)); });
  });
}
async function watchProduction(options = {}) {
  const base = baseURL(options.base || PORTAL);
  const play = baseURL(options.play || PLAY);
  const repo = options.repo || 'hocuspocket/portal';
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error('Repo must be owner/name');
  // Endpoint overrides are for local tests, never environment variables or CLI inputs.
  const downloads = (options.githubBase || 'https://github.com') + '/' + repo + '/releases';
  const api = (options.apiBase || 'https://api.github.com') + '/repos/' + repo;
  const print = options.print || console.log;
  const result = { ok: true, base: base.href, play: play.href, repo, latest: null, served: null, pending: false, checks: [] };
  let serving = null;
  async function check(name, action) {
    try {
      const detail = await action();
      result.checks.push({ name, ok: true, detail });
      print('ok ' + name + ': ' + detail);
    } catch (error) {
      result.ok = false;
      result.checks.push({ name, ok: false, detail: error.message });
      print('FAIL ' + name + ': ' + error.message.replace(/[\r\n]+/g, ' '));
    }
  }
  await check('release', async () => {
    const latest = await manifest(downloads + '/latest/download/manifest.json');
    result.latest = latest.release;
    const differences = await compareFiles(latest, base, play);
    if (!differences.length) {
      result.served = latest.release;
      serving = latest;
      return latest.release + ', every file and / match SHA-256 on the two domains';
    }
    result.differences = differences;
    const mismatch = 'differs from ' + latest.release + ': ' + differences.slice(0, 5).join(', ');
    const release = await json(api + '/releases/tags/' + latest.release);
    const age = (options.now ? options.now() : Date.now()) - Date.parse(release.published_at);
    if (release.tag_name !== latest.release || !Number.isFinite(age) || age < 0 || age >= 20 * 60 * 1000) {
      throw new Error(mismatch + '; latest is outside the 20 minute update window');
    }
    const previous = await previousRelease(latest, api);
    if (!previous) throw new Error(mismatch + '; no previous release');
    const old = await manifest(downloads + '/download/' + previous.tag + '/manifest.json');
    if (old.release !== previous.tag) throw new Error('Previous manifest has the wrong release');
    const oldDifferences = await compareFiles(old, base, play);
    if (oldDifferences.length) throw new Error(mismatch + '; also differs from ' + old.release + ': ' + oldDifferences.slice(0, 5).join(', '));
    result.served = old.release;
    result.pending = true;
    serving = old;
    return 'update pending: every file and / match ' + old.release + '; ' + mismatch;
  });
  await check('http redirect', async () => {
    const plain = new URL(options.httpBase || base);
    plain.protocol = 'http:';
    const secure = new URL(base); secure.protocol = 'https:';
    const response = await get(plain, 'manual');
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(response.status) || !location || new URL(location, plain).href !== secure.href) {
      throw new Error('Expected an HTTP redirect to ' + secure.href + ', got ' + response.status + ' ' + (location || 'without Location'));
    }
    return 'HTTP redirects to ' + secure.href;
  });
  // Exactly the headers the browser checks ran with (lib/headers.js), so what was tested is what is served.
  const sent = (response, want) => Object.entries(want)
    .filter(([name, value]) => (response.headers.get(name) || '').trim() !== value).map(([name, value]) => name + ': ' + value);
  await check('headers', async () => {
    const response = await get(base, 'manual');
    await response.body?.cancel();
    if (response.status !== 200) throw new Error('/ returned HTTP ' + response.status);
    const missing = sent(response, HEADERS.portal);
    if (missing.length) throw new Error('Missing ' + missing.join(', '));
    return Object.keys(HEADERS.portal).join(', ');
  });
  await check('player domain', async () => {
    const files = Object.keys(serving ? serving.files : {}).filter(onPlayer);
    if (!serving) throw new Error('No release is known to be served');
    if (!files.length) return serving.release + ' has no player';
    for (const name of files) {
      // On the portal's domain the player's files would run with the portal's origin.
      const response = await get(new URL(name.split('/').map(encodeURIComponent).join('/'), base), 'manual');
      await response.body?.cancel();
      if (response.status !== 404) throw new Error('The portal domain answers ' + response.status + ' for ' + name);
    }
    const response = await get(new URL('frame.html', play), 'manual');
    await response.body?.cancel();
    if (response.status !== 200) throw new Error('frame.html returned HTTP ' + response.status);
    const missing = sent(response, HEADERS.play);
    if (missing.length) throw new Error('Missing ' + missing.join(', '));
    const front = await get(play, 'manual');
    await front.body?.cancel();
    if (front.status !== 404) throw new Error('The player domain answers ' + front.status + ' for /');
    return files.length + ' files served on the player domain only, sealed by ' + Object.keys(HEADERS.play).join(', ');
  });
  await check('unknown path', async () => {
    const response = await get(new URL('__hocus_watch_missing_' + randomUUID(), base), 'manual');
    await response.body?.cancel();
    if (response.status !== 404) throw new Error('Expected 404, got ' + response.status);
    return '404';
  });
  // The pages name their two domains, so the browser can only check the real site,
  // and only once it serves the release these checks belong to.
  const why = options.noBrowser ? '--no-browser' : result.pending ? 'an update is pending' :
    base.href !== PORTAL + '/' || play.href !== PLAY + '/' ? 'not the real domains' : null;
  if (!why) await check('browser', async () => { await browserChecks(); return 'replay, player and page checks passed'; });
  else { result.browserSkipped = true; print('skip browser: ' + why); }
  print(JSON.stringify(result));
  return result;
}
function parseArgs(args) {
  const options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--no-browser') options.noBrowser = true;
    else if (['--base', '--play', '--repo'].includes(args[i]) && args[i + 1] && !args[i + 1].startsWith('--')) options[args[i++].slice(2)] = args[i];
    else throw new Error('Usage: node tools/watch-production.js [--base URL] [--play URL] [--repo owner/name] [--no-browser]');
  }
  return options;
}
module.exports = { watchProduction, compareFiles };
if (require.main === module) {
  Promise.resolve().then(() => watchProduction(parseArgs(process.argv.slice(2))))
    .then(result => { process.exitCode = result.ok ? 0 : 1; })
    .catch(error => {
      console.log('FAIL watcher: ' + error.message.replace(/[\r\n]+/g, ' '));
      console.log(JSON.stringify({ ok: false, error: error.message }));
      process.exitCode = 1;
    });
}
