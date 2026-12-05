/* The portal's side of the player.
 *
 * The portal keeps no game. For each screen on the page this script fetches the
 * game's files from GitHub at the commit the page names, checks every file
 * against the SHA-256 recorded when the page was built, and hands the source to
 * a sealed frame on the player domain. The frame has no network and an origin
 * of its own, so the game can reach neither this page nor anything else.
 * Built with Claude (Anthropic) in Claude Code. */
'use strict';
(function () {
  const data = JSON.parse(document.getElementById('hocus-data').textContent);
  const narrow = window.matchMedia('(max-width: 740px)');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const games = [];
  // The checks set this before the page loads, to run a tape fast and ask the frame for its sums.
  const check = window.__HOCUS_CHECK || {};
  // assets.js is left out by a game that keeps its tables in game.js.
  const FILES = ['assets.js', 'game.js', 'tape.json'];
  const SAY = {
    fetch: 'GitHub did not send the game. Try again in a minute.',
    hash: 'The game on GitHub is not the one that was reviewed. It was not played.',
    frame: 'The player did not start.',
    stuck: 'The game stopped answering and was shut.',
    game: 'The game stopped with an error.'
  };

  async function sha256(bytes) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  }

  // One file of a game, from its repository at the pinned commit, as reviewed, or an error.
  async function fetchChecked(id, name) {
    const spec = data.games[id];
    let bytes;
    try {
      const response = await fetch((spec.raw || data.raw) + 'games/' + id + '/' + name, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error(String(response.status));
      bytes = await response.arrayBuffer();
    } catch (error) { throw Object.assign(new Error(name + ': ' + error.message), { kind: 'fetch' }); }
    if (!spec.files[name] || await sha256(bytes) !== spec.files[name]) throw Object.assign(new Error(name), { kind: 'hash' });
    return bytes;
  }
  const extras = id => data.games[id].extras || {};
  const isSound = name => !/\.png$/.test(name);

  // Every script and picture, whole and as reviewed, or nothing. Music waits for the first press.
  async function fetchGame(id) {
    const x = extras(id), out = { media: {} };
    const text = FILES.filter(name => name !== 'assets.js' || data.games[id].files[name]).concat(x.scripts || [], x.load || []);
    await Promise.all(text.map(async name => { out[name] = new TextDecoder('utf-8', { fatal: true }).decode(await fetchChecked(id, name)); })
      .concat((x.media || []).filter(name => !isSound(name)).map(async name => { out.media[name] = await fetchChecked(id, name); })));
    return out;
  }
  function fetchSounds(game) {
    const names = (extras(game.id).media || []).filter(isSound);
    if (game.sounds || !names.length) return;
    game.sounds = true;
    // A file at a time, so the first piece of music plays while the rest come in.
    (async () => {
      for (const name of names) {
        let bytes;
        try { bytes = await fetchChecked(game.id, name); } catch (error) { if (error.kind === 'hash') { fail(game, 'hash'); return; } continue; }
        if (game.failed) return;
        if (game.frame && game.frame.contentWindow) game.frame.contentWindow.postMessage({ t: 'media', media: { [name]: bytes } }, '*', [bytes]);
      }
    })();
  }

  function showStatus(game) {
    let text;
    if (game.failed) text = SAY[game.failed];
    else if (!game.loaded) text = 'Fetching the game from GitHub';
    else if (game.paused) text = game.live ? 'Your game is paused' : 'Still preview. Press Play.';
    else text = game.live ? 'You are playing' : 'Tape playing. Touch to play.';
    if (game.status.textContent !== text) game.status.textContent = text;
    game.slot.dataset.state = game.failed ? 'failed' : (game.loaded ? 'ready' : 'loading');
    if (game.pause) { game.pause.textContent = !game.paused ? 'Pause' : game.live ? 'Resume' : 'Watch'; game.pause.disabled = !game.loaded || !!game.failed; }
    if (game.play) { game.play.textContent = game.live ? 'Continue playing' : 'Play'; game.play.disabled = !game.loaded || !!game.failed; }
  }

  function tell(game, message) { if (game.frame && game.frame.contentWindow) game.frame.contentWindow.postMessage(message, '*'); }

  function fail(game, kind) {
    if (game.failed) return;
    game.failed = kind;
    clearTimeout(game.timer);
    if (game.frame) { game.frame.remove(); game.frame = null; }
    showStatus(game);
  }

  function pauseGame(game) {
    if (!game.loaded || game.failed) return;
    tell(game, { t: 'pause' });
    game.paused = true;
    showStatus(game);
  }

  function activate(game) {
    for (const other of games) if (other !== game && !other.paused) pauseGame(other);
    tell(game, { t: 'resume' });
    game.paused = false;
    showStatus(game);
  }

  function mount(slot) {
    const id = slot.dataset.game, name = slot.id;
    const preview = slot.dataset.preview === 'true';
    const game = {
      id, slot, live: false, loaded: false, failed: null, beat: 0, source: null, ready: false,
      paused: reduced.matches || (preview && narrow.matches),
      status: document.getElementById(name + '-status'),
      play: document.getElementById(name + '-play'),
      pause: document.getElementById(name + '-pause'),
      pad: document.getElementById(name + '-pad')
    };
    games.push(game);
    const frame = document.createElement('iframe');
    frame.title = 'Play ' + data.games[id].title;
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('allow', 'autoplay');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('scrolling', 'no');
    if (game.status) frame.setAttribute('aria-describedby', name + '-help');
    frame.src = data.play + '/frame.html';
    game.frame = frame;
    slot.append(frame);
    game.timer = setTimeout(() => fail(game, 'frame'), 20000);
    fetchGame(id).then(source => { game.source = source; hand(game); }, error => fail(game, error.kind || 'fetch'));

    if (game.play) game.play.addEventListener('click', () => {
      tell(game, { t: 'takeover' });
      game.live = true;
      fetchSounds(game);
      if (game.pad) game.pad.hidden = false;
      activate(game);
      tell(game, { t: 'focus' });
      frame.focus({ preventScroll: true });
      slot.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    });
    if (game.pause) game.pause.addEventListener('click', () => {
      if (game.paused) {
        activate(game);
        if (game.live) { tell(game, { t: 'focus' }); frame.focus({ preventScroll: true }); }
      } else pauseGame(game);
    });
    if (game.pad) for (const button of game.pad.querySelectorAll('button[data-btn]')) {
      const btn = button.dataset.btn;
      const press = source => {
        if (!game.loaded || game.failed) return;
        if (!game.live) { game.live = true; game.pad.hidden = false; fetchSounds(game); }
        if (game.paused || games.some(other => other !== game && !other.paused)) activate(game);
        tell(game, { t: 'press', btn, source });
      };
      button.addEventListener('pointerdown', event => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        button.classList.add('held');
        press('pointer:' + event.pointerId);
      });
      for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(end, event => {
        button.classList.remove('held');
        tell(game, { t: 'release', source: 'pointer:' + event.pointerId });
      });
      // A button pressed from the keyboard is one press, then let go.
      button.addEventListener('click', event => {
        if (event.detail !== 0) return;
        press('click:' + btn);
        tell(game, { t: 'release', source: 'click:' + btn });
      });
    }
    showStatus(game);
    return game;
  }

  function hand(game) {
    if (!game.ready || !game.source || game.handed || game.loaded || game.failed || !game.frame) return;
    game.handed = true;
    let tape;
    try { tape = JSON.parse(game.source['tape.json']); } catch (error) { fail(game, 'hash'); return; }
    const x = extras(game.id), src = game.source;
    const pictures = Object.values(src.media).filter(bytes => bytes instanceof ArrayBuffer);
    game.frame.contentWindow.postMessage({ t: 'load', id: game.id, assets: src['assets.js'] || '', game: src['game.js'],
      scripts: (x.scripts || []).map(name => src[name]), load: (x.load || []).map(name => src[name]), expect: x.media || [], media: src.media,
      query: typeof tape.query === 'string' ? tape.query : '', tape: { ticks: tape.ticks, tape: tape.tape, sample: tape.sample },
      rate: Number(check.rate || game.slot.dataset.rate || 1), paused: game.paused, proof: check.proof === true }, '*', pictures);
    src.media = {};
  }

  window.addEventListener('message', event => {
    const game = games.find(g => g.frame && g.frame.contentWindow === event.source);
    const m = event.data;
    // A sealed frame's origin is the string "null". Anything else is not our player.
    if (!game || event.origin !== 'null' || !m || typeof m !== 'object') return;
    game.beat = Date.now();
    if (m.t === 'ready') { game.ready = true; hand(game); }
    else if (m.t === 'loaded') {
      clearTimeout(game.timer);
      game.loaded = true; game.paused = m.paused === true;
      showStatus(game);
      window.dispatchEvent(new CustomEvent('hocus:loaded', { detail: { id: game.id, slot: game.slot.id } }));
    }
    else if (m.t === 'error') { game.error = String(m.message || '').slice(0, 200); fail(game, game.loaded ? 'game' : 'frame'); }
    // A take-over or an Escape only counts while the visitor is in that screen, so a game
    // cannot pause the other screens or pull the keyboard's focus around the page by itself.
    else if ((m.t === 'takeover' || m.t === 'escape') && document.activeElement !== game.frame) return;
    else if (m.t === 'takeover' || m.t === 'resumed') {
      game.live = true;
      fetchSounds(game);
      if (game.pad) game.pad.hidden = false;
      game.paused = false;
      for (const other of games) if (other !== game && !other.paused) pauseGame(other);
      showStatus(game);
    }
    else if (m.t === 'paused') { game.paused = true; showStatus(game); }
    else if (m.t === 'escape') {
      game.paused = true; showStatus(game);
      if (game.pause) game.pause.focus({ preventScroll: true });
    }
    else if (m.t === 'beat' && game.loaded && typeof m.paused === 'boolean' && m.paused !== game.paused) { game.paused = m.paused; showStatus(game); }
    else if (m.t === 'inspect' || m.t === 'proof') window.dispatchEvent(new CustomEvent('hocus:' + m.t, { detail: Object.assign({}, m, { slot: game.slot.id }) }));
  });

  // A game that loops for ever stops the frame's beat. Shut the frame; the page carries on.
  setInterval(() => {
    if (document.hidden) { for (const game of games) game.beat = Date.now(); return; }
    for (const game of games) if (game.loaded && !game.failed && Date.now() - game.beat > 4000) fail(game, 'stuck');
  }, 1000);
  document.addEventListener('visibilitychange', () => { for (const game of games) game.beat = Date.now(); });
  narrow.addEventListener('change', event => { if (event.matches) for (const game of games) if (game.slot.dataset.preview === 'true' && !game.live) pauseGame(game); });
  reduced.addEventListener('change', event => { if (event.matches) games.forEach(pauseGame); });

  // A screen further down the page waits until it is near the window.
  const slots = Array.from(document.querySelectorAll('.screen[data-game]'));
  const near = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { near.unobserve(entry.target); mount(entry.target); }
  }, { rootMargin: '300px' });
  for (const slot of slots) { if (slot.dataset.lazy === 'true') near.observe(slot); else mount(slot); }

  // For the checks: ask a frame for its read-only state.
  window.HocusHost = {
    inspect(slotId) {
      const game = games.find(g => g.slot.id === slotId);
      return new Promise((resolve, reject) => {
        if (!game || !game.loaded || game.failed) { reject(new Error('No running game in ' + slotId)); return; }
        const n = Math.random();
        const done = event => { if (event.detail.slot === slotId && event.detail.n === n) { window.removeEventListener('hocus:inspect', done); resolve(event.detail); } };
        window.addEventListener('hocus:inspect', done);
        tell(game, { t: 'inspect', n });
      });
    },
    state(slotId) { const g = games.find(x => x.slot.id === slotId); return g ? { loaded: g.loaded, failed: g.failed, live: g.live, paused: g.paused, error: g.error || null, beatAge: Date.now() - g.beat } : null; }
  };
})();
