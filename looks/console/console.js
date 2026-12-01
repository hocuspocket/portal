'use strict';

const narrow = window.matchMedia('(max-width: 740px)');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const games = [];
const gameKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd', 'j', 'z', 'k', 'x', 'l', 'c', ';', 'v', 'Enter', ' ', 'Backspace', 'Tab']);

function showStatus(game) {
  game.status.textContent = game.paused ? (game.live ? 'Your game is paused' : 'Still preview. Press Play.') : (game.live ? 'You are playing' : 'Tape playing. Touch to play.');
  game.pause.textContent = game.paused ? 'Resume' : 'Pause';
  game.play.textContent = game.live ? 'Continue playing' : 'Play';
}

function pauseGame(game) {
  game.player.pause();
  game.paused = true;
  showStatus(game);
}

function activate(game) {
  for (const other of games) if (other !== game) pauseGame(other);
  game.player.resume();
  game.paused = false;
  showStatus(game);
}

function mount(name, id) {
  const canvas = document.getElementById(name);
  const pad = document.getElementById(name + '-pad');
  const game = {
    canvas, pad, live: false, paused: reduced.matches || (name === 'second' && narrow.matches),
    status: document.getElementById(name + '-status'),
    play: document.getElementById(name + '-play'),
    pause: document.getElementById(name + '-pause')
  };
  game.player = HocusPlayer.mount(canvas, id, {
    rate: name === 'second' ? 0.25 : 1,
    pad,
    onTakeOver() {
      game.live = true;
      pad.hidden = false;
      activate(game);
    }
  });
  games.push(game);
  if (game.paused) game.player.pause();
  const cart = game.player.cart;
  canvas.setAttribute('aria-label', 'Play ' + cart.title);
  game.play.setAttribute('aria-label', 'Play ' + cart.title);
  const info = document.getElementById(name + '-info');
  for (const field of ['title', 'tagline', 'by', 'made_with', 'license']) {
    const value = cart[field];
    info.querySelector('[data-field="' + field + '"]').textContent = Array.isArray(value) ? value.join('; ') : (value || 'Not recorded');
  }
  game.play.addEventListener('click', () => {
    game.player.takeOver();
    activate(game);
    canvas.focus({ preventScroll: true });
    canvas.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  });
  game.pause.addEventListener('click', () => {
    if (game.paused) {
      activate(game);
      if (game.live) canvas.focus({ preventScroll: true });
    } else pauseGame(game);
  });
  // The shared player takes over once. Resume later visits to a paused game here.
  for (const target of [canvas, pad]) {
    target.addEventListener('pointerdown', () => { if (game.live) activate(game); }, true);
    target.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        pauseGame(game);
        game.pause.focus({ preventScroll: true });
      } else if (game.live && !event.ctrlKey && !event.metaKey && !event.altKey && (gameKeys.has(event.key) || gameKeys.has(event.key.toLowerCase()))) activate(game);
    }, true);
  }
  for (const button of pad.querySelectorAll('button')) {
    button.addEventListener('pointerdown', () => button.classList.add('held'));
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(event, () => button.classList.remove('held'));
  }
  showStatus(game);
  return game;
}

const featured = mount('featured', 'scarf-trick');
const second = mount('second', 'curtain-call');
narrow.addEventListener('change', event => { if (event.matches && !second.live) pauseGame(second); });
reduced.addEventListener('change', event => { if (event.matches) games.forEach(pauseGame); });
