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

// `connect` replaces where a page may fetch from: the install page reads the firmware from this site.
// `styles` are hashes of style attributes a page may apply: the installer's dialogs set two.
function policy(site, connect, styles) {
  const style = styles && styles.length ? "'self' 'unsafe-hashes' " + styles.map(h => "'sha256-" + h + "'").join(' ') : "'self'";
  return "default-src 'none'; script-src 'self'; style-src " + style + "; img-src 'self'; font-src 'self'; " +
    'connect-src ' + (connect || 'https://raw.githubusercontent.com') + '; frame-src ' + site.play + "; base-uri 'none'; form-action 'none'";
}

// Structured data for search engines, as a data block: the page policy does not run it.
const ld = data => JSON.stringify(Object.assign({ '@context': 'https://schema.org' }, data)).replace(/</g, '\\u003c');

// `at` is the page's path; links to the page elsewhere name the production address, whatever the build.
// `card` is the game whose share picture link previews show; the featured game's unless a page names its own.
function head(site, title, description, at, data, card, connect, styles) {
  const url = ORIGIN + at, shown = site.pin.games[card || site.pin.featured].cart;
  const image = ORIGIN + '/cards/' + shown.id + '.png';
  return `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${esc(policy(site, connect, styles))}">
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
  <link rel="alternate" type="application/atom+xml" title="Hocus Pocket news" href="/news/feed.xml">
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
    <nav aria-label="Main">${link('/games/', 'The games', 'games')}${link('/install/', 'Install', 'install')}${link('/#make', 'Make one', 'make')}${link('/made-with-ai/', 'Made with AI', 'ai')}</nav>
  </header>
`;
}

// Where a game comes from: its own repository and commit when the pin names them, else the pin's.
function source(site, id) {
  const g = site.pin.games[id];
  return { repository: g.repository || site.pin.repository, commit: g.commit || site.pin.commit };
}
const rawOf = from => 'https://raw.githubusercontent.com/' + from.repository + '/' + from.commit + '/';

// The repositories the games come from, in the pin's order, each with its commit and its games.
// The pin's own repository is "the starter"; another is called by its name, "the arcade".
function sources(site) {
  const out = [];
  for (const id of Object.keys(site.pin.games)) {
    const from = source(site, id);
    let group = out.find(g => g.repository === from.repository);
    if (!group) {
      group = { ...from, ids: [], name: from.repository === site.pin.repository ? 'the starter' : 'the ' + from.repository.split('/')[1] };
      out.push(group);
    }
    group.ids.push(id);
  }
  return out;
}
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const howMany = n => WORDS[n] || String(n);
const gamesFrom = site => sources(site).map(g => howMany(g.ids.length) + ' from ' + g.name).join(' and ');

// The data a page's player needs: where the frame lives, where the games are, and what each file must hash to.
function tail(site, ids) {
  const games = {};
  for (const id of ids) {
    const { cart, files } = site.pin.games[id], from = source(site, id);
    const x = cart.files || {}, names = ['assets.js', 'game.js', 'tape.json'].filter(n => files[n]).concat(x.scripts || [], x.load || [], x.media || []);
    games[id] = { title: cart.title, files: Object.fromEntries(names.map(n => [n, files[n]])) };
    if (from.repository !== site.pin.repository || from.commit !== site.pin.commit) games[id].raw = rawOf(from);
    if (x.scripts || x.load || x.media) games[id].extras = { scripts: x.scripts || [], load: x.load || [], media: x.media || [] };
  }
  const data = { play: site.play, raw: rawOf(site.pin), games };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `  <footer><a class="wordmark" href="/">Hocus Pocket</a><p>An open pocket console.</p><a href="/news/">News</a><a href="/press/">Press</a><a href="${PORTAL}">This site's source (AGPL-3.0)</a><a href="${STARTER}">The starter on GitHub</a></footer>
  <noscript><p class="noscript">The games need JavaScript. You can still read the page and open the starter on GitHub.</p></noscript>
${ids.length ? `  <script type="application/json" id="hocus-data">${json}</script>\n  <script src="/host.js"></script>\n` : ''}</body>
</html>
`;
}

