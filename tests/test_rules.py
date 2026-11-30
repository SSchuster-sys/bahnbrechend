import pytest

from gleis20.rules import entschaedigung, mindestens_eins, wilson, zugbindung_aufgehoben


def test_zugbindung():
    assert not zugbindung_aufgehoben(19)
    assert zugbindung_aufgehoben(20)
    assert zugbindung_aufgehoben(0, ausfall=True)


@pytest.mark.parametrize("minuten, erwartet", [(59, 0), (60, 12.5), (119, 12.5), (120, 25.0)])
def test_entschaedigung(minuten, erwartet):
    assert entschaedigung(50, minuten) == erwartet


def test_mindestbetrag():
    assert entschaedigung(12, 70) == 0.0  # 3 Euro liegt unter 4 Euro


def test_mindestens_eins():
    assert round(mindestens_eins(0.3, 2), 2) == 0.51


def test_kleine_stichprobe_zaehlt_weniger():
    assert wilson(1, 1)[0] < wilson(30, 40)[0]
    lo, hi = wilson(30, 40)
    assert lo < 0.75 < hi
