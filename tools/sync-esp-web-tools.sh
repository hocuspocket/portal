#!/usr/bin/env bash
# Copy ESP Web Tools (the install button and the flasher behind it) into
# vendor/esp-web-tools/, for the install page. Run by a person; the build
# fetches nothing.
#
#   tools/sync-esp-web-tools.sh [version]     default: the version in SOURCE.txt
#
# Keeps the package's self-contained web build (dist/web), its licence, and the
# licence files of the packages that build bundles, found by installing the same
# version's production dependencies. npm checks the tarball against the
# registry's integrity record; SOURCE.txt records that record and every file's
# SHA-256.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
vendor="$root/vendor/esp-web-tools"
version="${1:-$(sed -n 's/^Version: //p' "$vendor/SOURCE.txt" 2>/dev/null)}"
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "usage: $0 <version>" >&2; exit 2; }
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cd "$work"
printf '{"private":true}\n' > package.json
npm install --ignore-scripts --omit=dev --no-audit --no-fund --silent "esp-web-tools@$version"
pkg="$work/node_modules/esp-web-tools"
[[ $(node -p "require('$pkg/package.json').version") == "$version" ]] || { echo "npm installed another version" >&2; exit 1; }
integrity="$(node -p "require('$work/package-lock.json').packages['node_modules/esp-web-tools'].integrity")"
rm -rf -- "$vendor"
mkdir -p "$vendor/web" "$vendor/licences"
cp "$pkg"/dist/web/*.js "$vendor/web/"
cp "$pkg/LICENSE" "$vendor/LICENSE.txt"
# The bundled packages' licences, one file each, named after the package.
node - "$work" "$vendor/licences" <<'JS'
const fs = require('node:fs'), path = require('node:path');
const [work, out] = process.argv.slice(2);
const lock = JSON.parse(fs.readFileSync(path.join(work, 'package-lock.json'), 'utf8'));
const lines = [];
for (const [at, meta] of Object.entries(lock.packages)) {
  if (!at || at === 'node_modules/esp-web-tools') continue;
  const dir = path.join(work, at), name = at.replace(/^.*node_modules\//, '');
  const file = fs.readdirSync(dir).find(f => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
  if (!meta.license) throw new Error(name + ' ' + meta.version + ' declares no licence');
  if (file) fs.copyFileSync(path.join(dir, file), path.join(out, name.replace(/^@/, '').replace('/', '__') + '.txt'));
  lines.push(name + ' ' + meta.version + ' (' + meta.license + (file ? ')' : ', declared; the package ships no licence file)'));
}
fs.writeFileSync(path.join(out, 'PACKAGES.txt'), 'Packages the ESP Web Tools web build bundles, as npm resolved them when it was copied:\n' + lines.sort().join('\n') + '\n');
JS
{
    echo "Version: $version"
    echo "Integrity: $integrity"
    echo 'From npm: esp-web-tools, dist/web unchanged. SHA-256 of each file:'
    (cd "$vendor" && find . -type f ! -name SOURCE.txt | LC_ALL=C sort | sed 's#^\./##' | xargs sha256sum)
} > "$vendor/SOURCE.txt"
echo "ok vendor/esp-web-tools written for esp-web-tools $version"
