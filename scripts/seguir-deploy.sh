#!/usr/bin/env bash
# Después de un push: CI hasta el final y los cuatro servicios de Render hasta `live` con ese commit
# (el checklist de `specs/RUNBOOK-deploy.md` §2). Solo mira: no crea ni cancela ningún deploy.
#
#   bash scripts/seguir-deploy.sh [sha]     sin sha, el último commit de origin/main
#
# Sale con 0 solo si los cuatro quedaron `live`.
set -euo pipefail
cd "$(dirname "$0")/.."

sha="$(git rev-parse "${1:-origin/main}")"
apis="https://propnexus-api.onrender.com https://propnexus-api-mainnet.onrender.com"
servicios="propnexus-api propnexus-web propnexus-api-mainnet propnexus-web-mainnet"

# GitHub tarda unos segundos en crear la corrida de un push.
corrida=""
for _ in $(seq 12); do
  corrida="$(gh run list --workflow ci.yml --commit "$sha" --limit 1 --json databaseId -q '.[].databaseId')"
  [ -n "$corrida" ] && break
  sleep 5
done
[ -n "$corrida" ] || { echo "no hay corrida de CI para $sha" >&2; exit 1; }

if ! gh run watch "$corrida" --exit-status > /dev/null; then
  echo "CI en rojo: $corrida" >&2
  # Sin colores ni las columnas de job, paso y hora; y sin los `error` que los tests imprimen a propósito.
  gh run view "$corrida" --log-failed | sed -E $'s/(\x1b|\\^\\[)\\[[0-9;]*m//g' | cut -f3- | cut -d' ' -f2- |
    grep -E "^ *(FAIL|×|✗)|AssertionError|does not meet|error TS|##\[error\]" | sort -u | cut -c1-300 | head -30 >&2 || true
  exit 1
fi
echo "CI verde: $corrida"

ids="$(render services list -o json | SERVICIOS="$servicios" python3 -c '
import json, os, sys
por_nombre = {s["name"]: s["id"] for s in (x.get("service", x) for x in json.load(sys.stdin)) if "name" in s}
for n in os.environ["SERVICIOS"].split():
    print(n, por_nombre[n])')"

estado_de() {
  render deploys list "$1" -o json | SHA="$sha" python3 -c '
import json, os, sys
deploys = (x.get("deploy", x) for x in json.load(sys.stdin))
print(next((d["status"] for d in deploys if (d.get("commit") or {}).get("id") == os.environ["SHA"]), "sin-deploy"))'
}

# Las dos APIs en cada vuelta: el plan gratis duerme a los 15 min sin pedidos y cuelga el deploy en curso.
for _ in $(seq 40); do
  for api in $apis; do curl -s -m 10 -o /dev/null "$api/health" || true; done
  linea="" vivos=0
  while read -r nombre id; do
    estado="$(estado_de "$id")" || estado="sin-respuesta"
    linea+=" $nombre=$estado"
    case "$estado" in
      live) vivos=$((vivos + 1)) ;;
      deactivated) echo "un commit posterior ya reemplazó a $sha:$linea" >&2; exit 1 ;;
      *failed | canceled) echo "el deploy no salió:$linea" >&2; exit 1 ;;
    esac
  done <<< "$ids"
  if [ "$vivos" = 4 ]; then echo "live en los cuatro:$linea"; exit 0; fi
  sleep 15
done
echo "no terminó a tiempo:$linea" >&2
exit 1
