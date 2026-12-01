/* Bundled after the byte-for-byte shim and game sources. No runtime loader. */
const BUTTONS = ['up', 'down', 'left', 'right', 'a', 'b', 'c', 'start', 'select', 'd'];
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right', j: 'a', z: 'a', k: 'b', x: 'b', l: 'c', c: 'c',
  ';': 'd', v: 'd', Enter: 'start', ' ': 'start', Backspace: 'select', Tab: 'select' };
function keyName(e) { return KEYS[e.key] || KEYS[e.key.toLowerCase()]; }
const mounted = new WeakMap();
window.HocusPlayer = { mount: function (canvas, id, options) {
  const o = options || {}, tape = TAPES[id];
  if (!tape) throw new Error('Unknown Hocus game: ' + id);
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('HocusPlayer needs a canvas');
  if (mounted.has(canvas)) throw new Error('This canvas already has a player');
  const rate = o.rate === undefined ? 1 : Number(o.rate);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('rate must be greater than zero');
  const pad = typeof o.pad === 'string' ? document.querySelector(o.pad) : o.pad;
  if (o.pad && !pad) throw new Error('The player pad was not found');
  canvas.width = 320; canvas.height = 240;
  canvas.style.imageRendering = 'pixelated';
  if (!canvas.hasAttribute('tabindex')) canvas.tabIndex = 0;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = false;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reduced.matches, visible = false, dead = false, tookOver = false, gesture = false;
  let tick = 0, last = null, debt = 0, raf = 0, scope, game, emu, audioContext;
  let input, pending = 0;
  const heldSources = new Map(), cleanup = [];
  function listen(el, name, fn, opts) {
    el.addEventListener(name, fn, opts);
    cleanup.push(() => el.removeEventListener(name, fn, opts));
  }
  function clearInput() {
    heldSources.clear(); pending = 0;
    if (input) BUTTONS.forEach(k => { input.held[k] = false; input.buf[k] = 0; });
  }
  function boot() {
    if (game) game.destroy();
    tick = 0; clearInput();
    input = { held: {}, buf: {}, take(k) { if (this.buf[k] > 0) { this.buf[k] = 0; return true; } return false; },
      peek(k) { return this.buf[k] > 0; } };
    BUTTONS.forEach(k => { input.held[k] = false; input.buf[k] = 0; });
    let def;
    scope = { ROM: { font: { glyphs: GLYPHS }, register(d) { def = d; } } };
    FACTORIES[id](scope, { search: '?dev&' + (tape.query || '') }, { getItem() { return null; }, setItem() {} });
    emu = scope.HOCUS.emu;
    // Use the ordinary game object so the same input object survives take-over.
    game = def.create({ canvas, ctx, W: 320, H: 240, input, font: scope.ROM.font,
      base: def.base, muted() { return true; }, setStatus() {}, home() { player.pause(); } });
    game.setMuted(true);
    game.draw();
  }
  function running() { return !dead && !paused && visible && !document.hidden; }
  function sound() {
    if (!game) return;
    game.setMuted(!(running() && tookOver && gesture));
    if (audioContext) {
      const action = running() && tookOver && gesture ? 'resume' : 'suspend';
      audioContext[action]().catch(() => {});
    }
  }
  function schedule() {
    sound();
    if (!running()) { cancelAnimationFrame(raf); raf = 0; last = null; debt = 0; return; }
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function step() {
    if (!tookOver && tick === tape.ticks) boot();
    let held = 0, presses = 0;
    if (tookOver) {
      for (const k of heldSources.values()) held |= 1 << BUTTONS.indexOf(k);
      presses = pending; pending = 0;
    } else {
      const value = tape.tape[tick] | 0;
      held = value & 1023; presses = (value >>> 16) & 1023;
    }
    BUTTONS.forEach((k, i) => {
      input.held[k] = !!(held & (1 << i));
      if (input.buf[k] > 0) input.buf[k]--;
      if (presses & (1 << i)) input.buf[k] = 8;
    });
    game.update(); game.draw(); tick++;
    if (o.onTick) o.onTick(tick);
  }
  function frame(now) {
    raf = 0;
    if (!running()) { schedule(); return; }
    if (last !== null) debt += Math.min((now - last) / 1000, 0.1) * (tookOver ? 1 : rate);
    last = now;
    // A rate changes the number of fixed steps, never the game clock's step size.
    let steps = 0;
    while (debt >= 1 / 60 && steps++ < 600 && running()) { debt -= 1 / 60; step(); }
    schedule();
  }
  function unlock(e) {
    if (!e.isTrusted || !tookOver || dead) return;
    gesture = true;
    const NativeAudio = window.AudioContext || window.webkitAudioContext;
    if (NativeAudio && !scope.AudioContext) scope.AudioContext = function () {
      audioContext = new NativeAudio(); return audioContext;
    };
    sound(); game.gesture();
  }
  function press(source, k, e) {
    player.takeOver(); unlock(e);
    if (!heldSources.has(source)) { heldSources.set(source, k); pending |= 1 << BUTTONS.indexOf(k); }
  }
  const player = {
    get tick() { return tick; },
    cart: JSON.parse(JSON.stringify(CARTS[id])),
    pause() { if (dead) return; paused = true; clearInput(); schedule(); },
    resume() { if (dead) return; paused = false; schedule(); },
    takeOver() {
      if (dead || tookOver) return;
      tookOver = true; clearInput(); paused = false; debt = 0; last = null;
      window.__hocusTookOver = true;
      schedule();
      if (o.onTakeOver) o.onTakeOver();
    },
    destroy() {
      if (dead) return;
      dead = true; cancelAnimationFrame(raf); observer.disconnect();
      cleanup.forEach(fn => fn()); clearInput(); game.destroy();
      if (audioContext) audioContext.close().catch(() => {});
      mounted.delete(canvas);
    },
    // Read-only proof probes. Hashes use the shim's own indexed framebuffer.
    inspect() { return { tick, hash: emu.hashFB(), audio: emu.audio(), held: { ...input.held } }; }
  };
  boot();
  mounted.set(canvas, player);
  if (paused) { for (let i = 0; i < Math.min(120, tape.ticks); i++) step(); }
  const observer = new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    if (!visible) clearInput();
    schedule();
  });
  observer.observe(canvas);
  listen(canvas, 'pointerdown', e => { canvas.focus({ preventScroll: true }); player.takeOver(); unlock(e); });
  listen(canvas, 'keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = keyName(e);
    if (!k) return;
    e.preventDefault();
    if (!e.repeat) press('key:' + e.code, k, e);
  });
  listen(window, 'keyup', e => { heldSources.delete('key:' + e.code); });
  listen(canvas, 'blur', clearInput);
  listen(window, 'blur', clearInput);
  listen(document, 'visibilitychange', () => { if (document.hidden) clearInput(); schedule(); });
  listen(reduced, 'change', e => { if (e.matches) player.pause(); });
  if (pad) pad.querySelectorAll('[data-btn]').forEach(button => {
    const k = button.dataset.btn;
    if (!BUTTONS.includes(k)) return;
    const off = e => { heldSources.delete('pointer:' + e.pointerId); };
    listen(button, 'pointerdown', e => {
      e.preventDefault(); canvas.focus({ preventScroll: true });
      button.setPointerCapture(e.pointerId); press('pointer:' + e.pointerId, k, e);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(name => listen(button, name, off));
    listen(button, 'click', e => { if (e.detail === 0) { player.takeOver(); unlock(e); pending |= 1 << BUTTONS.indexOf(k); } });
  });
  return player;
} };
