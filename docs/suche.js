/* Startseite: Start, Ziel, Reisedatum → günstige Verbindungen an den Tagen davor mit Chance. */
G20.start(function (data) {
  "use strict";
  var $ = G20.$, esc = G20.esc, C = G20C;
  var WT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  var ANZEIGE = 15;

  var namen = {};
  data.stations.forEach(function (s) { namen[s.eva] = s.name; });
  var sortiert = data.stations.slice().sort(function (a, b) { return a.name.localeCompare(b.name, "de"); });
  ["#von", "#nach"].forEach(function (sel) {
    $(sel).innerHTML = sortiert.map(function (s) {
      return '<option value="' + s.eva + '">' + esc(s.name) + "</option>";
    }).join("");
  });

  // Letzte Eingabe merken (nur in diesem Browser)
  var merk = G20.load("gleis20.suche", { von: "8000025", nach: "8000274" });
  var q = new URLSearchParams(location.search);
  $("#von").value = q.get("von") || merk.von;
  $("#nach").value = q.get("nach") || merk.nach;

  function isoPlus(tage) {
    var d = new Date(); d.setDate(d.getDate() + tage);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  $("#datum").min = isoPlus(1);
  $("#datum").value = q.get("datum") || merk.datum && merk.datum >= isoPlus(1) && merk.datum || isoPlus(14);

  $("#tausch").addEventListener("click", function () {
    var v = $("#von").value; $("#von").value = $("#nach").value; $("#nach").value = v;
  });

  Promise.all([fetch("data/fahrplan.json").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
               fetch("data/verspaetungen.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })])
    .then(function (r) {
      var fp = r[0], hist = r[1] || { stations: {} };
      if (!fp) { $("#ergebnis").innerHTML = '<p class="empty">Der Fahrplan wird gerade erstellt. Bitte später noch einmal versuchen.</p>'; return; }
      var plan = C.vorbereiten(fp);
      var letzter = C.tagIso(fp.first_day, fp.days - 1);
      $("#abdeckung").textContent = "Wir messen nur an " + data.stations.length + " Bahnhöfen, darum stehen nur diese zur Wahl. " +
        "Fahrplan bis " + G20.dateDe(letzter) + ".";

      $("#suche").addEventListener("submit", function (ev) {
        ev.preventDefault();
        var von = $("#von").value, nach = $("#nach").value, datum = $("#datum").value;
        if (von === nach) { $("#ergebnis").innerHTML = '<p class="empty">Start und Ziel sind gleich.</p>'; return; }
        G20.save("gleis20.suche", { von: von, nach: nach, datum: datum });
        history.replaceState(null, "", "?von=" + von + "&nach=" + nach + "&datum=" + datum);
        suchen(plan, hist, von, nach, datum);
      });
      if (q.get("datum")) $("#suche").requestSubmit();
    });

  function suchen(plan, hist, von, nach, datum) {
    var fp = plan.fp;
    var ab = C.offsetVon(fp.first_day, isoPlus(1));
    var bis = Math.min(C.offsetVon(fp.first_day, datum), fp.days - 1);
    var ziel = $("#ergebnis");
    if (bis < ab) { ziel.innerHTML = '<p class="empty">Für dieses Datum haben wir noch keinen Fahrplan.</p>'; return; }
    ziel.innerHTML = '<p class="empty">Suche läuft …</p>';
    var alle = [], tag = ab;
    var vi = fp.stations.indexOf(von), ni = fp.stations.indexOf(nach);

    // Tag für Tag rechnen, damit die Seite nicht einfriert
    (function naechster() {
      if (tag > bis) { zeigen(fp, hist, alle, von, nach, datum, bis < C.offsetVon(fp.first_day, datum)); return; }
      C.sucheTag(plan, vi, ni, tag).forEach(function (c) {
        c.chance = C.chance(fp, hist, c);
        c.datum = C.tagIso(fp.first_day, c.tag);
        c.tipp = C.preisTipp(fp, c);
        alle.push(c);
      });
      ziel.innerHTML = '<p class="empty">Suche läuft … ' + G20.dateDe(C.tagIso(fp.first_day, tag)) + "</p>";
      tag++;
      setTimeout(naechster, 0);
    })();
  }

  function dauer(min) { return Math.floor(min / 60) + " h " + String(min % 60).padStart(2, "0") + " min"; }
  function wochentag(iso) { var p = iso.split("-").map(Number); return WT[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()]; }

  function bahnLink(c, von, nach) {
    var zeit = c.datum + "T" + C.uhr(c.ab) + ":00";
    var id = function (eva) { return encodeURIComponent("A=1@L=" + eva + "@"); };
    return "https://www.bahn.de/buchung/fahrplan/suche#sts=true&so=" + encodeURIComponent(namen[von]) + "&zo=" +
      encodeURIComponent(namen[nach]) + "&kl=2&soid=" + id(von) + "&zoid=" + id(nach) + "&hd=" + encodeURIComponent(zeit) + "&hza=D";
  }

  function karte(fp, hist, c, von, nach) {
    var p = c.chance.p;
    var legs = c.legs.map(function (l, i) {
      var weiter = c.legs[i + 1];
      return '<li><span class="t">' + C.uhr(l.ab) + "</span> <b>" + esc(C.zugName(fp, hist, l)) + "</b> bis " +
        esc(namen[fp.stations[l.nach]]) + ' <span class="t">' + C.uhr(l.an) + "</span>" +
        (weiter ? ' <span class="umstieg">' + (weiter.ab - l.an) + " min Umstieg</span>" : "") + "</li>";
    }).join("");
    var chips = [
      c.umstiege ? c.umstiege + (c.umstiege === 1 ? " Umstieg" : " Umstiege") : "direkt",
      dauer(c.an - c.ab),
      "Datenlage " + c.chance.datenlage
    ];
    if (c.tipp) chips.push("Preis-Tipp: " + c.tipp);
    return '<article class="conn"><div class="big ' + G20.tone(p) + '">' + Math.round(p * 100) + " %</div>" +
      '<div class="conn-body"><div class="conn-head"><b>' + wochentag(c.datum) + ", " + G20.dateDe(c.datum) + "</b> " +
      C.uhr(c.ab) + " → " + C.uhr(c.an) + "</div><ol class=\"legs\">" + legs + "</ol>" +
      '<div class="chips">' + chips.map(function (x) { return "<span>" + esc(x) + "</span>"; }).join("") + "</div>" +
      '<div class="conn-links"><a href="historie.html#v=' + C.kodieren(c) + '">Wie entsteht die Zahl?</a>' +
      '<a href="' + bahnLink(c, von, nach) + '" target="_blank" rel="noopener">Bei bahn.de suchen ↗</a></div></div></article>';
  }

  function zeigen(fp, hist, alle, von, nach, datum, gekuerzt) {
    alle.sort(function (a, b) { return b.chance.p - a.chance.p || a.tag - b.tag || a.ab - b.ab; });
    var ziel = $("#ergebnis");
    if (!alle.length) {
      ziel.innerHTML = '<p class="empty">Keine Verbindung mit höchstens zwei Umstiegen über unsere Bahnhöfe gefunden.</p>';
      return;
    }
    var kopf = '<div class="erg-head"><h2>' + alle.length + " Verbindungen bis " + G20.dateDe(datum) + "</h2>" +
      '<p class="hint">Sortiert nach der Chance, dass die Zugbindung fällt: 20 Minuten Verspätung am Ziel, Ausfall oder ein geplatzter Umstieg. ' +
      "Preise kennen wir nicht. Der Preis-Tipp ist nur eine Faustregel.</p>" +
      (gekuerzt ? '<p class="hint">Der Fahrplan reicht nur bis ' + G20.dateDe(C.tagIso(fp.first_day, fp.days - 1)) + ". Spätere Tage fehlen noch.</p>" : "") +
      "</div>";
    var gezeigt = ANZEIGE;
    function render() {
      ziel.innerHTML = kopf + alle.slice(0, gezeigt).map(function (c) { return karte(fp, hist, c, von, nach); }).join("") +
        (gezeigt < alle.length ? '<button type="button" class="ghost mehr" id="mehr">Weitere anzeigen</button>' : "");
      var m = $("#mehr");
      if (m) m.addEventListener("click", function () { gezeigt += ANZEIGE; render(); });
    }
    render();
  }
});
