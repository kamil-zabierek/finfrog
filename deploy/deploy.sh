#!/usr/bin/env bash
# Deploy FinFrog na serwerze: git pull (tylko fast-forward) + przebudowa stacku.
# Uruchamiany przez GitHub Actions jako wymuszona komenda klucza deploy
# (authorized_keys: command="/opt/finfrog/deploy/deploy.sh"), można też ręcznie.
#
# Nigdy nie rusza wolumenu z bazą (żadnego `down -v`) ani pliku .env.
# Całość siedzi w funkcji main, bo git pull może podmienić ten plik w trakcie działania.
set -euo pipefail

main() {
  local app_dir=/opt/finfrog
  local volume=finfrog_finfrog-data
  local expected="${SSH_ORIGINAL_COMMAND:-${1:-}}"

  cd "$app_dir"

  exec 9>/tmp/finfrog-deploy.lock
  flock -w 900 9 || { echo "!! Inny deploy trwa zbyt długo"; exit 1; }

  # Bez .env compose by nie wstał, a `make up` wygenerowałby nowy SECRET_KEY i hasło admina.
  [ -f .env ] || { echo "!! Brak $app_dir/.env – przerywam"; exit 1; }
  # Bez wolumenu compose utworzyłby pusty – lepiej się zatrzymać.
  docker volume inspect "$volume" >/dev/null 2>&1 \
    || { echo "!! Brak wolumenu $volume z bazą – przerywam"; exit 1; }

  if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "!! Lokalne zmiany w $app_dir – deploy wstrzymany, nic nie nadpisuję:"
    git status --short
    exit 1
  fi

  local before after
  before=$(git rev-parse HEAD)
  git fetch --prune origin main
  git merge --ff-only origin/main
  after=$(git rev-parse HEAD)
  echo ">> ${before:0:7} -> ${after:0:7}"

  if [[ "$expected" =~ ^[0-9a-f]{40}$ ]] && ! git merge-base --is-ancestor "$expected" HEAD; then
    echo "!! Commit $expected nie jest w origin/main na serwerze"; exit 1
  fi

  docker compose up -d --build

  local port
  port=$(grep -E '^APP_PORT=' .env | cut -d= -f2 || true)
  port=${port:-8080}
  for _ in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then
      echo ">> OK: aplikacja odpowiada ($(git log -1 --format='%h %s'))"
      docker image prune -f >/dev/null
      docker builder prune -f --filter until=168h >/dev/null
      return 0
    fi
    sleep 2
  done
  echo "!! Aplikacja nie odpowiada na /api/health po deployu"
  docker compose ps
  docker compose logs --tail=50
  exit 1
}

main "$@"
