'use strict';
/* Put a built site in front of a browser as if it were live.
 *
 * The pages are built for two real origins and their policies name them, so a
 * check on loopback ports would test a different site. Instead every request
 * the browser makes is answered here from files: the portal's domain, the
 * player's domain and GitHub's raw host. Anything else is refused and
 * written down. No request reaches the network. */
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const { PORTAL, PLAY, FRAME_POLICY, HEADERS } = require('./headers');
const RAW = 'https://raw.githubusercontent.com';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8' };

// A slow phone link, modelled. Requests are answered from files, so the browser's own
// throttle would have nothing to slow. Every request waits one round trip, a host seen
// for the first time waits three more (name, connection, TLS), and the bytes then queue
// on one downlink. Text is counted as it travels, compressed.
const SLOW_4G = { rtt: 150, down: 1.6e6 }; // what browser developer tools call "Slow 4G"
function link(net) {
  const known = new Set();
  let free = 0;
  return (origin, name, body) => {
    const now = Date.now(), first = !known.has(origin);
    known.add(origin);
    const bytes = /\.(woff2|png|jpg)$/.test(name) ? body.length : gzipSync(body).length;
    free = Math.max(now + (first ? 4 : 1) * net.rtt, free) + bytes * 8 / net.down * 1000;
    return new Promise(resolve => setTimeout(resolve, free - now));
  };
}

// files: Map of site path to bytes. games: Map of raw-host path ("owner/repo/commit/games/id/file") to bytes.
// net: leave out for an instant answer, or pass SLOW_4G.
async function serve(context, files, games, net) {
  const log = { requests: [], outside: [] };
  const wait = net ? link(net) : () => null;
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    log.requests.push(url.href);
    const send = async (name, answer) => { await wait(url.origin, name, Buffer.from(answer.body)); return route.fulfill(answer); };
    const answer = (set, name) => files.has(name)
      ? send(name, { status: 200, headers: { ...set, 'content-type': MIME[path.extname(name)] || 'application/octet-stream' }, body: files.get(name) })
      : send(name, { status: 404, headers: { ...set, 'content-type': 'text/plain' }, body: 'Not found' });
    let name = decodeURIComponent(url.pathname).slice(1);
    if (!name || name.endsWith('/')) name += 'index.html';
    // The player's files are served on the player's domain only.
    if (url.origin === PORTAL) return name.startsWith('player/') ? answer(HEADERS.portal, '\0') : answer(HEADERS.portal, name);
    if (url.origin === PLAY) return answer(HEADERS.play, 'player/' + name);
    if (url.origin === RAW) {
      const key = decodeURIComponent(url.pathname).slice(1), headers = { 'access-control-allow-origin': '*', 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'max-age=300' };
      return games.has(key) ? send(key, { status: 200, headers, body: games.get(key) }) : send(key, { status: 404, headers, body: '404: Not Found' });
    }
    log.outside.push(url.href);
    return route.abort('blockedbyclient');
  });
  return log;
}

// The live site instead: nothing is answered here, every request is only written down.
function observe(context) {
  const log = { requests: [], outside: [] };
  context.on('request', request => {
    const url = new URL(request.url());
    if (!/^https?:$/.test(url.protocol)) return;
    log.requests.push(url.href);
    if (![PORTAL, PLAY, RAW].includes(url.origin)) log.outside.push(url.href);
  });
  return log;
}

module.exports = { serve, observe, SLOW_4G, PORTAL, PLAY, RAW, HEADERS, FRAME_POLICY };
