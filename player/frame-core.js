/* The sealed player. It runs inside a frame on the player domain and nowhere
 * else. tools/build-site.js puts the starter's console shim (as SHIM) and its
 * font table (as GLYPHS) in front of this file to make player/frame.js.
 *
 * The page that embeds the frame fetches a game from GitHub, checks it and
 * hands the source over in one message. Nothing here asks the network for
 * anything, and the frame's policy would refuse it.
 * Built with Claude (Anthropic) in Claude Code, from the tape player GPT-6 wrote. */
const BUTTONS = ['up', 'down', 'left', 'right', 'a', 'b', 'c', 'start', 'select', 'd'];
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right', j: 'a', z: 'a', k: 'b', x: 'b', l: 'c', c: 'c',
  ';': 'd', v: 'd', Enter: 'start', ' ': 'start', Backspace: 'select', Tab: 'select' };
const MAX_SOURCE = 8 << 20, MAX_SCRIPTS = 64, MAX_TOTAL = 48 << 20, MAX_TICKS = 1 << 18;
// Music and pictures a game names by path, relative to its folder. Each arrives as checked bytes
// and becomes a blob: address made here; the frame's policy loads media from nowhere else.
const MAX_MEDIA = 128, MAX_MEDIA_BYTES = 96 << 20;
const MEDIA_PATH = /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9._-]*)*\.(mp3|ogg|wav|png)$/;
const MEDIA_TYPE = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', png: 'image/png' };
const host = window.parent;
const canvas = document.getElementById('screen');
function say(message) { host.postMessage(message, '*'); }
function keyName(e) { return KEYS[e.key] || KEYS[e.key.toLowerCase()]; }

function checked(m) {
  for (const name of ['id', 'assets', 'game', 'query']) {
    if (typeof m[name] !== 'string' || m[name].length > MAX_SOURCE) throw new Error('The game was not handed over whole');
  }
  const t = m.tape;
  if (!t || !Number.isInteger(t.ticks) || t.ticks < 1 || t.ticks > MAX_TICKS || !Array.isArray(t.tape) || t.tape.length > MAX_TICKS) {
    throw new Error('The game has no usable tape');
  }
  // Scripts beyond assets.js and game.js: data that runs before them, and the files the
  // game's registration loads at its first launch, after them.
  const scripts = name => {
    const list = m[name] === undefined ? [] : m[name];
    if (!Array.isArray(list) || list.length > MAX_SCRIPTS || list.some(s => typeof s !== 'string' || s.length > MAX_SOURCE)) {
      throw new Error('The game was not handed over whole');
    }
    return list;
  };
  const before = scripts('scripts'), after = scripts('load');
  if ([m.assets, m.game].concat(before, after).reduce((n, s) => n + s.length, 0) > MAX_TOTAL) throw new Error('The game is too big');
  const expect = m.expect === undefined ? [] : m.expect;
  if (!Array.isArray(expect) || expect.length > MAX_MEDIA || expect.some(p => typeof p !== 'string' || !MEDIA_PATH.test(p))) {
    throw new Error('The game names media the player cannot take');
  }
  const rate = m.rate === undefined ? 1 : Number(m.rate);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 600) throw new Error('rate must be greater than zero');
  return { id: m.id, assets: m.assets, game: m.game, before, after, expect, query: m.query, ticks: t.ticks, tape: t.tape,
    sample: Number.isInteger(t.sample) && t.sample > 0 ? t.sample : 0, rate, proof: m.proof === true };
}

// WebRTC is the one way out the policies do not close: Chromium applies neither the
// frame's Content-Security-Policy nor its sandbox to it (measured by the hostile game in
// tools/check-site.js). No game needs it, so it is taken away before any game runs, in a
// way the game cannot put back. A child frame would bring fresh copies, so none may load:
// the policy refuses every source, and an empty child is removed as soon as it is added.
const RTC = ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCSessionDescription',
  'RTCIceCandidate', 'RTCRtpTransceiver', 'RTCRtpSender', 'RTCRtpReceiver', 'RTCDtlsTransport',
  'RTCIceTransport', 'RTCSctpTransport', 'RTCCertificate', 'RTCEncodedAudioFrame', 'RTCEncodedVideoFrame'];
