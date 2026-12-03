#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { sha256, checkRelease } = require('./check-release');
const root = path.resolve(__dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'hocus-repro-'));
try {
  // Build a disposable copy so npm test cannot overwrite the release artifact.
  for (const name of ['tools', 'site', 'player', 'vendor', 'games.json', 'LICENSE']) fs.cpSync(path.join(root, name), path.join(scratch, name), { recursive: true });
  // Synthetic commit metadata keeps this test independent of a local git checkout.
  const env = { ...process.env, RELEASE: 'r1', SEQUENCE: '1', COMMIT: 'a'.repeat(64), COMMIT_TIME: '0' };
  const build = () => {
    execFileSync('bash', ['tools/build-release.sh'], { cwd: scratch, env, stdio: 'pipe' });
    checkRelease(path.join(scratch, 'out'));
    return ['portal.tar.gz', 'manifest.json'].map(name => fs.readFileSync(path.join(scratch, 'out', name)));
  };
  const first = build();
  // Change source times to prove that tar uses commit time, not filesystem time.
  fs.utimesSync(path.join(scratch, 'site/style.css'), 1, 1);
  fs.chmodSync(path.join(scratch, 'site/style.css'), 0o600);
  const second = build();
  assert.deepEqual(second, first, 'The two releases must have identical bytes');
  console.log('ok reproducible portal.tar.gz ' + sha256(first[0]));
  console.log('ok reproducible manifest.json ' + sha256(first[1]));
} finally { fs.rmSync(scratch, { recursive: true, force: true }); }
