/* Statistikseite: wenige Kennzahlen, einige Diagramme, umschaltbar Fern / Regional. */
G20.start(function (data) {
  "use strict";
  var $ = G20.$, pct = G20.pct, esc = G20.esc;
  var s = data.summary;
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
      return '<li><a href="./?q=' + encodeURIComponent(t.train) + '">' + esc(t.train) + "</a> in " + esc(t.station) + " " +
        G20.pill(t.share) + ' <span class="muted">' + t.lifted + " von " + t.n + "</span></li>";
    }).join("") : '<li class="empty">Noch kein Zug mit genug Messungen.</li>';
  }

  document.querySelectorAll(".seg button").forEach(function (b) {
    b.addEventListener("click", function () { typ = b.dataset.type; G20.save("gleis20.type", typ); render(); });
  });
  render();
});
