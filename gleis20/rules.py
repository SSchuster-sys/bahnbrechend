"""Regeln rund um Zugbindung und Fahrgastrechte (Stand November 2026, ohne Gewähr).

Dieselben Regeln stehen für die Webseite noch einmal in docs/common.js.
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


def mindestens_eins(p, n):
    """Wahrscheinlichkeit, dass von n Tickets mindestens eins frei wird (unabhängig angenommen)."""
    return 1 - (1 - p) ** n


def wilson(treffer, n, z=1.96):
    """95-%-Spanne für einen Anteil (Wilson-Intervall).

    Bei 1 von 1 ist die Spanne riesig, bei 30 von 40 eng. Darum sortiert
    Gleis 20 Züge nach der Untergrenze: Ausreißer mit wenigen Fahrten
    landen nicht oben.
    """
    if n == 0:
        return 0.0, 0.0
    p = treffer / n
    nenner = 1 + z * z / n
    mitte = p + z * z / (2 * n)
    abstand = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return max(0.0, (mitte - abstand) / nenner), min(1.0, (mitte + abstand) / nenner)
