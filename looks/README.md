# The three looks: shared tape player

**Chosen on 2026-12-02: Console** (`console/`). The portal is built in that style. Playbill and Bench sheet stay here as the record of what was offered.

This groundwork was built with OpenAI GPT-6 in Codex. The games keep their original `made_with` credits in `cart.json`. These local pages help the owner choose a look. The real portal will fetch game source from GitHub at a pinned commit and keep no game.

First run `npm ci --ignore-scripts` and `npx --no-install playwright install chromium` from the portal root. Then run these commands from `looks/`:

```sh
bash tools/sync-vendor.sh
bash tools/serve.sh
node tools/check-look.js http://localhost:8137/shared/demo.html --out "$(mktemp -d)"
node tools/check-replay.js http://localhost:8137/shared/demo.html
node tools/check-player.js http://localhost:8137/shared/demo.html
```

The server listens on all interfaces at port 8137. Pass a different port to `serve.sh` if needed. It prints the local and LAN addresses. Stop it with Ctrl-C. The look checker opens a phone viewport, 390 by 844, and a desktop viewport, 1440 by 900. It saves a full-page screenshot of each. It rejects browser errors, requests to another origin, sideways scroll, a still canvas and a game that does not report take-over.

## Use the player

Load `shared/tape-player.js` as an ordinary script. It contains both games, their tapes and the font. Mount is synchronous. It returns a player with `cart` ready to read. No modules, package install or runtime fetch is needed by the page.

This example is ten lines. Adjust the script path to suit the look's folder.

```html
<canvas id="game" width="320" height="240" aria-label="Play Scarf Trick"></canvas>
<div id="pad"><button data-btn="left">Left</button><button data-btn="a">A</button></div>
<button id="resume">Play tape</button>
<script src="../shared/tape-player.js"></script>
<script>
const player = HocusPlayer.mount(document.querySelector('#game'), 'scarf-trick', {
  rate: 1, pad: '#pad', onTakeOver() { document.querySelector('#resume').hidden = true; }
});
document.querySelector('#resume').onclick = () => player.resume();
</script>
```

`shared/demo.html` shows both games and a third player at quarter speed. It includes pause and resume controls and touch pads.

| API | Behaviour |
| --- | --- |
| `HocusPlayer.mount(canvas, gameId, options)` | Mount `scarf-trick` or `curtain-call` on a 320 by 240 canvas. One player per canvas. |
| `options.rate` | Positive speed multiplier for the tape. Default 1, use 0.25 for a slow card. Live play returns to 60 ticks per second. |
| `options.pad` | An element or CSS selector containing buttons with `data-btn`. Valid values are `up down left right a b c d start select`. |
| `options.onTakeOver()` | Called once when the visitor takes over. |
| `options.onTick(n)` | Called after each tick has drawn. It also runs while the fixed reduced-motion picture is prepared during mount. |
| `player.tick` | Completed ticks in this run. Returns to zero when the tape loops. Continues past the tape length during live play. |
| `player.cart` | A copy of the game's `cart.json`, including title and credits. |
| `player.pause()` | Pause this player and release its inputs. |
| `player.resume()` | Clear the manual or reduced-motion pause. Visibility rules still apply. |
| `player.takeOver()` | Keep the current game state, release tape input and accept visitor input. Also resumes the player. |
| `player.destroy()` | Stop the loop, remove listeners, release the canvas and close this player's sound context. |
| `player.inspect()` | Read-only check data: tick, shim framebuffer hash, audio status and held buttons. |

A pointer press on the canvas takes over. A mapped key takes over while that canvas has focus. Mount makes the canvas focusable. Pad buttons also take over. The player sets `window.__hocusTookOver = true` when any player takes over, for the look checker. A programmatic take-over stays silent until a trusted pointer or key gesture on that player's canvas or pad. The tape never creates an audio graph.

The player stops ticking and mutes sound while its canvas is outside the viewport or the document is hidden. A manual pause survives visibility changes. With reduced motion enabled, it advances to fixed tick 120, draws that picture and waits. Provide a visible Play button that calls `resume()` or `takeOver()`. Reducing motion while a player is running pauses it too.

| Keys from the starter | Console button |
| --- | --- |
| Arrows or W A S D | Up, left, down, right |
| J or Z | A |
| K or X | B |
| L or C | C |
| Semicolon or V | D |
| Enter or Space | Start |
| Backspace or Tab | Select |

The letters work in either case. Tab becomes Select while the canvas has focus, matching the starter. Shift-Tab also sends Select. Provide a nearby pause or exit control where needed. The starter's menu, mute and fullscreen shell shortcuts are outside this game-only player.

## Rules for every look

- Keep every request on the page's own origin. Store fonts and pictures in the look's own folder. Do not use a font CDN, analytics or remote media.
- Give each game a 320 by 240 drawing buffer. Display it at whole-number scales: 320 by 240, 640 by 480, and so on. Use `image-rendering: pixelated`. Do not use fractional transforms or shrink the canvas with `max-width: 100%`.
- Fit a 320-pixel canvas within the phone layout. Let columns wrap and keep borders and padding within the viewport.
- Supply a clear canvas label, visible focus, touch buttons and a reduced-motion Play control. Keep touch controls large enough to use.
- Keep the frame quiet and let the games supply the colour. Show real game content and the real AI credits. Do not invent facts or counts.
- Keep the vendored licences with the shared files. Each look uses this shared player and must pass `tools/check-look.js`.

## Reproduction and scope

`sync-vendor.sh` copies the shim, each game's assets, source, cart and tape byte for byte into `shared/vendor/`, with `LICENSE`, `NOTICE` and `LICENSES/`. `SOURCE.txt` records the starter commit and the SHA-256 of every copied file. It describes working-tree bytes, which may differ from that commit. It also records the source hash for the font table in `index.html`. No git command runs in the starter. Set `HOCUS_STARTER` to use another local starter checkout.

The sync then runs `build-player.js`. It embeds the copies and the starter's font table into `shared/tape-player.js`, followed by `tools/player-core.js`. Edit that core and rerun sync to change player behaviour. The generated bundle needs no extra scripts and makes no network calls. It does not use eval.

Each mount runs the unchanged shim and game scripts inside a fresh function scope with its own small `window` object and blank, non-persistent save storage. The shim draws directly onto the supplied canvas. The 60 Hz step and eight-tick input buffer follow the starter shell and `sim-common.js`. Each step calls the actual game update and draw. Take-over changes the input feed on the same object. Looping boots a fresh scope, which resets the save and random state.

This scope separates trusted first-party games. It is not a security boundary for other people's source. The separate-domain sandbox in plan step 2.10 remains later work.

The replay check runs the player at rate 240. It compares every sampled pixel hash and the full pixel roll with each starter golden, using the shim's FNV-1a framebuffer hash. The goldens sample every tenth tick and do not hold the final tick itself. The check also runs the starter's own `sim-common.js` to the last tick and compares that framebuffer hash and every canvas RGBA byte. It checks that no audio context was made during the tape. It writes no file into the starter.

The browser checks use the portal package, not the starter's `node_modules`. Sync also copies `sim-common.js`, its shim, game sources, tapes, golden files and font table into `tools/vendor/`, with licences and a SHA-256 source record. These test files stay out of the site. See [the release commands](../README.md) to test the exact archive.
