"""Speichert die Halte als CSV-Dateien, eine Datei pro Tag: data/JJJJ-MM/JJJJ-MM-TT.csv

Warum CSV statt Datenbank? Die Daten liegen direkt im Repository, jede
Änderung ist in der Versionsgeschichte sichtbar, und man kann sie in Excel
öffnen. Jeder Halt hat einen eindeutigen Schlüssel (Bahnhof + stop_id).
Läuft der Sammler zweimal, wird die Zeile aktualisiert statt doppelt
angelegt (idempotent).
"""

import csv
from datetime import datetime, timedelta
from pathlib import Path

FELDER = [
    "date", "eva", "station", "stop_id", "train", "category", "origin", "destination",
    "planned_arr", "planned_dep", "actual_arr", "actual_dep",
    "arr_delay", "dep_delay", "cancelled", "last_seen",
]

ISO = "%Y-%m-%dT%H:%M"


def _fmt(wert):
    if isinstance(wert, datetime):
        return wert.strftime(ISO)
    return "" if wert is None else str(wert)


def to_dt(text):
    return datetime.strptime(text, ISO) if text else None


def day_file(data_dir, tag):
    return Path(data_dir) / tag.strftime("%Y-%m") / f"{tag:%Y-%m-%d}.csv"


def load_days(data_dir, tage):
    """Lädt die Zeilen mehrerer Tage in ein Dictionary {(eva, stop_id): zeile}."""
    zeilen = {}
    for tag in tage:
        datei = day_file(data_dir, tag)
        if not datei.exists():
            continue
        with datei.open(encoding="utf-8", newline="") as f:
            for zeile in csv.DictReader(f):
                zeilen[(zeile["eva"], zeile["stop_id"])] = zeile
    return zeilen


def save_days(data_dir, zeilen):
    """Schreibt alle Zeilen zurück, sortiert nach Tag und Uhrzeit."""
    nach_tag = {}
    for zeile in zeilen.values():
        nach_tag.setdefault(zeile["date"], []).append(zeile)
    for tag_text, liste in nach_tag.items():
        tag = datetime.strptime(tag_text, "%Y-%m-%d")
        datei = day_file(data_dir, tag)
        datei.parent.mkdir(parents=True, exist_ok=True)
        liste.sort(key=lambda z: (z["planned_arr"] or z["planned_dep"], z["eva"], z["train"]))
        with datei.open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=FELDER)
            writer.writeheader()
            writer.writerows(liste)


def _minuten(ist, soll):
    if not soll:
        return ""
    ist = ist or soll  # keine Änderung bekannt = pünktlich
    return str(round((ist - soll).total_seconds() / 60))


def _neu_berechnen(zeile):
    p_ar, p_dp = to_dt(zeile["planned_arr"]), to_dt(zeile["planned_dep"])
    a_ar, a_dp = to_dt(zeile["actual_arr"]), to_dt(zeile["actual_dep"])
    zeile["arr_delay"] = _minuten(a_ar, p_ar)
    zeile["dep_delay"] = _minuten(a_dp, p_dp)


def merge_arrivals(zeilen, ankuenfte, jetzt):
    """Nimmt Ankünfte auf oder aktualisiert sie (gleicher Schlüssel = gleiche Zeile)."""
    neu = 0
    for a in ankuenfte:
        key = (a["eva"], a["stop_id"])
        zeile = zeilen.get(key)
        if zeile is None:
            zeile = {feld: "" for feld in FELDER}
            zeile["date"] = f"{a['planned_arr']:%Y-%m-%d}"
            zeilen[key] = zeile
            neu += 1
        for feld in ("eva", "station", "stop_id", "train", "category", "origin",
                     "destination", "planned_arr", "actual_arr"):
            if a[feld] not in (None, "") or not zeile[feld]:
                zeile[feld] = _fmt(a[feld])
        zeile["cancelled"] = "1" if a["cancelled"] else "0"
        zeile["last_seen"] = _fmt(jetzt)
        _neu_berechnen(zeile)
    return neu


def is_final(zeile):
    """Ein Halt zählt erst, wenn wir ihn nach der (Ist-)Ankunft zuletzt gesehen haben.

    Vorher ist die Verspätung nur eine Prognose, die sich noch ändern kann.
    """
    zuletzt = to_dt(zeile["last_seen"])
    art = "arr" if zeile["planned_arr"] else "dep"
    soll = to_dt(zeile[f"planned_{art}"])
    ist = to_dt(zeile[f"actual_{art}"]) or soll
    if not zuletzt or not soll:
        return False
    if zeile["cancelled"] == "1":
        # Ausfälle stehen meist vorher fest: eine Stunde vor Plan reicht
        return zuletzt >= soll - timedelta(hours=1)
    return zuletzt >= max(soll, ist)
