#!/usr/bin/env bash
# El filtro corto antes de cada commit (menos de 1 min). Lo demás —coverage, build, smoke del arranque,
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

# La suite entera corre una sola vez por cambio, y es en CI. Acá, los tests que cambiaron y los que
# importan directo un .ts cambiado; si a un archivo lo importan más de TOPE tests, esos quedan para CI.
# `vitest related` no sirve: sigue los imports en cadena, y tocar `shared` o la base corría todo.
TOPE=12
tests_de_lo_que_cambio() {
  local cambiados pkg archivos archivo nombre directos tests
  cambiados="$({ git diff --name-only HEAD; git ls-files --others --exclude-standard; } |
    grep -E '\.(ts|tsx|mts)$' | sort -u || true)"
  for pkg in packages/shared packages/cardano apps/api apps/web; do
    archivos="$(printf '%s\n' "$cambiados" | grep "^$pkg/" | sed "s#^$pkg/##" || true)"
    tests=""
    # Lo que CI compara contra el router y no importa ningún archivo cambiado: una ruta nueva pide
    # `docs:api` y `docs:openapi` (`apps/api/CLAUDE.md` §Comandos).
    if [ "$pkg" = apps/api ] && printf '%s\n' "$cambiados" | grep -qE '^(apps/api/src|packages/shared/src)/'; then
      tests+="test/api-docs-freshness.test.ts"$'\n'"test/openapi-freshness.test.ts"$'\n'"test/catalogo-de-tools.test.ts"$'\n'"test/route-guards.test.ts"$'\n'
    fi
    [ -n "$archivos$tests" ] || continue
    while IFS= read -r archivo; do
      [ -n "$archivo" ] || continue
      case "$archivo" in
        *.spec.ts) continue ;; # los de Playwright
        *.test.ts | *.test.tsx)
          if [ -f "$pkg/$archivo" ]; then tests+="$archivo"$'\n'; fi
          continue
          ;;
      esac
      nombre="$(basename "$archivo" | sed -E 's/\.(ts|tsx|mts)$//; s/[][$.*^]/\\&/g')"
      directos="$(cd "$pkg" && grep -rlE "['\"][^'\"]*/$nombre(\.js)?['\"]" \
        --include='*.test.ts' --include='*.test.tsx' --exclude-dir=node_modules --exclude-dir=dist . |
        sed 's#^\./##' || true)"
      [ "$(printf '%s' "$directos" | grep -c '' || true)" -le "$TOPE" ] || continue
      tests+="$directos"$'\n'
    done <<< "$archivos"
    tests="$(printf '%s' "$tests" | sed '/^$/d' | sort -u)"
    [ -n "$tests" ] || continue
    echo "[$pkg] $(printf '%s\n' "$tests" | grep -c '') archivos de test"
    # Por stdin y con comillas: las rutas de TanStack llevan `$` en el nombre.
    (cd "$pkg" && printf '%s\n' "$tests" | tr '\n' '\0' | xargs -0 pnpm exec vitest run) || return 1
  done
}

paso "biome" pnpm lint:fix
paso "test IDs" pnpm testids
paso "typecheck" pnpm typecheck
paso "tests de lo que cambió" tests_de_lo_que_cambio
if [ -n "$(git status --porcelain -- contracts/)" ]; then
  paso "aiken" pnpm contracts:verify
fi
rm -f "$log"