function unplug() {
  for (const name of RTC) Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false });
  for (const name of ['getUserMedia', 'getDisplayMedia']) {
    if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, name, { value: undefined, writable: false, configurable: false });
  }
  const sever = node => { if (node.nodeType === 1 && /^(IFRAME|FRAME|OBJECT|EMBED)$/.test(node.tagName)) node.remove(); else if (node.querySelectorAll) node.querySelectorAll('iframe,frame,object,embed').forEach(n => n.remove()); };
  new MutationObserver(records => records.forEach(r => r.addedNodes.forEach(sever))).observe(document, { childList: true, subtree: true });
  // Every way a node enters the document, checked before it does. A fragment is searched too.
  const framed = n => n && (n.nodeType === 1 || n.nodeType === 11) &&
    ((n.nodeType === 1 && /^(IFRAME|FRAME|OBJECT|EMBED)$/.test(n.tagName)) || !!n.querySelector('iframe,frame,object,embed'));
  const refuse = () => { throw new DOMException('No frames in the player', 'SecurityError'); };
  const guard = (proto, methods) => {
    for (const method of methods) {
      const real = proto[method];
      if (typeof real !== 'function') continue;
      Object.defineProperty(proto, method, { configurable: false, writable: false, value: function (...args) {
        if (args.some(framed)) refuse();
        return real.apply(this, args);
      } });
    }
  };
  guard(Node.prototype, ['appendChild', 'insertBefore', 'replaceChild']);
  guard(Element.prototype, ['append', 'prepend', 'after', 'before', 'replaceWith', 'replaceChildren', 'insertAdjacentElement']);
  guard(DocumentFragment.prototype, ['append', 'prepend', 'replaceChildren']);
  guard(Document.prototype, ['append', 'prepend', 'replaceChildren']);
  guard(Range.prototype, ['insertNode', 'surroundContents']);
  // HTML written as text can grow a frame in one step, so the game gets no text-to-HTML door at all.
  const shut = (proto, names) => { for (const name of names) if (name in proto) Object.defineProperty(proto, name, { configurable: false, get() { return undefined; }, set: refuse }); };
  const shutCall = (proto, names) => { for (const name of names) if (name in proto) Object.defineProperty(proto, name, { configurable: false, writable: false, value: refuse }); };
  shut(Element.prototype, ['innerHTML', 'outerHTML']);
  shut(ShadowRoot.prototype, ['innerHTML']);
  shutCall(Element.prototype, ['insertAdjacentHTML', 'setHTMLUnsafe', 'setHTML', 'attachShadow']);
  shutCall(ShadowRoot.prototype, ['setHTMLUnsafe', 'setHTML']);
  shutCall(Document.prototype, ['write', 'writeln', 'open', 'execCommand']);
  shutCall(Range.prototype, ['createContextualFragment']);
  for (const name of ['DOMParser', 'XSLTProcessor', 'parseHTMLUnsafe']) Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false });
  if ('parseHTMLUnsafe' in Document) Object.defineProperty(Document, 'parseHTMLUnsafe', { value: undefined, writable: false, configurable: false });
}

