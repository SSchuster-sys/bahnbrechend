"""Einmaliger Test: Welche Quelle liefert Fahrpläne für zukünftige Tage?"""
import io, json, os, sys, urllib.request, zipfile, csv
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
sys.path.insert(0, ".")
from gleis20.api import OpenBoardsClient, FERNVERKEHR

B = ZoneInfo("Europe/Berlin")
c = OpenBoardsClient()
start = (datetime.now(B) + timedelta(days=7)).replace(hour=8, minute=0, second=0, microsecond=0)
for pfad in ("/departures",):
    try:
        a = c._post(pfad, {
            "stopPlaceOrStation": {"evaNumbers": ["8000025"], "boardConfigurations": ["NONE"]},
            "timeWindow": {"timeStart": start.isoformat(), "timeEnd": (start + timedelta(hours=1)).isoformat()},
            "transportTypes": FERNVERKEHR, "maxEntriesPerTransportType": 5, "maxViaStops": 30, "languages": ["deu"]})
        print(pfad, "keys", list(a.keys()))
        eintraege = a.get("departures") or []
        print("anzahl", len(eintraege))
        if eintraege:
            print(json.dumps(eintraege[0], ensure_ascii=False)[:3000])
    except Exception as e:
        print(pfad, "FEHLER", e)

for url in ["https://download.gtfs.de/germany/fv_free/latest.zip"]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "gleis20-probe"})
        data = urllib.request.urlopen(req, timeout=120).read()
        z = zipfile.ZipFile(io.BytesIO(data))
        print(url, len(data), "bytes")
        for i in z.infolist():
            print("  ", i.filename, i.file_size)
        for name in ("feed_info.txt", "agency.txt"):
            if name in z.namelist():
                print(name, z.read(name).decode("utf-8")[:500])
        stops = list(csv.DictReader(io.TextIOWrapper(z.open("stops.txt"), "utf-8-sig")))
        print("stops header", list(stops[0].keys()))
        for s in stops:
            if any(k in s["stop_name"] for k in ("Bamberg", "Neuss", "Freiburg(Breisgau)", "Köln Hbf", "Frankfurt(Main)Hbf", "Flughafen")):
                print("  ", s)
        cal = z.read("calendar.txt").decode("utf-8-sig").splitlines()[:3] if "calendar.txt" in z.namelist() else []
        print("calendar", cal)
        st = z.open("stop_times.txt"); print("stop_times head", [next(st).decode() for _ in range(3)])
    except Exception as e:
        print(url, "FEHLER", e)
