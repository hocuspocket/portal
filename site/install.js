/* The install page. Before ESP Web Tools may write anything to a board, this
 * fetches each firmware file, checks its SHA-256 against the list the page was
 * built with, and hands the installer only the bytes it checked, as blob: URLs.
 * Written by Claude (Anthropic) in Claude Code. */
import './esp-web-tools/install-button.js';

const data = JSON.parse(document.getElementById('hocus-firmware').textContent);
const hex = buffer => Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');

// Resolves to the address of a manifest whose parts are the checked bytes.
async function checked(id, say) {
  const board = data.boards[id], parts = [];
  for (const part of board.parts) {
    say('Checking ' + part.file + '.');
    const response = await fetch('/install/' + id + '/' + part.file, { cache: 'no-store' });
    if (!response.ok) throw new Error(part.file + ' could not be fetched (HTTP ' + response.status + ').');
    const bytes = await response.arrayBuffer();
    const sum = hex(await crypto.subtle.digest('SHA-256', bytes));
    if (sum !== part.sha256) throw new Error(part.file + ' is not the released file. Its SHA-256 starts ' + sum.slice(0, 16) + ', not ' + part.sha256.slice(0, 16) + '. Nothing was installed.');
    parts.push({ path: URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' })), offset: part.offset });
  }
  const manifest = { name: board.name, version: data.version, new_install_prompt_erase: true,
    builds: [{ chipFamily: 'ESP32-S3', parts }] };
  return URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/json' }));
}

for (const button of document.querySelectorAll('button.check')) {
  const id = button.dataset.board;
  const status = document.getElementById('status-' + id), installer = document.getElementById('install-' + id);
  const say = text => { status.textContent = text; };
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      installer.setAttribute('manifest', await checked(id, say));
      say('Every file matches. Connect the board by USB, then install.');
      button.hidden = true;
      installer.hidden = false;
      installer.querySelector('[slot="activate"]').focus();
    } catch (error) {
      say(error.message);
      button.disabled = false;
    }
  });
}
