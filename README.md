# Gleis 20

**Welcher Sparpreis hat die beste Chance, dass seine Zugbindung fällt? Gleis 20 rechnet es aus echten Verspätungsdaten aus.**

👉 **[Live-Seite](https://sschuster-sys.github.io/bahnbrechend/)**

[![Daten sammeln](https://github.com/SSchuster-sys/bahnbrechend/actions/workflows/collect.yml/badge.svg)](https://github.com/SSchuster-sys/bahnbrechend/actions/workflows/collect.yml)
[![Tests](https://github.com/SSchuster-sys/bahnbrechend/actions/workflows/tests.yml/badge.svg)](https://github.com/SSchuster-sys/bahnbrechend/actions/workflows/tests.yml)

Ab 20 Minuten Verspätung am Ziel, bei einem Ausfall oder einem geplatzten Umstieg ist die Zugbindung eines Sparpreises aufgehoben. Das Ticket gilt dann auch an einem anderen Tag. Inspiriert von [Bahnbrechend](https://bahnbrechend.net/) wollte ich verstehen, wie man so etwas selbst baut: mit offenen Daten, ohne Server und nachvollziehbar.

- **Start:** Von, Nach und den Tag eingeben, an dem du wirklich fahren willst. Gleis 20 sucht im Fahrplan alle Verbindungen bis dahin und sortiert sie nach der Chance, dass die Zugbindung fällt.
- **Historie:** Aus welchen Messungen, aus welchem Zeitraum, und wie sich die Chance einer Verbindung Schritt für Schritt zusammensetzt.

## So funktioniert es

```mermaid
flowchart LR
    A[DB OpenBoards API] -->|stündlich| B[GitHub Actions<br/>collect.py]
    B --> C[(data/<br/>CSV pro Tag)]
    C --> D[build_site.py<br/>Verspätungen je Zug]
    F[gtfs.de Fahrplan] -->|wöchentlich| G[build_fahrplan.py<br/>Fahrten an unseren Bahnhöfen]
    D --> E[Webseite<br/>sucht Verbindungen im Browser]
    G --> E
```

Kein Server, keine Datenbank, keine Kosten: GitHub Actions sammelt, das Repository speichert, GitHub Pages zeigt an.

## Wie die Chance entsteht

Für jede Verbindung zählt Gleis 20, wie oft der letzte Zug am Ziel 20 Minuten oder mehr zu spät war oder ausfiel, und bei jedem Umstieg, wie oft der Zubringer so spät war, dass der Anschluss weg gewesen wäre. Die Zugbindung fällt, sobald eines davon eintritt:

`Chance = 1 − (1 − Ziel) × (1 − Umstieg 1) × (1 − Umstieg 2)`

Messungen und Fahrplan werden über Bahnhof, geplante Ankunft und Zuggattung verbunden, weil der offene Fahrplan Linien statt Zugnummern enthält.

## Vier Entscheidungen

- **Erst zählen, wenn der Zug da ist.** Vorher ist die Verspätung nur eine Prognose.
- **Wenige Messungen ehrlich behandeln.** Ein Zug mit drei Fahrten wird mit dem Durchschnitt seines Bahnhofs gemischt, der Bahnhof mit allen Bahnhöfen. Die Seite zeigt die Datenlage bei jedem Ergebnis.
- **Median statt Durchschnitt.** Wenige extrem späte Züge verzerren den Durchschnitt.
- **Unsicherheit zeigen.** Jede Quote hat eine 95-%-Spanne (Wilson). Züge mit wenigen Fahrten rutschen in Ranglisten nach unten.

## Selbst ausprobieren

```bash
python -m pytest                 # Tests, ohne API-Zugang
cp .env.example .env             # Zugang aus dem DB API Marketplace (OpenBoards, Plan Free)
python collect.py && python build_site.py
python build_fahrplan.py fv_free.zip rv_free.zip   # GTFS von gtfs.de
cd docs && python -m http.server # http://localhost:8000
```

Bahnhöfe stehen in `stations.json`.

## Daten

Verspätungen: DB InfraGO AG, OpenBoards API über den [DB API Marketplace](https://developers.deutschebahn.com/db-api-marketplace/apis/product/open-boards). Fahrplan: [gtfs.de](https://gtfs.de), Daten von DELFI e.V., CC BY 4.0. Preise sind nicht enthalten, dafür gibt es keine offene Schnittstelle. Die Chance ist eine Schätzung, keine Garantie; verbindlich ist der Hinweis im DB Navigator. Nicht kommerzielles Privatprojekt, kein Angebot der Deutschen Bahn. Keine Rechtsberatung. Code unter MIT-Lizenz.
