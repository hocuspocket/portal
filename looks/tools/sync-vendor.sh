#!/usr/bin/env bash
set -euo pipefail
looks_dir="$(cd "$(dirname "$0")/.." && pwd)"
starter_dir="${HOCUS_STARTER:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)/hocuspocket}"
python3 - "$starter_dir" "$looks_dir" <<'PY'
import hashlib, pathlib, re, shutil, sys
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
# Test-only source stays out of the site. Preserve sim-common.js unchanged.
test_vendor = dst / 'tools/vendor'
test_files = files + ['tools/sim-common.js']
test_files += [f'games/{game}/golden.json' for game in ('scarf-trick', 'curtain-call')]
test_lines = ['Starter commit: ' + head, 'Files copied from the working tree. SHA-256 records their exact bytes.']
for rel in sorted(test_files):
    target = test_vendor / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src / rel, target)
    test_lines.append(hashlib.sha256(target.read_bytes()).hexdigest() + '  ' + rel)
# sim-common reads this table from index.html. Copy only the table it needs.
html = (src / 'index.html').read_text()
match = re.search(r'const G = (\{[\s\S]*?\n  \});', html)
if not match:
    raise SystemExit('The starter font table was not found')
font = test_vendor / 'index.html'
font.write_text('<script>\nconst G = ' + match.group(1) + ';\n</script>\n')
test_lines.append(hashlib.sha256(font.read_bytes()).hexdigest() + '  index.html (font table only)')
test_lines.append('Font source SHA-256: ' + hashlib.sha256((src / 'index.html').read_bytes()).hexdigest() + '  index.html')
(test_vendor / 'SOURCE.txt').write_text('\n'.join(test_lines) + '\n')
PY
node "$looks_dir/tools/build-player.js" "$starter_dir"
printf 'ok vendor copied with SHA-256 manifest\n'