function credits(cart) {
  return `<dl class="credits"><div><dt>By</dt><dd>${list(cart.by)}</dd></div><div><dt>Made with</dt><dd>${list(cart.made_with)}</dd></div><div><dt>Licence</dt><dd>${list(cart.license)}</dd></div>${cart.music ? `<div><dt>Music</dt><dd>${esc(cart.music)}</dd></div>` : ''}</dl>`;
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
          <a class="fork" href="/install/">Put it on a console</a>
          ${credits(cart)}
        </div>
      </div>
    </section>
    <section class="games-section" id="games" aria-labelledby="games-heading">
      <div class="section-intro"><h2 id="games-heading">The games</h2><p>${esc(howMany(count).replace(/^./, c => c.toUpperCase()))} games: ${esc(gamesFrom(site))}.<br>The catalogue is not open yet.</p></div>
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
  const from = source(site, id), repo = 'https://github.com/' + from.repository;
  const folder = repo + '/tree/' + from.commit + '/games/' + id;
  const inStarter = from.repository === site.pin.repository;
  // The other games, each as its share picture over its name. The name is the link's text, so the picture says nothing.
  const others = Object.values(site.pin.games).filter(g => g.cart.id !== id).map(g =>
    `<a class="more-card" href="/games/${esc(g.cart.id)}/"><img src="/cards/${esc(g.cart.id)}.png" width="1200" height="630" loading="lazy" alt=""><span>${esc(g.cart.title)}</span></a>`).join('');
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
      <p>This page fetched the game from <a href="${folder}">its folder on GitHub</a>, at commit <code>${esc(from.commit.slice(0, 12))}</code> of ${inStarter ? 'the starter' : `<a href="${repo}">${esc(from.repository)}</a>`}. Your browser checked each file against the hash recorded when this page was built, then handed the game to a sealed player that has no network.</p>
      <p>The portal keeps no copy of the game.</p>
      ${inStarter ? `<p>The console's firmware carries every game in the starter, this one included. <a href="/install/">Install it from this site</a>.</p>
      <a href="${STARTER}/fork">Fork the starter and change it</a>` : `<p>The game's own repository builds it into a console firmware of its own, with the rest of its collection.</p>
      <a href="${repo}">Open the repository</a>`}
    </div></section>
    ${others ? `<section class="note-section" aria-labelledby="more-heading"><h2 id="more-heading">More games</h2><div class="more-cards">${others}</div></section>` : ''}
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

// The page the web server answers a missing address with (error_page in the server's nginx.conf).
// Not in the sitemap, and search engines are asked to leave it out.
function notFound(site) {
  const games = Object.values(site.pin.games).map(({ cart }) => `<a href="/games/${esc(cart.id)}/">${esc(cart.title)}</a>`).join(' ');
  return head(site, 'Not found | Hocus Pocket', 'There is no page at this address on Hocus Pocket.', '/404.html', { '@type': 'WebPage', name: 'Not found' })
    .replace('<meta name="viewport"', '<meta name="robots" content="noindex">\n  <meta name="viewport"') +
    masthead('') + `  <main id="main">
    <section class="page-head"><h1>Not found</h1><p>There is no page at this address.<br>The games are all still here.</p></section>
    <section class="note-section" aria-labelledby="lost-games"><h2 id="lost-games">The games</h2><div class="more-games">${games}</div></section>
    <section class="note-section"><h2>Elsewhere</h2><div><p>Every game, playing, is on <a href="/games/">the games page</a>. What changed lately is in <a href="/news/">the news</a>.</p><a href="/">The front page</a></div></section>
  </main>
` + tail(site, []);
}

// The press page: what someone writing about the games needs, from the pinned carts and nothing else.
const LICENCES = {
  'MIT-0': { name: 'MIT-0', text: 'MIT No Attribution: use it for anything, with or without credit.' },
  'CC-BY-NC-4.0': { name: 'CC BY-NC 4.0', text: 'Creative Commons Attribution-NonCommercial 4.0: share and adapt it for non-commercial purposes, with credit and a link to the licence.' },
};
function creditLine(cart) {
  const licence = LICENCES[cart.license];
  return cart.title + ' by ' + [].concat(cart.by || []).join(' and ') + ', ' + (licence ? licence.name : cart.license) + '. ' + ORIGIN + '/games/' + cart.id + '/';
}
function press(site) {
  const games = Object.values(site.pin.games).map(({ cart }) => {
    const licence = LICENCES[cart.license];
    return `<section class="note-section press-game" aria-labelledby="press-${esc(cart.id)}"><div>
      <h2 id="press-${esc(cart.id)}">${esc(cart.title)}</h2>
      <p class="tagline">${esc(cart.tagline)}</p>
      ${credits(cart)}
      <p>Credit line: <code class="credit-line">${esc(creditLine(cart))}</code></p>
      ${licence ? `<p>${esc(licence.text)}</p>` : ''}
    </div><div>
      <a href="/cards/${esc(cart.id)}.png"><img class="press-shot" src="/cards/${esc(cart.id)}.png" width="1200" height="630" loading="lazy" alt="${esc(cart.title)} playing, with its name and what made it"></a>
      <a href="/games/${esc(cart.id)}/">Play ${esc(cart.title)}</a>
    </div></section>`;
  }).join('\n    ');
  return head(site, 'Press | Hocus Pocket', 'Pictures, credits and licences for writing about the Hocus Pocket games.',
    '/press/', { '@type': 'WebPage', name: 'Press' }) +
    masthead('press') + `  <main id="main">
    <section class="page-head"><h1>Press</h1><p>Pictures, credits and licences<br>for each game on this site.</p></section>
    <section class="note-section"><h2>Using these</h2><div>
      <p>Each picture is 1200 by 630 pixels and shows the game in the middle of its tape. Open one to get the full size. A picture shows a game, so use it under that game's licence, below.</p>
      <p>Every game plays in the browser at the address in its credit line, with nothing to install. The site has ${esc(howMany(Object.keys(site.pin.games).length))} games: ${esc(gamesFrom(site))}.</p>
      <a href="/made-with-ai/">Which AI models made what</a>
    </div></section>
    ${games}
  </main>
` + tail(site, []);
}

// The boards the starter builds for, as a visitor would recognise them.
const BOARDS = {
  es3n28p: { title: 'LCDWIKI ES3N28P', about: 'A 2.8 inch screen, a speaker and a microSD slot on one ESP32-S3 board. Play with a Bluetooth keyboard, or wire a button pad to its I2C port.' },
  devkitc: { title: 'ESP32-S3 DevKitC', about: 'Espressif\'s development board with a GMT020-02 panel and nine buttons, wired as the starter\'s firmware/README.md shows.' },
};

// The install page. The firmware is the starter's release, copied into vendor/firmware/ by
// tools/sync-firmware.sh; site/install.js checks every file against these hashes before
// ESP Web Tools may write it to a board.
function install(site) {
  const fw = site.firmware, release = STARTER + '/releases/tag/' + fw.release;
  const size = bytes => (bytes / 1024 / 1024 >= 0.1 ? (bytes / 1024 / 1024).toFixed(2) + ' MB' : Math.ceil(bytes / 1024) + ' KB');
  const boards = Object.entries(fw.boards).map(([id, board]) => `<section class="note-section board" aria-labelledby="board-${esc(id)}"><h2 id="board-${esc(id)}">${esc(BOARDS[id].title)}</h2><div>
      <p>${esc(BOARDS[id].about)}</p>
      <ul class="files">
        ${board.parts.map(part => `<li><code>${esc(part.file)}</code> at <code>0x${part.offset.toString(16)}</code>, ${size(part.bytes)}, SHA-256 <code title="${esc(part.sha256)}">${esc(part.sha256.slice(0, 16))}</code></li>`).join('\n        ')}
      </ul>
      <p class="install-status" id="status-${esc(id)}" aria-live="polite">Not checked yet.</p>
      <div class="actions"><button class="play check" data-board="${esc(id)}">Check the files</button>
      <esp-web-install-button id="install-${esc(id)}" hidden><button slot="activate" class="play">Install on the ${esc(BOARDS[id].title)}</button><span slot="unsupported">This browser cannot reach a USB port. Use Chrome or Edge on a computer.</span><span slot="not-allowed">Installing needs this page over https.</span></esp-web-install-button></div>
    </div></section>`).join('\n    ');
  const data = JSON.stringify({ version: fw.release.replace(/^v/, ''), boards: Object.fromEntries(Object.entries(fw.boards).map(([id, b]) => [id, { name: b.name, parts: b.parts.map(({ file, offset, sha256 }) => ({ file, offset, sha256 })) }])) }).replace(/</g, '\\u003c');
  return head(site, 'Install | Hocus Pocket', 'Put the Hocus Pocket console on an ESP32-S3 board from your browser. The page checks every file before it writes anything.',
    '/install/', { '@type': 'WebPage', name: 'Install the console' }, null, "'self' blob:", site.ewtStyles) +
    masthead('install') + `  <main id="main">
    <section class="page-head"><h1>Install the console</h1><p>Put Hocus Pocket ${esc(fw.release)} on your board from this page.<br>It needs Chrome or Edge on a computer, and a USB cable.</p></section>
    <section class="note-section"><h2>Before you start</h2><div>
      <p>Installing replaces whatever the board runs now. A board that already runs Hocus Pocket keeps its saved scores, unless you choose to erase it when the installer asks.</p>
      <p>This release carries the starter's games: ${Object.values(site.pin.games).filter(g => !g.repository).map(({ cart }) => esc(cart.title)).join(' and ')}. The other games on this site play in the browser; their firmware is not offered here yet.</p>
      <p class="unavailable">Nobody has installed this release from this page on a real board yet. If it fails, <a href="${STARTER}/blob/main/docs/BUILDING-FIRMWARE.md">the starter's firmware guide</a> shows how to flash from a terminal, and <a href="${STARTER}/issues">an issue</a> tells us.</p>
    </div></section>
    ${boards}
    <section class="note-section"><h2>Where it comes from</h2><div>
      <p>The files are the starter's <a href="${release}">release ${esc(fw.release)}</a>, built from commit <code>${esc(fw.commit.slice(0, 12))}</code> on GitHub's own machines and signed there. This site copied them after checking that signature. Before anything reaches your board, your browser fetches each file again and checks its SHA-256 against the list above.</p>
      <p>The installer is <a href="https://github.com/esphome/esp-web-tools">ESP Web Tools</a> ${esc(site.ewt)}, served from this site with <a href="/install/esp-web-tools/LICENSE.txt">its licence</a> and <a href="/install/esp-web-tools/licences/PACKAGES.txt">the licences of the code it bundles</a>. It talks to the board over Web Serial. The firmware's own licence is <a href="/install/LICENSE.txt">the starter's</a>.</p>
    </div></section>
  </main>
  <script type="application/json" id="hocus-firmware">${data}</script>
  <script type="module" src="/install/install.js"></script>
` + tail(site, []);
}

// News: dated entries from site/news.json, newest first, as a page and as an Atom feed.
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
function newsEntries(site) {
  const entries = site.news.slice().sort((a, b) => b.date.localeCompare(a.date));
  for (const e of entries) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(e.id) || !DAY.test(e.date) || !e.title || !e.text.length) throw new Error('news.json: bad entry ' + e.id);
    for (const l of e.links) if (!/^(\/|https:\/\/)/.test(l.href)) throw new Error('news.json: ' + e.id + ' links to ' + l.href);
  }
  return entries;
}
const longDate = day => new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function news(site) {
  const entries = newsEntries(site);
  const body = entries.map(e => `<article class="note-section news-entry" id="${esc(e.id)}" aria-labelledby="${esc(e.id)}-title"><h2 id="${esc(e.id)}-title"><time datetime="${esc(e.date)}">${esc(longDate(e.date))}</time>${esc(e.title)}</h2><div>
      ${e.text.map(t => `<p>${esc(t)}</p>`).join('\n      ')}
      ${e.links.map(l => `<a href="${esc(l.href)}">${esc(l.text)}</a>`).join(' ')}
    </div></article>`).join('\n    ');
  return head(site, 'News | Hocus Pocket', 'What changed on Hocus Pocket, newest first.', '/news/',
    { '@type': 'Blog', name: 'Hocus Pocket news', blogPost: entries.map(e => ({ '@type': 'BlogPosting', headline: e.title, datePublished: e.date, url: ORIGIN + '/news/#' + e.id })) }) +
    masthead('news') + `  <main id="main">
    <section class="page-head"><h1>News</h1><p>What changed, newest first.<br>Also as <a href="/news/feed.xml">an Atom feed</a>.</p></section>
    ${body}
  </main>
` + tail(site, []);
}

