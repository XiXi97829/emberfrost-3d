#!/usr/bin/env sh
# Emberfrost 3D - one-command launcher for macOS / Linux (port 8787)
set -e
cd "$(dirname "$0")"
[ -d node_modules ] || npm install
[ -f dist/index.html ] || npm run build
echo "Starting Emberfrost 3D at http://localhost:8787 ..."
(sleep 2; (command -v xdg-open >/dev/null 2>&1 && xdg-open http://localhost:8787) || (command -v open >/dev/null 2>&1 && open http://localhost:8787) || true) &
node server/index.mjs
