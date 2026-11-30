"""Kleiner Client für die OpenBoards API der Deutschen Bahn (DB API Marketplace).

OpenBoards ist der Nachfolger der alten Timetables API und liefert
Ankunfts- und Abfahrtstafeln als JSON. Zugangsdaten kommen aus Umgebungsvariablen
(lokal aus einer .env-Datei, in GitHub Actions aus den Repository-Secrets)
und stehen nie im Code.
"""

import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE_URL = "https://apis.deutschebahn.com/db-api-marketplace/apis/open-boards/v1"

# Die kostenlose Stufe erlaubt 10 Anfragen pro Sekunde.
# Wir sind bewusst viel langsamer: eine Anfrage pro Sekunde.
PAUSE_SEKUNDEN = 1.0

# Produktklassen der API
FERNVERKEHR = ["HIGH_SPEED_TRAIN", "INTERCITY_TRAIN"]
REGIONAL = ["INTER_REGIONAL_TRAIN", "REGIONAL_TRAIN", "CITY_TRAIN"]


class ApiError(Exception):
    pass


def load_dotenv(path=".env"):
    """Liest KEY=VALUE-Zeilen aus einer .env-Datei, falls es sie gibt."""
    datei = Path(path)
    if not datei.exists():
        return
    for zeile in datei.read_text(encoding="utf-8").splitlines():
        zeile = zeile.strip()
        if not zeile or zeile.startswith("#") or "=" not in zeile:
            continue
        key, value = zeile.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"'))


class OpenBoardsClient:
    def __init__(self, client_id=None, api_key=None, pause=PAUSE_SEKUNDEN):
        self.client_id = client_id or os.environ.get("DB_CLIENT_ID")
        self.api_key = api_key or os.environ.get("DB_API_KEY")
        if not self.client_id or not self.api_key:
            raise ApiError(
                "DB_CLIENT_ID und DB_API_KEY fehlen. Lokal in .env eintragen, "
                "auf GitHub als Repository-Secrets."
            )
        self.pause = pause
        self._letzte_anfrage = 0.0

    def _post(self, pfad, nutzlast, versuche=3):
        url = BASE_URL + pfad
        headers = {
            "DB-Client-Id": self.client_id,
            "DB-Api-Key": self.api_key,
            "Accept": "application/json",
            "Content-Type": "application/json",
        }
        body = json.dumps(nutzlast).encode("utf-8")
        for versuch in range(1, versuche + 1):
            # Höflich bleiben: Mindestabstand zwischen zwei Anfragen
            warten = self.pause - (time.monotonic() - self._letzte_anfrage)
            if warten > 0:
                time.sleep(warten)
            self._letzte_anfrage = time.monotonic()

            anfrage = urllib.request.Request(url, data=body, headers=headers, method="POST")
            try:
                with urllib.request.urlopen(anfrage, timeout=30) as antwort:
                    return json.loads(antwort.read().decode("utf-8"))
            except urllib.error.HTTPError as fehler:
                if fehler.code in (429, 500, 502, 503, 504) and versuch < versuche:
                    # Zu viele Anfragen oder Serverproblem: warten und nochmal (Backoff)
                    time.sleep(5 * versuch)
                    continue
                if fehler.code in (401, 403):
                    raise ApiError(
                        f"HTTP {fehler.code}: Zugangsdaten falsch oder OpenBoards nicht abonniert"
                    ) from fehler
                raise ApiError(f"HTTP {fehler.code} bei {pfad}") from fehler
            except urllib.error.URLError as fehler:
                if versuch < versuche:
                    time.sleep(5 * versuch)
                    continue
                raise ApiError(f"Netzwerkfehler bei {pfad}: {fehler.reason}") from fehler
        return None

    def arrivals(self, eva, start, ende, regional=False):
        """Ankunftstafel eines Bahnhofs für ein Zeitfenster (datetime mit Zeitzone).

        Nur genau dieser Bahnhof (boardConfigurations NONE), sonst würde die API
        Nachbarhalte im selben Umsteigebereich mitliefern (z. B. Köln Messe/Deutz).
        """
        return self._post("/arrivals", {
            "stopPlaceOrStation": {"evaNumbers": [str(eva)], "boardConfigurations": ["NONE"]},
            "timeWindow": {"timeStart": start.isoformat(), "timeEnd": ende.isoformat()},
            "transportTypes": FERNVERKEHR + (REGIONAL if regional else []),
            "maxEntriesPerTransportType": 50,
            "maxViaStops": 0,
            "languages": ["deu"],
        })
