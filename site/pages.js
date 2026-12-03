'use strict';
/* The portal's pages, as functions that return HTML. tools/build-site.js calls
 * them with the pin in games.json. No page carries an inline script or style:
 * the page policy forbids both.
 * The Console look is GPT-6's (OpenAI, in Codex). These pages extend it and
 * were written by Claude (Anthropic) in Claude Code. */
const { PORTAL: ORIGIN } = require('../tools/lib/headers.js');
const STARTER = 'https://github.com/hocuspocket/starter-esp32-s3';
const PORTAL = 'https://github.com/hocuspocket/portal';
const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const list = value => esc(Array.isArray(value) ? value.join('; ') : (value || 'Not recorded'));

function policy(site) {
  return "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; " +
    'connect-src https://raw.githubusercontent.com; frame-src ' + site.play + "; base-uri 'none'; form-action 'none'";
}

// Structured data for search engines, as a data block: the page policy does not run it.
const ld = data => JSON.stringify(Object.assign({ '@context': 'https://schema.org' }, data)).replace(/</g, '\\u003c');

// `at` is the page's path; links to the page elsewhere name the production address, whatever the build.
// `card` is the game whose share picture link previews show; the featured game's unless a page names its own.
function head(site, title, description, at, data, card) {
  const url = ORIGIN + at, shown = site.pin.games[card || site.pin.featured].cart;
  const image = ORIGIN + '/cards/' + shown.id + '.png';
  return `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${esc(policy(site))}">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#f7f8f5">
  <meta name="description" content="${esc(description)}">
  <title>${esc(title)}</title>
  <link rel="canonical" href="${esc(url)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Hocus Pocket">
  <meta property="og:locale" content="en_GB">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:image" content="${esc(image)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${esc(shown.title + ' playing on the Hocus Pocket console')}">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${ld(Object.assign({ url, description }, data))}</script>
  <link rel="icon" href="/favicon.svg">
  <link rel="preload" href="/fonts/Commissioner-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
`;
}

function masthead(current) {
  const link = (href, text, key) => `<a href="${href}"${current === key ? ' aria-current="page"' : ''}>${text}</a>`;
  return `  <a class="skip" href="#main">Skip to the page</a>
  <header class="masthead">
    <a class="wordmark" href="/" aria-label="Hocus Pocket home"><span class="brand-symbol" aria-hidden="true"><i></i><i></i></span>Hocus Pocket</a>
    <nav aria-label="Main">${link('/games/', 'The games', 'games')}${link('/#make', 'Make one', 'make')}${link('/made-with-ai/', 'Made with AI', 'ai')}</nav>
  </header>
`;
}

// The data a page's player needs: where the frame lives, where the games are, and what each file must hash to.
function tail(site, ids) {
  const games = {};
  for (const id of ids) {
    const { cart, files } = site.pin.games[id];
    games[id] = { title: cart.title, files: { 'assets.js': files['assets.js'], 'game.js': files['game.js'], 'tape.json': files['tape.json'] } };
  }
  const data = { play: site.play, raw: 'https://raw.githubusercontent.com/' + site.pin.repository + '/' + site.pin.commit + '/', games };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `  <footer><a class="wordmark" href="/">Hocus Pocket</a><p>An open pocket console.</p><a href="${PORTAL}">This site's source (AGPL-3.0)</a><a href="${STARTER}">The starter on GitHub</a></footer>
  <noscript><p class="noscript">The games need JavaScript. You can still read the page and open the starter on GitHub.</p></noscript>
${ids.length ? `  <script type="application/json" id="hocus-data">${json}</script>\n  <script src="/host.js"></script>\n` : ''}</body>
</html>
`;
}

function credits(cart) {
  return `<dl class="credits"><div><dt>By</dt><dd>${list(cart.by)}</dd></div><div><dt>Made with</dt><dd>${list(cart.made_with)}</dd></div><div><dt>Licence</dt><dd>${list(cart.license)}</dd></div></dl>`;
}

