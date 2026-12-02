'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { sha256, checkManifest } = require('./check-release');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'out');
const site = path.join(out, 'site');
const { RELEASE: release, SEQUENCE: sequence, COMMIT: commit, COMMIT_TIME: time } = process.env;
if (!/^(0|[1-9][0-9]*)$/.test(sequence) || !/^(0|[1-9][0-9]*)$/.test(time)) {
  throw new Error('SEQUENCE and COMMIT_TIME must be whole numbers');
}
const manifest = { schema: 1, release, sequence: Number(sequence), commit, commit_time: Number(time),
  archive: { name: 'portal.tar.gz', sha256: '0'.repeat(64), bytes: 0 }, files: {} };
checkManifest(manifest);
function copy(source, target) {
  const stat = fs.lstatSync(source);
  if (stat.isDirectory()) {
    fs.mkdirSync(target, { mode: 0o755 });
    fs.chmodSync(target, 0o755);
    for (const name of fs.readdirSync(source).sort()) copy(path.join(source, name), path.join(target, name));
  } else if (stat.isFile()) {
    fs.copyFileSync(source, target);
    fs.chmodSync(target, 0o644);
  } else throw new Error('Only regular files and directories may ship: ' + source);
}
if (process.argv[2] === 'prepare') {
  fs.mkdirSync(out, { recursive: true });
  fs.rmSync(site, { recursive: true, force: true });
  copy(path.join(root, 'looks/console'), site);
  copy(path.join(root, 'looks/shared'), path.join(site, 'shared'));
} else if (process.argv[2] === 'manifest') {
  const archive = fs.readFileSync(path.join(out, 'portal.tar.gz'));
  manifest.archive.sha256 = sha256(archive);
  manifest.archive.bytes = archive.length;
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) files.push(path.relative(site, file).split(path.sep).join('/'));
      else throw new Error('Unexpected file type: ' + file);
    }
  }
  walk(site);
  for (const file of files.sort()) manifest.files[file] = sha256(fs.readFileSync(path.join(site, file)));
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
} else throw new Error('Expected prepare or manifest');
