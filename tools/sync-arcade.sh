#!/usr/bin/env bash
# Pin the games of the Hocus Pocket arcade (hocuspocket/arcade) in games.json.
#
# Reads a checkout of the arcade and writes, for each game its hocus.json lists,
# an entry naming the repository, the commit and the SHA-256 of every file the
# portal's player is handed: the scripts, the banks and the media its cart.json
# lists, besides assets.js, cart.json, game.js and tape.json. Nothing is copied:
# the checks and the cards read the files from a checkout at that commit
# (tools/fetch-sources.sh), and visitors' browsers fetch them from GitHub.
# Entries from the starter are kept as they are.
#
#   HOCUS_ARCADE   an arcade checkout (default: ../arcade)
#
# The checkout must be clean and its commit must be on GitHub.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
arcade="${HOCUS_ARCADE:-$root/../arcade}"
[[ -z "$(git -C "$arcade" status --porcelain)" ]] || { echo "the arcade checkout has changes; commit them first" >&2; exit 1; }
commit="$(git -C "$arcade" rev-parse HEAD)"
python3 - "$arcade" "$root" "$commit" <<'PY'
import hashlib, json, pathlib, re, sys
src, root = map(pathlib.Path, sys.argv[1:3])
commit = sys.argv[3]
REPO = 'hocuspocket/arcade'
if not re.fullmatch(r'[0-9a-f]{40}|[0-9a-f]{64}', commit):
    raise SystemExit('Could not read the arcade commit')
# The player runs the starter's console shim and font table: the arcade's must be the same bytes.
starter_shim = (root / 'vendor/starter/runtime/console-shim.js').read_bytes()
if (src / 'runtime/console-shim.js').read_bytes() != starter_shim:
    raise SystemExit("the arcade's runtime/console-shim.js is not the starter's: the player could not run its games as it does")
manifest = json.loads((src / 'hocus.json').read_text())
canvas = set(manifest.get('canvas', []))
pin_path = root / 'games.json'
pin = json.loads(pin_path.read_text())
games = {k: v for k, v in pin['games'].items() if v.get('repository') != REPO}
NAME = re.compile(r'^[a-z0-9][a-z0-9_-]*(/[a-z0-9][a-z0-9._-]*)*\.[a-z0-9]+$')
for g in manifest['carts']:
    if g in games:
        raise SystemExit('%s is a game in the starter as well' % g)
    folder = src / 'games' / g
    cart = json.loads((folder / 'cart.json').read_text())
    if cart.get('id') != g:
        raise SystemExit('cart.json of %s names another game' % g)
    for key in ('title', 'tagline', 'by', 'made_with', 'license'):
        if not cart.get(key):
            raise SystemExit('cart.json of %s has no %s' % (g, key))
    x = cart.get('files', {})
    names = [n for n in ('assets.js', 'cart.json', 'game.js', 'tape.json') if (folder / n).exists()]
    names += x.get('scripts', []) + x.get('load', []) + x.get('media', [])
    for n in names:
        if not NAME.match(n) or '..' in n:
            raise SystemExit('%s: bad file name %s' % (g, n))
    if g not in canvas and not (folder / 'golden.json').exists():
        raise SystemExit('%s has no golden.json' % g)
    old = pin['games'].get(g, {})
    entry = {'repository': REPO, 'commit': commit, 'cart': cart, 'help': old.get('help', ''),
             'files': {n: hashlib.sha256((folder / n).read_bytes()).hexdigest() for n in names}}
    if g in canvas:
        entry['canvas'] = True
    # The tick its share picture shows, where a person chose one (tools/build-cards.js).
    if 'card' in old:
        entry['card'] = old['card']
    games[g] = entry
pin['games'] = games
pin_path.write_text(json.dumps(pin, indent=2, ensure_ascii=False) + '\n')
print('ok games.json pins %d arcade games at %s' % (len(manifest['carts']), commit[:12]))
PY
