#!/bin/bash
#
# Packages the application into dist/.
#
#   scripts/build.sh          # uses the submodule dist/ already built
#   scripts/build.sh --deps   # builds the aeolus-wasm submodule first
#
# The component (index.js, aeolus-processor.js, aeolus.wasm) is copied under
# dist/aeolus/, which is the baseUrl app.js passes to AeolusEngine.create().

set -e

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

COMPONENT="vendor/aeolus-wasm"

if [ ! -f "$COMPONENT/package.json" ]; then
  echo "Missing submodule $COMPONENT. Run:" >&2
  echo "  git -c protocol.file.allow=always submodule update --init --recursive" >&2
  exit 1
fi

if [ "$1" = "--deps" ] || [ ! -f "$COMPONENT/dist/index.js" ]; then
  echo "==> building the aeolus-wasm component"
  ( cd "$COMPONENT" && scripts/build.sh )
fi

echo "==> packaging dist/"
rm -rf dist
mkdir -p dist/aeolus

cp "$COMPONENT/dist/index.js"             dist/aeolus/index.js
cp "$COMPONENT/dist/aeolus-processor.js"  dist/aeolus/aeolus-processor.js
cp "$COMPONENT/dist/aeolus.wasm"          dist/aeolus/aeolus.wasm

cp src/index.html dist/index.html
cp src/style.css  dist/style.css

# The build id is passed to the component as `version`, which appends it as
# ?v= to the processor and the .wasm. Without it a browser pairs a cached
# processor with a fresh app.js and the mismatch looks like "missing engine
# functions", not like an error.
BUILD_ID="$(date +%Y%m%d%H%M%S)"
sed "s/__BUILD_ID__/$BUILD_ID/" src/app.js > dist/app.js

echo "build id: $BUILD_ID"
echo
find dist -type f -exec ls -lh {} \; | awk '{print $5"\t"$9}'
echo
echo "Serve it with:  python3 -m http.server 8000 --directory dist"
