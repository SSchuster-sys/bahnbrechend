"""Wertet die gesammelten Halte aus und schreibt JSON-Dateien für die Webseite."""

import csv
import json
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from . import ZUGBINDUNG_MINUTEN
from .rules import wilson_untergrenze
from .store import is_final, to_dt

WOCHENTAGE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]


def read_all(data_dir):
    for datei in sorted(Path(data_dir).glob("*/*.csv")):
        with datei.open(encoding="utf-8", newline="") as f:
            yield from csv.DictReader(f)


def ankuenfte(zeilen):
    """Nur abgeschlossene Ankünfte zählen: dort entscheidet sich die Zugbindung."""
    for z in zeilen:
        if not z["planned_arr"] or not is_final(z):
            continue
        yield {
            "date": z["date"],
            "eva": z["eva"],
            "station": z["station"],
            "train": z["train"],
            "route": f"{z['origin']} → {z['destination']}",
            "planned": to_dt(z["planned_arr"]),
            "delay": int(z["arr_delay"] or 0),
            "cancelled": z["cancelled"] == "1",
        }


def _kennzahlen(liste):
    n = len(liste)
    verspaetet = sum(1 for a in liste if a["cancelled"] or a["delay"] >= ZUGBINDUNG_MINUTEN)
    ausfaelle = sum(1 for a in liste if a["cancelled"])
    gefahren = [a["delay"] for a in liste if not a["cancelled"]]
    return {
        "n": n,
        "lifted": verspaetet,
        "share": round(verspaetet / n, 3) if n else 0,
        "cancelled": ausfaelle,
        "avg_delay": round(sum(gefahren) / len(gefahren), 1) if gefahren else 0,
        "max_delay": max(gefahren) if gefahren else 0,
    }


def build(data_dir, out_dir, recent_days=45, jetzt=None):
    jetzt = jetzt or datetime.now(ZoneInfo("Europe/Berlin")).replace(tzinfo=None)
    alle = list(ankuenfte(read_all(data_dir)))
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)

    stationen = defaultdict(list)
    zuege = defaultdict(list)
    heatmap = defaultdict(list)
    tage = defaultdict(list)
    for a in alle:
        stationen[(a["eva"], a["station"])].append(a)
        zuege[(a["train"], a["eva"])].append(a)
        heatmap[(a["planned"].weekday(), a["planned"].hour)].append(a)
        tage[a["date"]].append(a)

    zug_liste = []
    for (zug, eva), liste in zuege.items():
        k = _kennzahlen(liste)
        liste.sort(key=lambda a: a["planned"])
        k.update({
            "train": zug,
            "eva": eva,
            "station": liste[-1]["station"],
            "route": liste[-1]["route"],
            "time": f"{liste[-1]['planned']:%H:%M}",
            "score": round(wilson_untergrenze(k["lifted"], k["n"]), 3),
            # letzte 14 Fahrten: Verspätung in Minuten, None = Ausfall
            "history": [None if a["cancelled"] else a["delay"] for a in liste[-14:]],
        })
        zug_liste.append(k)
    zug_liste.sort(key=lambda k: (-k["score"], -k["share"], -k["n"]))

    summary = {
        "generated_at": jetzt.strftime("%Y-%m-%dT%H:%M"),
        "threshold": ZUGBINDUNG_MINUTEN,
        "period": {
            "from": min(tage) if tage else None,
            "to": max(tage) if tage else None,
            "days": len(tage),
        },
        "totals": _kennzahlen(alle),
        "stations": sorted(
            ({"eva": eva, "station": name, **_kennzahlen(l)} for (eva, name), l in stationen.items()),
            key=lambda s: -s["share"],
        ),
        "trains": zug_liste,
        "heatmap": {
            "weekdays": WOCHENTAGE,
            "cells": [
                {"weekday": wd, "hour": h, "n": len(l), "share": _kennzahlen(l)["share"]}
                for (wd, h), l in sorted(heatmap.items())
            ],
        },
        "daily": [{"date": d, **_kennzahlen(l)} for d, l in sorted(tage.items())],
    }

    # Für den Ticket-Wächter: einzelne Ankünfte der letzten Wochen
    grenze = (jetzt - timedelta(days=recent_days)).strftime("%Y-%m-%d")
    recent = [
        [a["date"], a["train"], a["eva"], f"{a['planned']:%H:%M}", a["delay"], int(a["cancelled"])]
        for a in sorted(alle, key=lambda a: a["planned"])
        if a["date"] >= grenze
    ]

    _write(out / "summary.json", summary)
    _write(out / "recent.json", {"columns": ["date", "train", "eva", "time", "delay", "cancelled"], "rows": recent})
    return summary


def _write(pfad, daten):
    pfad.write_text(json.dumps(daten, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
