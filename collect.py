"""Sammler: fragt für jeden Bahnhof die Ankünfte der letzten zwölf Stunden ab und speichert sie.

Läuft zweimal pro Stunde über GitHub Actions (.github/workflows/collect.yml),
lokal mit:  python collect.py

Pro Bahnhof 13 Anfragen: zwölf Stunden zurück und eine halbe Stunde voraus,
je ein Fenster pro Stunde (sonst kürzt die API große Bahnhöfe). Der Rückblick heißt:
GitHub lässt geplante Läufe oft aus, trotzdem fehlt nichts. Und weil die Fenster
in der Vergangenheit liegen, sind die Zeiten schon die tatsächlichen.
Verspätete Züge, die noch unterwegs sind, kommen beim nächsten Lauf dazu.
"""

import json
import sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from gleis20.api import ApiError, OpenBoardsClient, load_dotenv
from gleis20.parse import parse_arrivals, truncated
from gleis20.store import load_days, merge_arrivals, save_days

BERLIN = ZoneInfo("Europe/Berlin")
DATA_DIR = "data"
# Zeitfenster relativ zu jetzt, in Minuten. Das letzte reicht etwas in die
# Zukunft, damit schon bekannte Ausfälle und Prognosen sichtbar werden.
# GitHub startet geplante Läufe unzuverlässig, manchmal stundenlang gar nicht.
# Darum schaut jeder Lauf 12 Stunden zurück: So geht nichts verloren, solange
# mindestens alle 12 Stunden ein Lauf klappt.
FENSTER = [(-60 * (h + 1), -60 * h) for h in range(11, -1, -1)] + [(0, 30)]


def main():
    load_dotenv()
    stationen = json.load(open("stations.json", encoding="utf-8"))["stations"]
    client = OpenBoardsClient()

    jetzt = datetime.now(BERLIN).replace(second=0, microsecond=0)
    jetzt_lokal = jetzt.replace(tzinfo=None)
    tage = sorted({(jetzt_lokal + timedelta(days=d)).date() for d in (-1, 0, 1)})
    zeilen = load_days(DATA_DIR, tage)

    fehler = 0
    for station in stationen:
        eva = station["eva"]
        try:
            neu = gesehen = 0
            for von, bis in FENSTER:
                antwort = client.arrivals(eva, jetzt + timedelta(minutes=von), jetzt + timedelta(minutes=bis),
                                          regional=station.get("regional", False))
                if truncated(antwort):
                    print(f"  Hinweis: Antwort für {station['name']} gekürzt", file=sys.stderr)
                ankuenfte = parse_arrivals(antwort, eva, station["name"])
                gesehen += len(ankuenfte)
                neu += merge_arrivals(zeilen, ankuenfte, jetzt_lokal)
            print(f"{station['name']:<24} ok, {gesehen} Ankünfte gesehen, {neu} neu")
        except ApiError as e:
            fehler += 1
            print(f"{station['name']:<24} FEHLER: {e}", file=sys.stderr)

    save_days(DATA_DIR, zeilen)
    print(f"{len(zeilen)} Ankünfte in den Tagesdateien {', '.join(str(t) for t in tage)}")

    # Fallen alle Bahnhöfe aus, soll der Lauf rot werden (Mail von GitHub)
    if fehler == len(stationen):
        sys.exit(1)


if __name__ == "__main__":
    main()
