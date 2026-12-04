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

# Los tests que importan un .ts cambiado (staged, sin stagear o nuevo), paquete por paquete. Un
# package.json o un config no disparan la suite entera: eso, y coverage, lo corre CI una vez.
tests_de_lo_que_cambio() {
  local cambiados pkg archivos
  cambiados="$({ git diff --name-only HEAD; git ls-files --others --exclude-standard; } |
    grep -E '\.(ts|tsx|mts)$' | sort -u || true)"
  for pkg in packages/shared packages/cardano apps/api apps/web; do
    archivos="$(printf '%s\n' "$cambiados" | grep "^$pkg/" | sed "s#^$pkg/##" || true)"
    [ -n "$archivos" ] || continue
    # shellcheck disable=SC2086
    (cd "$pkg" && pnpm exec vitest related --run --passWithNoTests $archivos) || return 1
  done
}

paso "biome" pnpm lint:fix
paso "typecheck" pnpm typecheck
paso "tests de lo que cambió" tests_de_lo_que_cambio
if [ -n "$(git status --porcelain -- contracts/)" ]; then
  paso "aiken" pnpm contracts:verify
fi
rm -f "$log"
