"""Speichert die Ankünfte als CSV-Dateien, eine Datei pro Tag: data/JJJJ-MM/JJJJ-MM-TT.csv

Warum CSV statt Datenbank? Die Daten liegen direkt im Repository, jede
Änderung ist in der Versionsgeschichte sichtbar, und man kann sie in Excel
öffnen. Jede Ankunft hat einen eindeutigen Schlüssel (Bahnhof + Fahrt-ID).
Läuft der Sammler zweimal, wird die Zeile aktualisiert statt doppelt
angelegt (idempotent).
"""

import csv
from datetime import datetime, timedelta
from pathlib import Path

FELDER = [
    "date", "eva", "station", "stop_id", "train", "category", "type",
    "origin", "destination", "planned", "actual", "delay", "cancelled", "last_seen",
]

FERN = {"ICE", "IC", "EC", "ECE", "RJ", "RJX", "NJ", "EN", "TGV", "FLX", "WB"}
ISO = "%Y-%m-%dT%H:%M"


def _fmt(wert):
    if isinstance(wert, datetime):
        return wert.strftime(ISO)
    return "" if wert is None else str(wert)


def to_dt(text):
    return datetime.strptime(text, ISO) if text else None


def day_file(data_dir, tag):
    return Path(data_dir) / tag.strftime("%Y-%m") / f"{tag:%Y-%m-%d}.csv"


def _migrieren(zeile):
    """Ältere Dateien hatten andere Spaltennamen (planned_arr usw.)."""
    if "planned" not in zeile:
        zeile["planned"] = zeile.get("planned_arr", "")
        zeile["actual"] = zeile.get("actual_arr", "")
        zeile["delay"] = zeile.get("arr_delay", "")
    if not zeile.get("type"):
        zeile["type"] = "fern" if zeile.get("category") in FERN else "regional"
    return {feld: zeile.get(feld, "") for feld in FELDER}


def load_days(data_dir, tage):
    """Lädt die Zeilen mehrerer Tage in ein Dictionary {(eva, stop_id): zeile}."""
    zeilen = {}
    for tag in tage:
        datei = day_file(data_dir, tag)
        if not datei.exists():
            continue
        with datei.open(encoding="utf-8", newline="") as f:
            for zeile in csv.DictReader(f):
                zeile = _migrieren(zeile)
                if zeile["planned"]:
                    zeilen[(zeile["eva"], zeile["stop_id"])] = zeile
    return zeilen


def read_all(data_dir):
    for datei in sorted(Path(data_dir).glob("*/*.csv")):
        with datei.open(encoding="utf-8", newline="") as f:
            for zeile in csv.DictReader(f):
                zeile = _migrieren(zeile)
                if zeile["planned"]:
                    yield zeile


def save_days(data_dir, zeilen):
    """Schreibt alle Zeilen zurück, sortiert nach Tag und Uhrzeit."""
    nach_tag = {}
    for zeile in zeilen.values():
        nach_tag.setdefault(zeile["date"], []).append(zeile)
    for tag_text, liste in nach_tag.items():
        tag = datetime.strptime(tag_text, "%Y-%m-%d")
        datei = day_file(data_dir, tag)
        datei.parent.mkdir(parents=True, exist_ok=True)
        liste.sort(key=lambda z: (z["planned"], z["eva"], z["train"]))
        with datei.open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=FELDER, extrasaction="ignore")
            writer.writeheader()
            writer.writerows(liste)


def merge_arrivals(zeilen, ankuenfte, jetzt):
    """Nimmt Ankünfte auf oder aktualisiert sie (gleicher Schlüssel = gleiche Zeile)."""
    neu = 0
    for a in ankuenfte:
        if not a["planned_arr"]:
            continue
        key = (a["eva"], a["stop_id"])
        zeile = zeilen.get(key)
        if zeile is None:
            zeile = {feld: "" for feld in FELDER}
            zeile["date"] = f"{a['planned_arr']:%Y-%m-%d}"
            zeilen[key] = zeile
            neu += 1
        for feld, quelle in (("eva", "eva"), ("station", "station"), ("stop_id", "stop_id"),
                             ("train", "train"), ("category", "category"), ("type", "type"),
                             ("origin", "origin"), ("destination", "destination"),
                             ("planned", "planned_arr"), ("actual", "actual_arr")):
            if a[quelle] not in (None, "") or not zeile[feld]:
                zeile[feld] = _fmt(a[quelle])
        soll, ist = to_dt(zeile["planned"]), to_dt(zeile["actual"]) or to_dt(zeile["planned"])
        zeile["delay"] = str(round((ist - soll).total_seconds() / 60))
        zeile["cancelled"] = "1" if a["cancelled"] else "0"
        zeile["last_seen"] = _fmt(jetzt)
    return neu


def is_final(zeile):
    """Eine Ankunft zählt erst, wenn wir sie nach der (Ist-)Ankunft zuletzt gesehen haben.

    Vorher ist die Verspätung nur eine Prognose, die sich noch ändern kann.
    """
    zuletzt = to_dt(zeile["last_seen"])
    soll = to_dt(zeile["planned"])
    ist = to_dt(zeile["actual"]) or soll
    if not zuletzt or not soll:
        return False
    if zeile["cancelled"] == "1":
        # Ausfälle stehen meist vorher fest: eine Stunde vor Plan reicht
        return zuletzt >= soll - timedelta(hours=1)
    return zuletzt >= max(soll, ist)
