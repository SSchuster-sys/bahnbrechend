import io
import zipfile

from gleis20.fahrplan import build

STATIONEN = [
    {"eva": "1", "name": "A-Stadt"},
    {"eva": "2", "name": "B-Dorf", "gtfs_names": ["B-Dorf Hauptbahnhof"]},
    {"eva": "3", "name": "C-Hafen"},
]


def _zip(pfad, dateien):
    with zipfile.ZipFile(pfad, "w") as z:
        for name, text in dateien.items():
            z.writestr(name, text)


def test_fahrplan_behaelt_nur_unsere_halte(tmp_path):
    pfad = tmp_path / "feed.zip"
    _zip(pfad, {
        "stops.txt": "stop_name,parent_station,stop_id\nA-Stadt,,a\nB-Dorf Hauptbahnhof,,bp\nGleis 1,bp,b1\nIrgendwo,,x\nC-Hafen,,c\n",
        "routes.txt": "route_id,route_short_name\nr1,ICE 41\nr2,RE 9\n",
        "trips.txt": "route_id,service_id,trip_id\nr1,s1,t1\nr2,s1,t2\n",
        "calendar.txt": "monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date,service_id\n"
                        "1,1,1,1,1,0,0,20261130,20261206,s1\n",
        "calendar_dates.txt": "service_id,exception_type,date\ns1,2,20261202\n",
        "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
                          "t1,08:00:00,08:02:00,a,1\nt1,08:30:00,08:31:00,x,2\nt1,09:10:00,09:12:00,b1,3\n"
                          "t2,09:20:00,09:20:00,bp,1\nt2,25:05:00,25:05:00,c,2\n",
    })
    from datetime import date
    fp = build([str(pfad)], STATIONEN, heute=date(2026, 11, 30))
    assert fp["first_day"] == "2026-11-30"
    assert fp["missing"] == []
    ice = [t for t in fp["trips"] if t[0] == "ICE 41"][0]
    assert ice[2] == [[0, 480, 482], [1, 550, 552]]  # Irgendwo fällt weg
    re9 = [t for t in fp["trips"] if t[0] == "RE 9"][0]
    assert re9[2][-1] == [2, 1505, 1505]  # Zeiten nach Mitternacht bleiben > 1440
    tage = fp["services"][ice[1]]
    assert 2 not in tage and 0 in tage and 5 not in tage  # Ausnahme am 2.12., kein Samstag