// The console, drawn, with one game on its screen. `name` prefixes the ids the player script looks for.
function consoleObject(name, id) {
  return `<div class="console" id="console-object">
            <div class="case-top"><span>HOCUS POCKET</span><span class="case-model">ESP32-S3</span></div>
            <div class="bezel"><div class="screen" id="${name}" data-game="${esc(id)}" data-rate="1"></div></div>
            <div class="pad" id="${name}-pad" role="group" aria-label="Console controls">
              <div class="dpad">
                <button class="up" data-btn="up" aria-label="Up"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 4 13 11H3Z"/></svg></button>
                <button class="left" data-btn="left" aria-label="Left"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8 11 3V13Z"/></svg></button>
                <span class="dpad-centre" aria-hidden="true"></span>
                <button class="right" data-btn="right" aria-label="Right"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m12 8-7 5V3Z"/></svg></button>
                <button class="down" data-btn="down" aria-label="Down"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 12-5-7h10Z"/></svg></button>
              </div>
              <div class="face-buttons">
                <button class="up" data-btn="d" aria-label="D">D</button>
                <button class="left" data-btn="c" aria-label="C">C</button>
                <button class="right" data-btn="b" aria-label="B">B</button>
                <button class="down" data-btn="a" aria-label="A">A</button>
              </div>
              <div class="system-buttons"><button data-btn="select">Select</button><button data-btn="start">Start</button></div>
              <div class="speaker" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
            </div>
            <div class="case-bottom"><span>D-PAD</span><span>A · B · C · D</span></div>
          </div>`;
}

const KEYS_HELP = 'Arrow keys or WASD move. J or Z is A, K or X is B.<br>Press Escape to pause and leave the screen.';

function home(site) {
  const id = site.pin.featured, { cart } = site.pin.games[id];
  const rows = Object.values(site.pin.games).map(({ cart: c }) =>
    `<li><a href="/games/${esc(c.id)}/">${esc(c.title)}</a><p>${esc(c.tagline)}</p><p class="made">${list(c.made_with)}</p></li>`).join('\n        ');
  const count = Object.keys(site.pin.games).length;
  return head(site, 'Hocus Pocket | The console', 'Hocus Pocket is an open pocket console. Play the games, meet the hardware and make a game with an AI agent.',
    '/', { '@type': 'WebSite', name: 'Hocus Pocket', inLanguage: 'en-GB' }) +
    masthead('home') + `  <main id="main">
    <section class="hero" aria-labelledby="intro">
      <div class="intro"><h1 id="intro">An open<br>pocket console.</h1><p>ESP32-S3<br>Made with AI.</p></div>
      <div class="object-layout">
        <aside class="annotations" aria-label="About the hardware">
          <div class="annotation screen-note"><span class="eyebrow">The screen</span><strong>320 × 240</strong><p>256 colours from a palette.<br>The same game on the console.</p></div>
          <div class="annotation buttons-note"><span class="eyebrow">Under your thumbs</span><strong>Ten buttons</strong><p>A D-pad. A, B, C, D.<br>Start and Select.</p></div>
          <div class="annotation chip-note"><span class="eyebrow">Inside</span><strong>ESP32-S3</strong><p>16 MB flash. 8 MB PSRAM.</p></div>
        </aside>
        <div class="object-column">
          <p class="eyebrow status" id="featured-status" aria-live="polite">Fetching the game from GitHub</p>
          ${consoleObject('featured', id)}
          <div class="size-mark"><span class="size-line" aria-hidden="true"></span><p><strong>Actual size is not verified.</strong><br>Case dimensions are not recorded.<br>Screen shown at 1× pixels.</p></div>
        </div>
        <div class="featured-info game-info">
          <p class="eyebrow">On the screen</p>
          <h2>${esc(cart.title)}</h2><p class="tagline">${esc(cart.tagline)}</p>
          <div class="actions"><button class="play" id="featured-play" aria-label="Play ${esc(cart.title)}">Play</button><button class="pause" id="featured-pause">Pause</button></div>
          <p class="help" id="featured-help">Touch the screen or a button to take over.<br>${KEYS_HELP}</p>
          <a class="fork" href="/games/${esc(id)}/">About this game</a>
          <p class="unavailable">Install is not available yet.<br>No firmware release exists.</p>
          ${credits(cart)}
        </div>
      </div>
    </section>
    <section class="games-section" id="games" aria-labelledby="games-heading">
      <div class="section-intro"><h2 id="games-heading">The games</h2><p>${count === 2 ? 'Two games' : count + ' games'} in the starter.<br>The catalogue is not open yet.</p></div>
      <ul class="game-rows">
        ${rows}
      </ul>
      <a class="more" href="/games/">See them play</a>
    </section>
    <section class="make-section" id="make" aria-labelledby="make-heading">
      <div class="section-intro"><h2 id="make-heading">Make one</h2><p>One JavaScript file.<br>A browser game and a console game.</p></div>
      <ol class="steps">
        <li><span>01</span><a href="${STARTER}/fork">Fork the starter</a><p>Your own repository.<br>Your own game.</p></li>
        <li><span>02</span><a href="${STARTER}/blob/main/spellbook/SPELLBOOK.md">Open it in an AI agent</a><p>Use the Spellbook.<br>It describes the whole machine.</p></li>
        <li><span>03</span><a href="${STARTER}/blob/main/spellbook/SPELLBOOK.md#18-what-is-not-here-yet">Share the repository</a><p>Choose a licence first.<br>Portal listings are not open yet.</p></li>
      </ol>
    </section>
    <section class="made-section" aria-labelledby="made-heading"><h2 id="made-heading">How it is made</h2><div><p>AI models wrote much of the code, the documents and the games. People decide what gets made, test it and answer for it.</p><a href="/made-with-ai/">What each model made</a></div></section>
  </main>
` + tail(site, [id]);
}

