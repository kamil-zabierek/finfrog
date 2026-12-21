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

## Auto-deploy (mikrus)

Każdy push na `main` uruchamia workflow [.github/workflows/deploy.yml](.github/workflows/deploy.yml):
łączy się przez SSH z serwerem, a tam [deploy/deploy.sh](deploy/deploy.sh) robi `git pull --ff-only`
w `/opt/finfrog` i `docker compose up -d --build`, po czym sprawdza `/api/health`.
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