// The game's music and pictures. A game sets .src to its base and a path, as it would on the
// web shell; the setter swaps in the blob: address of the checked file. A file the page has not
// sent yet (music waits for the first press) is remembered with its element and put in place
// when it comes, and a play() asked for meanwhile is played then. Any other address is left
// out, and the policy would refuse it anyway.
const media = { base: null, expect: new Set(), files: new Map(), bytes: 0, pending: new Map(), wants: new WeakSet() };
let srcOf = null;
function hookMedia() {
  const hooks = new Map();
  for (const proto of [HTMLMediaElement.prototype, HTMLImageElement.prototype]) {
    const d = Object.getOwnPropertyDescriptor(proto, 'src');
    hooks.set(proto, d.set);
    Object.defineProperty(proto, 'src', { configurable: false, enumerable: d.enumerable, get: d.get, set(value) { route(this, String(value)); } });
  }
  srcOf = el => hooks.get(el instanceof HTMLMediaElement ? HTMLMediaElement.prototype : HTMLImageElement.prototype);
  const play = HTMLMediaElement.prototype.play, pause = HTMLMediaElement.prototype.pause;
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: false, writable: false, value() {
    if (media.pending.has(this)) { media.wants.add(this); return Promise.resolve(); }
    return play.call(this);
  } });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: false, writable: false, value() {
    media.wants.delete(this);
    return pause.call(this);
  } });
  media.play = play;
  // new Audio(address) sets its source inside the browser, past the setter, so it is made here instead.
  Object.defineProperty(window, 'Audio', { configurable: false, writable: false, value: function Audio(src) {
    const el = document.createElement('audio');
    el.preload = 'auto';
    if (src !== undefined) el.src = src;
    return el;
  } });
}
function route(el, address) {
  const rel = media.base && address.startsWith(media.base) ? address.slice(media.base.length) : address;
  const url = media.files.get(rel);
  media.pending.delete(el);
  if (url) { srcOf(el).call(el, url); return; }
  // A file of the game still on its way: the element waits for it.
  if (media.expect.has(rel)) { el.removeAttribute('src'); media.pending.set(el, rel); return; }
  // Anything else goes to the browser as asked, and the frame's policy (blob: only) refuses it
  // with the error event a game would see anywhere else.
  srcOf(el).call(el, address);
}
function addMedia(files) {
  if (!files || typeof files !== 'object') return;
  for (const [rel, bytes] of Object.entries(files)) {
    if (!media.expect.has(rel) || media.files.has(rel) || !(bytes instanceof ArrayBuffer)) continue;
    if (media.bytes + bytes.byteLength > MAX_MEDIA_BYTES) break;
    media.bytes += bytes.byteLength;
    const url = URL.createObjectURL(new Blob([bytes], { type: MEDIA_TYPE[rel.split('.').pop()] }));
    media.files.set(rel, url);
    for (const [el, want] of Array.from(media.pending)) {
      if (want !== rel) continue;
      media.pending.delete(el);
      srcOf(el).call(el, url);
      if (media.wants.has(el)) media.play.call(el).catch(() => {});
    }
  }
}

/* The game's Math: the browser's, except that random() is the console's xorshift32 (con_seed,
 * con_next), seeded from seed=N in the tape's query (0, or none, is the console's default).
 * A game built on the console shim never calls it; a game that draws to the canvas itself
 * (Red Tape, Shoebox) does, and with it a tape plays the same here as in its repository's sim.
 * Made afresh at every boot, so each pass of the tape starts from the same numbers. */
function seededMath(query) {
  const arg = /(?:^|&)seed=(\d{1,10})(?:&|$)/.exec(query || '');
  let s = arg ? Number(arg[1]) >>> 0 : 0;
  if (s === 0) s = 0x9E3779B9;
  const M = Object.create(null);
  for (const k of Object.getOwnPropertyNames(Math)) M[k] = Math[k];
  M.random = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  return Object.freeze(M);
}

