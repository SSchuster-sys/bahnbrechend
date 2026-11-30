"""Baut aus den GTFS-Fahrplänen von gtfs.de (Fern- und Regionalverkehr) einen kleinen Fahrplan für die Webseite.

Behalten werden nur Fahrten, die mindestens zwei unserer Bahnhöfe anfahren,
und von jeder Fahrt nur die Halte an unseren Bahnhöfen. Damit kann die Webseite
im Browser Verbindungen mit Umstiegen an unseren Bahnhöfen suchen.

Ausgabe (docs/data/fahrplan.json):
    first_day   erster Tag, ab dem gezählt wird (JJJJ-MM-TT)
    days        Anzahl Tage, für die der Fahrplan gilt
    stations    EVA-Nummern, die Halte verweisen per Index darauf
    services    je Verkehrstag-Muster eine Liste der Tage (0 = first_day)
    trips       [Zugname, Index in services, [[Bahnhof, Ankunft, Abfahrt], ...]]
                Zeiten in Minuten ab Mitternacht des Verkehrstags (kann über 1440 gehen)
"""

import csv
import io
import json
import zipfile
from datetime import date, timedelta


def _lesen(z, name):
    if name not in z.namelist():
        return []
    return list(csv.DictReader(io.TextIOWrapper(z.open(name), "utf-8-sig")))


def _minuten(zeit):
    h, m, _ = (int(x) for x in zeit.split(":"))
    return h * 60 + m


def _datum(text):
    return date(int(text[:4]), int(text[4:6]), int(text[6:]))


def zuordnung(stops, stationen):
    """GTFS-stop_id -> EVA. Abgleich über den Namen (auch Alternativnamen) samt Eltern-Halt."""
    namen = {}
    for s in stationen:
        for n in [s["name"]] + s.get("gtfs_names", []):
            namen[n] = s["eva"]
    eltern = {}
    for s in stops:
        eva = namen.get(s["stop_name"])
        if eva:
            eltern[s["stop_id"]] = eva
            if s.get("parent_station"):
                eltern[s["parent_station"]] = eva
    ergebnis = {}
    for s in stops:
        eva = eltern.get(s["stop_id"]) or eltern.get(s.get("parent_station") or "")
        if eva:
            ergebnis[s["stop_id"]] = eva
    return ergebnis


def _feed_lesen(zip_pfad, stationen, praefix):
    """Liest einen GTFS-Feed: Verkehrstage je Muster und die Halte an unseren Bahnhöfen je Fahrt."""
    z = zipfile.ZipFile(zip_pfad)
    halt_zu_eva = zuordnung(_lesen(z, "stops.txt"), stationen)

    tage = {}
    for c in _lesen(z, "calendar.txt"):
        d, ende = _datum(c["start_date"]), _datum(c["end_date"])
        wt = [c["monday"], c["tuesday"], c["wednesday"], c["thursday"], c["friday"], c["saturday"], c["sunday"]]
        menge = tage.setdefault(praefix + c["service_id"], set())
        while d <= ende:
            if wt[d.weekday()] == "1":
                menge.add(d)
            d += timedelta(days=1)
    for c in _lesen(z, "calendar_dates.txt"):
        menge = tage.setdefault(praefix + c["service_id"], set())
        d = _datum(c["date"])
        if c["exception_type"] == "1":
            menge.add(d)
        else:
            menge.discard(d)

    routen = {r["route_id"]: r["route_short_name"] or r.get("route_long_name", "") for r in _lesen(z, "routes.txt")}
    fahrten = {t["trip_id"]: (routen.get(t["route_id"], ""), praefix + t["service_id"]) for t in _lesen(z, "trips.txt")}

    # stop_times ist groß (Regionalverkehr: ca. 100 MB), darum Zeile für Zeile
    halte = {}
    with z.open("stop_times.txt") as f:
        for st in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig")):
            eva = halt_zu_eva.get(st["stop_id"])
            if not eva or st["trip_id"] not in fahrten:
                continue
            halte.setdefault(st["trip_id"], []).append(
                (int(st["stop_sequence"]), eva, _minuten(st["arrival_time"]), _minuten(st["departure_time"])))
    return tage, fahrten, halte, set(halt_zu_eva.values())


def build(zip_pfade, stationen, heute=None):
    if isinstance(zip_pfade, str):
        zip_pfade = [zip_pfade]
    tage, fahrten, halte, gefunden = {}, {}, {}, set()
    for nr, pfad in enumerate(zip_pfade):
        t, f, h, g = _feed_lesen(pfad, stationen, f"{nr}:")
        tage.update(t)
        fahrten.update({f"{nr}:{k}": v for k, v in f.items()})
        halte.update({f"{nr}:{k}": v for k, v in h.items()})
        gefunden |= g
    fehlend = [s["name"] for s in stationen if s["eva"] not in gefunden]

    heute = heute or date.today()
    alle = [d for m in tage.values() for d in m if d >= heute]
    if not alle:
        raise ValueError("Der Fahrplan enthält keine Tage ab heute")
    erster, letzter = min(alle), max(alle)

    evas = [s["eva"] for s in stationen]
    index = {e: i for i, e in enumerate(evas)}
    muster, trips = {}, []
    for trip_id, liste in halte.items():
        liste.sort()
        # derselbe Bahnhof zweimal hintereinander (Gleiswechsel o. Ä.) zusammenfassen
        eindeutig = []
        for _, eva, an, ab in liste:
            if eindeutig and eindeutig[-1][0] == index[eva]:
                eindeutig[-1][2] = ab
            else:
                eindeutig.append([index[eva], an, ab])
        if len(eindeutig) < 2:
            continue
        name, service = fahrten[trip_id]
        verkehrstage = tuple(sorted((d - erster).days for d in tage.get(service, ()) if erster <= d <= letzter))
        if not verkehrstage:
            continue
        if verkehrstage not in muster:
            muster[verkehrstage] = len(muster)
        trips.append([name, muster[verkehrstage], eindeutig])

    trips.sort(key=lambda t: (t[2][0][2], t[0]))
    return {
        "first_day": erster.isoformat(),
        "days": (letzter - erster).days + 1,
        "source": "gtfs.de, Fern- und Regionalverkehr (DELFI e.V.), CC BY 4.0",
        "stations": evas,
        "missing": fehlend,
        "services": [list(m) for m in sorted(muster, key=muster.get)],
        "trips": trips,
    }


def write(pfad, fahrplan):
    with open(pfad, "w", encoding="utf-8") as f:
        json.dump(fahrplan, f, ensure_ascii=False, separators=(",", ":"))
