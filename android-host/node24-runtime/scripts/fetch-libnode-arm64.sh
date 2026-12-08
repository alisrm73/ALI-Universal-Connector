#!/usr/bin/env bash
set -euo pipefail

VERSION="24.22.1-0"
ARCHIVE="nodejs-mobile-android-${VERSION}.zip"
URL="https://github.com/fogtape/nodejs-mobile/releases/download/v${VERSION}/${ARCHIVE}"
EXPECTED_SHA256="d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250"

SCRIPT_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
PROJECT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
DEST="$PROJECT_DIR/libnode"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

command -v curl >/dev/null
command -v unzip >/dev/null
command -v sha256sum >/dev/null

printf 'Downloading pinned Node.js Mobile %s archive...\n' "$VERSION"
curl --fail --location --retry 3 --output "$WORK_DIR/$ARCHIVE" "$URL"
printf '%s  %s\n' "$EXPECTED_SHA256" "$WORK_DIR/$ARCHIVE" | sha256sum --check -

mkdir -p "$WORK_DIR/unpacked"
unzip -q "$WORK_DIR/$ARCHIVE" -d "$WORK_DIR/unpacked"

LIBNODE="$(find "$WORK_DIR/unpacked" -type f -path '*/arm64-v8a/libnode.so' -print -quit)"
NODE_HEADER="$(find "$WORK_DIR/unpacked" -type f -path '*/include/node/node.h' -print -quit)"
if [[ -z "$LIBNODE" || -z "$NODE_HEADER" ]]; then
    echo "Expected ARM64 libnode.so or include/node/node.h was not found." >&2
    exit 1
fi

mkdir -p "$DEST/bin/arm64-v8a" "$DEST/include"
cp "$LIBNODE" "$DEST/bin/arm64-v8a/libnode.so"
cp -R "$(dirname "$NODE_HEADER")" "$DEST/include/"
printf 'Verified Node.js Mobile %s ARM64 runtime staged at %s\n' "$VERSION" "$DEST"
printf 'Archive SHA-256: %s\n' "$EXPECTED_SHA256"
