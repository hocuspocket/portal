#!/usr/bin/env node
'use strict';
// Built with GPT-6 (OpenAI) in Codex for Hocus Pocket.
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { checkManifest, sha256 } = require('./check-release');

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
async function compareFiles(value, base) {
  const entries = Object.entries(value.files).map(([name, hash]) => [name, name, hash]);
  entries.push(['/', '', value.files['index.html']]);
  const differences = [];
  // Bound concurrent requests, but read every listed file even after a mismatch.
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(6, entries.length) }, async () => {
    while (next < entries.length) {
      const [name, resource, expected] = entries[next++];
      try {
        const url = new URL(resource.split('/').map(encodeURIComponent).join('/'), base);
        const response = await get(url, 'manual');
        if (response.status !== 200) {
          await response.body?.cancel();
          differences.push(name + ' (HTTP ' + response.status + ')');
        } else if (sha256(Buffer.from(await response.arrayBuffer())) !== expected) differences.push(name);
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
function browserChecks(base) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'check-browser.js'), '--base', base.href], { stdio: 'inherit' });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Browser checks timed out')); }, 420000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error('Browser checks exited ' + code)); });
  });
}
async function watchProduction(options = {}) {
  const base = baseURL(options.base || 'https://hocuspocket.com');
  const repo = options.repo || 'hocuspocket/portal';
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error('Repo must be owner/name');
  // Endpoint overrides are for local tests, never environment variables or CLI inputs.
  const downloads = (options.githubBase || 'https://github.com') + '/' + repo + '/releases';
  const api = (options.apiBase || 'https://api.github.com') + '/repos/' + repo;
  const print = options.print || console.log;
  const result = { ok: true, base: base.href, repo, latest: null, served: null, pending: false, checks: [] };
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
    const differences = await compareFiles(latest, base);
    if (!differences.length) {
      result.served = latest.release;
      return latest.release + ', every file and / match SHA-256';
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
    const oldDifferences = await compareFiles(old, base);
    if (oldDifferences.length) throw new Error(mismatch + '; also differs from ' + old.release + ': ' + oldDifferences.slice(0, 5).join(', '));
    result.served = old.release;
    result.pending = true;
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
  await check('headers', async () => {
    const response = await get(base, 'manual');
    await response.body?.cancel();
    if (response.status !== 200) throw new Error('/ returned HTTP ' + response.status);
    const missing = [];
    if (response.headers.get('x-content-type-options')?.toLowerCase() !== 'nosniff') missing.push('x-content-type-options: nosniff');
    if (!response.headers.get('referrer-policy')?.trim()) missing.push('referrer-policy');
    if (!response.headers.get('cache-control')?.split(',').some(v => v.trim().toLowerCase() === 'no-cache')) missing.push('cache-control: no-cache');
    if (missing.length) throw new Error('Missing ' + missing.join(', '));
    return 'nosniff, referrer-policy and no-cache';
  });
  await check('unknown path', async () => {
    const response = await get(new URL('__hocus_watch_missing_' + randomUUID(), base), 'manual');
    await response.body?.cancel();
    if (response.status !== 404) throw new Error('Expected 404, got ' + response.status);
    return '404';
  });
  if (!options.noBrowser) await check('browser', async () => { await browserChecks(base); return 'replay, player and page checks passed'; });
  else { result.browserSkipped = true; print('skip browser: --no-browser'); }
  print(JSON.stringify(result));
  return result;
}
function parseArgs(args) {
  const options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--no-browser') options.noBrowser = true;
    else if (['--base', '--repo'].includes(args[i]) && args[i + 1] && !args[i + 1].startsWith('--')) options[args[i++].slice(2)] = args[i];
    else throw new Error('Usage: node tools/watch-production.js [--base URL] [--repo owner/name] [--no-browser]');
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
