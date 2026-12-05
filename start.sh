#!/usr/bin/env bash
# Učitelj — start on Linux (and macOS). Run in a terminal: ./start.sh
# Finds Node.js 20.10+ (or downloads a private copy into .ucitelj/node), then opens the launcher.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0" 2>/dev/null || echo "$0")")"

NODE_VERSION="22.21.1"
PORTABLE="$PWD/.ucitelj/node"

node_ok() {
  command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 &&
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>20||(a===20&&b>=10)?0:1)' 2>/dev/null
}

[ -x "$PORTABLE/bin/node" ] && export PATH="$PORTABLE/bin:$PATH"

if ! node_ok; then
  echo
  if command -v node >/dev/null 2>&1 && ! command -v npm >/dev/null 2>&1; then
    echo "  Node.js is installed but npm is missing."
  elif command -v node >/dev/null 2>&1; then
    echo "  Node.js $(node -v) is too old; Učitelj needs 20.10 or newer."
  else
    echo "  Node.js was not found."
  fi
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) ARCH="linux-x64" ;;
    Linux-aarch64 | Linux-arm64) ARCH="linux-arm64" ;;
    Darwin-x86_64) ARCH="darwin-x64" ;;
    Darwin-arm64) ARCH="darwin-arm64" ;;
    *) echo "  Unsupported system $(uname -sm). Install Node.js 20.10+ yourself: https://nodejs.org"; exit 1 ;;
  esac
  REPLY="y"
  if [ -t 0 ]; then
    read -r -p "  Download a private copy of Node.js $NODE_VERSION (~30 MB) into .ucitelj/node? [Y/n] " REPLY || REPLY="y"
  fi
  case "${REPLY:-y}" in
    [nN]*) echo "  Install Node.js 20.10+ (see docs/SETUP-LINUX.md) and run ./start.sh again."; exit 1 ;;
  esac
  FILE="node-v$NODE_VERSION-$ARCH.tar.gz"
  BASE="https://nodejs.org/dist/v$NODE_VERSION"
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  fetch() {
    if command -v curl >/dev/null 2>&1; then curl -fL --progress-bar -o "$2" "$1"
    elif command -v wget >/dev/null 2>&1; then wget -q --show-progress -O "$2" "$1"
    else echo "  Neither curl nor wget is installed (sudo apt install curl)."; exit 1
    fi
  }
  echo "  Downloading $FILE…"
  fetch "$BASE/$FILE" "$TMP/$FILE"
  fetch "$BASE/SHASUMS256.txt" "$TMP/SHASUMS256.txt"
  EXPECTED="$(grep " $FILE\$" "$TMP/SHASUMS256.txt" | cut -d' ' -f1)"
  if command -v sha256sum >/dev/null 2>&1; then ACTUAL="$(sha256sum "$TMP/$FILE" | cut -d' ' -f1)"
  else ACTUAL="$(shasum -a 256 "$TMP/$FILE" | cut -d' ' -f1)"; fi
  if [ -z "$EXPECTED" ] || [ "$EXPECTED" != "$ACTUAL" ]; then
    echo "  Checksum mismatch for $FILE — download aborted."; exit 1
  fi
  rm -rf "$PORTABLE"
  mkdir -p "$PORTABLE"
  tar -xzf "$TMP/$FILE" -C "$PORTABLE" --strip-components=1
  export PATH="$PORTABLE/bin:$PATH"
  echo "  Node.js $(node -v) installed in .ucitelj/node"
fi

set +e
node scripts/launcher/launcher.mjs "$@"
CODE=$?
if [ $CODE -ne 0 ] && [ -t 0 ]; then
  echo
  read -r -p "  The launcher stopped with an error (code $CODE). Press Enter to close… " _ || true
fi
exit $CODE
