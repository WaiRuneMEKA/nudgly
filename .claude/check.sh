#!/usr/bin/env bash
# Fast check: typecheck, lint and unit tests. Exits 0 when everything passes.
# Works from a shell whose default Node.js is older than the one this project needs.
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

nvm_script="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
if [ -s "$nvm_script" ]; then
  # shellcheck disable=SC1090
  . "$nvm_script" --no-use
  nvm use --silent >/dev/null 2>&1
fi

# The lowest version that the installed test tools support.
if ! node -e 'const [a, b, c] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && (b > 22 || (b === 22 && c >= 2))) ? 0 : 1)' 2>/dev/null; then
  echo "Node.js 22.22.2 or newer is required (this project uses the version in .nvmrc)." >&2
  echo "Found: $(node --version 2>/dev/null || echo none). Run: nvm install" >&2
  exit 1
fi

npm run --silent check
