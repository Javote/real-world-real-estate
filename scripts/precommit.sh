#!/usr/bin/env bash
# El filtro corto antes de cada commit (~1-2 min). Lo demás —coverage, build, smoke del arranque,
# audit, Semgrep y e2e— lo decide CI, y Render no despliega sin su verde (`checksPass`).
# Va antes del `git add`: Biome reescribe archivos.
#
# Imprime una línea por paso y, si uno falla, solo sus errores; el log entero queda en un archivo.
# Así nadie lo encadena con `| tail`, que se come el código de salida y deja pasar un rojo.
set -euo pipefail
cd "$(dirname "$0")/.."

log="$(mktemp -t precommit)"

paso() {
  local nombre="$1"
  shift
  local inicio=$SECONDS
  if "$@" >> "$log" 2>&1; then
    echo "✓ $nombre ($((SECONDS - inicio)) s)"
  else
    echo "✗ $nombre ($((SECONDS - inicio)) s) — log completo: $log"
    grep -E "FAIL|×|error|Error|✖" "$log" | grep -v "^\s*at " | tail -25
    exit 1
  fi
}

paso "biome" pnpm lint:fix
paso "typecheck" pnpm typecheck
# Solo los tests de lo que cambió respecto de HEAD, sin coverage: el umbral lo mide CI.
paso "tests de lo que cambió" pnpm -r run test --changed --passWithNoTests
if [ -n "$(git status --porcelain -- contracts/)" ]; then
  paso "aiken" pnpm contracts:verify
fi
rm -f "$log"