function start(message) {
  const o = checked(message);
  unplug();
  hookMedia();
  for (const rel of o.expect) media.expect.add(rel);
  addMedia(message.media);
  // The game's own source. It sees the console (HOCUS, ROM) and whatever the frame can reach, which is nothing.
  const cartridge = new Function('window', 'location', 'localStorage', 'HOCUS', 'ROM', 'Math', '"use strict";\n' +
    o.before.concat([o.assets, o.game], o.after).join('\n'));
  canvas.style.imageRendering = 'pixelated';
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = false;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reduced.matches || message.paused === true, visible = false, dead = false, tookOver = false, gesture = false;
  let tick = 0, last = null, debt = 0, raf = 0, scope, game, emu, audioContext, input, pending = 0;
  let roll = 0x811c9dc5;
  const pix = [], heldSources = new Map();

  function clearInput() {
    heldSources.clear(); pending = 0;
    if (input) BUTTONS.forEach(k => { input.held[k] = false; input.buf[k] = 0; });
  }
  function boot() {
    if (game) game.destroy();
    tick = 0; clearInput();
    // take and peek close over buf rather than use this, as the console's own pad does:
    // a game may keep them as bare functions (Paper Storm does).
    const buf = {};
    input = { held: {}, buf, take(k) { if (buf[k] > 0) { buf[k] = 0; return true; } return false; },
      peek(k) { return buf[k] > 0; } };
    BUTTONS.forEach(k => { input.held[k] = false; input.buf[k] = 0; });
    let def;
    scope = { ROM: { font: { glyphs: GLYPHS }, register(d) { def = d; } } };
    if (audioContext) scope.AudioContext = function () { return audioContext; };
    const place = { search: '?dev&' + o.query }, store = { getItem() { return null; }, setItem() {} };
    SHIM(scope, place, store);
    cartridge(scope, place, store, scope.HOCUS, scope.ROM, seededMath(o.query));
    if (!def) throw new Error('The game did not register itself');
    media.base = typeof def.base === 'string' ? def.base : '';
    emu = scope.HOCUS.emu;
    game = def.create({ canvas, ctx, W: 320, H: 240, input, font: scope.ROM.font,
      base: def.base, muted() { return true; }, setStatus() {}, home() { player.pause(); } });
    game.setMuted(true);
    game.draw();
  }
  function running() { return !dead && !paused && visible && !document.hidden; }
  function sound() {
    if (!game) return;
    game.setMuted(!(running() && tookOver && gesture));
    if (audioContext) audioContext[running() && tookOver && gesture ? 'resume' : 'suspend']().catch(() => {});
  }
  function schedule() {
    sound();
    if (!running()) { cancelAnimationFrame(raf); raf = 0; last = null; debt = 0; return; }
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function step() {
    if (!tookOver && tick === o.ticks) boot();
    let held = 0, presses = 0;
    if (tookOver) {
      for (const k of heldSources.values()) held |= 1 << BUTTONS.indexOf(k);
      presses = pending; pending = 0;
    } else {
      const value = o.tape[tick] | 0;
      held = value & 1023; presses = (value >>> 16) & 1023;
    }
    BUTTONS.forEach((k, i) => {
      input.held[k] = !!(held & (1 << i));
      if (input.buf[k] > 0) input.buf[k]--;
      if (presses & (1 << i)) input.buf[k] = 8;
    });
    game.update(); game.draw(); tick++;
    if (o.proof && !tookOver) prove();
  }
  // The same sums the starter's golden file holds, taken on the way through one tape.
  function prove() {
    const hash = emu.hashFB();
    for (let s = 0; s < 32; s += 8) roll = Math.imul(roll ^ ((hash >>> s) & 255), 0x01000193) >>> 0;
    if (o.sample && (tick - 1) % o.sample === 0) pix.push(hash);
    if (tick !== o.ticks) return;
    paused = true;
    say({ t: 'proof', pix, roll, hash, audio: emu.audio(), rgba: Array.from(ctx.getImageData(0, 0, 320, 240).data) });
  }
  function fail(error) {
    dead = true; cancelAnimationFrame(raf);
    say({ t: 'error', message: String((error && error.message) || error).slice(0, 200) });
  }
  function frame(now) {
    raf = 0;
    if (!running()) { schedule(); return; }
    if (last !== null) debt += Math.min((now - last) / 1000, 0.1) * (tookOver ? 1 : o.rate);
    last = now;
    // A rate changes the number of fixed steps, never the game clock's step size.
    // At a check's high rate a frame could owe hundreds of steps: stop after a quarter of a
    // second so the beat still gets through, and leave the rest of the debt for the next frame.
    let steps = 0;
    const until = performance.now() + 250;
    try { while (debt >= 1 / 60 && steps++ < 600 && performance.now() < until && running()) { debt -= 1 / 60; step(); } } catch (error) { fail(error); return; }
    schedule();
  }
  function unlock() {
    if (!tookOver || dead) return;
    gesture = true;
    const NativeAudio = window.AudioContext || window.webkitAudioContext;
    if (NativeAudio && !scope.AudioContext) scope.AudioContext = function () {
      audioContext = audioContext || new NativeAudio(); return audioContext;
    };
    sound(); game.gesture();
  }
  function press(source, k) {
    if (!BUTTONS.includes(k)) return;
    player.takeOver(); unlock();
    if (!heldSources.has(source)) { heldSources.set(source, k); pending |= 1 << BUTTONS.indexOf(k); }
  }
  const player = {
    id: o.id,
    pause() { if (dead) return; paused = true; clearInput(); schedule(); },
    resume() { if (dead) return; paused = false; schedule(); },
    takeOver() {
      if (dead || tookOver) return;
      tookOver = true; clearInput(); paused = false; debt = 0; last = null;
      schedule();
      say({ t: 'takeover' });
    },
    press, release(source) { heldSources.delete(source); },
    focus() { canvas.focus({ preventScroll: true }); },
    state() { return { tick, paused, live: tookOver, dead }; },
    // Read-only probes for the checks. The hash is the shim's own indexed framebuffer.
    inspect() { return { tick, hash: emu.hashFB(), audio: emu.audio(), held: { ...input.held }, paused, live: tookOver }; }
  };
  boot();
  if (paused && !o.proof) { for (let i = 0; i < Math.min(120, o.ticks); i++) step(); }
  new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    if (!visible) clearInput();
    schedule();
  }).observe(canvas);
  canvas.addEventListener('pointerdown', e => {
    if (!e.isTrusted) return;
    canvas.focus({ preventScroll: true });
    if (tookOver && paused) { player.resume(); say({ t: 'resumed' }); }
    player.takeOver(); unlock();
  });
  canvas.addEventListener('keydown', e => {
    if (!e.isTrusted || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); player.pause(); say({ t: 'escape' }); return; }
    const k = keyName(e);
    if (!k) return;
    e.preventDefault();
    if (tookOver && paused) { player.resume(); say({ t: 'resumed' }); }
    if (!e.repeat) press('key:' + e.code, k);
  });
  window.addEventListener('keyup', e => { heldSources.delete('key:' + e.code); });
  window.addEventListener('focus', () => canvas.focus({ preventScroll: true }));
  canvas.addEventListener('blur', clearInput);
  window.addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInput(); schedule(); });
  reduced.addEventListener('change', e => { if (e.matches) { player.pause(); say({ t: 'paused' }); } });
  schedule();
  return player;
}

