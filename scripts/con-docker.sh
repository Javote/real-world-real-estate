#!/usr/bin/env bash
# Corre un comando con Docker andando y deja la máquina como estaba:
#
#   bash scripts/con-docker.sh <comando> [args…]
#
# Si Docker ya respondía, no lo toca. Si no, lo abre, corre el comando y lo cierra del todo. Lo usan
# `test:s3` y `test:yaci`: no hace falta abrirlo ni cerrarlo a mano, y para varias pruebas seguidas
# conviene una sola llamada (`con-docker.sh bash -c "a && b"`): cada apertura cuesta ~20 s.
#
# Pregunta por el socket y no con `docker info`, que se cuelga sin límite si Docker está a medio abrir.
set -uo pipefail
[ $# -gt 0 ] || { echo "uso: $0 <comando> [args…]" >&2; exit 2; }

responde() {
  local s
  for s in "$HOME/.docker/run/docker.sock" /var/run/docker.sock; do
    [ -S "$s" ] && [ "$(curl -s -m 2 --unix-socket "$s" http://d/_ping 2> /dev/null)" = OK ] && return 0
  done
  return 1
}
abierta() { pgrep -f '^/Applications/Docker\.app/' > /dev/null; }
# hasta <segundos> <condición…>
hasta() {
  local fin=$((SECONDS + $1))
  shift
  until "$@"; do
    [ $SECONDS -lt $fin ] || return 1
    sleep 1
  done
}
cerrada() { ! abierta; }

if responde; then
  exec "$@"
fi
if [ "$(uname)" != Darwin ]; then
  echo "Docker no responde: levantá el daemon." >&2
  exit 1
fi
if abierta; then
  # A medio abrir o a medio cerrar: abrirlo ahora lo deja trabado. Se espera a que se decida.
  hasta 40 eval 'responde || cerrada'
  responde && exec "$@"
  if abierta; then
    echo "Docker Desktop está abierto y no responde. Cerralo y repetí el comando." >&2
    exit 1
  fi
fi

cerrar() {
  docker desktop stop --timeout 60 > /dev/null 2>&1
  hasta 30 cerrada || echo "AVISO: Docker Desktop quedó abierto." >&2
}
trap cerrar EXIT
echo "[docker] abriendo Docker Desktop…"
# macOS descarta la orden de abrir si la app se está terminando de cerrar: si no arrancó, se repite.
arrancar() {
  responde && return 0
  # `open` le pasa este entorno a la app, y con el de `pnpm` Docker abre pero no levanta el motor.
  abierta || env -i HOME="$HOME" USER="${USER:-}" PATH=/usr/bin:/bin:/usr/sbin:/sbin open -ga Docker
  sleep 2
  return 1
}
hasta 90 arrancar || { echo "Docker Desktop no respondió en 90 s." >&2; exit 1; }
"$@"
