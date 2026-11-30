# Gleis 20

**Wie oft ist dein Zug 20 Minuten zu spät? Ab da ist bei Sparpreisen die Zugbindung aufgehoben.**

👉 **[Live-Seite](https://sschuster-sys.github.io/bahnbrechend/)**

[![Daten sammeln](https://github.com/SSchuster-sys/bahnbrechend/actions/workflows/collect.yml/badge.svg)](https://github.com/SSchuster-sys/bahnbrechend/actions/workflows/collect.yml)
[![Tests](https://github.com/SSchuster-sys/bahnbrechend/actions/workflows/tests.yml/badge.svg)](https://github.com/SSchuster-sys/bahnbrechend/actions/workflows/tests.yml)

Gleis 20 fragt jede Stunde die Ankunftstafeln von 20 Bahnhöfen zwischen Bamberg, Köln, Neuss und Freiburg bei der Deutschen Bahn ab, speichert Soll- und Ist-Zeit und rechnet daraus:

- **Start:** Zielbahnhof wählen, sehen, welche Züge dort wie oft 20 Minuten zu spät kommen
- **Statistik:** Verteilung, Tagesverlauf, Bahnhöfe mit Unsicherheitsspanne, Fern- und Regionalverkehr
- **Mein Ticket:** Ist die Zugbindung gefallen, was steht mir zu? Dazu ein Ticket-Lotto

## So funktioniert es

```mermaid
flowchart LR
    A[DB OpenBoards API] -->|stündlich| B[GitHub Actions<br/>collect.py]
    B --> C[(data/<br/>CSV pro Tag)]
    C --> D[build_site.py<br/>Kennzahlen]
    D --> E[Webseite<br/>GitHub Pages]
```

Kein Server, keine Datenbank, keine Kosten: GitHub Actions sammelt, das Repository speichert, GitHub Pages zeigt an.

## Drei Entscheidungen

- **Erst zählen, wenn der Zug da ist.** Vorher ist die Verspätung nur eine Prognose.
- **Median statt Durchschnitt.** Wenige extrem späte Züge verzerren den Durchschnitt.
- **Unsicherheit zeigen.** Jede Quote hat eine 95-%-Spanne (Wilson). Züge mit wenigen Fahrten rutschen in Ranglisten nach unten.

## Selbst ausprobieren

```bash
python -m pytest                 # Tests, ohne API-Zugang
cp .env.example .env             # Zugang aus dem DB API Marketplace (OpenBoards, Plan Free)
python collect.py && python build_site.py
cd docs && python -m http.server # http://localhost:8000
```

Bahnhöfe stehen in `stations.json`.

## Daten

DB InfraGO AG, OpenBoards API über den [DB API Marketplace](https://developers.deutschebahn.com/db-api-marketplace/apis/product/open-boards). Nicht kommerzielles Privatprojekt, kein Angebot der Deutschen Bahn. Keine Rechtsberatung. Code unter MIT-Lizenz.
