#!/usr/bin/env bash
# SPDX-License-Identifier: BSD-3-Clause
# Rebuilds programs/doom-runtime.tar.gz: the Freedoom game data (BSD-3-Clause) that doom plays by default, installed
# as /usr/share/games/doom/freedoom1.wad (a place the engine looks for a WAD) with Freedoom's license and credits in
# /usr/share/licenses/freedoom. The archive is the one pinned in programs/manifest.json; the WAD is not changed.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
SOURCES="$HERE/../../scripts/sources.mjs"
ARCHIVE=$(node "$SOURCES" fetch doom freedoom)
VERSION=$(node "$SOURCES" version doom freedoom)
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
unzip -q "$ARCHIVE" -d "$WORK/src"
ROOT=$WORK/root
mkdir -p "$ROOT/usr/share/games/doom" "$ROOT/usr/share/licenses/freedoom"
cp "$WORK/src/freedoom-$VERSION/freedoom1.wad" "$ROOT/usr/share/games/doom/"
cp "$WORK/src/freedoom-$VERSION/COPYING.txt" "$WORK/src/freedoom-$VERSION/CREDITS.txt" "$ROOT/usr/share/licenses/freedoom/"
tar --owner=0 --group=0 --numeric-owner --sort=name --mtime=@0 -C "$ROOT" -cf - . | gzip -9n > "$HERE/../../programs/doom-runtime.tar.gz"
ls -l "$HERE/../../programs/doom-runtime.tar.gz"