function gallery(site) {
  const cards = Object.values(site.pin.games).map(({ cart }) => `<li class="card">
        <div class="card-screen"><div class="screen" id="g-${esc(cart.id)}" data-game="${esc(cart.id)}" data-rate="0.25" data-preview="true" data-lazy="true"></div><p class="eyebrow status" id="g-${esc(cart.id)}-status">Fetching the game from GitHub</p></div>
        <div class="card-info game-info">
          <h2><a href="/games/${esc(cart.id)}/">${esc(cart.title)}</a></h2><p class="tagline">${esc(cart.tagline)}</p>
          <a class="play-link" href="/games/${esc(cart.id)}/" aria-label="Play it on the console: ${esc(cart.title)}">Play it on the console</a>
          ${credits(cart)}
        </div>
      </li>`).join('\n      ');
  return head(site, 'The games | Hocus Pocket', 'Every game on Hocus Pocket, playing in your browser straight from its repository on GitHub.',
    '/games/', { '@type': 'CollectionPage', name: 'The games', mainEntity: { '@type': 'ItemList', itemListElement:
      Object.values(site.pin.games).map(({ cart }, i) => ({ '@type': 'ListItem', position: i + 1, name: cart.title, url: ORIGIN + '/games/' + cart.id + '/' })) } }) +
    masthead('games') + `  <main id="main">
    <section class="page-head"><h1>The games</h1><p>Each one plays here from its repository on GitHub.<br>The portal keeps no copy.</p></section>
    <ul class="cards">
      ${cards}
    </ul>
    <section class="note-section"><h2>Yours could be here</h2><div><p>Games are made on a fork of the starter. Listings from other people are not open yet. The rules for them are still being written.</p><a href="${STARTER}/fork">Fork the starter</a></div></section>
  </main>
` + tail(site, Object.keys(site.pin.games));
}

