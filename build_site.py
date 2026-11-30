"""Erzeugt aus data/ die Dateien docs/data/summary.json und docs/data/recent.json.

    python build_site.py
"""

import json
from pathlib import Path

from gleis20.analyse import build

if __name__ == "__main__":
    summary = build("data", "docs/data")
    # Bahnhofsliste für die Webseite mitliefern
    stationen = json.load(open("stations.json", encoding="utf-8"))["stations"]
    Path("docs/data/stations.json").write_text(
        json.dumps(stationen, ensure_ascii=False), encoding="utf-8"
    )
    t = summary["totals"]
    print(f"{t['n']} Ankünfte ausgewertet, {t['lifted']} mit aufgehobener Zugbindung ({t['share']:.0%})")
