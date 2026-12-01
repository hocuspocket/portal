/* Playbill made with OpenAI GPT-6 in Codex. Game credits come from each cart. */
'use strict';
const phone = matchMedia('(max-width:700px)');
const reduced = matchMedia('(prefers-reduced-motion:reduce)');
const acts = {};
const mirror = document.querySelector('#mirror');
const buttons = [['left', 'Left'], ['right', 'Right'], ['up', 'Up'], ['down', 'Down'], ['a', 'A'], ['b', 'B'], ['c', 'C'], ['d', 'D'], ['select', 'Select'], ['start', 'Start']];

function showStatus(act) {
  act.status.textContent = act.paused ? (act.live ? 'Your game is paused' : 'Still cover. Press Play.') : (act.live ? 'You are playing' : 'Playing the tape');
  act.pause.textContent = act.paused ? 'Resume' : 'Pause';
}

for (const [name, id] of [['scarf', 'scarf-trick'], ['curtain', 'curtain-call']]) {
  const canvas = document.getElementById(name);
  const pad = document.getElementById(name + '-pad');
  for (const [key, label] of buttons) {
    const button = document.createElement('button');
    button.dataset.btn = key;
    button.textContent = label;
    button.setAttribute('aria-label', label + ' button');
    pad.append(button);
  }
  const act = {
    canvas, live: false, paused: reduced.matches || (name === 'curtain' && phone.matches),
    status: document.getElementById(name + '-status'),
    pause: document.getElementById(name + '-pause')
  };
  acts[name] = act;
  act.player = HocusPlayer.mount(canvas, id, {
    rate: name === 'scarf' ? 1 : 0.25,
    pad,
    onTakeOver() {
      act.live = true;
      act.paused = false;
      if (phone.matches) for (const other of Object.values(acts)) {
        if (other !== act) { other.player.pause(); other.paused = true; showStatus(other); }
      }
      showStatus(act);
    },
    onTick() { if (name === 'scarf') mirror.src = canvas.toDataURL(); }
  });
  if (act.paused) act.player.pause();
  if (name === 'scarf') mirror.src = canvas.toDataURL();
  const cart = act.player.cart;
  canvas.setAttribute('aria-label', 'Play ' + cart.title);
  document.querySelectorAll('[data-cart="' + name + '"]').forEach(element => {
    element.textContent = cart[element.dataset.field];
  });
  const credits = document.getElementById(name + '-credits');
  for (const [label, value] of [['Written by', cart.made_with.join('; ') || 'Hand made'], ['Directed by', cart.by.join(', ')], ['Licence', cart.license || 'Not stated']]) {
    const row = document.createElement('div');
    row.className = 'credit-row';
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    row.append(term, detail);
    credits.append(row);
  }
  function resume() {
    if (phone.matches) for (const other of Object.values(acts)) {
      if (other !== act) { other.player.pause(); other.paused = true; showStatus(other); }
    }
    act.player.resume();
    act.paused = false;
    showStatus(act);
  }
  document.getElementById(name + '-play').addEventListener('click', () => {
    act.player.takeOver();
    resume();
    canvas.focus({ preventScroll: true });
  });
  act.pause.addEventListener('click', () => {
    if (act.paused) resume();
    else { act.player.pause(); act.paused = true; showStatus(act); }
  });
  // Shared takeOver is a one-time transition. Later gestures must resume explicitly.
  for (const target of [canvas, pad]) {
    target.addEventListener('pointerdown', () => { if (act.live && act.paused) resume(); }, true);
    target.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation();
        act.player.pause(); act.paused = true; showStatus(act); act.pause.focus();
      } else if (act.live && act.paused && !event.ctrlKey && !event.metaKey && !event.altKey && /^(ArrowUp|ArrowDown|ArrowLeft|ArrowRight|[wasdjz kxlcv;]|Enter|Backspace)$/i.test(event.key)) resume();
    }, true);
  }
  showStatus(act);
}
phone.addEventListener('change', event => {
  if (event.matches) {
    acts.curtain.player.pause(); acts.curtain.paused = true; showStatus(acts.curtain);
  } else if (!acts.curtain.live && !reduced.matches) {
    acts.curtain.player.resume(); acts.curtain.paused = false; showStatus(acts.curtain);
  }
});
reduced.addEventListener('change', event => {
  if (event.matches) for (const act of Object.values(acts)) {
    act.player.pause(); act.paused = true; showStatus(act);
  }
});
