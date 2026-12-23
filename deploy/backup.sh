#!/usr/bin/env bash
# Backup bazy FinFrog na serwerze: spójna kopia SQLite → gzip → strych (backup Mikrusa).
# Uruchamiany z crona (/etc/cron.d/finfrog-backup), można też ręcznie.
#
# Lokalnie (/var/backups/finfrog) zostaje KEEP_LOCAL najnowszych kopii.
# Na strychu (ssh alias `strych` z /root/.ssh/config, katalog ~/finfrog):
#   daily/   – KEEP_DAILY najnowszych kopii,
#   monthly/ – pierwsza kopia z każdego miesiąca, KEEP_MONTHLY najnowszych.
# Rotacja liczy pliki, nie wiek – gdy backup przestanie działać, stare kopie nie znikną.
# Całość siedzi w funkcji main, bo deploy (git pull) może podmienić ten plik w trakcie działania.
set -euo pipefail

main() {
  local app_dir=/opt/finfrog
  local local_dir=/var/backups/finfrog
  local remote=strych remote_dir=finfrog
  local keep_local=7 keep_daily=30 keep_monthly=12

  export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
  umask 077 # w bazie są dane finansowe
  cd "$app_dir"

  # Ten sam lock co deploy.sh – backup nie trafi w przebudowę kontenerów.
  exec 9>/tmp/finfrog-deploy.lock
  flock -w 900 9 || { log "!! Deploy trwa zbyt długo – backup pominięty"; exit 1; }

  local stamp name tmp
  stamp=$(date +%Y%m%d-%H%M%S)
  name="finfrog-$stamp.db.gz"
  mkdir -p "$local_dir"
  tmp=$(mktemp "$local_dir/.tmp.XXXXXX")
  trap 'rm -f "${tmp:-}"' EXIT

  # sqlite3.backup() daje spójną kopię także przy zapisach w trakcie; potem integrity_check.
  docker compose exec -T backend python - <<'PY'
import sqlite3, sys
src = sqlite3.connect("/data/finfrog.db")
dst = sqlite3.connect("/tmp/backup.db")
src.backup(dst)
result = dst.execute("PRAGMA integrity_check").fetchone()[0]
dst.close()
if result != "ok":
    sys.exit(f"integrity_check: {result}")
PY
  docker compose exec -T backend sh -c 'cat /tmp/backup.db && rm -f /tmp/backup.db' | gzip -9 > "$tmp"
  gzip -t "$tmp"
  mv "$tmp" "$local_dir/$name"
  log ">> Kopia lokalna: $local_dir/$name ($(du -h "$local_dir/$name" | cut -f1))"

  prune "$local_dir" "$keep_local"

  local ssh_opts=(-o BatchMode=yes -o ConnectTimeout=20 -o LogLevel=ERROR)
  ssh "${ssh_opts[@]}" "$remote" "mkdir -p $remote_dir/daily $remote_dir/monthly"
  rsync -t -e "ssh ${ssh_opts[*]}" "$local_dir/$name" "$remote:$remote_dir/daily/$name"

  # Na strychu: kopia miesięczna (jeśli jeszcze nie ma z tego miesiąca) i rotacja.
  ssh "${ssh_opts[@]}" "$remote" bash -s -- "$remote_dir" "$name" "${stamp:0:6}" \
      "$keep_daily" "$keep_monthly" <<'SH'
set -euo pipefail
dir=$1 name=$2 month=$3 keep_daily=$4 keep_monthly=$5
cd "$dir"
monthly="monthly/finfrog-$month.db.gz"
[ -e "$monthly" ] || { cp -p "daily/$name" "$monthly"; echo ">> Kopia miesięczna: $monthly"; }
for spec in "daily $keep_daily" "monthly $keep_monthly"; do
  set -- $spec
  ls -1 "$1" | grep -E '^finfrog-[0-9-]+\.db\.gz$' | sort | head -n "-$2" | sed "s|^|$1/|" | xargs -r rm -f --
done
echo ">> Strych: $(ls -1 daily | wc -l) dziennych, $(ls -1 monthly | wc -l) miesięcznych, $(du -sh . | cut -f1)"
SH
  log ">> OK: $name na strychu"
}

log() { echo "$(date '+%F %T') $*"; }

# Zostawia $2 najnowszych plików finfrog-*.db.gz w katalogu $1.
prune() {
  find "$1" -maxdepth 1 -name 'finfrog-*.db.gz' -printf '%f\n' | sort | head -n "-$2" \
    | while read -r f; do rm -f -- "$1/$f"; done
}

main "$@"