// What a search engine may say about a game: only what its cart.json says.
function videoGame(cart) {
  const data = { '@type': 'VideoGame', name: cart.title, description: cart.tagline, gamePlatform: ['Web browser', 'Hocus Pocket'],
    applicationCategory: 'GameApplication', isAccessibleForFree: true, author: [].concat(cart.by || []).map(name => ({ '@type': 'Person', name })) };
  if (/^[A-Za-z0-9.+-]+$/.test(cart.license || '')) data.license = 'https://spdx.org/licenses/' + cart.license + '.html';
  return data;
}

function game(site, id) {
  const { cart, help } = site.pin.games[id];
  const folder = STARTER + '/tree/' + site.pin.commit + '/games/' + id;
  const others = Object.values(site.pin.games).filter(g => g.cart.id !== id).map(g => `<a href="/games/${esc(g.cart.id)}/">${esc(g.cart.title)}</a>`).join(' ');
  return head(site, cart.title + ' | Hocus Pocket', cart.title + ': ' + cart.tagline + '. Play it in your browser on Hocus Pocket.',
    '/games/' + id + '/', Object.assign(videoGame(cart), { image: ORIGIN + '/cards/' + id + '.png' }), id) +
    masthead('games') + `  <main id="main">
    <section class="hero game-page" aria-labelledby="game-title">
      <p class="crumb"><a href="/games/">The games</a></p>
      <div class="object-layout two">
        <div class="object-column">
          <p class="eyebrow status" id="featured-status" aria-live="polite">Fetching the game from GitHub</p>
          ${consoleObject('featured', id)}
        </div>
        <div class="featured-info game-info">
          <h1 id="game-title">${esc(cart.title)}</h1><p class="tagline">${esc(cart.tagline)}</p>
          <div class="actions"><button class="play" id="featured-play" aria-label="Play ${esc(cart.title)}">Play</button><button class="pause" id="featured-pause">Pause</button></div>
          ${help ? `<p class="how">${esc(help)}</p>` : ''}
          <p class="help" id="featured-help">Touch the screen or a button to take over.<br>${KEYS_HELP}</p>
          ${credits(cart)}
        </div>
      </div>
    </section>
    <section class="note-section" aria-labelledby="from-heading"><h2 id="from-heading">Where it comes from</h2><div>
      <p>This page fetched the game from <a href="${folder}">its folder on GitHub</a>, at commit <code>${esc(site.pin.commit.slice(0, 12))}</code> of the starter. Your browser checked each file against the hash recorded when this page was built, then handed the game to a sealed player that has no network.</p>
      <p>The portal keeps no copy of the game.</p>
      <p class="unavailable">Install is not available yet. No firmware release exists.</p>
      <a href="${STARTER}/fork">Fork the starter and change it</a>
    </div></section>
    ${others ? `<section class="note-section" aria-labelledby="more-heading"><h2 id="more-heading">More games</h2><div class="more-games">${others}</div></section>` : ''}
  </main>
` + tail(site, [id]);
}

