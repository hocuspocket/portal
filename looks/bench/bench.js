'use strict';
(() => {
  const phone = matchMedia('(max-width: 600px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const entries = {};
  const mirror = document.getElementById('console-screen');
  const creditRows = document.getElementById('credit-rows');
  for (const [name, id, rate] of [['scarf', 'scarf-trick', 1], ['curtain', 'curtain-call', 0.25]]) {
    const canvas = document.getElementById(name);
    const status = document.getElementById(name + '-status');
    const pad = document.getElementById(name + '-pad');
    const pause = document.getElementById(name + '-pause');
    const play = document.getElementById(name + '-play');
    const entry = {live: false, paused: false};
    entries[name] = entry;
    const buttons = name === 'scarf'
      ? [['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right'], ['a', 'A'], ['start', 'Start']]
      : [['left', 'Left'], ['right', 'Right'], ['a', 'A'], ['b', 'B'], ['start', 'Start']];
    buttons.forEach(([key, label]) => {
      const button = document.createElement('button');
      button.dataset.btn = key;
      button.textContent = label;
      button.setAttribute('aria-label', label + ' game button');
      pad.append(button);
    });
    function selectGame() {
      if (phone.matches) {
        for (const [otherName, other] of Object.entries(entries)) {
          if (otherName !== name && other.player) {
            other.player.pause(); other.paused = true;
            document.getElementById(otherName + '-status').textContent = 'PAUSED / PRESS PLAY';
          }
        }
      }
    }
    function playing() {
      entry.live = true; entry.paused = false;
      status.textContent = 'YOU ARE PLAYING';
      play.textContent = 'Continue';
      selectGame();
    }
    entry.player = HocusPlayer.mount(canvas, id, {
      rate, pad, onTakeOver: playing,
      onTick(n) {
        if (name === 'scarf') {
          document.getElementById('tick').textContent = 'TICK ' + String(n).padStart(5, '0');
          mirror.setAttribute('href', canvas.toDataURL());
        }
      }
    });
    const player = entry.player;
    if (name === 'scarf') mirror.setAttribute('href', canvas.toDataURL());
    play.onclick = () => {
      player.takeOver(); player.resume(); playing(); canvas.focus({preventScroll: true});
    };
    pause.onclick = () => {
      player.pause(); entry.paused = true; status.textContent = 'PAUSED / PRESS PLAY';
    };
    // The shared player treats Tab as Select. Keep Tab available for page navigation.
    canvas.addEventListener('keydown', event => {
      if (event.key === 'Tab') event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation();
        player.pause(); entry.paused = true; status.textContent = 'PAUSED / PRESS PLAY';
        pause.focus({preventScroll: true});
      }
    }, true);
    // After a manual pause, a fresh touch or key resumes the already claimed game.
    function resumeClaimed() {
      if (entry.live && entry.paused) { player.resume(); playing(); }
    }
    canvas.addEventListener('pointerdown', resumeClaimed);
    canvas.addEventListener('keydown', event => {
      if (/^(ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Enter|Backspace| |[wasdjklzxcv;])$/i.test(event.key)) resumeClaimed();
    });
    pad.addEventListener('pointerdown', resumeClaimed);
    pad.addEventListener('click', resumeClaimed);
    const cart = player.cart;
    document.querySelector('[data-title="' + name + '"]').textContent = cart.title;
    document.querySelector('[data-tagline="' + name + '"]').textContent = cart.tagline;
    document.querySelector('[data-credit="' + name + '"]').textContent = 'By ' + cart.by.join(', ') + '. Made with ' + cart.made_with.join('; ') + '. ' + cart.license + '.';
    canvas.setAttribute('aria-label', 'Play ' + cart.title);
    const row = document.createElement('div'); row.className = 'log-row'; row.setAttribute('role', 'row');
    const title = document.createElement('strong'); title.textContent = cart.title; title.setAttribute('role', 'cell');
    const made = document.createElement('span'); made.setAttribute('role', 'cell');
    cart.made_with.forEach(credit => {
      const [model, ...tool] = credit.split(', in ');
      const modelSpan = document.createElement('span'); modelSpan.textContent = model;
      const toolSpan = document.createElement('span'); toolSpan.className = 'tool'; toolSpan.textContent = tool.join(', in ');
      made.append(modelSpan, toolSpan);
    });
    const person = document.createElement('span'); person.setAttribute('role', 'cell');
    const who = document.createElement('span'); who.textContent = cart.by.join(', ');
    const licence = document.createElement('span'); licence.className = 'licence'; licence.textContent = cart.license;
    person.append(who, licence); row.append(title, made, person); creditRows.append(row);
  }
  function respectMotion() {
    if (reduced.matches) {
      for (const [name, entry] of Object.entries(entries)) {
        entry.player.pause(); entry.paused = true;
        document.getElementById(name + '-status').textContent = 'STILL / PRESS PLAY';
      }
    } else if (phone.matches && !entries.curtain.live) {
      entries.curtain.player.pause(); entries.curtain.paused = true;
      document.getElementById('curtain-status').textContent = 'STILL / PRESS PLAY';
    }
  }
  function updateViewport() {
    document.getElementById('scale').textContent = document.getElementById('scarf').clientWidth === 640 ? '2:1' : '1:1';
    if (phone.matches) {
      entries.curtain.player.pause(); entries.curtain.paused = true;
      document.getElementById('curtain-status').textContent = 'STILL / PRESS PLAY';
    }
  }
  updateViewport(); respectMotion();
  phone.addEventListener('change', updateViewport);
  reduced.addEventListener('change', respectMotion);
  window.addEventListener('resize', () => {
    document.getElementById('scale').textContent = document.getElementById('scarf').clientWidth === 640 ? '2:1' : '1:1';
  });
  window.benchPlayers = Object.fromEntries(Object.entries(entries).map(([name, entry]) => [name, entry.player]));
})();
