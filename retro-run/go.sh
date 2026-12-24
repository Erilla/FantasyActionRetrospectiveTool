#!/bin/bash
# npm install here and at the root, and npm run build, first. CHROME=path, CHROME_FLAGS="--no-sandbox" where needed.
cd "$(dirname "$0")"; mkdir -p runs; exec node --import ../node_modules/tsx/dist/loader.mjs retro.mjs "$@"
