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
