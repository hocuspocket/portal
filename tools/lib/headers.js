'use strict';
/* What the House's web server sends with every answer, on each of the two domains.
 *
 * The browser checks serve a built release with exactly these (lib/live.js), and
 * the watch on production holds the live site to them, so what was tested is what
 * is served. The House's own copy is in infrastructure/host/web/nginx.conf.
 *
 * Each page carries its own policy for what it may load (site/pages.js, and the
 * meta line in player/frame.html); that travels with the signed release. The
 * House adds what a page cannot say for itself, and seals the player whatever a
 * release contains: `sandbox` gives the frame page an origin of its own even if
 * something embeds it carelessly, and Origin-Agent-Cluster asks the browser for a
 * process of its own, so a game that never returns does not freeze the portal
 * page. That last one is a request, not a promise: see the README. */
const PORTAL = 'https://hocuspocket.com', PLAY = 'https://play.hocus-pocket.com';
const FRAME_POLICY = "default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'self'; img-src blob:; media-src blob:; base-uri 'none'; form-action 'none'";
const HEADERS = {
  portal: { 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin',
    'content-security-policy': "frame-ancestors 'none'; base-uri 'none'; object-src 'none'" },
  play: { 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'origin-agent-cluster': '?1',
    'content-security-policy': FRAME_POLICY + '; sandbox allow-scripts; frame-ancestors ' + PORTAL }
};
module.exports = { PORTAL, PLAY, HEADERS };
