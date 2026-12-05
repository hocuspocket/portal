#!/usr/bin/env bash
# Check out each repository games.json pins a game from, at the pinned commit,
# into sources/<name>/ (or $HOCUS_SOURCES/<name>/), for the checks and the cards.
# The starter's games are in vendor/starter and need nothing here. Fetches the
# one commit, no history. A checkout already at the commit is left alone.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
dest="${HOCUS_SOURCES:-$root/sources}"
mkdir -p "$dest"
node -e '
const pin = require(process.argv[1]), seen = new Map();
for (const g of Object.values(pin.games)) if (g.repository) {
  if (seen.has(g.repository) && seen.get(g.repository) !== g.commit) throw new Error(g.repository + " is pinned at two commits");
  seen.set(g.repository, g.commit);
}
for (const [r, c] of seen) console.log(r + " " + c);
' "$root/games.json" | while read -r repo commit; do
    [[ $repo =~ ^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$ && $commit =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ ]] || { echo "bad pin: $repo $commit" >&2; exit 1; }
    dir="$dest/${repo#*/}"
    if [[ -d $dir/.git ]] && [[ $(git -C "$dir" rev-parse HEAD 2>/dev/null) == "$commit" ]]; then
        echo "ok $repo already at ${commit:0:12}"; continue
    fi
    rm -rf -- "$dir"
    format=sha1; [[ ${#commit} == 64 ]] && format=sha256
    git init -q --object-format="$format" "$dir"
    git -C "$dir" fetch -q --depth 1 "https://github.com/$repo.git" "$commit"
    git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
    [[ $(git -C "$dir" rev-parse HEAD) == "$commit" ]] || { echo "$repo: fetched another commit" >&2; exit 1; }
    echo "ok $repo checked out at ${commit:0:12}"
done
