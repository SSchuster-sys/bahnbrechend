"""Übersetzt die JSON-Antwort von OpenBoards in einfache Python-Dictionaries.

Aufbau einer Antwort (vereinfacht):

    {
      "arrivals": [                                  eine Zeile der Ankunftstafel
        {
          "evaNumber": "8000025",                    Bahnhof
          "journeyId": "...",                        eindeutige ID der Fahrt
          "timeSchedule": "2026-11-29T13:12:00+01:00",   geplante Zeit (Soll)
          "time": "2026-11-29T13:36:00+01:00",       aktuelle Zeit (Prognose oder Ist)
          "timeType": "REAL",                        SCHEDULE, PREVIEW (Prognose), REAL (eingetreten)
          "cancelled": false,                        Halt fällt aus
          "journeyInfo": {"origin": {...}, "destination": {...}},
          "transport": {"category": "ICE", "journeyNumber": 623}
        }
      ],
      "stopPlaces": [{"evaNumber": "...", "localizedNames": [...]}]   Namen zu den Nummern
    }
"""

from datetime import datetime
from zoneinfo import ZoneInfo

BERLIN = ZoneInfo("Europe/Berlin")


def parse_time(wert):
    """ISO-Zeit mit Zeitzone in deutsche Ortszeit ohne Zeitzone umwandeln."""
    if not wert:
        return None
    return datetime.fromisoformat(wert).astimezone(BERLIN).replace(tzinfo=None)


def _namen(antwort):
    namen = {}
    for halt in antwort.get("stopPlaces") or []:
        texte = halt.get("localizedNames") or []
        deutsch = next((t for t in texte if t.get("language") == "deu"), texte[0] if texte else None)
        if deutsch:
            namen[halt["evaNumber"]] = deutsch.get("name", "")
    for station in antwort.get("stations") or []:
        texte = station.get("localizedNames") or []
        if texte and station.get("evaNumber"):
            namen.setdefault(station["evaNumber"], texte[0].get("name", ""))
    return namen


def parse_arrivals(antwort, eva, stationsname=""):
    """Gibt die Ankünfte an genau diesem Bahnhof zurück."""
    if not antwort:
        return []
    namen = _namen(antwort)
    ankuenfte = []
    for e in antwort.get("arrivals") or []:
        if str(e.get("evaNumber")) != str(eva):
            continue  # Nachbarhalt im Umsteigebereich
        transport = e.get("transport") or {}
        info = e.get("journeyInfo") or {}
        herkunft = (info.get("origin") or {}).get("evaNumber")
        ziel = (info.get("destination") or {}).get("evaNumber")
        kategorie = transport.get("category", "")
        art = "fern" if transport.get("type") in ("HIGH_SPEED_TRAIN", "INTERCITY_TRAIN") else "regional"
        nummer = transport.get("journeyNumber", "")
        ankuenfte.append({
            "stop_id": e.get("journeyId"),
            "eva": str(eva),
            "station": namen.get(str(eva)) or stationsname,
            "train": f"{kategorie} {nummer}".strip(),
            "category": kategorie,
            "type": art,
            "origin": namen.get(herkunft, herkunft or ""),
            "destination": namen.get(ziel, ziel or ""),
            "planned_arr": parse_time(e.get("timeSchedule")),
            "actual_arr": parse_time(e.get("time")),
            "cancelled": bool(e.get("cancelled") or info.get("journeyCancelled")),
        })
    return ankuenfte


def truncated(antwort):
    """True, wenn die API Einträge abgeschnitten hat (Zeitfenster zu groß)."""
    return bool(((antwort or {}).get("meta") or {}).get("truncatedTransportTypes"))
