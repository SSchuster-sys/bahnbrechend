/* Gleis 20: Verbindungen suchen und die Chance berechnen, dass die Zugbindung fällt.
 *
 * Läuft komplett im Browser. Eingaben:
 *   fahrplan.json      Fernverkehrsfahrplan der nächsten Wochen, nur Halte an unseren Bahnhöfen
 *   verspaetungen.json gemessene Verspätungen je Bahnhof und Zug (-1 = Ausfall)
 *
 * Die Chance einer Verbindung setzt sich aus Teilen zusammen:
 *   - je Umstieg: Wie oft kam der Zubringer so spät an, dass der Anschluss geplatzt wäre?
 *   - am Ziel:    Wie oft kam der letzte Zug 20 Minuten oder mehr zu spät oder fiel aus?
 * Die Zugbindung fällt, sobald einer dieser Fälle eintritt:
 *   Chance = 1 − (1 − Teil 1) × (1 − Teil 2) × …
 */
var G20C = (function () {
  "use strict";

  var SCHWELLE = 20;      // Minuten Verspätung am Ziel
  var MIN_UMSTIEG = 5;    // kürzeste Umstiegszeit, die wir als buchbar ansehen
  var MAX_WARTEN = 120;   // längste Wartezeit beim Umstieg
  var PUFFER = 2;         // so viele Minuten braucht man mindestens zum Umsteigen
  var MAX_UMSTIEGE = 2;
  var M_BAHNHOF = 20;     // Gewicht der Gesamtquote, wenn ein Bahnhof wenige Messungen hat
  var M_ZUG = 5;          // Gewicht der Bahnhofsquote, wenn ein Zug wenige Messungen hat

  function tagIso(erster, offset) {
    var p = erster.split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + offset));
    return d.toISOString().slice(0, 10);
  }
  function offsetVon(erster, iso) {
    var a = erster.split("-").map(Number), b = iso.split("-").map(Number);
    return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 864e5);
  }
  function uhr(min) {
    min = ((min % 1440) + 1440) % 1440;
    return String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");
  }

  /* ---------- Fahrplan vorbereiten ---------- */
  function vorbereiten(fp) {
    var tageJeMuster = fp.services.map(function (liste) {
      var s = {}; liste.forEach(function (d) { s[d] = true; }); return s;
    });
    return { fp: fp, tageJeMuster: tageJeMuster, cache: {} };
  }

  // Abfahrten je Bahnhof an einem Tag, nach Zeit sortiert
  function tagesIndex(plan, tag) {
    if (plan.cache[tag]) return plan.cache[tag];
    var ab = {};
    plan.fp.trips.forEach(function (t, ti) {
      if (!plan.tageJeMuster[t[1]][tag]) return;
      t[2].forEach(function (h, pos) {
        if (pos === t[2].length - 1) return;
        (ab[h[0]] = ab[h[0]] || []).push({ ti: ti, pos: pos, dep: h[2] });
      });
    });
    Object.keys(ab).forEach(function (k) { ab[k].sort(function (a, b) { return a.dep - b.dep; }); });
    plan.cache[tag] = ab;
    return ab;
  }

  /* ---------- Verbindungen suchen ---------- */
  function sucheTag(plan, von, nach, tag) {
    var trips = plan.fp.trips, ab = tagesIndex(plan, tag), ergebnisse = [];

    function weiter(station, frueh, spaet, legs, besucht) {
      (ab[station] || []).forEach(function (e) {
        if (e.dep < frueh || e.dep > spaet) return;
        var t = trips[e.ti];
        if (legs.some(function (l) { return l.ti === e.ti; })) return;
        for (var k = e.pos + 1; k < t[2].length; k++) {
          var halt = t[2][k], s = halt[0];
          if (besucht[s]) break;
          var leg = { ti: e.ti, zug: t[0], von: station, nach: s, ab: e.dep, an: halt[1] };
          if (s === nach) { ergebnisse.push(legs.concat([leg])); break; }
          if (legs.length < MAX_UMSTIEGE) {
            var b2 = Object.assign({}, besucht); b2[s] = true;
            weiter(s, halt[1] + MIN_UMSTIEG, halt[1] + MAX_WARTEN, legs.concat([leg]), b2);
          }
        }
      });
    }
    var start = {}; start[von] = true;
    weiter(von, 0, 1439, [], start);

    // Umstiege, die nichts bringen, fallen weg: Fährt ein Zug selbst
    // mindestens genauso früh ans Ziel, würde ihn kein Fahrplan anbieten.
    ergebnisse = ergebnisse.filter(function (legs) {
      var ankunft = legs[legs.length - 1].an;
      return legs.slice(0, -1).every(function (l) {
        var halte = trips[l.ti][2];
        return !halte.some(function (h) { return h[0] === nach && h[1] <= ankunft && h[1] > l.ab; });
      });
    });

    // Nur Verbindungen, die eine Fahrplanauskunft auch zeigen würde:
    // keine andere ist später los, früher da und hat höchstens so viele Umstiege.
    var conns = ergebnisse.map(function (legs) {
      return { tag: tag, legs: legs, ab: legs[0].ab, an: legs[legs.length - 1].an, umstiege: legs.length - 1 };
    });
    return conns.filter(function (c) {
      return !conns.some(function (o) {
        return o !== c && o.ab >= c.ab && o.an <= c.an && o.umstiege <= c.umstiege &&
          (o.ab > c.ab || o.an < c.an || o.umstiege < c.umstiege);
      });
    });
  }

  /* ---------- Quoten aus den Messungen ---------- */
  function zaehle(werte, trifft) {
    var k = 0; werte.forEach(function (v) { if (trifft(v)) k++; });
    return { k: k, n: werte.length };
  }

  function werteVon(eintraege) {
    var w = [];
    Object.keys(eintraege).forEach(function (k) { w = w.concat(eintraege[k].d); });
    return w;
  }
  // Alle Messungen einmal je Bahnhof und gesamt zusammenfassen (Zwischenspeicher)
  function sammlung(hist) {
    if (hist._sammlung) return hist._sammlung;
    var jeBahnhof = {}, alle = [];
    Object.keys(hist.stations || {}).forEach(function (eva) {
      jeBahnhof[eva] = werteVon(hist.stations[eva]);
      alle = alle.concat(jeBahnhof[eva]);
    });
    hist._sammlung = { jeBahnhof: jeBahnhof, alle: alle };
    return hist._sammlung;
  }

  function gattung(name) { return String(name || "").split(" ")[0]; }
  function platz(ankunft, zug) { return uhr(ankunft) + " " + gattung(zug); }

  // Geschätzte Quote für ein Ereignis (z. B. "20 min oder mehr") beim Zug, der zu dieser
  // Zeit an diesem Bahnhof ankommt ("Platz", z. B. "13:12 ICE").
  // Wenige Messungen beim Zug: die Quote des Bahnhofs zieht den Wert zu sich.
  // Wenige Messungen am Bahnhof: die Quote aller Bahnhöfe zieht den Bahnhofswert zu sich.
  function quote(hist, eva, platzKey, trifft) {
    var s = sammlung(hist);
    var eintrag = ((hist.stations || {})[eva] || {})[platzKey];
    var g = zaehle(s.alle, trifft), b = zaehle(s.jeBahnhof[eva] || [], trifft), z = zaehle(eintrag ? eintrag.d : [], trifft);
    var pg = g.n ? g.k / g.n : 0.1;
    var pb = (b.k + M_BAHNHOF * pg) / (b.n + M_BAHNHOF);
    var p = (z.k + M_ZUG * pb) / (z.n + M_ZUG);
    return { p: p, zug: z, bahnhof: b, gesamt: g, pb: pb, pg: pg, nummer: eintrag ? eintrag.z : "" };
  }

  // Zugname für die Anzeige: die Zugnummer aus den Messungen, sonst die Linie aus dem Fahrplan
  function zugName(fp, hist, leg) {
    var e = ((hist.stations || {})[fp.stations[leg.nach]] || {})[platz(leg.an, leg.zug)];
    if (e && gattung(e.z) === gattung(leg.zug)) return e.z;
    var teile = String(leg.zug).split(" ");
    return /^(ICE|IC|EC|ECE|EN|NJ|RJ|RJX|TGV)$/.test(teile[0]) && teile[1] ? teile[0] + " (Linie " + teile[1] + ")" : leg.zug;
  }

  function chance(fp, hist, conn) {
    var teile = [];
    conn.legs.forEach(function (l, i) {
      var eva = fp.stations[l.nach], key = platz(l.an, l.zug);
      if (i < conn.legs.length - 1) {
        var umstieg = conn.legs[i + 1].ab - l.an;
        var grenze = Math.max(1, umstieg - PUFFER + 1);
        var q = quote(hist, eva, key, function (v) { return v < 0 || v >= grenze; });
        teile.push({ art: "umstieg", eva: eva, zug: l.zug, platz: key, umstieg: umstieg, grenze: grenze, q: q });
      } else {
        var qz = quote(hist, eva, key, function (v) { return v < 0 || v >= SCHWELLE; });
        teile.push({ art: "ziel", eva: eva, zug: l.zug, platz: key, grenze: SCHWELLE, q: qz });
      }
    });
    var bleibt = teile.reduce(function (acc, t) { return acc * (1 - t.q.p); }, 1);
    var minN = Math.min.apply(null, teile.map(function (t) { return t.q.zug.n; }));
    return { p: 1 - bleibt, teile: teile, datenlage: minN >= 10 ? "gut" : minN >= 3 ? "mittel" : "dünn" };
  }

  // Faustregel ohne echte Preise: Randzeiten und die Wochenmitte sind oft günstiger
  function preisTipp(fp, conn) {
    var iso = tagIso(fp.first_day, conn.tag);
    var p = iso.split("-").map(Number);
    var wt = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); // 0 = So
    if (conn.ab < 7 * 60 || conn.ab >= 21 * 60) return "Randzeit";
    if (wt >= 2 && wt <= 4) return "Wochenmitte";
    return "";
  }

  /* ---------- Alles zusammen ---------- */
  // Sucht von "erster Tag" bis zum Reisedatum alle Verbindungen und sortiert nach Chance.
  function suche(plan, hist, vonEva, nachEva, abTag, bisTag) {
    var fp = plan.fp;
    var von = fp.stations.indexOf(vonEva), nach = fp.stations.indexOf(nachEva);
    if (von < 0 || nach < 0 || von === nach) return [];
    var alle = [];
    for (var tag = Math.max(0, abTag); tag <= Math.min(bisTag, fp.days - 1); tag++) {
      sucheTag(plan, von, nach, tag).forEach(function (c) {
        c.chance = chance(fp, hist, c);
        c.datum = tagIso(fp.first_day, c.tag);
        c.tipp = preisTipp(fp, c);
        alle.push(c);
      });
    }
    alle.sort(function (a, b) { return b.chance.p - a.chance.p || a.tag - b.tag || a.ab - b.ab; });
    return alle;
  }

  // Für den Link "Wie entsteht die Zahl?": Verbindung kurz in der URL ablegen
  function kodieren(conn) {
    return [conn.tag].concat(conn.legs.map(function (l) { return [l.ti, l.von, l.nach].join("."); })).join("~");
  }
  function dekodieren(plan, text) {
    var teile = String(text || "").split("~");
    var tag = Number(teile.shift());
    var legs = teile.map(function (t) {
      var x = t.split(".").map(Number), trip = plan.fp.trips[x[0]];
      if (!trip) return null;
      var a = trip[2].filter(function (h) { return h[0] === x[1]; })[0];
      var b = trip[2].filter(function (h) { return h[0] === x[2]; })[0];
      return a && b ? { ti: x[0], zug: trip[0], von: x[1], nach: x[2], ab: a[2], an: b[1] } : null;
    });
    if (!legs.length || legs.some(function (l) { return !l; }) || isNaN(tag)) return null;
    return { tag: tag, legs: legs, ab: legs[0].ab, an: legs[legs.length - 1].an, umstiege: legs.length - 1,
      datum: tagIso(plan.fp.first_day, tag) };
  }

  return {
    SCHWELLE: SCHWELLE, MIN_UMSTIEG: MIN_UMSTIEG, PUFFER: PUFFER, MAX_UMSTIEGE: MAX_UMSTIEGE,
    M_BAHNHOF: M_BAHNHOF, M_ZUG: M_ZUG,
    vorbereiten: vorbereiten, sucheTag: sucheTag, suche: suche, chance: chance, quote: quote,
    preisTipp: preisTipp, zugName: zugName, platz: platz, tagIso: tagIso, offsetVon: offsetVon, uhr: uhr, kodieren: kodieren, dekodieren: dekodieren
  };
})();
if (typeof module !== "undefined") module.exports = G20C;
