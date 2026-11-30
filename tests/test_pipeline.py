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
    assert z[(EVA, "j-623")]["arr_delay"] == "24"
    assert z[(EVA, "j-2083")]["arr_delay"] == "1"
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
    assert summary["totals"]["n"] == 3
    assert summary["totals"]["lifted"] == 2  # 24 min und Ausfall
    assert summary["totals"]["cancelled"] == 1
    recent = json.loads((tmp_path / "out" / "recent.json").read_text(encoding="utf-8"))
    assert ["2026-11-29", "ICE 623", EVA, "13:12", 24, 0] in recent["rows"]
