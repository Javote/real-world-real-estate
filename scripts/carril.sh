#!/usr/bin/env bash
# El worktree de una sesión en paralelo (CLAUDE.md §Sesiones en paralelo).
#
#   bash scripts/carril.sh abrir <nombre> <n>   n = 1, 2 o 3: la API en 8787+n*100, la web en 3000+n*100
#   bash scripts/carril.sh cerrar <nombre>      solo si no queda nada sin commitear ni sin pushear
#
# El checkout principal es de una sola sesión: dos en el mismo árbol se pisan (Biome reescribe todo,
# el typecheck ve lo que el otro tiene a medias). Cada carril tiene su árbol, sus puertos y su base.
set -euo pipefail

raiz="$(git -C "$(dirname "$0")/.." rev-parse --show-toplevel)"
accion="${1:-}"
nombre="${2:-}"
[[ "$nombre" =~ ^[a-z0-9-]+$ ]] || { echo "uso: $0 abrir <nombre> <n> | cerrar <nombre>" >&2; exit 2; }
dir="$raiz/.claude/worktrees/$nombre"
rama="carril/$nombre"

case "$accion" in
abrir)
  n="${3:-}"
  [[ "$n" =~ ^[1-3]$ ]] || { echo "n tiene que ser 1, 2 o 3 (corre los puertos n*100)" >&2; exit 2; }
  [ ! -e "$dir" ] || { echo "ya existe $dir" >&2; exit 1; }
  libre_gb=$(df -g / | awk 'NR==2 {print $4}')
  [ "$libre_gb" -ge 5 ] || { echo "quedan ${libre_gb} GB: un worktree son ~750 MB y el disco se llena en silencio" >&2; exit 1; }

  git -C "$raiz" fetch -q origin main
  git -C "$raiz" worktree add -q -b "$rama" "$dir" origin/main
  cd "$dir"
  pnpm install --frozen-lockfile --prefer-offline --reporter=silent

  api=$((8787 + n * 100))
  web=$((3000 + n * 100))
  # `WEB_ORIGIN` también: las passkeys se verifican contra él, y el default es el puerto 3000.
  grep -vE '^(PORT|WEB_ORIGIN)=' "$raiz/apps/api/.env" > apps/api/.env
  printf 'PORT=%s\nWEB_ORIGIN=http://localhost:%s\n' "$api" "$web" >> apps/api/.env
  printf 'WEB_PORT=%s\nAPI_ORIGIN=http://localhost:%s\n' "$web" "$api" > apps/web/.env

  (cd apps/api && pnpm -s db:migrate > /dev/null && pnpm -s db:seed > /dev/null)

  echo "carril $nombre listo en $dir"
  echo "  rama $rama sobre origin/main · API :$api · web :$web · base propia en apps/api/.data/"
  echo "  push: git pull --rebase origin main && git push origin HEAD:main"
  echo "  al terminar: bash scripts/carril.sh cerrar $nombre"
  ;;
cerrar)
  [ -d "$dir" ] || { echo "no existe $dir" >&2; exit 1; }
  if [ -n "$(git -C "$dir" status --porcelain)" ]; then
    echo "hay cambios sin commitear en $dir: no lo borro" >&2
    exit 1
  fi
  git -C "$raiz" fetch -q origin main
  if ! git -C "$raiz" merge-base --is-ancestor "$rama" origin/main; then
    echo "$rama tiene commits que no están en origin/main: pushealos antes" >&2
    exit 1
  fi
  git -C "$raiz" worktree remove --force "$dir"
  git -C "$raiz" branch -D "$rama" > /dev/null
  echo "carril $nombre cerrado"
  ;;
*)
  echo "uso: $0 abrir <nombre> <n> | cerrar <nombre>" >&2
  exit 2
  ;;
esac
