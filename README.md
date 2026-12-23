# FinFrog

Prosta aplikacja do śledzenia aktywów: konfigurowalne zakładki (Złoto, IKE, Vienna Life…) z rekordami.

- **backend** – Python + FastAPI + SQLite (baza w wolumenie `finfrog-data`)
- **frontend** – React (Vite), serwowany przez nginx, który przekazuje `/api` do backendu

## Start

```bash
make up
```

Przy pierwszym uruchomieniu powstaje `.env` z losowym `SECRET_KEY` i hasłem użytkownika `admin`
(hasło widać w konsoli i w `.env`). Aplikacja: http://localhost:8080

Pozostałe komendy: `make` (lista), `make stop`, `make start`, `make restart`, `make down`, `make unlock`,
`make logs`, `make ps`, `make backup`, `make password LOGIN=admin`.

## Zakładki

Każda zakładka ma własną listę pól (data / liczba / tekst), z opcjami „wymagane” i „suma kolumny”.
Konfiguracja: przycisk **⚙ Konfiguruj zakładkę**. Nowa zakładka: **+ Nowa zakładka**.

## API

Dokumentacja: http://localhost:8080/api/docs

Backend: `app/main.py` składa aplikację z routerów w `app/routers/` (auth, zakładki, rekordy, kursy,
budżet, użytkownicy). Wspólne zależności (sesja, właściciel, zakładka z adresu) są w `app/deps.py`,
logika pól rekordów (walidacja, wartości wyliczane, sumy) – w `app/fields.py`.

## Testy

```bash
make test
```

Testy API backendu (pytest, osobna baza SQLite w katalogu tymczasowym, bez sieci).
Za pierwszym razem `make test` tworzy `backend/.venv` z zależnościami z `requirements-dev.txt`.

Frontend: `make lint` (ESLint z regułami Reacta i hooków).

## Auto-deploy (mikrus)

Każdy push na `main` uruchamia workflow [.github/workflows/deploy.yml](.github/workflows/deploy.yml).
Najpierw testy backendu (`pytest`) oraz lint i build frontendu – gdy któryś krok się nie uda, deploy
się nie wykona, a na serwerze zostaje poprzednia wersja. Potem workflow łączy się przez SSH
z serwerem, a tam [deploy/deploy.sh](deploy/deploy.sh) robi `git pull --ff-only` w `/opt/finfrog`
i `docker compose up -d --build`, po czym sprawdza `/api/health`.
Deploy można też odpalić ręcznie: zakładka **Actions → Deploy na mikrusa → Run workflow**
albo na serwerze `/opt/finfrog/deploy/deploy.sh` (log: GitHub → Actions).

Baza (wolumen `finfrog_finfrog-data`) i `.env` zostają nietknięte; skrypt przerywa, gdy któregoś
brakuje albo gdy w `/opt/finfrog` są lokalne zmiany (nic nie nadpisuje – trzeba je scommitować lub cofnąć).

Konfiguracja (jednorazowo):

1. Osobny klucz tylko do deployu (lokalnie): `ssh-keygen -t ed25519 -N '' -C finfrog-deploy -f ~/.ssh/finfrog_deploy`
2. Na serwerze dopisz do `/root/.ssh/authorized_keys` jedną linię – klucz może wtedy tylko uruchomić deploy:
   `command="/opt/finfrog/deploy/deploy.sh",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 AAAA… finfrog-deploy`
3. W GitHubie: **Settings → Secrets and variables → Actions → New repository secret**:
   - `MIKRUS_SSH_KEY` – zawartość `~/.ssh/finfrog_deploy` (klucz prywatny)
   - `MIKRUS_HOST`, `MIKRUS_PORT`, `MIKRUS_USER` – jak w `~/.ssh/config` dla hosta `mikrus`
   - `MIKRUS_KNOWN_HOSTS` – wynik `ssh-keyscan -p <port> <host>`

## Backup (mikrus → strych)

Codziennie o 3:30 cron uruchamia [deploy/backup.sh](deploy/backup.sh): spójna kopia SQLite
(`sqlite3.backup()` w kontenerze backendu) z `PRAGMA integrity_check`, gzip, wysyłka `rsync`
na strych Mikrusa (alias `strych` w `/root/.ssh/config`, klucz `/backup_key`). Skrypt bierze ten sam
lock co deploy, więc nie trafi w przebudowę kontenerów.

- na serwerze: `/var/backups/finfrog` – 7 najnowszych kopii,
- na strychu: `~/finfrog/daily` – 30 najnowszych, `~/finfrog/monthly` – pierwsza kopia z każdego
  miesiąca, 12 najnowszych (limit strychu to ok. 200 MB, jedna kopia to kilkadziesiąt KB).

Rotacja liczy pliki, nie wiek – gdy backup przestanie działać, stare kopie zostają. Log:
`/var/log/finfrog-backup.log` na serwerze. Ręcznie: `/opt/finfrog/deploy/backup.sh`.

Konfiguracja (jednorazowo, na serwerze):

```bash
echo '30 3 * * * root /opt/finfrog/deploy/backup.sh >> /var/log/finfrog-backup.log 2>&1' > /etc/cron.d/finfrog-backup
```

Przywracanie (na serwerze; najpierw zostaw kopię bieżącej bazy):

```bash
cd /opt/finfrog
scp -o LogLevel=ERROR strych:finfrog/daily/finfrog-RRRRMMDD-HHMMSS.db.gz /tmp/   # albo z /var/backups/finfrog
gunzip /tmp/finfrog-RRRRMMDD-HHMMSS.db.gz
deploy/backup.sh                     # kopia stanu sprzed przywrócenia
docker compose stop backend
data=$(docker volume inspect finfrog_finfrog-data --format '{{.Mountpoint}}')
rm -f "$data"/finfrog.db-journal "$data"/finfrog.db-wal "$data"/finfrog.db-shm
install -o 1000 -g 1000 -m 644 /tmp/finfrog-RRRRMMDD-HHMMSS.db "$data/finfrog.db"   # uid 1000 = użytkownik app w kontenerze
docker compose up -d
```
