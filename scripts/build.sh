#!/bin/bash
#
# Empaqueta la aplicacion en dist/.
#
#   scripts/build.sh          # usa el dist/ ya construido del submodulo
#   scripts/build.sh --deps   # construye antes el submodulo aeolus-wasm
#
# El componente (index.js, aeolus-processor.js, aeolus.wasm) se copia bajo
# dist/aeolus/, que es el baseUrl que app.js le pasa a AeolusEngine.create().

set -e

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

COMPONENT="vendor/aeolus-wasm"

if [ ! -f "$COMPONENT/package.json" ]; then
  echo "Falta el submodulo $COMPONENT. Ejecuta:" >&2
  echo "  git -c protocol.file.allow=always submodule update --init --recursive" >&2
  exit 1
fi

if [ "$1" = "--deps" ] || [ ! -f "$COMPONENT/dist/index.js" ]; then
  echo "==> construyendo el componente aeolus-wasm"
  ( cd "$COMPONENT" && scripts/build.sh )
fi

echo "==> empaquetando dist/"
rm -rf dist
mkdir -p dist/aeolus

cp "$COMPONENT/dist/index.js"             dist/aeolus/index.js
cp "$COMPONENT/dist/aeolus-processor.js"  dist/aeolus/aeolus-processor.js
cp "$COMPONENT/dist/aeolus.wasm"          dist/aeolus/aeolus.wasm

cp src/index.html dist/index.html
cp src/style.css  dist/style.css

# El id de build se le pasa al componente como `version`, que lo anade como ?v=
# al processor y al .wasm. Sin eso un navegador empareja un processor cacheado
# con un app.js nuevo y el desajuste parece "faltan funciones", no un error.
BUILD_ID="$(date +%Y%m%d%H%M%S)"
sed "s/__BUILD_ID__/$BUILD_ID/" src/app.js > dist/app.js

echo "build id: $BUILD_ID"
echo
find dist -type f -exec ls -lh {} \; | awk '{print $5"\t"$9}'
echo
echo "Sirvela con:  python3 -m http.server 8000 --directory dist"
