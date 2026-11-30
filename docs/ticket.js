/* Mein Ticket: Prüfung gegen die Messdaten, Fahrgastrechte, Ticket-Lotto. Alles bleibt im Browser. */
G20.start(function (data) {
  "use strict";
  var $ = G20.$, esc = G20.esc, pct = G20.pct, euro = G20.euro;
  var KEY = "gleis20.tickets";
  var s = data.summary, rows = (data.recent && data.recent.rows) || [];
  var trains = (s && s.trains) || [];

  function stationName(eva) {
    var x = data.stations.find(function (st) { return st.eva === eva; });
    return x ? x.name : eva;
  }

  $("#ticket-eva").innerHTML = data.stations.map(function (st) {
    return '<option value="' + st.eva + '">' + esc(st.name) + "</option>";
  }).join("");
  var namen = {}; trains.forEach(function (t) { namen[t.train] = 1; });
  $("#train-suggest").innerHTML = Object.keys(namen).sort().map(function (n) { return '<option value="' + esc(n) + '">'; }).join("");

  function pruefen(t) {
    var treffer = rows.find(function (r) { return r[0] === t.date && r[1] === t.train && r[2] === t.eva; });
    var stat = trains.find(function (x) { return x.train === t.train && x.eva === t.eva; });
    if (treffer) {
      var d = treffer[4], ausfall = treffer[5] === 1;
      return { art: ausfall || d >= G20.SCHWELLE ? "frei" : "gebunden", d: d, ausfall: ausfall };
    }
    return { art: t.date >= G20.todayIso() ? "offen" : "unbekannt", stat: stat };
  }

  function render() {
    var list = G20.load(KEY, []);
    list.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var box = $("#ticket-list");
    if (!list.length) {
      box.innerHTML = '<div class="card empty">Noch kein Ticket. Probier es mit einem Zug von der Startseite und einem vergangenen Tag.</div>';
      return;
    }
    box.innerHTML = list.map(function (t, i) {
      var r = pruefen(t), status, info = [];
      if (r.art === "frei") {
        status = r.ausfall ? "Fiel aus: Zugbindung aufgehoben" : "+" + r.d + " min: Zugbindung aufgehoben";
        info.push("Gilt für eine spätere Fahrt bis <b>" + G20.dateDe(G20.addYear(t.date)) + "</b>");
        if (!r.ausfall) {
          var e = G20.entschaedigung(t.price, r.d);
          if (e.betrag) info.push("Entschädigung <b>" + euro(e.betrag) + "</b>");
        }
        info.push("Im DB Navigator prüfen, Screenshot machen");
      } else if (r.art === "gebunden") {
        status = (r.d > 0 ? "+" + r.d + " min" : "Pünktlich") + ": Zugbindung gilt";
        info.push("Es fehlten " + (G20.SCHWELLE - r.d) + " Minuten");
      } else if (r.art === "offen") {
        status = "Steht noch an";
        info.push(r.stat ? "Bisher " + r.stat.lifted + " von " + r.stat.n + " Fahrten frei (" + pct(r.stat.share) + ")" : "Noch keine Messung für diesen Zug hier");
      } else {
        status = "Keine Messung";
        info.push("Zug, Tag und Ziel prüfen. Daten reichen sechs Wochen zurück.");
      }
      return '<article class="ticket ' + r.art + '"><div class="ticket-head"><b>' + esc(t.train) + "</b><span>" + G20.dateDe(t.date) +
        " · " + esc(stationName(t.eva)) + " · " + euro(t.price) + '</span></div><div class="status">' + status +
        '</div><div class="facts">' + info.map(function (x) { return "<span>" + x + "</span>"; }).join("") +
        '</div><button class="ghost small" data-del="' + i + '" type="button">Entfernen</button></article>';
    }).join("");
    G20.save(KEY, list);
    box.querySelectorAll("[data-del]").forEach(function (b) {
      b.addEventListener("click", function () {
        var l = G20.load(KEY, []); l.splice(Number(b.dataset.del), 1); G20.save(KEY, l); render();
      });
    });
  }

  var form = $("#ticket-form");
  form.date.value = G20.todayIso();
  var vor = new URLSearchParams(location.search);
  if (vor.get("zug")) form.train.value = vor.get("zug");
  if (vor.get("bf")) form.eva.value = vor.get("bf");
  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var l = G20.load(KEY, []);
    l.push({ train: G20.normTrain(form.train.value), date: form.date.value, eva: form.eva.value, price: Number(form.price.value) || 0 });
    G20.save(KEY, l);
    form.train.value = ""; form.price.value = "";
    render();
  });
  render();

  // Fahrgastrechte
  var rf = $("#rights-form");
  function rechte() {
    var preis = Number(rf.price.value) || 0, min = Number(rf.delay.value) || 0;
    var e = G20.entschaedigung(preis, min);
    var text = "<strong>" + euro(e.betrag) + "</strong>bei +" + min + " min. ";
    text += e.anteil ? (e.betrag ? e.anteil * 100 + " % des Preises." : euro(e.roh) + " liegt unter 4 Euro und wird nicht ausgezahlt.") : "Entschädigung gibt es ab 60 min.";
    text += min >= G20.SCHWELLE ? " Zugbindung aufgehoben." : " Zugbindung gilt noch.";
    $("#rights-out").innerHTML = text;
  }
  rf.addEventListener("input", rechte); rechte();

  // Ticket-Lotto: P(mindestens eins frei) = 1 - (1 - p)^n
  var lf = $("#lotto-form");
  var optionen = [];
  if (s && s.types.fern.n) optionen.push(["Durchschnitt Fernverkehr", s.types.fern.share]);
  trains.filter(function (t) { return t.n >= 3; }).slice(0, 15).forEach(function (t) {
    optionen.push([t.train + " in " + t.station, t.share]);
  });
  [0.1, 0.2, 0.3, 0.5].forEach(function (p) { optionen.push(["eigene Annahme " + pct(p), p]); });
  $("#lotto-p").innerHTML = optionen.map(function (o, i) { return '<option value="' + i + '">' + esc(o[0]) + " (" + pct(o[1]) + ")</option>"; }).join("");
  function lotto() {
    var n = Number(lf.n.value), p = optionen[Number(lf.p.value)][1];
    var mind = 1 - Math.pow(1 - p, n);
    var balls = "";
    for (var i = 0; i < n; i++) balls += '<i class="ball" style="--p:' + p + '"></i>';
    $("#lotto-out").innerHTML = "<strong>" + pct(mind) + "</strong>Chance, dass von " + n + (n === 1 ? " Ticket" : " Tickets") +
      " mindestens eins frei wird. Im Mittel " + (n * p).toLocaleString("de-DE", { maximumFractionDigits: 1 }) +
      " Tickets.<div class=\"balls\">" + balls + "</div>";
  }
  lf.addEventListener("input", lotto); lotto();
});
