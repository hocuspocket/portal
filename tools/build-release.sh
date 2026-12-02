#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export RELEASE="${RELEASE:-r0}"
export SEQUENCE="${SEQUENCE:-0}"
COMMIT="${COMMIT:-$(git rev-parse HEAD)}"
COMMIT_TIME="${COMMIT_TIME:-$(git show -s --format=%ct "$COMMIT")}"
export COMMIT COMMIT_TIME
node tools/build-release.js prepare
find out/site -mindepth 1 -printf '%P\0' | LC_ALL=C sort -z |
  tar --create --format=ustar --sort=name --mtime="@$COMMIT_TIME" \
    --owner=0 --group=0 --numeric-owner --directory=out/site \
    --no-recursion --null --verbatim-files-from --files-from=- |
  gzip -n > out/portal.tar.gz
node tools/build-release.js manifest
node tools/check-release.js out
