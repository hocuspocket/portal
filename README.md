# Hocus Pocket portal

The Console page in `looks/console/` is the chosen front door. The release adds `looks/shared/` as `shared/`. This placeholder carries the two starter demos. The planned portal will link to GitHub and keep no game. See [the looks README](looks/README.md) for the player and local preview commands.

Built with AI. The three looks and the tape player were written by Claude (Anthropic) in Claude Code. The release tools and the workflow were written by GPT-6 Astra (OpenAI) in Codex, briefed and checked by Claude. komsky directs the work and chooses.

Use the Node version in `.nvmrc`. Run from this folder:

```sh
npm ci --ignore-scripts
npx --no-install playwright install chromium
npm test
bash tools/build-release.sh
node tools/check-release.js out
npm run test:browser -- out
bash looks/tools/serve.sh
```

The build needs Node, GNU tar, GNU find, sort and gzip. With no inputs it reads the commit and its time from git, and uses `r0` with sequence `0`. To name a release, set `RELEASE`, `SEQUENCE`, `COMMIT` and `COMMIT_TIME`. Sequence is a positive whole number; commit time is epoch seconds. Full SHA-1 and SHA-256 commit ids are accepted. `out/site/` is the unpacked site.

`npm test` checks small archive fixtures and builds a temporary copy twice with fixed test metadata. It leaves `out/` alone. The browser command verifies the archive before unpacking it, serves it on a free loopback port, and checks golden replay, player controls and the Console page. It deletes its temporary files afterwards.

The checks use the portal's own pinned Playwright dependency. `looks/tools/sync-vendor.sh` copies the starter files and licences used by the player and replay checks. Set `HOCUS_STARTER` to select a local starter checkout. No starter folder is needed to build or test an existing copy of the portal.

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

`node tools/watch-production.js` checks `https://hocuspocket.com` against the latest plain manifest download from `hocuspocket/portal`. It reads every listed file and `/`, compares SHA-256, checks the HTTP redirect, response headers and a missing path, then runs the same replay, player and page checks as `npm run test:browser`. The page checks reject console errors and requests to another origin. These checks use the pinned Playwright and Chromium. Install them with the commands above.

```sh
node tools/watch-production.js
node tools/watch-production.js --no-browser
node tools/watch-production.js --base https://hocuspocket.com --repo hocuspocket/portal
npm run test:browser -- --base https://hocuspocket.com
```

The command exits 0 on success and 1 on failure. Each check prints a line. The last line is JSON with `ok`, `latest`, `served`, `pending` and `checks`. `--no-browser` runs only the file and HTTP checks and sets `browserSkipped`. A difference fails unless the latest release is less than 20 minutes old and every file of the previous published release, plus `/`, matches production. That case passes with `update pending`. Drafts and prereleases do not count. Release sequence gaps are allowed. The command reads the public GitHub API without a token only when files differ. A failed download or API request fails the check. It does not verify signatures; the House does that before serving a release.

`.github/workflows/watch.yml` runs the file and header checks every 15 minutes and the whole check, browser included, once an hour. It has only `contents: read` and publishes nothing. `npm test` covers the watcher with local servers and makes no outside request.

Two things can start a run:

- **GitHub's own schedule** (minutes 9, 24, 39 and 54 UTC, and minute 14 for the browser). GitHub did not start one scheduled run in the first four hours and twenty minutes after the schedule was set, on 2026-12-02, though it listed the workflow as active. Switching the workflow off and on did not help, and nor did moving the minutes. The cause is not known. `gh run list --event schedule` shows whether it has started since.
- **A timer outside GitHub.** A small Cloudflare Worker, kept in the project's infrastructure repository, asks GitHub's API to start a run at minutes 9, 24, 39 and 54, with the browser at minute 9. It holds one GitHub token that may only start workflows in this repository. If that token expires or the Worker stops, these runs stop and nothing says so.

A manual run from Actions works too, and opens the browser unless told otherwise.

A failed run is the alert: GitHub emails it. The mail goes to one person, and owning the repository does not make you that person. For a run started by hand or through the API it is whoever started it, which for the timer is the owner of its token. For a scheduled run GitHub sends it to "the user who initially created the workflow"; whoever later edits the cron line takes over, as does whoever switches a disabled workflow back on. That person needs email for failed Actions runs switched on in their own notification settings. Source: [Notifications for workflow runs](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs), read 2026-12-02.

GitHub can delay or drop scheduled runs, and it stops a public repository's schedules when "no repository activity has occurred in 60 days". Nothing alerts while the schedule is off. Source: [Events that trigger workflows, schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), read 2026-12-02.

The same command runs anywhere with the Node version in `.nvmrc`: `npm ci --ignore-scripts`, then `node tools/watch-production.js --no-browser`. It needs no token.
