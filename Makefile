COMPOSE := docker compose
LOGIN   ?= admin

.DEFAULT_GOAL := help
.PHONY: help up stop start restart down rebuild logs ps password guest users unlock unlock-month backup test lint

help: ## Pokaż dostępne komendy
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}'

# Przy pierwszym uruchomieniu: .env z losowym kluczem i hasłem admina
.env:
	@secret=$$(python3 -c 'import secrets; print(secrets.token_hex(32))'); \
	 pass=$$(python3 -c 'import secrets; print(secrets.token_urlsafe(12))'); \
	 sed -e "s|^SECRET_KEY=.*|SECRET_KEY=$$secret|" \
	     -e "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=$$pass|" .env.example > .env; \
	 chmod 600 .env; \
	 echo ">> Utworzono .env"; \
	 echo ">> Login: admin   Hasło: $$pass   (zapisane w .env – zmień je po zalogowaniu)"

up: .env ## Zbuduj i uruchom stack
	$(COMPOSE) up -d --build
	@echo ">> Aplikacja: http://localhost:$$(grep -E '^APP_PORT=' .env | cut -d= -f2)"

stop: ## Zatrzymaj kontenery
	$(COMPOSE) stop

start: ## Uruchom zatrzymane kontenery (bez przebudowy)
	$(COMPOSE) start

restart: ## Restart kontenerów
	$(COMPOSE) restart

down: ## Zatrzymaj i usuń kontenery (dane w wolumenie zostają)
	$(COMPOSE) down

rebuild: .env ## Przebuduj obrazy od zera i uruchom
	$(COMPOSE) build --no-cache
	$(COMPOSE) up -d

logs: ## Podgląd logów (Ctrl+C kończy)
	$(COMPOSE) logs -f --tail=100

ps: ## Status kontenerów
	$(COMPOSE) ps

password: ## Ustaw hasło użytkownika (make password LOGIN=admin)
	$(COMPOSE) exec backend python -m app.cli set-password $(LOGIN)

guest: ## Dodaj gościa – widzi tylko „Udostępnione” (make guest GUEST=adres@email; hasło wpiszesz ręcznie)
ifdef GUEST
	$(COMPOSE) exec backend python -m app.cli create-guest $(GUEST) --owner $(or $(OWNER),admin)
else
	@echo ">> Podaj login gościa: make guest GUEST=adres@email"
endif

users: ## Lista użytkowników
	$(COMPOSE) exec -T backend python -m app.cli list-users

unlock: ## Cofnij zatwierdzenie rekordu (make unlock ID=12; bez ID – lista)
ifdef ID
	$(COMPOSE) exec -T backend python -m app.cli unlock-record $(ID)
else
	@echo ">> Zatwierdzone rekordy (ID, zakładka, wartości):"
	@$(COMPOSE) exec -T backend python -m app.cli list-confirmed
	@echo ">> Odblokowanie: make unlock ID=<numer>"
endif

unlock-month: ## Cofnij zatwierdzenie miesiąca budżetu (make unlock-month ID=5; lista: make unlock)
ifdef ID
	$(COMPOSE) exec -T backend python -m app.cli unlock-month $(ID)
else
	@echo ">> Podaj numer miesiąca: make unlock-month ID=<numer> (lista: make unlock)"
endif

backup: ## Kopia bazy do katalogu backups/
	@mkdir -p backups
	$(COMPOSE) exec -T backend python -c "import sqlite3; s=sqlite3.connect('/data/finfrog.db'); d=sqlite3.connect('/tmp/backup.db'); s.backup(d); d.close()"
	$(COMPOSE) cp backend:/tmp/backup.db backups/finfrog-$$(date +%Y%m%d-%H%M%S).db
	@ls -1t backups | head -1 | sed 's|^|>> Zapisano backups/|'

backend/.venv: backend/requirements.txt backend/requirements-dev.txt
	python3 -m venv backend/.venv
	backend/.venv/bin/pip install -q -r backend/requirements-dev.txt
	@touch backend/.venv

test: backend/.venv ## Testy backendu (pytest, lokalnie)
	cd backend && .venv/bin/pytest

frontend/node_modules: frontend/package-lock.json
	cd frontend && npm ci --no-audit --no-fund
	@touch frontend/node_modules

lint: frontend/node_modules ## ESLint frontendu (lokalnie)
	cd frontend && npm run lint
