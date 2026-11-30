import pytest

from gleis20.rules import entschaedigung, flex_schwelle, wilson_untergrenze, zugbindung_aufgehoben


def test_zugbindung():
    assert not zugbindung_aufgehoben(19)
    assert zugbindung_aufgehoben(20)
    assert zugbindung_aufgehoben(0, ausfall=True)


@pytest.mark.parametrize("minuten, erwartet", [(59, 0), (60, 12.5), (119, 12.5), (120, 25.0)])
def test_entschaedigung(minuten, erwartet):
    assert entschaedigung(50, minuten) == erwartet


def test_mindestbetrag():
    assert entschaedigung(12, 70) == 0.0  # 3 Euro liegt unter 4 Euro


def test_flex_schwelle():
    assert flex_schwelle(30, 120) == 0.25


def test_kleine_stichprobe_zaehlt_weniger():
    assert wilson_untergrenze(1, 1) < wilson_untergrenze(30, 40)
