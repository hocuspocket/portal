#!/usr/bin/env bash
# Make the font the site serves from the font as its authors publish it.
#
# site/fonts/Commissioner.ttf is the whole family in one variable file: 729 KB,
# with Greek, Cyrillic and Vietnamese the pages never use. The site serves a
# Latin subset as WOFF2, about a seventh of that. Every axis is kept (weight,
# slant, FLAR, VOLM), and so are the layout features.
#
# Not part of the build: the result is committed, so the build needs no Python.
# Run it again only when the source font or the ranges change. Made with
# fonttools 4.63.0 and brotli. The licence (OFL 1.1, no reserved name) allows a
# subset under the same name; OFL.txt is served beside the font.
set -euo pipefail
cd "$(dirname "$0")/../site/fonts"
ranges='U+0020-007E,U+00A0-017F,U+2010-2027,U+2030,U+2032-2033,U+2039-203A,U+20AC,U+2122,U+2190-2193,U+2212'
pyftsubset Commissioner.ttf --output-file=Commissioner-latin.woff2 --flavor=woff2 \
  --unicodes="$ranges" --layout-features='*' --no-hinting --desubroutinize
ls -l Commissioner-latin.woff2
echo "unicode-range for the @font-face rule: $ranges"
