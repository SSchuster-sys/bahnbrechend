"""Wertet die gesammelten Ankünfte aus und schreibt JSON-Dateien für die Webseite.

Kennzahlen (pro Gruppe, z. B. Bahnhof, Zug oder Stunde):
- share:     Anteil mit 20 Minuten oder mehr oder Ausfall (Zugbindung aufgehoben)
- lo, hi:    95-%-Spanne für diesen Anteil (Wilson). Bei wenigen Fahrten ist sie breit.
- punctual:  Anteil pünktlich nach DB-Definition: unter 6 Minuten, ohne Ausfälle
- median:    typische Verspätung (die Hälfte ist weniger, die Hälfte mehr verspätet)
- p90:       jeder zehnte Zug ist mindestens so spät
Der Mittelwert fehlt bewusst: Wenige sehr späte Züge verzerren ihn stark.
"""

import json
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from . import ZUGBINDUNG_MINUTEN
from .rules import wilson
from .store import is_final, read_all, to_dt

WOCHENTAGE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
TYPEN = ("fern", "regional")
# Klassen für das Histogramm, in Minuten (untere Grenze)
KLASSEN = [0, 6, 10, 20, 30, 45, 60, 90, 120]


def ankuenfte(zeilen):
    """Nur abgeschlossene Ankünfte zählen."""
    for z in zeilen:
        if not is_final(z):
            continue
        yield {
            "date": z["date"],
            "eva": z["eva"],
            "station": z["station"],
            "train": z["train"],
            "category": z.get("category") or z["train"].split(" ")[0],
            "type": z["type"] or "fern",
            "route": f"{z['origin']} → {z['destination']}",
            "planned": to_dt(z["planned"]),
            "delay": int(z["delay"] or 0),
            "cancelled": z["cancelled"] == "1",
        }


def _quantil(werte, q):
    if not werte:
        return 0
    werte = sorted(werte)
    return werte[min(len(werte) - 1, int(q * len(werte)))]


def kennzahlen(liste):
    n = len(liste)
    frei = sum(1 for a in liste if a["cancelled"] or a["delay"] >= ZUGBINDUNG_MINUTEN)
    ausfall = sum(1 for a in liste if a["cancelled"])
    gefahren = [a["delay"] for a in liste if not a["cancelled"]]
    lo, hi = wilson(frei, n)
    return {
        "n": n,
        "lifted": frei,
        "share": round(frei / n, 3) if n else 0,
        "lo": round(lo, 3),
        "hi": round(hi, 3),
        "cancelled": ausfall,
        "punctual": round(sum(1 for d in gefahren if d < 6) / len(gefahren), 3) if gefahren else 0,
        "median": _quantil(gefahren, 0.5),
        "p90": _quantil(gefahren, 0.9),
    }


def _kurz(liste):
    k = kennzahlen(liste)
    return {f: k[f] for f in ("n", "lifted", "share", "lo", "hi", "punctual")}


def _histogramm(liste):
    zaehler = Counter()
    for a in liste:
        if a["cancelled"]:
            zaehler["x"] += 1
            continue
        klasse = max(i for i, g in enumerate(KLASSEN) if max(a["delay"], 0) >= g)
        zaehler[klasse] += 1
    return [zaehler[i] for i in range(len(KLASSEN))] + [zaehler["x"]]


def build(data_dir, out_dir, recent_days=45, jetzt=None):
    jetzt = jetzt or datetime.now(ZoneInfo("Europe/Berlin")).replace(tzinfo=None)
    alle = list(ankuenfte(read_all(data_dir)))
    nach_typ = {t: [a for a in alle if a["type"] == t] for t in TYPEN}
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)

    # Bahnhöfe
    stationen = defaultdict(list)
    for a in alle:
        stationen[(a["eva"], a["station"])].append(a)
    station_liste = []
    for (eva, name), liste in stationen.items():
        eintrag = {"eva": eva, "station": name, **kennzahlen(liste)}
        for t in TYPEN:
            teil = [a for a in liste if a["type"] == t]
            eintrag[t] = _kurz(teil) if teil else None
        station_liste.append(eintrag)
    station_liste.sort(key=lambda s: -s["share"])

    # Züge (pro Zug und Bahnhof)
    zuege = defaultdict(list)
    for a in alle:
        zuege[(a["train"], a["eva"])].append(a)
    zug_liste = []
    for (zug, eva), liste in zuege.items():
        liste.sort(key=lambda a: a["planned"])
        k = kennzahlen(liste)
        zeiten = Counter(f"{a['planned']:%H:%M}" for a in liste)
        zug_liste.append({
            "train": zug, "eva": eva, "station": liste[-1]["station"], "type": liste[-1]["type"],
            "route": liste[-1]["route"], "time": zeiten.most_common(1)[0][0],
            **{f: k[f] for f in ("n", "lifted", "share", "lo", "hi", "median", "cancelled")},
            # letzte 14 Fahrten: Verspätung in Minuten, None = Ausfall
            "history": [None if a["cancelled"] else a["delay"] for a in liste[-14:]],
        })
    zug_liste.sort(key=lambda z: (-z["lo"], -z["share"], -z["n"]))

    # Zeitmuster
    def nach(schluessel, liste, anzahl):
        gruppen = defaultdict(list)
        for a in liste:
            gruppen[schluessel(a)].append(a)
        return [_kurz(gruppen[i]) for i in range(anzahl)]

    tage = defaultdict(list)
    for a in alle:
        tage[a["date"]].append(a)

    heatmap = defaultdict(list)
    for a in nach_typ["fern"]:
        heatmap[(a["planned"].weekday(), a["planned"].hour)].append(a)

    summary = {
        "generated_at": jetzt.strftime("%Y-%m-%dT%H:%M"),
        "threshold": ZUGBINDUNG_MINUTEN,
        "period": {"from": min(tage) if tage else None, "to": max(tage) if tage else None, "days": len(tage)},
        "total": kennzahlen(alle),
        "types": {t: kennzahlen(nach_typ[t]) for t in TYPEN},
        "classes": KLASSEN,
        "hist": {t: _histogramm(nach_typ[t]) for t in TYPEN},
        "by_hour": {t: nach(lambda a: a["planned"].hour, nach_typ[t], 24) for t in TYPEN},
        "by_weekday": {t: nach(lambda a: a["planned"].weekday(), nach_typ[t], 7) for t in TYPEN},
        "weekdays": WOCHENTAGE,
        "heatmap": [{"wd": wd, "h": h, **_kurz(l)} for (wd, h), l in sorted(heatmap.items())],
        "daily": [{"date": d, **_kurz(l)} for d, l in sorted(tage.items())],
        "stations": station_liste,
        "trains": zug_liste,
    }

    # Für „Ticket prüfen“: einzelne Ankünfte der letzten Wochen
    grenze = (jetzt - timedelta(days=recent_days)).strftime("%Y-%m-%d")
    recent = [
        [a["date"], a["train"], a["eva"], f"{a['planned']:%H:%M}", a["delay"], int(a["cancelled"])]
        for a in sorted(alle, key=lambda a: a["planned"])
        if a["date"] >= grenze
    ]

    _write(out / "summary.json", summary)
    _write(out / "recent.json", {"columns": ["date", "train", "eva", "time", "delay", "cancelled"], "rows": recent})
    _write_feed(out / "feed.xml", [a for a in alle if a["date"] >= (jetzt - timedelta(days=3)).strftime("%Y-%m-%d")], jetzt)
    grenze_bi = (jetzt - timedelta(days=90)).strftime("%Y-%m-%d")
    _write_csv(out / "ankuenfte.csv", [a for a in alle if a["date"] >= grenze_bi])
    _write(out / "verspaetungen.json", verspaetungen([a for a in alle if a["date"] >= grenze_bi]))
    return summary


