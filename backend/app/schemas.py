from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

from .fields import COMPUTED_TYPES
from .units import DEFAULT_MASS_UNIT

# "year" – rok (np. 2025); "month" – miesiąc (RRRR-MM);
# "total" – wyliczana suma pól liczbowych rekordu; "difference" – pierwsze pole liczbowe minus pozostałe
# (pól wyliczanych nie wpisuje się)
FieldType = Literal["date", "number", "text", "mass", "year", "month", "total", "difference"]
MassUnit = Literal["g", "kg", "oz"]


class FieldDef(BaseModel):
    key: str = Field(pattern=r"^[a-z][a-z0-9_]{0,39}$")
    label: str = Field(min_length=1, max_length=60)
    type: FieldType
    required: bool = True
    # Czy pokazywać sumę kolumny (pola liczbowe i masy; dla masy – suma po przeliczeniu)
    sum: bool = False
    # Tylko dla typu „mass”: domyślna jednostka wpisu i jednostka kolumny wyliczanej
    unit: MassUnit | None = None
    convert_to: MassUnit | None = None

    @model_validator(mode="after")
    def _units(self):
        if self.type == "mass":
            self.unit = self.unit or DEFAULT_MASS_UNIT
            self.convert_to = self.convert_to or DEFAULT_MASS_UNIT
        else:
            self.unit = self.convert_to = None
        if self.type in COMPUTED_TYPES:
            self.required = False
        return self


# Typ zakładki (pole `valuation`):
# "gold" – kurs złota NBP × masa; "manual" – wartość portfela wpisywana ręcznie (wyceny);
# "mortgage" – kredyt: dane kredytu w settings, rekordy to spłaty (kapitał / odsetki);
# "budget" – budżet miesięczny: pozycje × miesiące (osobne API w routers/budget.py);
# "income" – dochód: wykres wszystkich kolumn liczbowych w czasie;
# "shared" – zakładka zbierająca sekcje informacji oznaczone jako udostępnione
Valuation = Literal["gold", "manual", "mortgage", "budget", "income", "shared"]

# "entry" – zwykły rekord zakładki; "snapshot" – wycena portfela na dzień (tylko przy valuation="manual")
RecordKind = Literal["entry", "snapshot"]


class MortgageSettings(BaseModel):
    # Pozostałe dane kredytu (okres, marża…) trzyma się w sekcjach informacji zakładki
    amount: str = Field(pattern=r"^\d+(\.\d+)?$")  # kwota kredytu, PLN – do „Pozostało do spłaty”
    capital_key: str = "rata"  # pole ze spłaconym kapitałem
    interest_key: str = "odsetki"  # pole z zapłaconymi odsetkami


class InfoSection(BaseModel):
    title: str = Field(default="", max_length=100)
    text: str = Field(default="", max_length=5000)
    shared: bool = False  # pokazywana w zakładce „Udostępnione"


class AssetIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    fields: list[FieldDef] = Field(default_factory=list, max_length=20)
    # Wycena rynkowa: "gold" = suma masy × kurs złota NBP
    valuation: Valuation | None = None
    # Ustawienia zależne od typu zakładki (dla kredytu: MortgageSettings). None = bez zmian.
    settings: dict[str, Any] | None = None
    # Sekcje informacji na górze zakładki. None = bez zmian, [] = usuń wszystkie.
    info_sections: list[InfoSection] | None = Field(default=None, max_length=20)
    # Kategoria w menu. None = bez zmian, "" = bez kategorii.
    category: str | None = Field(default=None, max_length=50)

    @model_validator(mode="after")
    def _unique_keys(self):
        keys = [f.key for f in self.fields]
        if len(keys) != len(set(keys)):
            raise ValueError("Klucze pól muszą być unikalne")
        if self.settings is not None and self.valuation == "mortgage":
            self.settings = MortgageSettings(**self.settings).model_dump(mode="json")
        return self


class AssetOut(BaseModel):
    id: int
    name: str
    position: int
    fields: list[FieldDef]
    valuation: Valuation | None = None
    settings: dict[str, Any] | None = None
    info_sections: list[InfoSection] = []
    category: str | None = None


class GoldPriceOut(BaseModel):
    date: date
    price_per_gram: str  # PLN za 1 g złota próby 1000
    source: str = "NBP"
    warning: str | None = None


class ValuationOut(BaseModel):
    grams: str
    price: GoldPriceOut
    value: str  # PLN, zaokrąglone do groszy
    warning: str | None = None


class AssetOrderIn(BaseModel):
    ids: list[int]


class RecordIn(BaseModel):
    values: dict[str, Any]


class RecordOut(BaseModel):
    id: int
    values: dict
    # Wartości wyliczane, np. masa przeliczona na jednostkę `convert_to` pola
    computed: dict[str, str] = {}
    created_at: datetime
    updated_at: datetime | None = None
    confirmed_at: datetime | None = None


class RecordsOut(BaseModel):
    records: list[RecordOut]
    totals: dict[str, str]


class LoginIn(BaseModel):
    username: str
    password: str


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    id: int
    username: str
    role: str = "owner"
    is_admin: bool = False


class UserListItem(BaseModel):
    id: int
    username: str
    role: str
    is_admin: bool = False
    owner_id: int | None = None
    owner_username: str | None = None  # konto, którego udostępnione sekcje widzi gość
    created_at: datetime | None = None
    last_login_at: datetime | None = None


class UserCreateIn(BaseModel):
    username: str
    password: str
    role: Literal["owner", "guest"] = "owner"
    owner_id: int | None = None  # wymagane dla gościa
    is_admin: bool = False


class UserUpdateIn(BaseModel):
    is_admin: bool


class PasswordResetIn(BaseModel):
    password: str


class SharedSection(BaseModel):
    title: str
    text: str


class SharedPage(BaseModel):
    name: str
    sections: list[SharedSection]


class SharedGroup(BaseModel):
    category: str | None  # None – strona bez kategorii
    pages: list[SharedPage]


class PasswordChangeIn(BaseModel):
    current_password: str
    new_password: str
