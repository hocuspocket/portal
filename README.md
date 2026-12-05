# Hocus Pocket portal

The site at [hocuspocket.com](https://hocuspocket.com): the console, the games, and how they were made. It links to GitHub and keeps no game. The licence is AGPL-3.0 (`LICENSE`).

Built with AI. The Console look was made with GPT-6 (OpenAI) in Codex. The sealed player, the pages, the script that builds them and the browser checks were written by Claude (Anthropic) in Claude Code. The release tools and the release workflow were written by GPT-6 Astra (OpenAI) in Codex, briefed and checked by Claude. komsky directs the work and chooses.

## What a release holds

`tools/build-site.js` writes the whole site from four things: the page templates in `site/`, the player in `player/`, the pin in `games.json`, and the starter's console shim in `vendor/starter/`. It needs Node and nothing else, it fetches nothing, and the same inputs give the same bytes.

The plan named Astro for this. A generator of about seventy lines with no dependency does the job for five pages and leaves nothing to install or keep up to date, so that is what was built. Revisit the choice when the site outgrows it.

A release has two parts, and the House serves them on two domains:

| Part | Served on | What it is |
| --- | --- | --- |
| everything outside `player/` | `hocuspocket.com` | the pages: `/`, `/games/`, `/games/<id>/`, `/made-with-ai/`; and `robots.txt`, `sitemap.xml`, `llms.txt` |
| `player/` | `play.hocus-pocket.com` | the sealed player: one page, one script, one stylesheet, the starter's licences |

No game is in a release. `games.json` pins one commit of [the starter](https://github.com/hocuspocket/starter-esp32-s3) and the SHA-256 of every game file at that commit. `tools/check-release.js` refuses an archive that carries any of those files.

The firmware is the one thing from the starter that a release does carry, because the installer must read it from this site. `/install/` puts the starter's firmware release on a board over Web Serial, with [ESP Web Tools](https://github.com/esphome/esp-web-tools). `tools/sync-firmware.sh [tag]` downloads each board's archive from the starter's release, checks its attestation (the starter's `firmware.yml` on `main`, on GitHub's runners, for the commit the tag names) and its `SHA256SUMS`, and keeps the three files written to flash in `vendor/firmware/`, with `firmware.json` recording each one's offset and SHA-256. `tools/sync-esp-web-tools.sh [version]` copies the installer's web build and the licences of what it bundles into `vendor/esp-web-tools/`. Both are run by a person and committed; the build fetches nothing. In the visitor's browser, `site/install.js` fetches each file again, checks it against `firmware.json`, and gives the installer only those checked bytes, as `blob:` addresses. The install page alone may fetch from this site and from `blob:`, and may apply the two style attributes the installer's dialogs set, by hash. `npm run test:browser` checks that both boards' files reach the installer at their offsets, that one changed bit is refused with nothing offered to install, and that pressing Install with no board opens the installer's help with nothing blocked.

Every page names its address on `hocuspocket.com` (a canonical link and `og:url`) and carries one block of schema.org data: `WebSite`, `CollectionPage`, `VideoGame` or `AboutPage`. A game's block says only what its `cart.json` says. The page policy does not run these blocks; they are data. `robots.txt` allows everything and names the sitemap, the sitemap lists every page, and `llms.txt` describes the project for language models in the [llms.txt format](https://llmstxt.org). These three are plain ASCII, because the House sends them without a character set. `/news/` lists dated entries from `site/news.json`, newest first, and `/news/feed.xml` gives them as Atom; every page links the feed. An entry may say only what the front door's `press/FACTS.md` allows. A link preview shows the game's share picture, 1200 by 630: the featured game on most pages, the game itself on its own page. `node tools/build-cards.js` makes the pictures into `site/cards/` with the starter's clip tool, from each pinned game's tape at a tick near the middle; `npm test` runs it with `--check`, which makes them again and refuses any that differ. `tools/build-site.test.js` holds all of this to the build.

`tools/check-release.js` treats every `href` on a `<link>` as a file the page loads, and so refuses one that leaves the site. A link whose `rel` is exactly `canonical` loads nothing and is let through, provided it is an `https` address.

The font is a Latin subset of Commissioner as WOFF2 (107 KB, down from 729 KB), made by `tools/subset-font.sh` and committed, so the build needs no font tool.

## How a game is played

1. The page fetches the game's files from `raw.githubusercontent.com` at the pinned commit.
2. It checks each file's SHA-256 against `games.json`. A file that differs is never handed on, and the page says so.
3. It hands the source to the player by message. The player is a frame from the other domain with `sandbox="allow-scripts"`: it has an origin of its own, no storage and no way to reach its parent.
4. The player's policy allows its own script and stylesheet and no request to anywhere. The page's policy lets it frame the player's domain and nothing else, so a game cannot send the frame anywhere.
5. Before a game runs, the player takes WebRTC away and refuses any child frame or HTML written as text. Chromium applies neither the policy nor the sandbox to WebRTC, and the hostile game below proved it: a STUN request left the frame until this step was added. A child frame would bring fresh copies, hence the rest.

Can GitHub's raw host serve a starter whose commits have SHA-256 ids, to a page on another domain? One request on 2026-12-03 says yes (question V8 in the plan): the pinned 64-character commit answered 200 with `access-control-allow-origin: *` and `cache-control: max-age=300`, and the bytes matched the recorded hashes. A short id also answered 200, and an unknown one 404. One request cannot say how GitHub behaves under load or whether it will keep serving SHA-256 repositories this way.

The House sends the sealing headers itself (`tools/lib/headers.js` is what the checks expect), so the player stays sealed whatever a release contains.

`npm run test:browser` proves it on every build with a hostile game (`tools/fixtures/hostile-game.js`). That game tries fetch, XMLHttpRequest, an image, a beacon, a WebSocket, WebRTC (a UDP listener on loopback is the witness), child frames made three ways, a frame of its own, `top.location`, its parent's page, `localStorage`, a cookie, a new window, and pointing the frame at another address. None works, and no request leaves for any host but the portal, the player's domain and GitHub's raw host.

### One limit, stated plainly

A game that never returns from a tick cannot be stopped from outside by script. The page notices: the player sends a beat twice a second, and a frame silent for four seconds is removed with a message. That only helps if the page itself is still running, which depends on the browser giving the frame a process of its own.

The player's domain asks for one with `Origin-Agent-Cluster: ?1`. Measured in the checks' Chromium: without that header the looping game froze the portal page; with it the page answered a click in under 200 ms and shut the frame. A browser that keeps the frame in the page's process will hang the tab until it offers to stop the script. Chrome on Android isolates fewer sites than desktop Chrome, so a phone is where that is most likely. The games listed today are first-party, and every one's tape is replayed to its end on every build. Running games in a Worker, drawing to an OffscreenCanvas, removes this limit and makes the WebRTC step above unnecessary, since a Worker has no WebRTC and no DOM. It comes before games from other people are listed.

## Changing things

Use the Node version in `.nvmrc`. From this folder:

```sh
npm ci --ignore-scripts
npx --no-install playwright install chromium
bash tools/build-release.sh          # out/site/, out/portal.tar.gz, out/manifest.json
npm test                             # archive rules, the watch, and a second build with the same bytes
npm run test:browser -- out          # every browser check, on the built archive
```

The build needs Node, GNU tar, GNU find, sort and gzip. With no inputs it reads the commit and its time from git, and uses `r0` with sequence `0`. To name a release, set `RELEASE`, `SEQUENCE`, `COMMIT` and `COMMIT_TIME`. Sequence is a positive whole number; commit time is epoch seconds. Full SHA-1 and SHA-256 commit ids are accepted.

The browser checks serve the verified archive to Chromium as the two real domains, with the games answered as GitHub would, and let no request reach the network. `--only` picks sections and `--shots <folder>` saves a picture of every page at two sizes:

| Section | What it holds the site to |
| --- | --- |
| `replay` | each game's tape, played in the sealed frame, reaches the picture hashes in the starter's golden files |
| `player` | tape, pause, take-over, keyboard, the drawn pad, no sound before a key, Escape, reduced motion, the gallery |
| `pages` | every page at two sizes: no error, no cookie, links resolve, nothing wider than a phone, only the three hosts, the canonical address and structured data |
| `a11y` | an axe scan of every page and of the player in every frame: nothing serious or critical |
| `budget` | the front page is playable within 5 s on a modelled slow 4G link with a processor four times slower, three times in a row |
| `sealed`, `stuck` | the hostile game, and the game that never returns |
| `tampered` | a changed byte, or a file GitHub does not have, is not played |

`.github/workflows/checks.yml` runs all of it on every pull request, with a token that can only read.

To pick up a new starter commit, or a new first-party game: push the starter, then run `bash tools/sync-starter.sh` and `node tools/glyphs.js`. They copy the shim, the font table and the licences into `vendor/starter/`, keep test-only copies of the games there, and write the new pin. Add a `help` line for a new game in `games.json`.

`looks/` is the record of the three looks that were offered on 2026-12-02 and the tape player they shared. Console was chosen and `site/` continues it. Nothing in `looks/` is built into a release any more.

## Releases

A push to `main`, or a manual workflow run on `main`, builds, tests and publishes `r<run number>`. A manual run on another branch builds and tests but publishes nothing. The build and test jobs have read access. Only the release job can sign and publish. It checks both build hashes, signs both files in one attestation, and publishes exactly these files:

- `portal.tar.gz`: the site, with relative paths and fixed times and ownership.
- `manifest.json`: the release identity, archive hash and every file hash.
- `portal.sigstore.json`: the action's signed build record for the archive and manifest.

The manifest keys are `schema` (1), `release` (tag), `sequence` (run number), `commit` (full id), `commit_time` (epoch seconds), `archive` and `files`. `archive` holds `name`, `sha256` and `bytes`. `files` maps every regular file path to its SHA-256, sorted by path. The archive has no links or special files. Each HTML resource must resolve to a file in it; ordinary links to other sites are allowed.

Read the latest manifest, then use its `release` tag for the other two downloads:

```text
https://github.com/hocuspocket/portal/releases/latest/download/manifest.json
https://github.com/hocuspocket/portal/releases/download/<tag>/portal.tar.gz
https://github.com/hocuspocket/portal/releases/download/<tag>/portal.sigstore.json
```

The deployer must verify the signed record against the expected repository and workflow before trusting the manifest or archive. The local archive check verifies their contents, not their signature.

## Watching production

`node tools/watch-production.js` checks the live site against the latest plain manifest download from `hocuspocket/portal`. It reads every listed file and `/` and compares SHA-256: the files under `player/` on `play.hocus-pocket.com`, the rest on `hocuspocket.com`. It checks the HTTP redirect, a missing path, and that each domain sends exactly the headers the browser checks ran with. It checks that the portal's domain answers 404 for the player's files and that the player's domain has no front page. Cloudflare puts its content-signal notice in front of `robots.txt`, so that one file passes when comment and blank lines are all that stand in front of the release's exact bytes; a rule added at the edge still fails. Then it runs the replay, player, page and accessibility checks in a browser against the live site.

```sh
node tools/watch-production.js
node tools/watch-production.js --no-browser
node tools/check-site.js --live
```

The browser part is skipped while an update is pending, because the pages being served are then the previous release's. `--base`, `--play` and `--repo` exist for the tests, which stand two folders of a local server in for the two domains.

The command exits 0 on success and 1 on failure. Each check prints a line. The last line is JSON with `ok`, `latest`, `served`, `pending` and `checks`. `--no-browser` runs only the file and HTTP checks and sets `browserSkipped`. A difference fails unless the latest release is less than 20 minutes old and every file of the previous published release, plus `/`, matches production. That case passes with `update pending`. Drafts and prereleases do not count. Release sequence gaps are allowed. The command reads the public GitHub API without a token only when files differ. A failed download or API request fails the check. It does not verify signatures; the House does that before serving a release.

`.github/workflows/watch.yml` runs the file and header checks every 15 minutes and the whole check, browser included, once an hour. It has only `contents: read` and publishes nothing. `npm test` covers the watcher with local servers and makes no outside request.

Nothing in GitHub says when the watch stops running. The House's monitoring reads the newest finished run from GitHub's public API and raises an alert when it is more than forty-five minutes old (two missed runs) or failed (`watch-stale` in the infrastructure repository).

Two things can start a run:

- **GitHub's own schedule** (minutes 9, 24, 39 and 54 UTC, and minute 14 for the browser). GitHub did not start one scheduled run in the first four hours and twenty minutes after the schedule was set, on 2026-12-02, though it listed the workflow as active. Switching the workflow off and on did not help, and nor did moving the minutes. The cause is not known. `gh run list --event schedule` shows whether it has started since.
- **A timer outside GitHub.** A small Cloudflare Worker, kept in the project's infrastructure repository, asks GitHub's API to start a run at minutes 9, 24, 39 and 54, with the browser at minute 9. It holds one GitHub token that may only start workflows in this repository. If that token expires or the Worker stops, these runs stop, and GitHub says nothing. The House's `watch-stale` alert does, within about half an hour.

A manual run from Actions works too, and opens the browser unless told otherwise.

A failed run is the alert: GitHub emails it. The mail goes to one person, and owning the repository does not make you that person. For a run started by hand or through the API it is whoever started it, which for the timer is the owner of its token. For a scheduled run GitHub sends it to "the user who initially created the workflow"; whoever later edits the cron line takes over, as does whoever switches a disabled workflow back on. That person needs email for failed Actions runs switched on in their own notification settings. Source: [Notifications for workflow runs](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs), read 2026-12-02.

GitHub can delay or drop scheduled runs, and it stops a public repository's schedules when "no repository activity has occurred in 60 days". GitHub does not alert while the schedule is off; the House's `watch-stale` alert covers that. Source: [Events that trigger workflows, schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), read 2026-12-02.

The same command runs anywhere with the Node version in `.nvmrc`: `npm ci --ignore-scripts`, then `node tools/watch-production.js --no-browser`. It needs no token.
