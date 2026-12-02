#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { checkRelease } = require('./check-release');
(async () => {
  const remote = process.argv[2] === '--base' && process.argv.length === 4;
  if (!remote && process.argv.length !== 3) throw new Error('Usage: npm run test:browser -- <release folder> | --base <URL>');
  const files = remote ? new Map() : checkRelease(process.argv[2]).files;
  let base = remote ? new URL(process.argv[3]).href.replace(/\/$/, '') : null;
  if (remote && !/^https?:\/\//.test(base)) throw new Error('Base must use HTTP or HTTPS');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'hocus-browser-'));
  let server;
  try {
    for (const [name, bytes] of files) {
      const target = path.join(scratch, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, bytes);
    }
    const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.json': 'application/json' };
    if (!remote) {
      server = http.createServer((req, res) => {
        try {
          let name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1);
          if (!name || name.endsWith('/')) name += 'index.html';
          if (!files.has(name)) { res.writeHead(404).end('Not found'); return; }
          res.setHeader('Content-Type', mime[path.extname(name)] || 'application/octet-stream');
          res.end(fs.readFileSync(path.join(scratch, name)));
        } catch { res.writeHead(400).end('Bad request'); }
      });
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
      base = 'http://127.0.0.1:' + server.address().port;
    }
    for (const [check, page, extra] of [
      ['check-replay.js', '/shared/demo.html', []],
      ['check-player.js', '/shared/demo.html', []],
      ['check-look.js', '/', ['--out', path.join(scratch, 'shots')]]
    ]) {
      await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [path.resolve(__dirname, '../looks/tools', check), base + page, ...extra], { stdio: 'inherit' });
        const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(check + ' timed out')); }, 180000);
        child.on('error', error => { clearTimeout(timer); reject(error); });
        child.on('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(check + ' exited ' + code)); });
      });
    }
    console.log(remote ? 'ok browser checks used ' + base : 'ok browser checks used the verified release archive');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(scratch, { recursive: true, force: true });
  }
})().catch(error => { console.error('FAIL ' + error.message); process.exitCode = 1; });
