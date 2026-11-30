/* Infoseite: Bahnhofsliste einsetzen. */
G20.start(function (data) {
  "use strict";
  G20.$("#n-stations").textContent = data.stations.length || "mehreren";
  G20.$("#station-list").innerHTML = data.stations.map(function (s) {
    return G20.esc(s.name) + (s.regional ? " (mit Regionalverkehr)" : "");
  }).join(" · ");
});
