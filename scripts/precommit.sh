#!/usr/bin/env bash
# El filtro corto antes de cada commit (unos 25 s). Lo demás —el coverage de la API, la web y cardano, build, smoke del arranque,
# audit, Semgrep y e2e— lo decide CI, y Render no despliega sin su verde (`checksPass`).
# Va antes del `git add`: Biome reescribe archivos.
#
# Imprime una línea por paso y, si uno falla, solo sus errores; el log entero queda en un archivo.
# Así nadie lo encadena con `| tail`, que se come el código de salida y deja pasar un rojo.
set -euo pipefail
cd "$(dirname "$0")/.."

logs="$(mktemp -d -t precommit)"

# Corre un paso, deja su log aparte e imprime su línea; si falla, también sus errores.
paso() {
  local nombre="$1" inicio=$SECONDS
  local log="$logs/${nombre// /-}.log"
  shift
  if "$@" > "$log" 2>&1; then
    echo "✓ $nombre ($((SECONDS - inicio)) s)"
  else
    echo "✗ $nombre ($((SECONDS - inicio)) s) — log completo: $log"
    grep -E "FAIL|×|ERROR|error|Error|✖" "$log" | grep -v "^\s*at " | tail -25 || true
    return 1
  fi
}

# La suite entera corre una sola vez por cambio, y es en CI. Acá, los tests que cambiaron y los que
# importan directo un .ts cambiado; si a un archivo lo importan más de TOPE tests, esos quedan para CI.
# `vitest related` no sirve: sigue los imports en cadena, y tocar `shared` o la base corría todo.
TOPE=12
tests_de_lo_que_cambio() {
  local pkg="$1" cambiados archivos archivo nombre directos tests=""
  cambiados="$({ git diff --name-only "${PRECOMMIT_DESDE:-HEAD}"; git ls-files --others --exclude-standard; } |
    grep -E '\.(ts|tsx|mts)$' | sort -u || true)"
  archivos="$(printf '%s\n' "$cambiados" | grep "^$pkg/" | sed "s#^$pkg/##" || true)"
  # Lo que CI compara contra el router y no importa ningún archivo cambiado: una ruta nueva pide
  # `docs:api` y `docs:openapi` (`apps/api/CLAUDE.md` §Comandos).
  if [ "$pkg" = apps/api ] && printf '%s\n' "$cambiados" | grep -qE '^(apps/api/src|packages/shared/src)/'; then
    tests+="test/api-docs-freshness.test.ts"$'\n'"test/openapi-freshness.test.ts"$'\n'"test/catalogo-de-tools.test.ts"$'\n'"test/route-guards.test.ts"$'\n'
    # Los que recorren `src/` como texto: no importan lo que revisan, y se eligen solos.
    tests+="$(cd "$pkg" && grep -l readdirSync test/*.test.ts | xargs grep -lE '"(\.\./)?src"')"$'\n'
  fi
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
  [ -n "$tests" ] || return 0
  echo "[$pkg] $(printf '%s\n' "$tests" | grep -c '') archivos de test"
  # Tres procesos: cada uno importa la app entera, y con más tardan más (medido) y le sacan CPU al resto.
  # Por stdin y con comillas: las rutas de TanStack llevan `$` en el nombre.
  (cd "$pkg" && printf '%s\n' "$tests" | tr '\n' '\0' | xargs -0 pnpm exec vitest run --maxWorkers=3)
}


# CI exige 100 de coverage en `shared`, y borrar un test puede dejar sin probar un archivo que no cambió:
# eso no lo ve ningún test elegido por archivo. La suite entera son segundos, así que va con coverage.
tests_de_shared() {
  [ -n "$(git diff --name-only "${PRECOMMIT_DESDE:-HEAD}" -- packages/shared)" ] ||
    [ -n "$(git ls-files --others --exclude-standard -- packages/shared)" ] || return 0
  pnpm --filter @plataforma/shared test:coverage --maxWorkers=3
}

# Lo mismo en la API: con un archivo borrado va la suite entera con coverage, que es lo que mira CI; sin
# borrados, los tests de lo que cambió.
tests_de_api() {
  if [ -n "$(git diff --name-only --diff-filter=D "${PRECOMMIT_DESDE:-HEAD}" -- apps/api/src apps/api/test)" ]; then
    pnpm --filter @plataforma/api test:coverage
  else
    tests_de_lo_que_cambio apps/api
  fi
}

# pnpm 9 con `--offline` o `--prefer-offline` le borra la lista `cpu` a paquetes que siguen en el
# lockfile, y el diff parece propio. Un paquete que se fue de verdad borra también su línea `os`.
lockfile_entero() {
  if git diff -U1 "${PRECOMMIT_DESDE:-HEAD}" -- pnpm-lock.yaml | grep -A1 '^-    cpu:' | grep '^     os:'; then
    echo "Error: pnpm-lock.yaml perdió una lista \`cpu\`: restaurala, o repetí el install sin --offline"
    return 1
  fi
}

# Primero Biome, que reescribe archivos; después, todo a la vez. El typecheck y los tests de la API y de
# la web leen el `dist` de `shared`, y lo esperan.
paso "biome" pnpm lint:fix

pids=()
paso "test IDs" pnpm testids & pids+=($!)
paso "lockfile" lockfile_entero & pids+=($!)
paso "tests y coverage de shared" tests_de_shared & pids+=($!)
paso "tests de cardano" tests_de_lo_que_cambio packages/cardano & pids+=($!)
if ! paso "build de shared" pnpm --filter @plataforma/shared build; then
  wait
  exit 1
fi
paso "typecheck" pnpm -r --parallel typecheck & pids+=($!)
paso "tests de api" tests_de_api & pids+=($!)
paso "tests de web" tests_de_lo_que_cambio apps/web & pids+=($!)
if [ -n "$(git status --porcelain -- contracts/)" ]; then
  paso "aiken" pnpm contracts:verify & pids+=($!)
fi

fallo=0
for pid in "${pids[@]}"; do wait "$pid" || fallo=1; done
[ $fallo = 0 ] || exit 1
rm -rf "${logs:?}"
echo "listo en $SECONDS s"