// Atom (RFC 4287). Entry ids are tag: URIs, so they stay the same if the page moves.
function feed(site) {
  const entries = newsEntries(site), x = s => esc(s);
  const abs = href => href.startsWith('/') ? ORIGIN + href : href;
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Hocus Pocket news</title>
  <id>${ORIGIN}/news/</id>
  <link rel="self" href="${ORIGIN}/news/feed.xml"/>
  <link rel="alternate" type="text/html" href="${ORIGIN}/news/"/>
  <updated>${entries[0].date}T00:00:00Z</updated>
  <author><name>Hocus Pocket</name></author>
${entries.map(e => `  <entry>
    <title>${x(e.title)}</title>
    <id>tag:hocuspocket.com,${e.date}:${e.id}</id>
    <link rel="alternate" type="text/html" href="${ORIGIN}/news/#${e.id}"/>
    <updated>${e.date}T00:00:00Z</updated>
    <content type="html">${x(e.text.map(t => '<p>' + esc(t) + '</p>').join('') + '<p>' + e.links.map(l => '<a href="' + esc(abs(l.href)) + '">' + esc(l.text) + '</a>').join(' ') + '</p>')}</content>
  </entry>
`).join('')}</feed>
`;
}

// Every page, by path. The sitemap lists these and the browser checks visit them.
const paths = pin => ['/', '/games/', ...Object.keys(pin.games).map(id => '/games/' + id + '/'), '/install/', '/news/', '/made-with-ai/', '/press/'];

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

This site plays each game straight from its repository on GitHub, at a pinned commit: ${sources(site).map(g => howMany(g.ids.length) + ' from ' + g.name + ' (' + g.repository + ') at ' + g.commit.slice(0, 12)).join(', and ')}. The visitor's browser checks every file against its SHA-256 before a sealed player with no network runs it. The site keeps no copy of any game. The console's firmware can be installed from the browser at /install/; listings from other people are not open yet.

## The games

${games}

## Make a game

- [The starter](${STARTER}): fork it to make your own game
- [The Spellbook](${STARTER}/blob/main/spellbook/SPELLBOOK.md): the whole machine, described for an AI agent
- [AGENTS.md](${STARTER}/blob/main/AGENTS.md): what an agent working in the starter must do

## About this site

- [Install the console](${ORIGIN}/install/): the starter's firmware release, written to an ESP32-S3 board over Web Serial after a SHA-256 check in the browser
- [News](${ORIGIN}/news/): what changed, newest first; also [as Atom](${ORIGIN}/news/feed.xml)
- [Made with AI](${ORIGIN}/made-with-ai/): which model made which part, and who directed it
- [Press](${ORIGIN}/press/): a picture, the credits, a credit line and the licence for each game
- [The pin](${ORIGIN}/games.json): the commits and the file hashes this site was built from
- [This site's source](${PORTAL}): AGPL-3.0
`;
}

module.exports = { home, gallery, game, install, BOARDS, news, feed, madeWithAi, notFound, press, policy, paths, robots, sitemap, llms };
