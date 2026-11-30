/* Historie: Datenbasis, wie die Chance entsteht, und Muster in den Messungen. */
G20.start(function (data) {
  "use strict";
  var $ = G20.$, pct = G20.pct, esc = G20.esc, C = G20C;
  var s = data.summary;
  var namen = {};
  data.stations.forEach(function (x) { namen[x.eva] = x.name; });

  function kpi(label, value, sub) {
    return '<div class="kpi"><div class="label">' + label + '</div><div class="value">' + value + '</div><div class="sub">' + sub + "</div></div>";
  }

  /* ---------- Datenbasis ---------- */
  function basis(fp, hist) {
    var p = s && s.period || {};
    var items = [
      kpi("Gemessen seit", p.from ? G20.dateDe(p.from) : "–", p.days ? p.days + (p.days === 1 ? " Tag" : " Tage") + " bis " + G20.dateDe(p.to) : "noch keine Daten"),
      kpi("Ankünfte", s ? G20.num(s.total.n) : "0", "stündlich von der DB abgefragt (OpenBoards API)"),
      kpi("Bahnhöfe", data.stations.length, "Fern- und Regionalverkehr"),
      kpi("Fahrplan bis", fp ? G20.dateDe(C.tagIso(fp.first_day, fp.days - 1)) : "–", "gtfs.de, wöchentlich neu")
    ];
    $("#basis").innerHTML = items.join("");
  }

  /* ---------- So entsteht die Zahl ---------- */
  function erklaerung(fp, hist) {
    var html = "<h2>So entsteht die Chance einer Verbindung</h2>";
    var v = (location.hash.match(/v=([^&]+)/) || [])[1];
    var conn = fp && v ? C.dekodieren(C.vorbereiten(fp), decodeURIComponent(v)) : null;
    html += '<ol class="prose-list">' +
      "<li><b>Fahrplan:</b> Gleis 20 sucht alle Verbindungen mit höchstens " + C.MAX_UMSTIEGE + " Umstiegen über unsere Bahnhöfe, " +
      "mit mindestens " + C.MIN_UMSTIEG + " Minuten zum Umsteigen.</li>" +
      "<li><b>Am Ziel:</b> Wie oft kam der letzte Zug " + C.SCHWELLE + " Minuten oder mehr zu spät an oder fiel aus?</li>" +
      "<li><b>Bei jedem Umstieg:</b> Wie oft kam der Zubringer so spät an, dass der Anschluss weg gewesen wäre? " +
      "Wir rechnen mit " + C.PUFFER + " Minuten, die man mindestens zum Umsteigen braucht. Bei 6 Minuten Umstieg zählt also jede Ankunft ab 5 Minuten Verspätung.</li>" +
      "<li><b>Wenige Messungen:</b> Hat ein Zug erst wenige Fahrten, mischen wir seinen Wert mit dem Durchschnitt des Bahnhofs " +
      "(so, als hätte er " + C.M_ZUG + " weitere Fahrten mit Bahnhofsdurchschnitt). Den Bahnhof mischen wir genauso mit allen Bahnhöfen (" + C.M_BAHNHOF + " Fahrten). " +
      "So springt die Zahl nicht wild, wenn ein Zug einmal zu spät war.</li>" +
      "<li><b>Zusammen:</b> Die Zugbindung fällt, sobald eines davon eintritt. Chance = 1 − (1 − Teil 1) × (1 − Teil 2) × …</li></ol>";
    if (!conn) {
      html += '<p class="hint">Tipp: Bei jedem Suchergebnis auf der Startseite führt „Wie entsteht die Zahl?“ hierher und rechnet die Verbindung Schritt für Schritt vor.</p>';
      $("#beispiel").innerHTML = html;
      return;
    }
    var ch = C.chance(fp, hist, conn);
    var zeilen = ch.teile.map(function (t, i) {
      var leg = conn.legs[i];
      var was = t.art === "ziel"
        ? "Ankunft am Ziel " + esc(namen[t.eva]) + ": " + C.SCHWELLE + " min oder mehr oder Ausfall"
        : "Umstieg in " + esc(namen[t.eva]) + " (" + t.umstieg + " min): Zubringer " + t.grenze + " min oder mehr zu spät oder Ausfall";
      var zug = t.q.zug.n ? t.q.zug.k + " von " + t.q.zug.n : "noch keine";
      var bf = t.q.bahnhof.n ? t.q.bahnhof.k + " von " + t.q.bahnhof.n + " (" + pct(t.q.bahnhof.k / t.q.bahnhof.n) + ")" : "keine";
      return "<tr><td>" + esc(C.zugName(fp, hist, leg)) + ", an " + C.uhr(leg.an) + "</td><td>" + was + '</td><td class="num">' + zug +
        '</td><td class="num">' + bf + '</td><td class="num"><b>' + pct(t.q.p) + "</b></td></tr>";
    }).join("");
    var formel = "1 − " + ch.teile.map(function (t) { return "(1 − " + pct(t.q.p) + ")"; }).join(" × ") + " = <b>" + pct(ch.p) + "</b>";
    html += "<h2 class=\"mt\">Deine Verbindung am " + G20.dateDe(conn.datum) + ", " + C.uhr(conn.ab) + " → " + C.uhr(conn.an) + "</h2>" +
      '<div class="tabelle-scroll"><table class="rechnung"><thead><tr><th>Zug</th><th>Was zählt</th><th>Dieser Zug</th><th>Bahnhof gesamt</th><th>Geschätzt</th></tr></thead><tbody>' +
      zeilen + "</tbody></table></div>" +
      '<p class="formel">Chance = ' + formel + "</p>" +
      '<p class="hint">Datenlage: ' + ch.datenlage + ". Gut heißt: mindestens 10 gemessene Fahrten bei jedem Teil. " +
      "Der Zug wird über seine geplante Ankunftszeit und Gattung erkannt.</p>";
    $("#beispiel").innerHTML = html;
  }

  /* ---------- Tabelle je Bahnhof ---------- */
  function tabelle() {
    if (!s || !s.stations.length) { $("#bahnhoefe").innerHTML = '<tr><td class="empty">Noch keine Messungen.</td></tr>'; return; }
    var liste = s.stations.slice().sort(function (a, b) { return a.station.localeCompare(b.station, "de"); });
    $("#bahnhoefe").innerHTML = "<thead><tr><th>Bahnhof</th><th>Ankünfte</th><th>20 min oder mehr</th><th>Pünktlich</th><th>Typisch</th></tr></thead><tbody>" +
      liste.map(function (x) {
        return "<tr><td>" + esc(x.station) + '</td><td class="num">' + G20.num(x.n) + '</td><td class="num">' + G20.pill(x.share) +
          '</td><td class="num">' + pct(x.punctual) + '</td><td class="num">+' + x.median + " min</td></tr>";
      }).join("") + "</tbody>";
  }

  var typ = G20.load("gleis20.type", "fern");

  function kpis(k) {
    if (!k || !k.n) return '<p class="empty">Noch keine Messungen für diese Verkehrsart.</p>';
    var items = [
      ["Zugbindung weg", pct(k.share), k.lifted + " von " + G20.num(k.n) + " · Spanne " + pct(k.lo) + " bis " + pct(k.hi), true],
      ["Pünktlich", pct(k.punctual), "unter 6 Minuten, wie bei der DB"],
      ["Typische Verspätung", "+" + k.median + " min", "jeder zehnte Zug ab +" + k.p90 + " min"],
      ["Ausfälle", G20.num(k.cancelled), pct(k.cancelled / k.n) + " aller Ankünfte"]
    ];
    return items.map(function (i) {
      return '<div class="kpi' + (i[3] ? " accent" : "") + '"><div class="label">' + i[0] + '</div><div class="value">' + i[1] +
        '</div><div class="sub">' + i[2] + "</div></div>";
    }).join("");
  }

  function hist(werte) {
    var labels = s.classes.map(function (g, i) {
      var bis = s.classes[i + 1];
      return bis ? (g === 0 ? "0–5" : g + "–" + (bis - 1)) : g + "+";
    }).concat(["Ausfall"]);
    var summe = werte.reduce(function (a, b) { return a + b; }, 0);
    if (!summe) return '<p class="empty">Noch keine Messungen.</p>';
    var max = Math.max.apply(null, werte);
    return '<div class="hist">' + werte.map(function (w, i) {
      var spaet = i === werte.length - 1 || s.classes[i] >= G20.SCHWELLE;
      return '<div class="col" title="' + labels[i] + " min: " + w + " (" + pct(w / summe) + ')"><span class="v">' +
        (w ? pct(w / summe) : "") + '</span><i class="' + (spaet ? "late" : "") + '" style="height:' + (w / max * 100).toFixed(1) +
        '%"></i><span class="l">' + labels[i] + "</span></div>";
    }).join("") + '</div><p class="hint center">Minuten Verspätung · orange: Zugbindung aufgehoben</p>';
  }

  function stunden(liste) {
    var mit = liste.filter(function (h) { return h.n >= 3; });
    if (!mit.length) return '<p class="empty">Noch zu wenige Messungen pro Stunde.</p>';
    var max = Math.max.apply(null, mit.map(function (h) { return h.share; }).concat([0.1]));
    return '<div class="hist hours">' + liste.map(function (h, i) {
      var ok = h.n >= 3;
      return '<div class="col" title="' + i + " Uhr: " + (ok ? pct(h.share) + " von " + h.n : "zu wenige Messungen") + '"><i class="' +
        (ok ? G20.tone(h.share) : "none") + '" style="height:' + (ok ? (h.share / max * 100).toFixed(1) : 2) + '%"></i><span class="l">' +
        (i % 3 === 0 ? i : "") + "</span></div>";
    }).join("") + "</div>";
  }

  function render() {
    document.querySelectorAll(".seg button").forEach(function (b) { b.classList.toggle("on", b.dataset.type === typ); });
    if (!s) { $("#kpis").innerHTML = '<p class="empty">Noch keine Daten.</p>'; return; }
    $("#kpis").innerHTML = kpis(s.types[typ]);
    $("#hist").innerHTML = hist(s.hist[typ]);
    $("#hours").innerHTML = stunden(s.by_hour[typ]);

    var st = s.stations.filter(function (x) { return x[typ] && x[typ].n >= 3; }).map(function (x) {
      var k = x[typ];
      return { label: x.station, value: k.share, lo: k.lo, hi: k.hi,
        title: x.station + ": " + k.lifted + " von " + k.n + ", Spanne " + pct(k.lo) + " bis " + pct(k.hi) };
    }).sort(function (a, b) { return b.value - a.value; });
    $("#stations").innerHTML = G20.bars(st, { tone: true, max: Math.max.apply(null, st.map(function (i) { return i.hi || i.value; }).concat([0.05])) });

    var wd = s.by_weekday[typ].map(function (w, i) {
      return { label: s.weekdays[i], value: w.share, title: w.n + " Ankünfte", n: w.n };
    }).filter(function (w) { return w.n >= 3; });
    $("#weekdays").innerHTML = G20.bars(wd, { tone: true });

    var top = s.trains.filter(function (t) { return t.type === typ && t.n >= 3; }).slice(0, 5);
    $("#top").innerHTML = top.length ? top.map(function (t) {
      return "<li><b>" + esc(t.train) + "</b> in " + esc(t.station) + " " +
        G20.pill(t.share) + ' <span class="muted">' + t.lifted + " von " + t.n + "</span></li>";
    }).join("") : '<li class="empty">Noch kein Zug mit genug Messungen.</li>';
  }

  document.querySelectorAll(".seg button").forEach(function (b) {
    b.addEventListener("click", function () { typ = b.dataset.type; G20.save("gleis20.type", typ); render(); });
  });
  render();

  Promise.all([fetch("data/fahrplan.json").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
               fetch("data/verspaetungen.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })])
    .then(function (r) {
      basis(r[0], r[1]);
      erklaerung(r[0], r[1] || { stations: {} });
      window.addEventListener("hashchange", function () { erklaerung(r[0], r[1] || { stations: {} }); });
    });
  tabelle();
});
