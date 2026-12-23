from decimal import Decimal, InvalidOperation

# Jednostki masy przeliczane na gramy. „oz” = uncja trojańska (standard dla metali szlachetnych).
MASS_UNITS: dict[str, Decimal] = {
    "g": Decimal(1),
    "kg": Decimal(1000),
    "oz": Decimal("31.1034768"),
}
DEFAULT_MASS_UNIT = "g"


def parse_decimal(raw) -> Decimal:
    """Liczba z tekstu, akceptuje przecinek i spacje jako separator tysięcy."""
    d = Decimal(str(raw).replace(" ", "").replace(" ", "").replace(",", "."))
    if not d.is_finite():
        raise InvalidOperation
    return d


def to_decimal(raw, default: Decimal = Decimal(0)) -> Decimal:
    """Zapisana wartość -> Decimal; pusta albo nieprawidłowa (np. po zmianie typu pola) -> default."""
    if raw is None or raw == "":
        return default
    try:
        d = Decimal(str(raw))
    except InvalidOperation:
        return default
    return d if d.is_finite() else default


def fmt_decimal(d: Decimal) -> str:
    d = d.normalize()
    return format(d, "f") if d != 0 else "0"


def read_mass(field: dict, raw) -> tuple[Decimal, str] | None:
    """Zapisana wartość pola masy -> (ilość, jednostka). Toleruje stare wpisy liczbowe."""
    if raw is None or raw == "":
        return None
    try:
        if isinstance(raw, dict):
            amount, unit = raw.get("amount"), raw.get("unit")
        else:  # np. po zmianie typu pola z „Liczba” na „Masa”
            amount, unit = raw, field.get("unit")
        unit = unit if unit in MASS_UNITS else DEFAULT_MASS_UNIT
        return parse_decimal(amount), unit
    except (InvalidOperation, ValueError, TypeError):
        return None


def convert_mass(amount: Decimal, from_unit: str, to_unit: str) -> Decimal:
    return amount * MASS_UNITS[from_unit] / MASS_UNITS[to_unit]
