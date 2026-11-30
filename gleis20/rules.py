"""Regeln rund um Zugbindung und Fahrgastrechte (Stand November 2026, ohne Gewähr).

Dieselben Regeln stehen für die Webseite noch einmal in docs/app.js.
"""

import math

from . import ZUGBINDUNG_MINUTEN


def zugbindung_aufgehoben(verspaetung_min, ausfall=False):
    """Ab 20 Minuten erwarteter Verspätung am Ziel oder bei Ausfall."""
    return ausfall or (verspaetung_min is not None and verspaetung_min >= ZUGBINDUNG_MINUTEN)


def entschaedigung(preis, verspaetung_min, mindestbetrag=4.0):
    """Fahrgastrechte: 25 % ab 60 Minuten, 50 % ab 120 Minuten Verspätung am Ziel.

    Beträge unter dem Mindestbetrag werden nicht ausgezahlt.
    """
    if verspaetung_min is None or verspaetung_min < 60:
        anteil = 0.0
    elif verspaetung_min < 120:
        anteil = 0.25
    else:
        anteil = 0.5
    betrag = round(preis * anteil, 2)
    return betrag if betrag >= mindestbetrag else 0.0


def flex_schwelle(sparpreis, flexpreis):
    """Ab welcher Wahrscheinlichkeit ist ein Sparpreis im Mittel günstiger als ein Flexpreis,
    wenn man auf jeden Fall flexibel sein muss?

    Kosten Sparpreis-Weg im Mittel: S + (1 - p) * F  (klappt es nicht, braucht man doch Flex)
    Kosten Flexpreis:               F
    Günstiger, wenn S + (1 - p) * F < F, also wenn p > S / F.
    """
    if flexpreis <= 0:
        raise ValueError("Flexpreis muss größer als 0 sein")
    return sparpreis / flexpreis


def wilson_untergrenze(treffer, n, z=1.96):
    """Vorsichtige Untergrenze für einen Anteil (95 %-Wilson-Intervall).

    Damit steht ein Zug mit 1 von 1 Verspätungen nicht vor einem Zug mit
    30 von 40: Bei kleiner Stichprobe ist die Untergrenze niedrig.
    """
    if n == 0:
        return 0.0
    p = treffer / n
    nenner = 1 + z * z / n
    mitte = p + z * z / (2 * n)
    abstand = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return max(0.0, (mitte - abstand) / nenner)
