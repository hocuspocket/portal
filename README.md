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
