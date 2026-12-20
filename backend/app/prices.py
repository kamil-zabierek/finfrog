"""Kurs złota z API NBP (cena 1 g złota próby 1000 w PLN).

Ostatni pobrany kurs trzymamy w bazie, więc przy chwilowej niedostępności NBP
aplikacja pokazuje ostatnią znaną cenę (z ostrzeżeniem).
"""

import json
import logging
import threading
import urllib.request
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import GoldPrice
from .units import fmt_decimal

log = logging.getLogger("finfrog.prices")

NBP_URL = "https://api.nbp.pl/api/cenyzlota?format=json"
REFRESH_EVERY = timedelta(hours=1)  # NBP publikuje kurs raz dziennie w dni robocze
RETRY_AFTER_ERROR = timedelta(minutes=5)

_lock = threading.Lock()
_next_attempt: datetime | None = None
_last_error: str | None = None


def _fetch_nbp() -> tuple[date, Decimal]:
    req = urllib.request.Request(NBP_URL, headers={"Accept": "application/json", "User-Agent": "finfrog"})
    with urllib.request.urlopen(req, timeout=5) as resp:
        data = json.load(resp)
    item = data[-1]
    price = Decimal(str(item["cena"]))
    if price <= 0:
        raise ValueError("Nieprawidłowa cena z NBP")
    return date.fromisoformat(item["data"]), price


def get_gold_price(db: Session) -> tuple[GoldPrice | None, str | None]:
    """Zwraca (ostatni znany kurs, ostrzeżenie lub None). W razie potrzeby odświeża z NBP."""
    global _next_attempt, _last_error
    now = datetime.now(timezone.utc)
    with _lock:
        if _next_attempt is None or now >= _next_attempt:
            try:
                day, price = _fetch_nbp()
                row = db.get(GoldPrice, day)
                if row is None:
                    db.add(GoldPrice(day=day, price_per_gram=fmt_decimal(price), fetched_at=now))
                else:
                    row.price_per_gram = fmt_decimal(price)
                    row.fetched_at = now
                db.commit()
                _next_attempt, _last_error = now + REFRESH_EVERY, None
            except Exception as exc:  # sieć, JSON, format – pokazujemy ostatni znany kurs
                db.rollback()
                log.warning("Nie udało się pobrać kursu złota z NBP: %s", exc)
                _next_attempt = now + RETRY_AFTER_ERROR
                _last_error = "Nie udało się pobrać aktualnego kursu z NBP – pokazuję ostatni znany"

    latest = db.scalar(select(GoldPrice).order_by(GoldPrice.day.desc()).limit(1))
    return latest, _last_error
