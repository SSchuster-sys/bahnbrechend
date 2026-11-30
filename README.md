# Gleis 20

**Wie oft wird im Fernverkehr die Zugbindung aufgehoben? Gleis 20 misst es selbst, stündlich, und prüft deine Tickets.**

[![Daten sammeln](https://github.com/SSchuster-sys/gleis20/actions/workflows/collect.yml/badge.svg)](https://github.com/SSchuster-sys/gleis20/actions/workflows/collect.yml)
[![Tests](https://github.com/SSchuster-sys/gleis20/actions/workflows/tests.yml/badge.svg)](https://github.com/SSchuster-sys/gleis20/actions/workflows/tests.yml)

**Live-Seite:** https://sschuster-sys.github.io/gleis20/

Ab 20 Minuten erwarteter Verspätung am Ziel, bei einem Zugausfall oder einem verpassten Anschluss wird bei Sparpreis-Tickets die Zugbindung aufgehoben. Das Ticket gilt dann für eine spätere Verbindung, bis zu einem Jahr nach dem ursprünglichen Reisetag. Die Frage dahinter: Bei welchen Zügen passiert das wie oft, und was steht mir bei meiner Fahrt eigentlich zu?

## Was Gleis 20 kann

| | |
|---|---|
| **Messen** | Ein Skript fragt jede Stunde die offizielle OpenBoards API der Deutschen Bahn für acht Bahnhöfe ab und speichert jede Fernverkehrsankunft mit Plan- und Ist-Zeit. |
| **Auswerten** | Anteil der Ankünfte mit 20 Minuten oder mehr pro Bahnhof, pro Zug, pro Tag und als Wochenmuster (Wochentag × Stunde). |
| **Ticket-Wächter** | Ticket eintragen (Zug, Tag, Ziel, Preis). Die Seite zeigt, ob die Zugbindung laut Messung aufgehoben ist, wie viel Entschädigung zusteht und bis wann das Ticket noch nutzbar ist. Mit Kalendereintrag für den Ablauf. |
| **Rechner** | Fahrgastrechte (25 % ab 60 Minuten, 50 % ab 120 Minuten) und die Frage, ab welcher Wahrscheinlichkeit ein Sparpreis im Mittel günstiger ist als ein Flexpreis. |

### Anders als bestehende Tools

Es gibt bereits Tools, die Sparpreise mit hoher Verspätungswahrscheinlichkeit suchen, zum Beispiel Bahnbrechend. Gleis 20 setzt bewusst anders an:

- **Offene Daten statt Blackbox:** Jeder Messwert liegt als CSV im Repository, die Methode ist nachvollziehbar, die Grenzen stehen dabei.
- **Nach dem Kauf weiterdenken:** Der Ticket-Wächter begleitet das gekaufte Ticket bis zur Entschädigung und zum Ablaufdatum.
- **Kein Server, keine Installation:** Läuft in der Cloud über GitHub Actions und im Browser, auch auf dem Handy.
- **Datenschutz:** Tickets bleiben im Browser (localStorage), nichts wird hochgeladen.

## So funktioniert es

```mermaid
flowchart LR
    A[DB OpenBoards API<br/>Ankunftstafeln] -->|stündlich, GitHub Actions| B[collect.py<br/>JSON lesen, nur Fernverkehr]
    B --> C[(data/<br/>eine CSV pro Tag)]
    C --> D[build_site.py<br/>Kennzahlen berechnen]
    D --> E[docs/data/*.json]
    E --> F[Webseite<br/>GitHub Pages]
    G[Meine Tickets<br/>nur im Browser] --> F
```

1. **Sammeln** (`collect.py`): Pro Bahnhof vier Anfragen an die Ankunftstafel, je ein Fenster von einer Stunde, von drei Stunden zurück bis eine halbe Stunde voraus. Jede Ankunft bringt Soll-Zeit, aktuelle Zeit und Ausfall mit. Weil die Fenster überwiegend in der Vergangenheit liegen, ist die aktuelle Zeit meist schon die tatsächliche.
2. **Speichern** (`gleis20/store.py`): Eine CSV-Datei pro Tag. Jeder Halt hat einen eindeutigen Schlüssel, ein zweiter Lauf aktualisiert die Zeile statt sie zu verdoppeln.
3. **Auswerten** (`gleis20/analyse.py`): Eine Ankunft zählt erst, wenn sie vorbei ist. Vorher ist die Verspätung nur eine Prognose.
4. **Anzeigen** (`docs/`): Eine statische Seite liest die fertigen JSON-Dateien. Kein API-Schlüssel im Browser.

## Entscheidungen und warum

| Entscheidung | Warum |
|---|---|
| CSV im Repository statt Datenbank | Jede Änderung steht in der Versionsgeschichte, die Daten lassen sich in Excel öffnen, und es braucht keinen Datenbankserver. |
| Drei Stunden Rückblick pro Lauf | GitHub startet geplante Läufe manchmal verspätet oder gar nicht. So fehlt trotzdem keine Stunde, und verspätete Züge werden nachgetragen. |
| Nachfolger-API statt Altlast | Die alte Timetables API wird abgeschaltet. Gleis 20 nutzt direkt ihren Nachfolger OpenBoards. |
| Höfliche Abfragen | Höchstens eine Anfrage pro Sekunde und bei Fehler 429 oder 5xx ein neuer Versuch mit Wartezeit. Erlaubt wären 10 pro Sekunde. |
| Schlüssel nur als Secret | Client-ID und API-Key liegen lokal in `.env` (steht in `.gitignore`) und auf GitHub als Repository-Secrets. |
| Vorsichtige Sortierung | Züge werden nach der unteren Grenze eines 95-%-Intervalls sortiert (Wilson). Ein Zug mit 1 von 1 Verspätung landet nicht vor einem mit 30 von 40. |
| Nur Standardbibliothek | Der Sammler braucht kein `pip install`. Weniger Abhängigkeiten heißt weniger, was kaputtgehen kann. |

## Grenzen

- Gemessen wird an acht Bahnhöfen, nicht unbedingt am Ziel auf dem Ticket. Für die Zugbindung zählt die erwartete Verspätung am Zielbahnhof.
- Die Ist-Zeit ist die letzte Meldung der DB, keine Messung am Bahnsteig.
- Verbindlich ist nur der Hinweis im DB Navigator. Am besten einen Screenshot machen, der Hinweis verschwindet nach ein paar Tagen.
- Regeln laut bahn.de, Stand November 2026. Keine Rechtsberatung.

## Selbst ausprobieren

```bash
# Tests (brauchen keinen API-Zugang)
pip install -r requirements-dev.txt
python -m pytest

# Daten sammeln: kostenloses Konto im DB API Marketplace, OpenBoards (Plan Free) abonnieren
cp .env.example .env          # Client-ID und API-Key eintragen
python collect.py
python build_site.py

# Webseite lokal ansehen
cd docs && python -m http.server 8000
```

Bahnhöfe ändern: `stations.json` (EVA-Nummern der DB).

### Eigene Kopie in der Cloud betreiben

1. Repository forken.
2. *Settings → Secrets and variables → Actions*: `DB_CLIENT_ID` und `DB_API_KEY` anlegen.
3. *Settings → Pages*: Branch `main`, Ordner `/docs`.
4. *Actions → Daten sammeln → Run workflow* einmal von Hand starten. Danach läuft es jede Stunde.

## Projektstruktur

```
collect.py            Sammler, läuft stündlich
build_site.py         rechnet Kennzahlen für die Webseite
stations.json         gemessene Bahnhöfe
gleis20/api.py        Zugriff auf die OpenBoards API
gleis20/parse.py      JSON-Antwort in Python-Daten übersetzen
gleis20/store.py      CSV speichern und zusammenführen
gleis20/analyse.py    Kennzahlen berechnen
gleis20/rules.py      Zugbindung, Entschädigung, Rechner
docs/                 Webseite (HTML, CSS, JavaScript)
data/                 gesammelte Rohdaten
tests/                Tests mit Beispielantwort
```

## Ideen für später

- Benachrichtigung am Reisetag, sobald die Prognose 20 Minuten erreicht
- Ein MCP-Server, damit ein KI-Assistent Fragen wie „Welche meiner Tickets sind frei?“ direkt beantworten kann
- Historische Daten importieren, um schneller belastbare Quoten zu haben

## Datenquelle

Fahrplandaten: DB InfraGO AG, OpenBoards API über den [DB API Marketplace](https://developers.deutschebahn.com/db-api-marketplace/apis/product/open-boards). Es gelten die Nutzungsbedingungen der DB InfraGO. Gleis 20 ist ein nicht kommerzielles Privatprojekt und kein Angebot der Deutschen Bahn. Code unter MIT-Lizenz.
