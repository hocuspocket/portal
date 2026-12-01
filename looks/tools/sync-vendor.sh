#!/usr/bin/env bash
set -euo pipefail
looks_dir="$(cd "$(dirname "$0")/.." && pwd)"
starter_dir="${HOCUS_STARTER:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)/hocuspocket}"
python3 - "$starter_dir" "$looks_dir" <<'PY'
import hashlib, pathlib, shutil, sys
src, dst = map(pathlib.Path, sys.argv[1:])
vendor = dst / 'shared/vendor'
files = ['runtime/console-shim.js', 'LICENSE', 'NOTICE']
files += [f'games/{game}/{name}' for game in ('scarf-trick', 'curtain-call') for name in ('assets.js', 'game.js', 'cart.json', 'tape.json')]
files += [str(p.relative_to(src)) for p in sorted((src / 'LICENSES').rglob('*')) if p.is_file()]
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
lines = ['Starter commit: ' + head, 'Files copied from the working tree. SHA-256 records their exact bytes.']
for rel in sorted(files):
    target = vendor / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src / rel, target)
    lines.append(hashlib.sha256(target.read_bytes()).hexdigest() + '  ' + rel)
# The glyphs are embedded in the bundle, not another vendored source file.
lines.append('Font source SHA-256: ' + hashlib.sha256((src / 'index.html').read_bytes()).hexdigest() + '  index.html')
(vendor / 'SOURCE.txt').write_text('\n'.join(lines) + '\n')
PY
node "$looks_dir/tools/build-player.js" "$starter_dir"
printf 'ok vendor copied with SHA-256 manifest\n'