def verspaetungen(ankuenfte):
    """Für die Verbindungssuche: gemessene Verspätungen je Bahnhof und Fahrplan-Platz.

    Ein Platz ist "geplante Ankunft + Zuggattung", z. B. "13:12 ICE". So lassen sich
    die Messungen mit dem Fahrplan verbinden, auch wenn der Fahrplan nur Linien
    (ICE 41) statt Zugnummern (ICE 623) kennt. -1 steht für einen Ausfall.
    """
    daten = defaultdict(dict)
    for a in sorted(ankuenfte, key=lambda a: a["planned"]):
        platz = f"{a['planned']:%H:%M} {a['category']}"
        eintrag = daten[a["eva"]].setdefault(platz, {"z": a["train"], "d": []})
        eintrag["z"] = a["train"]
        eintrag["d"].append(-1 if a["cancelled"] else max(a["delay"], 0))
    tage = sorted({a["date"] for a in ankuenfte})
    return {"from": tage[0] if tage else None, "to": tage[-1] if tage else None, "days": len(tage),
            "stations": dict(daten)}


def _write_csv(pfad, ankuenfte):
    """Alle Ankünfte der letzten 90 Tage als eine CSV-Datei, z. B. für Power BI oder Excel."""
    import csv
    with pfad.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["date", "time", "hour", "weekday", "eva", "station", "train", "type", "route", "delay", "cancelled", "lifted"])
        for a in sorted(ankuenfte, key=lambda a: a["planned"]):
            frei = int(a["cancelled"] or a["delay"] >= ZUGBINDUNG_MINUTEN)
            w.writerow([a["date"], f"{a['planned']:%H:%M}", a["planned"].hour, WOCHENTAGE[a["planned"].weekday()],
                        a["eva"], a["station"], a["train"], a["type"], a["route"], a["delay"], int(a["cancelled"]), frei])


def _write_feed(pfad, ankuenfte, jetzt):
    """RSS-Feed der letzten drei Tage. Power Automate liest ihn mit dem kostenlosen RSS-Connector.

    Titel: "Zug | EVA | Datum | Ankunft", damit ein Flow eine Ankunft auch ohne Zugnummer findet.
    Beschreibung: Verspätung, Ausfall und ob die Zugbindung aufgehoben ist.
    """
    from xml.sax.saxutils import escape
    items = []
    for a in sorted(ankuenfte, key=lambda a: a["planned"], reverse=True):
        frei = int(a["cancelled"] or a["delay"] >= ZUGBINDUNG_MINUTEN)
        schluessel = f"{a['train']} | {a['eva']} | {a['date']} | {a['planned']:%H:%M}"
        items.append(
            f"<item><title>{escape(schluessel)}</title><guid isPermaLink=\"false\">{escape(schluessel)}</guid>"
            f"<description>delay={a['delay']};cancelled={int(a['cancelled'])};lifted={frei};station={escape(a['station'])}</description>"
            f"<pubDate>{a['planned'].strftime('%a, %d %b %Y %H:%M:00')} +0100</pubDate></item>"
        )
    pfad.write_text(
        '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Gleis 20 Ankünfte</title>'
        "<link>https://sschuster-sys.github.io/bahnbrechend/</link><description>Ankünfte der letzten drei Tage</description>"
        + "".join(items) + "</channel></rss>", encoding="utf-8")


def _write(pfad, daten):
    pfad.write_text(json.dumps(daten, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
