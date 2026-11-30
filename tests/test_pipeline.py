import json
from datetime import datetime

from gleis20.analyse import build
from gleis20.parse import parse_arrivals, parse_time, truncated
from gleis20.store import is_final, load_days, merge_arrivals, save_days

EVA = "8000025"


def antwort():
    return json.load(open("tests/fixtures/arrivals_bamberg.json", encoding="utf-8"))


def test_ankuenfte_nur_dieser_bahnhof():
    a = parse_arrivals(antwort(), EVA)
    assert [x["train"] for x in a] == ["ICE 623", "ICE 1505", "IC 2083"]
    ice = a[0]
    assert ice["station"] == "Bamberg"
    assert ice["origin"] == "Berlin Hbf"
    assert ice["destination"] == "München Hbf"
    assert ice["planned_arr"] == datetime(2026, 11, 29, 13, 12)
    assert a[1]["cancelled"] is True
    assert [x["type"] for x in a] == ["fern", "fern", "fern"]


def test_zeitzone_wird_ortszeit():
    # 12:12 UTC ist im Winter 13:12 in Deutschland
    assert parse_time("2026-11-29T12:12:00Z") == datetime(2026, 11, 29, 13, 12)


def test_gekuerzt():
    assert not truncated(antwort())
    assert truncated({"meta": {"truncatedTransportTypes": ["HIGH_SPEED_TRAIN"]}})


def _zeilen(jetzt):
    zeilen = {}
    merge_arrivals(zeilen, parse_arrivals(antwort(), EVA), jetzt)
    return zeilen


def test_verspaetung_und_ausfall():
    z = _zeilen(datetime(2026, 11, 29, 14, 17))
    assert z[(EVA, "j-623")]["delay"] == "24"
    assert z[(EVA, "j-2083")]["delay"] == "1"
    assert z[(EVA, "j-1505")]["cancelled"] == "1"


def test_erst_nach_ankunft_final():
    assert not is_final(_zeilen(datetime(2026, 11, 29, 13, 20))[(EVA, "j-623")])  # Ist 13:36
    assert is_final(_zeilen(datetime(2026, 11, 29, 14, 17))[(EVA, "j-623")])


def test_zweimal_sammeln_ergibt_keine_dubletten(tmp_path):
    jetzt = datetime(2026, 11, 29, 14, 17)
    for _ in range(2):
        zeilen = load_days(tmp_path, [jetzt])
        merge_arrivals(zeilen, parse_arrivals(antwort(), EVA), jetzt)
        save_days(tmp_path, zeilen)
    datei = tmp_path / "2026-11" / "2026-11-29.csv"
    assert len(datei.read_text(encoding="utf-8").strip().splitlines()) == 1 + 3


def test_auswertung(tmp_path):
    jetzt = datetime(2026, 11, 29, 14, 17)
    save_days(tmp_path / "data", _zeilen(jetzt))
    summary = build(tmp_path / "data", tmp_path / "out", jetzt=jetzt)
    t = summary["total"]
    assert t["n"] == 3
    assert t["lifted"] == 2  # 24 min und Ausfall
    assert t["cancelled"] == 1
    assert t["punctual"] == 0.5  # von 2 gefahrenen ist einer unter 6 min
    assert sum(summary["hist"]["fern"]) == 3
    recent = json.loads((tmp_path / "out" / "recent.json").read_text(encoding="utf-8"))
    assert ["2026-11-29", "ICE 623", EVA, "13:12", 24, 0] in recent["rows"]
    feed = (tmp_path / "out" / "feed.xml").read_text(encoding="utf-8")
    assert f"<title>ICE 623 | {EVA} | 2026-11-29 | 13:12</title>" in feed
    assert "delay=24;cancelled=0;lifted=1" in feed
    versp = json.loads((tmp_path / "out" / "verspaetungen.json").read_text(encoding="utf-8"))
    assert versp["stations"][EVA]["13:12 ICE"] == {"z": "ICE 623", "d": [24]}
    csv_text = (tmp_path / "out" / "ankuenfte.csv").read_text(encoding="utf-8")
    assert csv_text.startswith("date,time,hour,weekday,eva,station,train,type,route,delay,cancelled,lifted")
    assert f"2026-11-29,13:12,13,So,{EVA}," in csv_text


def test_alte_dateien_werden_gelesen(tmp_path):
    datei = tmp_path / "2026-11" / "2026-11-30.csv"
    datei.parent.mkdir()
    datei.write_text(
        "date,eva,station,stop_id,train,category,origin,destination,planned_arr,planned_dep,"
        "actual_arr,actual_dep,arr_delay,dep_delay,cancelled,last_seen\n"
        "2026-11-30,8000085,Düsseldorf Hbf,x1,ICE 222,ICE,A,B,2026-11-30T07:10,,2026-11-30T08:22,,72,,0,2026-11-30T10:55\n",
        encoding="utf-8",
    )
    zeilen = load_days(tmp_path, [datetime(2026, 11, 30)])
    z = zeilen[("8000085", "x1")]
    assert z["delay"] == "72" and z["type"] == "fern" and z["planned"] == "2026-11-30T07:10"
