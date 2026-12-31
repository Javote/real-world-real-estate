#!/usr/bin/env bash
# El e2e contra una base recién sembrada y en puertos propios, sin tocar `dev.db` ni un `pnpm dev` abierto:
#
#   pnpm e2e:aislado <archivo o -g "TEST-ID"> [--project=mobile]     los argumentos son los de Playwright
#
# El anclaje es simulado. La base, los archivos subidos y los servidores se van al terminar. Lo que un
# test quiera dejar para mirar (capturas) va a `$E2E_SALIDA`, que sí queda y se imprime al final.
set -euo pipefail
cd "$(dirname "$0")/.."

api=8987
web=3200
for p in $api $web; do
  if lsof -nP -iTCP:$p -sTCP:LISTEN > /dev/null 2>&1; then
    echo "el puerto $p está ocupado: ¿hay otra corrida?" >&2
    exit 1
  fi
done

tmp="$(mktemp -d -t e2e)"
trap 'rm -rf "${tmp:?}"' EXIT
export E2E_SALIDA="${E2E_SALIDA:-$(mktemp -d -t e2e-salida)}"
export DATABASE_URL="file:$tmp/e2e.db" UPLOAD_DIR="$tmp/uploads" ANCHOR_MODE=simulated
export WEB_ORIGIN="http://localhost:$web" WEB_PORT=$web API_ORIGIN="http://localhost:$api"

(cd apps/api && pnpm -s db:migrate && pnpm -s db:seed) > "$tmp/seed.log" 2>&1 || { tail -20 "$tmp/seed.log" >&2; exit 1; }

estado=0
(cd apps/web && pnpm exec playwright test "$@") || estado=$?
if [ -n "$(ls -A "$E2E_SALIDA")" ]; then echo "salida: $E2E_SALIDA"; else rmdir "$E2E_SALIDA"; fi
exit $estado