function madeWithAi(site) {
  const games = Object.values(site.pin.games).map(({ cart }) =>
    `<tr><th scope="row"><a href="/games/${esc(cart.id)}/">${esc(cart.title)}</a></th><td>${list(cart.made_with)}</td><td>${list(cart.by)}</td></tr>`).join('\n          ');
  return head(site, 'Made with AI | Hocus Pocket', 'Which AI model made which part of Hocus Pocket, and who answers for it.',
    '/made-with-ai/', { '@type': 'AboutPage', name: 'Made with AI' }) +
    masthead('ai') + `  <main id="main">
    <section class="page-head"><h1>Made with AI</h1><p>Models write much of this project.<br>We say which, and where.</p></section>
    <section class="note-section"><h2>The rule</h2><div><p>People decide what gets made, test it and answer for it. Models write a great deal of the code, the documents and the games. Every game says what made it, in the <code>made_with</code> line of its <code>cart.json</code>.</p></div></section>
    <section class="note-section"><h2>The games</h2><div>
      <table class="made-table">
        <thead><tr><th scope="col">Game</th><th scope="col">Made with</th><th scope="col">Directed by</th></tr></thead>
        <tbody>
          ${games}
        </tbody>
      </table>
      <p>Curtain Call was written in one pass by a model that was given the starter and one paragraph, and nothing else. It was the first test of the Spellbook, the document that describes the whole machine to an agent.</p>
    </div></section>
    <section class="note-section"><h2>The starter</h2><div>
      <p>The console's engine was written by three people before the repository began: its runtime, drivers and browser shim by komsky, the JavaScript to C compiler and web shell by socreative, and the battery, power and button drivers by graemejob.</p>
      <p>The replay, tape and picture tools, the starter standard, <code>AGENTS.md</code> and the Spellbook were written by Claude (Anthropic) in Claude Code. The security policy, issue forms and maintainers file were written by GPT-6 Astra (OpenAI) in Codex, briefed and checked by Claude.</p>
      <a href="${STARTER}/blob/main/CREDITS.md">The starter's credits</a>
    </div></section>
    <section class="note-section"><h2>This site</h2><div>
      <p>The Console look was made with GPT-6 (OpenAI) in Codex. The sealed player, these pages and the script that builds them were written by Claude (Anthropic) in Claude Code. The release tools and the workflow that signs each release were written by GPT-6 Astra (OpenAI) in Codex, briefed and checked by Claude.</p>
      <p>komsky directs the work and chooses.</p>
      <a href="${PORTAL}">This site's source</a>
    </div></section>
    <section class="note-section"><h2>Your game</h2><div><p>Say what made yours. The starter's <code>AGENTS.md</code> tells an agent to fill in <code>made_with</code>, and to ask you before it names a licence.</p><a href="${STARTER}/blob/main/AGENTS.md">Read AGENTS.md</a></div></section>
  </main>
` + tail(site, []);
}

// Every page, by path. The sitemap lists these and the browser checks visit them.
const paths = pin => ['/', '/games/', ...Object.keys(pin.games).map(id => '/games/' + id + '/'), '/made-with-ai/'];

// The files for crawlers and agents. Plain ASCII: the web server names no character set for them.
function robots() {
  return 'User-agent: *\nDisallow:\n\nSitemap: ' + ORIGIN + '/sitemap.xml\n';
}

function sitemap(site) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    paths(site.pin).map(at => '  <url><loc>' + esc(ORIGIN + at) + '</loc></url>\n').join('') + '</urlset>\n';
}

// The llms.txt format (https://llmstxt.org): a title, a one-paragraph summary, then lists of links.
function llms(site) {
  const plain = value => Array.isArray(value) ? value.join('; ') : (value || 'not recorded');
  const games = Object.values(site.pin.games).map(({ cart }) =>
    `- [${cart.title}](${ORIGIN}/games/${cart.id}/): ${cart.tagline}. Made with ${plain(cart.made_with)}. Licence ${plain(cart.license)}.`).join('\n');
  return `# Hocus Pocket

> An open pocket console built on the ESP32-S3. A game is one JavaScript file that runs in a browser and on the console. AI models write much of the code, the documents and the games; people decide what gets made, test it and answer for it.

This site plays each game straight from the starter repository on GitHub, at commit ${site.pin.commit.slice(0, 12)}. The visitor's browser checks every file against its SHA-256 before a sealed player with no network runs it. The site keeps no copy of any game. Firmware installs and listings from other people are not open yet.

## The games

${games}

## Make a game

- [The starter](${STARTER}): fork it to make your own game
- [The Spellbook](${STARTER}/blob/main/spellbook/SPELLBOOK.md): the whole machine, described for an AI agent
- [AGENTS.md](${STARTER}/blob/main/AGENTS.md): what an agent working in the starter must do

## About this site

- [Made with AI](${ORIGIN}/made-with-ai/): which model made which part, and who directed it
- [The pin](${ORIGIN}/games.json): the starter commit and the file hashes this site was built from
- [This site's source](${PORTAL}): AGPL-3.0
`;
}

module.exports = { home, gallery, game, madeWithAi, policy, paths, robots, sitemap, llms };
