#!/usr/bin/env bash
# Copy a released firmware of the starter into vendor/firmware/, for the
# install page. Run by a person, like sync-starter.sh; the build fetches nothing.
#
#   tools/sync-firmware.sh [tag]      default: the starter's latest release
#
# For each board it downloads <board>.tar.gz, checks the attestation (signed by
# the starter's firmware.yml on main, on GitHub's runners, for the commit the
# tag names) and the archive's SHA256SUMS, then keeps the three files written to
# flash. vendor/firmware/firmware.json records the tag, the commit and every
# file's SHA-256 and flash offset; the install page checks the files against it
# in the visitor's browser before anything is written to a console.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo=hocuspocket/starter-esp32-s3
tag="${1:-$(gh release view -R "$repo" --json tagName -q .tagName)}"
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "not a release tag: $tag" >&2; exit 1; }
commit="$(gh api "repos/$repo/git/ref/tags/$tag" -q .object.sha)"
[[ $commit =~ ^[0-9a-f]{40}$|^[0-9a-f]{64}$ ]] || { echo "no commit for $tag" >&2; exit 1; }
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
boards=(es3n28p devkitc)
for board in "${boards[@]}"; do
    gh release download "$tag" -R "$repo" -p "$board.tar.gz" -D "$work"
    signed="$(gh attestation verify "$work/$board.tar.gz" -R "$repo" \
        --signer-workflow "$repo/.github/workflows/firmware.yml" --source-ref refs/heads/main \
        --deny-self-hosted-runners --format json -q '.[0].verificationResult.signature.certificate.sourceRepositoryDigest')"
    [[ $signed == "$commit" ]] || { echo "$board: the attestation names $signed, not $tag's $commit" >&2; exit 1; }
    mkdir "$work/$board"
    tar -xzf "$work/$board.tar.gz" -C "$work/$board" --no-same-owner --no-same-permissions
    (cd "$work/$board" && sha256sum --quiet -c SHA256SUMS)
done
python3 - "$root" "$work" "$tag" "$commit" "${boards[@]}" <<'PY'
import hashlib, json, pathlib, shutil, sys
root, work = map(pathlib.Path, sys.argv[1:3])
tag, commit, boards = sys.argv[3], sys.argv[4], sys.argv[5:]
vendor = root / 'vendor/firmware'
if vendor.exists():
    shutil.rmtree(vendor)
pin = {'repository': 'hocuspocket/starter-esp32-s3', 'release': tag, 'commit': commit, 'boards': {}}
for board in boards:
    src = work / board / 'firmware' / board
    manifest = json.loads((src / 'manifest.json').read_text())
    (build,) = manifest['builds']
    if build['chipFamily'] != 'ESP32-S3' or manifest['version'] != tag[1:]:
        raise SystemExit('%s: the manifest is not ESP32-S3 firmware %s' % (board, tag))
    parts = []
    for part in build['parts']:
        name = pathlib.PurePosixPath(part['path']).name
        if name not in ('bootloader.bin', 'partition-table.bin', 'hocuspocket.bin') or not isinstance(part['offset'], int):
            raise SystemExit('%s: unexpected part %r' % (board, part))
        target = vendor / board / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src / part['path'], target)
        parts.append({'file': name, 'offset': part['offset'], 'sha256': hashlib.sha256(target.read_bytes()).hexdigest(),
                      'bytes': target.stat().st_size})
    pin['boards'][board] = {'name': manifest['name'], 'parts': parts}
for name in ('LICENSE', 'NOTICE'):
    shutil.copyfile(work / boards[0] / name, vendor / name)
(vendor / 'firmware.json').write_text(json.dumps(pin, indent=2) + '\n')
print('ok vendor/firmware written for %s (%s)' % (tag, commit[:12]))
PY
