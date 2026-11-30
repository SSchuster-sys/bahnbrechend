/* Startseite: eine Suche, eine Antwort. */
G20.start(function (data) {
  "use strict";
  var $ = G20.$, esc = G20.esc, pct = G20.pct;
  var s = data.summary;
  var trains = (s && s.trains) || [];
  var stations = (s && s.stations) || [];

  // Kurzer Puls unter der Suche
  if (s && s.total.n) {
    $("#pulse").innerHTML = "Gemessen: <b>" + G20.num(s.total.n) + "</b> Ankünfte · <b>" + pct(s.total.share) +
      "</b> mit 20 min oder mehr · <b>" + pct(s.total.punctual) + "</b> pünktlich";
  }

  // Vorschläge für das Suchfeld
  var namen = {};
  trains.forEach(function (t) { namen[t.train] = 1; });
  stations.forEach(function (st) { namen[st.station] = 1; });
  $("#suggest").innerHTML = Object.keys(namen).sort().map(function (n) { return '<option value="' + esc(n) + '">'; }).join("");

  function satz(t) {
    return "<b>" + esc(t.train) + "</b> kam in <b>" + esc(t.station) + "</b> bei " + t.lifted + " von " + t.n +
      (t.n === 1 ? " Fahrt" : " Fahrten") + " mindestens 20 Minuten zu spät an oder fiel aus.";
  }

  function zugKarte(t) {
    var spanne = t.n >= 3 ? '<span class="muted">wahrscheinlich zwischen ' + pct(t.lo) + " und " + pct(t.hi) + "</span>" :
      '<span class="muted">zu wenige Fahrten für eine Aussage</span>';
    return '<article class="answer"><div class="answer-main"><div class="big ' + G20.tone(t.share) + '">' + pct(t.share) + "</div>" +
      "<div><p>" + satz(t) + "</p>" + spanne + "</div></div>" +
      '<div class="facts"><span>Strecke <b>' + esc(t.route) + "</b></span><span>Ankunft meist <b>" + esc(t.time) +
      "</b></span><span>Typisch <b>+" + t.median + " min</b></span><span>Letzte Fahrten " + G20.spark(t.history) + "</span></div></article>";
  }

  function bahnhofKarte(st) {
    var hier = trains.filter(function (t) { return t.eva === st.eva && t.n >= 2; }).slice(0, 5);
    var teile = ["fern", "regional"].filter(function (k) { return st[k]; }).map(function (k) {
      return "<span>" + (k === "fern" ? "Fernverkehr" : "Regionalverkehr") + " <b>" + pct(st[k].share) + "</b> (" + st[k].n + ")</span>";
    }).join("");
    return '<article class="answer"><div class="answer-main"><div class="big ' + G20.tone(st.share) + '">' + pct(st.share) + "</div>" +
      "<div><p>In <b>" + esc(st.station) + "</b> kamen " + st.lifted + " von " + G20.num(st.n) +
      " gemessenen Zügen mindestens 20 Minuten zu spät an oder fielen aus.</p>" +
      '<span class="muted">' + pct(st.punctual) + " pünktlich · typisch +" + st.median + " min · jeder zehnte ab +" + st.p90 + " min</span></div></div>" +
      '<div class="facts">' + teile + "</div>" +
      (hier.length ? '<h3>Hier am häufigsten betroffen</h3><ul class="mini">' + hier.map(function (t) {
        return '<li><a href="#" data-q="' + esc(t.train) + '">' + esc(t.train) + "</a> " + G20.pill(t.share) + ' <span class="muted">' + t.lifted + " von " + t.n + "</span></li>";
      }).join("") + "</ul>" : "") + "</article>";
  }

  function suche(q) {
    q = q.trim();
    var box = $("#results");
    if (!q) { box.innerHTML = ""; return; }
    try { history.replaceState(null, "", "?q=" + encodeURIComponent(q)); } catch (e) { /* egal */ }
    var ql = q.toLowerCase(), zug = G20.normTrain(q);
    var st = stations.filter(function (x) { return x.station.toLowerCase().indexOf(ql) >= 0; });
    var tr = trains.filter(function (t) { return t.train === zug; });
    if (!tr.length && /\d/.test(q)) {
      tr = trains.filter(function (t) { return t.train.toLowerCase().indexOf(ql) >= 0; }).slice(0, 8);
    }
    var html = st.map(bahnhofKarte).join("") + tr.map(zugKarte).join("");
    box.innerHTML = html || '<p class="empty">Dazu gibt es noch keine Messung. Gesucht werden kann nach Zugnummer (z. B. ICE 623, RE 4012) oder Bahnhof.</p>';
    box.querySelectorAll("[data-q]").forEach(function (a) {
      a.addEventListener("click", function (ev) { ev.preventDefault(); $("#q").value = a.dataset.q; suche(a.dataset.q); });
    });
  }

  $("#search-form").addEventListener("submit", function (ev) { ev.preventDefault(); suche($("#q").value); });
  $("#lucky").addEventListener("click", function () {
    var pool = trains.filter(function (t) { return t.n >= 2; });
    if (!pool.length) pool = trains;
    if (!pool.length) return;
    var t = pool[Math.floor(Math.random() * pool.length)];
    $("#q").value = t.train;
    suche(t.train);
  });

  var start = new URLSearchParams(location.search).get("q");
  if (start) { $("#q").value = start; suche(start); }
});
