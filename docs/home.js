/* Startseite: Zielbahnhof wählen, sehen, welche Züge dort wie oft 20 Minuten zu spät sind. */
G20.start(function (data) {
  "use strict";
  var $ = G20.$, esc = G20.esc, pct = G20.pct;
  var s = data.summary;
  var trains = (s && s.trains) || [];
  var stations = (s && s.stations) || [];

  if (s && s.total.n) {
    $("#hero").innerHTML = '<div class="big ' + G20.tone(s.total.share) + '">' + pct(s.total.share) + "</div>" +
      '<p>der gemessenen Ankünfte kamen mindestens 20 Minuten zu spät oder fielen aus.<br><span class="muted">' +
      G20.num(s.total.n) + " Ankünfte an " + data.stations.length + " Bahnhöfen</span></p>";
  }

  var sortiert = stations.slice().sort(function (a, b) { return a.station.localeCompare(b.station, "de"); });
  $("#bf").innerHTML += sortiert.map(function (st) {
    return '<option value="' + st.eva + '">' + esc(st.station) + "</option>";
  }).join("");

  function zeile(t) {
    var wenig = t.n < 3;
    return '<details class="train"><summary><span class="time">' + esc(t.time) + "</span><b>" + esc(t.train) + "</b>" +
      '<span class="from muted">aus ' + esc(t.route.split(" → ")[0]) + "</span>" + G20.pill(t.share) + "</summary>" +
      "<p>" + t.lifted + " von " + t.n + (t.n === 1 ? " Fahrt" : " Fahrten") + " mit 20 min oder mehr oder Ausfall. " +
      (wenig ? "Noch zu wenige Fahrten für eine sichere Aussage." : "Wahrscheinlich zwischen " + pct(t.lo) + " und " + pct(t.hi) + ".") +
      '</p><div class="facts"><span>Typisch <b>+' + t.median + ' min</b></span><span>Letzte Fahrten ' + G20.spark(t.history) +
      '</span><a href="ticket.html?zug=' + encodeURIComponent(t.train) + "&bf=" + t.eva + '">Ticket prüfen</a></div></details>';
  }

  function zeige(eva) {
    var box = $("#results");
    try { history.replaceState(null, "", eva ? "?bf=" + eva : "./"); } catch (e) { /* egal */ }
    if (!eva) { box.innerHTML = ""; return; }
    var st = stations.find(function (x) { return x.eva === eva; });
    var hier = trains.filter(function (t) { return t.eva === eva; })
      .sort(function (a, b) { return a.time < b.time ? -1 : 1; });
    if (!st) { box.innerHTML = '<p class="empty">Für diesen Bahnhof gibt es noch keine Messung.</p>'; return; }
    box.innerHTML = '<article class="answer"><div class="answer-main"><div class="big ' + G20.tone(st.share) + '">' + pct(st.share) +
      "</div><div><p>In <b>" + esc(st.station) + "</b> war bei " + st.lifted + " von " + G20.num(st.n) +
      " Ankünften die Zugbindung weg.</p>" + '<span class="muted">' + pct(st.punctual) + " pünktlich · typisch +" + st.median +
      " min</span></div></div></article>" +
      '<h2 class="list-head">Ankünfte nach Uhrzeit</h2><div class="train-list">' + hier.map(zeile).join("") + "</div>";
  }

  $("#bf").addEventListener("change", function () { G20.save("gleis20.bf", this.value); zeige(this.value); });
  var start = new URLSearchParams(location.search).get("bf") || G20.load("gleis20.bf", "");
  if (start && stations.some(function (x) { return x.eva === start; })) { $("#bf").value = start; zeige(start); }
});
