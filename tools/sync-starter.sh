#!/usr/bin/env bash
# Copy what the portal needs from a starter checkout, and pin the games.
#
# Writes vendor/starter/ (the console shim and font table the player is built
# from, the starter's licences, and test-only copies of the games) and
# games.json (the commit and the SHA-256 of every game file the site may play).
# The site itself ships no game: pages fetch them from GitHub at that commit.
#
#   HOCUS_STARTER   a starter-esp32-s3 checkout (default: ../hocuspocket)
#
# The checkout must be clean and its commit must be on GitHub, because that is
# where visitors' browsers will ask for the files.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
starter="${HOCUS_STARTER:-$root/../hocuspocket}"
python3 - "$starter" "$root" <<'PY'
import hashlib, json, pathlib, re, shutil, sys
src, root = map(pathlib.Path, sys.argv[1:])
vendor = root / 'vendor/starter'
GAME_FILES = ('assets.js', 'cart.json', 'game.js', 'tape.json')
# Read the commit without running git in the source repository.
gitdir = src / '.git'
if gitdir.is_file():
    gitdir = (src / gitdir.read_text().strip().removeprefix('gitdir: ')).resolve()
common = gitdir
if (gitdir / 'commondir').exists():
    common = (gitdir / (gitdir / 'commondir').read_text().strip()).resolve()
head = (gitdir / 'HEAD').read_text().strip()
if head.startswith('ref: '):
    ref = head[5:]
    if (common / ref).exists():
        head = (common / ref).read_text().strip()
    else:
        head = next(line.split()[0] for line in (common / 'packed-refs').read_text().splitlines() if line.endswith(' ' + ref))
if not re.fullmatch(r'[0-9a-f]{40}|[0-9a-f]{64}', head):
    raise SystemExit('Could not read the starter commit')
carts = json.loads((src / 'hocus.json').read_text())['carts']
files = ['runtime/console-shim.js', 'tools/sim-common.js', 'tools/carts.js', 'tools/clip.js', 'hocus.json', 'LICENSE', 'NOTICE']
files += [str(p.relative_to(src)) for p in sorted((src / 'LICENSES').rglob('*')) if p.is_file()]
files += ['games/%s/%s' % (g, n) for g in carts for n in GAME_FILES + ('golden.json',)]
if vendor.exists():
    shutil.rmtree(vendor)
lines = ['Starter commit: ' + head, 'Files copied from the working tree. SHA-256 records their exact bytes.',
         'Only runtime/console-shim.js, glyphs.json and the licences reach the site. games/ and tools/ are for the checks.']
for rel in sorted(files):
    target = vendor / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src / rel, target)
    lines.append(hashlib.sha256(target.read_bytes()).hexdigest() + '  ' + rel)
# The font table lives in the starter's web shell. The player needs it as data;
# the starter's simulator reads it from a page, so keep a page with only the table.
html = (src / 'index.html').read_text()
match = re.search(r'const G = (\{[\s\S]*?\n  \});', html)
if not match:
    raise SystemExit('The starter font table was not found')
(vendor / 'index.html').write_text('<script>\nconst G = ' + match.group(1) + ';\n</script>\n')
lines.append(hashlib.sha256((vendor / 'index.html').read_bytes()).hexdigest() + '  index.html (font table only)')
lines.append('Font source SHA-256: ' + hashlib.sha256((src / 'index.html').read_bytes()).hexdigest() + '  index.html')
(vendor / 'SOURCE.txt').write_text('\n'.join(lines) + '\n')
# The pin. Notes a person wrote for a game (how to play it) are kept across syncs.
pin_path = root / 'games.json'
old = json.loads(pin_path.read_text()) if pin_path.exists() else {'games': {}}
pin = {'repository': 'hocuspocket/starter-esp32-s3', 'commit': head, 'featured': old.get('featured', carts[0]), 'games': {}}
for g in carts:
    cart = json.loads((src / 'games' / g / 'cart.json').read_text())
    if cart.get('id') != g:
        raise SystemExit('cart.json of %s names another game' % g)
    pin['games'][g] = {
        'cart': cart,
        'help': old.get('games', {}).get(g, {}).get('help', ''),
        'files': {n: hashlib.sha256((src / 'games' / g / n).read_bytes()).hexdigest() for n in GAME_FILES},
    }
    # The tick its share picture shows, where a person chose one (tools/build-cards.js).
    if 'card' in old.get('games', {}).get(g, {}):
        pin['games'][g]['card'] = old['games'][g]['card']
# Games pinned from other repositories (tools/sync-arcade.sh) are kept as they are.
for g, entry in old.get('games', {}).items():
    if entry.get('repository') and g not in pin['games']:
        pin['games'][g] = entry
pin_path.write_text(json.dumps(pin, indent=2, ensure_ascii=False) + '\n')
print('ok vendor/starter and games.json written for starter commit ' + head[:12])
PY
node "$root/tools/glyphs.js"
