"""Erzeugt docs/data/fahrplan.json aus dem GTFS-Fahrplänen (Fern- und Regionalverkehr) von gtfs.de.

    python build_fahrplan.py fv_free.zip rv_free.zip

Läuft einmal pro Woche über GitHub Actions (.github/workflows/fahrplan.yml).
"""

import json
import sys

from gleis20.fahrplan import build, write

if __name__ == "__main__":
    stationen = json.load(open("stations.json", encoding="utf-8"))["stations"]
    fahrplan = build(sys.argv[1:], stationen)
    write("docs/data/fahrplan.json", fahrplan)
    print(f"Fahrplan ab {fahrplan['first_day']} für {fahrplan['days']} Tage, {len(fahrplan['trips'])} Fahrten")
    if fahrplan["missing"]:
        print("Nicht im Fahrplan gefunden:", ", ".join(fahrplan["missing"]))
        sys.exit(1)