// Sealed means a frame whose origin nothing else shares. Opened any other way, it does nothing.
if (host === window || window.origin !== 'null') {
  const note = document.createElement('p');
  note.textContent = 'The Hocus Pocket player only runs inside its sealed frame on hocuspocket.com.';
  document.body.replaceChildren(note);
} else {
  let player = null;
  window.addEventListener('message', event => {
    const m = event.data;
    if (event.source !== host || !m || typeof m !== 'object') return;
    if (m.t === 'load') {
      if (player) return;
      try { player = start(m); say({ t: 'loaded', id: player.id, ...player.state() }); }
      catch (error) { say({ t: 'error', message: String((error && error.message) || error).slice(0, 200) }); }
      return;
    }
    if (!player) return;
    if (m.t === 'pause') player.pause();
    else if (m.t === 'resume') player.resume();
    else if (m.t === 'takeover') player.takeOver();
    else if (m.t === 'press') player.press(String(m.source), m.btn);
    else if (m.t === 'release') player.release(String(m.source));
    else if (m.t === 'focus') player.focus();
    else if (m.t === 'media') addMedia(m.media);
    else if (m.t === 'inspect') say({ t: 'inspect', n: m.n, ...player.inspect() });
  });
  // The beat tells the page the frame is alive. A game stuck in a loop stops it.
  setInterval(() => { say(player ? { t: 'beat', ...player.state() } : { t: 'beat' }); }, 500);
  say({ t: 'ready', v: 1 });
}
