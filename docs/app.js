/* Gleis 20: liest die JSON-Dateien aus docs/data und baut die Seite. Kein Server, kein Schlüssel. */
(function () {
  "use strict";

  var SCHWELLE = 20;          // Minuten: ab hier wird die Zugbindung aufgehoben
  var MINDESTBETRAG = 4;      // Euro: kleinere Entschädigungen werden nicht ausgezahlt
  var STORE_KEY = "gleis20.tickets";

  var state = { summary: null, recent: null, stations: [] };
  var $ = function (sel) { return document.querySelector(sel); };

  // ---------- Hilfsfunktionen ----------
  function pct(x) { return Math.round((x || 0) * 100) + " %"; }
  function num(x) { return (x || 0).toLocaleString("de-DE"); }
  function euro(x) { return x.toLocaleString("de-DE", { style: "currency", currency: "EUR" }); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function dateDe(iso) {
    if (!iso) return "";
    var p = iso.slice(0, 10).split("-");
    return p[2] + "." + p[1] + "." + p[0];
  }
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function addYear(iso) {
    var p = iso.split("-");
    return (Number(p[0]) + 1) + "-" + p[1] + "-" + p[2];
  }
  function normTrain(s) {
    var m = String(s || "").toUpperCase().replace(/\s+/g, " ").trim().match(/^([A-Z]+)\s?(\d+)$/);
    return m ? m[1] + " " + m[2] : String(s || "").toUpperCase().trim();
  }
  function stationName(eva) {
    var s = state.stations.find(function (x) { return x.eva === eva; });
    return s ? s.name : eva;
  }
  function heatClass(share, n) {
    if (!n) return "var(--heat-0)";
    if (share < 0.05) return "var(--heat-0)";
    if (share < 0.15) return "var(--heat-1)";
    if (share < 0.3) return "var(--heat-2)";
    if (share < 0.5) return "var(--heat-3)";
    return "var(--heat-4)";
  }
  function pill(share) {
    var cls = share >= 0.3 ? "hot" : share >= 0.1 ? "warm" : "cool";
    return '<span class="pill ' + cls + '">' + pct(share) + "</span>";
  }

  // Regeln (gleich wie gleis20/rules.py)
  function entschaedigung(preis, minuten) {
    var anteil = minuten >= 120 ? 0.5 : minuten >= 60 ? 0.25 : 0;
    var betrag = Math.round(preis * anteil * 100) / 100;
    return { anteil: anteil, betrag: betrag >= MINDESTBETRAG ? betrag : 0, roh: betrag };
  }

  // Speicher im Browser: darf fehlen (privates Fenster), die Seite läuft trotzdem
  function readTickets() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || "[]"); } catch (e) { return []; }
  }
  function writeTickets(list) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); } catch (e) { /* egal */ }
  }

  function getJson(path) {
    return fetch(path, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error(path + " " + r.status);
      return r.json();
    });
  }

  // ---------- Übersicht ----------
  function renderStand() {
    var s = state.summary;
    var el = $("#stand");
    if (!s || !s.totals.n) {
      el.innerHTML = "Die Messung läuft. Erste Ergebnisse erscheinen, sobald die ersten Züge angekommen sind.";
      return;
    }
    var t = s.generated_at.split("T");
    el.innerHTML = '<span class="dot"></span>Stand ' + dateDe(t[0]) + ", " + t[1] + " Uhr · gemessen seit " +
      dateDe(s.period.from) + " (" + s.period.days + (s.period.days === 1 ? " Tag" : " Tage") + ")";
  }

  function renderKpis() {
    var s = state.summary, t = s ? s.totals : { n: 0, share: 0, lifted: 0, cancelled: 0, avg_delay: 0 };
    var items = [
      { label: "Ankünfte ausgewertet", value: num(t.n), sub: "nur Fernverkehr" },
      { label: "Zugbindung aufgehoben", value: pct(t.share), sub: num(t.lifted) + " Ankünfte, 20 min oder Ausfall", accent: true },
      { label: "Ausfälle", value: num(t.cancelled), sub: t.n ? pct(t.cancelled / t.n) + " aller Ankünfte" : "" },
      { label: "Ø Verspätung", value: String(t.avg_delay).replace(".", ",") + " min", sub: "ohne Ausfälle" }
    ];
    $("#kpis").innerHTML = items.map(function (k) {
      return '<div class="kpi' + (k.accent ? " accent" : "") + '"><div class="label">' + k.label +
        '</div><div class="value">' + k.value + '</div><div class="sub">' + k.sub + "</div></div>";
    }).join("");
  }

  function renderStations() {
    var list = (state.summary && state.summary.stations) || [];
    var box = $("#stations-bars");
    if (!list.length) { box.innerHTML = '<p class="empty">Noch keine Ankünfte gemessen.</p>'; return; }
    var max = Math.max.apply(null, list.map(function (s) { return s.share; }).concat([0.01]));
    box.innerHTML = list.map(function (s) {
      return '<div class="bar-row" title="' + esc(s.station) + ": " + s.lifted + " von " + s.n + '"><span class="name">' +
        esc(s.station) + '</span><div class="bar-track"><div class="bar-fill" style="width:' +
        (s.share / max * 100).toFixed(1) + '%"></div></div><span class="pct">' + pct(s.share) + "</span></div>";
    }).join("");
  }

  // Kleines Liniendiagramm als SVG, ohne externe Bibliothek
  function renderDaily() {
    var daily = (state.summary && state.summary.daily) || [];
    var box = $("#daily-chart");
    if (!daily.length) { box.innerHTML = '<p class="empty">Noch keine Tage abgeschlossen.</p>'; return; }
    var W = 600, H = 240, L = 44, R = 24, T = 12, B = 28;
    var max = Math.max(0.1, Math.ceil(Math.max.apply(null, daily.map(function (d) { return d.share; })) * 10) / 10);
    var x = function (i) { return daily.length === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (daily.length - 1); };
    var y = function (v) { return T + (1 - v / max) * (H - T - B); };
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Anteil pro Tag">';
    for (var k = 0; k <= 4; k++) {
      var v = max * k / 4;
      svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="grid"/>' +
        '<text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + Math.round(v * 100) + " %</text>";
    }
    var step = Math.max(1, Math.ceil(daily.length / 7));
    daily.forEach(function (d, i) {
      if (i % step === 0 || i === daily.length - 1) {
        svg += '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="middle">' + dateDe(d.date).slice(0, 6) + "</text>";
      }
    });
    var pts = daily.map(function (d, i) { return x(i).toFixed(1) + "," + y(d.share).toFixed(1); });
    svg += '<polyline points="' + pts.join(" ") + '" class="line"/>';
    daily.forEach(function (d, i) {
      svg += '<circle cx="' + x(i) + '" cy="' + y(d.share) + '" r="4" class="pt"><title>' + dateDe(d.date) + ": " +
        pct(d.share) + " (" + d.lifted + " von " + d.n + ")</title></circle>";
    });
    box.innerHTML = svg + "</svg>";
  }

  function renderHeatmap() {
    var hm = state.summary && state.summary.heatmap;
    var box = $("#heatmap");
    if (!hm || !hm.cells.length) { box.outerHTML = '<p class="empty">Noch keine Daten für die Wochenansicht.</p>'; return; }
    var lookup = {};
    hm.cells.forEach(function (c) { lookup[c.weekday + "-" + c.hour] = c; });
    var html = "<span></span>";
    for (var h = 0; h < 24; h++) html += '<span class="hhead">' + h + "</span>";
    hm.weekdays.forEach(function (wd, i) {
      html += '<span class="hlabel">' + wd + "</span>";
      for (var h = 0; h < 24; h++) {
        var c = lookup[i + "-" + h];
        var title = wd + " " + h + " Uhr: " + (c ? pct(c.share) + " von " + c.n + " Ankünften" : "keine Ankünfte");
        html += '<span class="cell" title="' + title + '" style="background:' + heatClass(c && c.share, c && c.n) + '"></span>';
      }
    });
    box.innerHTML = html;
    box.insertAdjacentHTML("afterend",
      '<div class="heat-legend">weniger <i style="background:var(--heat-0)"></i><i style="background:var(--heat-1)"></i>' +
      '<i style="background:var(--heat-2)"></i><i style="background:var(--heat-3)"></i><i style="background:var(--heat-4)"></i> mehr · 5, 15, 30, 50 %</div>');
  }

  // ---------- Züge ----------
  function spark(history) {
    return '<span class="spark" aria-hidden="true">' + history.map(function (d) {
      if (d === null) return '<i class="x" title="Ausfall"></i>';
      var h = Math.max(3, Math.min(22, 3 + d * 0.5));
      return '<i class="' + (d >= SCHWELLE ? "late" : "") + '" style="height:' + h + 'px" title="+' + d + ' min"></i>';
    }).join("") + "</span>";
  }

  function renderTrains() {
    var all = (state.summary && state.summary.trains) || [];
    var q = $("#train-search").value.trim().toLowerCase();
    var minN = $("#min-n").checked ? 3 : 1;
    var rows = all.filter(function (t) {
      if (t.n < minN) return false;
      if (!q) return true;
      return (t.train + " " + t.station + " " + t.route).toLowerCase().indexOf(q) >= 0;
    });
    var limit = state.showAll || q ? 60 : 12;
    var shown = rows.slice(0, limit);
    $("#train-rows").innerHTML = shown.length ? shown.map(function (t) {
      return "<tr><td><b>" + esc(t.train) + '</b><span class="route">' + esc(t.route) + "</span></td><td>" +
        esc(t.station) + '<span class="route">geplant ' + esc(t.time) + '</span></td><td class="num">' + t.n +
        '</td><td class="num">' + pill(t.share) + '</td><td class="num">' + String(t.avg_delay).replace(".", ",") +
        " min</td><td>" + spark(t.history) + "</td></tr>";
    }).join("") : '<tr><td colspan="6" class="empty">' + (all.length ? "Kein Zug passt zur Suche." : "Noch keine Züge gemessen.") + "</td></tr>";
    var foot = $("#train-foot");
    if (rows.length > shown.length) {
      foot.innerHTML = shown.length + " von " + rows.length + " Zügen. " +
        (state.showAll || q ? "Suche eingrenzen, um weitere zu sehen." : '<button class="ghost" type="button" id="show-all">Mehr anzeigen</button>');
      var btn = $("#show-all");
      if (btn) btn.addEventListener("click", function () { state.showAll = true; renderTrains(); });
    } else {
      foot.textContent = rows.length ? rows.length + " Züge" : "";
    }
  }

  // ---------- Ticket-Wächter ----------
  function findRun(t) {
    var rows = (state.recent && state.recent.rows) || [];
    var exact = null, elsewhere = [];
    rows.forEach(function (r) {
      if (r[0] !== t.date || r[1] !== t.train) return;
      if (r[2] === t.eva) exact = r; else elsewhere.push(r);
    });
    return { exact: exact, elsewhere: elsewhere };
  }

  function trainStats(train, eva) {
    var all = (state.summary && state.summary.trains) || [];
    return all.find(function (x) { return x.train === train && x.eva === eva; });
  }

  function evaluate(t) {
    var run = findRun(t);
    if (run.exact) {
      var delay = run.exact[4], cancelled = run.exact[5] === 1;
      var lifted = cancelled || delay >= SCHWELLE;
      var e = entschaedigung(t.price, cancelled ? 0 : delay);
      return { kind: lifted ? "lifted" : "bound", delay: delay, cancelled: cancelled, comp: e };
    }
    var st = trainStats(t.train, t.eva);
    if (t.date >= todayIso()) return { kind: "open", stats: st };
    return { kind: "unknown", elsewhere: run.elsewhere, stats: st };
  }

  function ics(title, dateIso, text) {
    var d = dateIso.replace(/-/g, "");
    var body = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Gleis 20//DE", "BEGIN:VEVENT",
      "UID:" + d + "-" + Math.random().toString(36).slice(2) + "@gleis20",
      "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z",
      "DTSTART;VALUE=DATE:" + d, "SUMMARY:" + title, "DESCRIPTION:" + text,
      "BEGIN:VALARM", "TRIGGER:-PT12H", "ACTION:DISPLAY", "DESCRIPTION:" + title, "END:VALARM",
      "END:VEVENT", "END:VCALENDAR"
    ].join("\r\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/calendar" }));
    a.download = "gleis20-" + d + ".ics";
    document.body.appendChild(a); a.click(); a.remove();
  }

  function renderTickets() {
    var list = readTickets();
    var box = $("#ticket-list");
    if (!list.length) {
      box.innerHTML = '<div class="card empty">Noch kein Ticket eingetragen. Tipp: Mit einem Zug aus der Tabelle oben und einem vergangenen Reisetag siehst du sofort, wie die Auswertung aussieht.</div>';
      return;
    }
    list.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    box.innerHTML = list.map(function (t, i) {
      var r = evaluate(t), status, facts = [], action = "";
      var head = "<b>" + esc(t.train) + "</b><span>" + dateDe(t.date) + " · Ziel " + esc(stationName(t.eva)) + " · " + euro(t.price) + "</span>";
      if (r.kind === "lifted") {
        status = r.cancelled ? "Zug fiel aus: Zugbindung aufgehoben" : "+" + r.delay + " min: Zugbindung aufgehoben";
        facts.push("Nutzbar für eine spätere Fahrt bis <b>" + dateDe(addYear(t.date)) + "</b>");
        if (!r.cancelled) {
          facts.push(r.comp.anteil
            ? (r.comp.betrag ? "Entschädigung <b>" + euro(r.comp.betrag) + "</b> (" + r.comp.anteil * 100 + " %)" : "Entschädigung unter 4 Euro, wird nicht ausgezahlt")
            : "Entschädigung erst ab 60 min");
        }
        facts.push("Im DB Navigator prüfen und Screenshot machen");
        action = '<button class="ghost" data-ics="' + i + '" type="button">Ablauf in den Kalender</button>';
      } else if (r.kind === "bound") {
        status = (r.delay > 0 ? "+" + r.delay + " min" : "Pünktlich") + ": Zugbindung gilt weiter";
        facts.push("Es fehlten " + (SCHWELLE - r.delay) + " Minuten bis zur Schwelle");
      } else if (r.kind === "open") {
        status = "Reise steht noch an";
        facts.push(r.stats
          ? "Bisher <b>" + r.stats.lifted + " von " + r.stats.n + "</b> Fahrten mit 20 min oder Ausfall (" + pct(r.stats.share) + ")"
          : "Für diesen Zug an diesem Bahnhof gibt es noch keine Messung");
        facts.push("Gleis 20 aktualisiert sich stündlich");
        action = '<button class="ghost" data-ics="' + i + '" type="button">Erinnerung am Reisetag</button>';
      } else {
        status = "Keine Messung für diesen Halt";
        if (r.elsewhere.length) {
          facts.push("Gemessen in " + r.elsewhere.map(function (x) {
            return esc(stationName(x[2])) + ": " + (x[5] === 1 ? "Ausfall" : "+" + x[4] + " min");
          }).join(", "));
        } else {
          facts.push("Zugnummer, Datum und Bahnhof prüfen. Messdaten reichen etwa sechs Wochen zurück.");
        }
      }
      return '<article class="ticket ' + (r.kind === "unknown" ? "open" : r.kind) + '"><div class="ticket-head">' + head +
        '</div><div class="status">' + status + '</div><div class="facts">' + facts.map(function (f) { return "<span>" + f + "</span>"; }).join("") +
        '</div><div class="actions">' + action + '<button class="ghost" data-del="' + i + '" type="button">Entfernen</button></div></article>';
    }).join("");
    writeTickets(list);

    box.querySelectorAll("[data-del]").forEach(function (b) {
      b.addEventListener("click", function () {
        var l = readTickets(); l.splice(Number(b.dataset.del), 1); writeTickets(l); renderTickets();
      });
    });
    box.querySelectorAll("[data-ics]").forEach(function (b) {
      b.addEventListener("click", function () {
        var t = readTickets()[Number(b.dataset.ics)];
        var r = evaluate(t);
        if (r.kind === "lifted") {
          ics("Sparpreis " + t.train + " läuft ab", addYear(t.date), "Ticket vom " + dateDe(t.date) + " bis heute für eine spätere Fahrt nutzbar.");
        } else {
          ics("Gleis 20: " + t.train + " prüfen", t.date, "Verspätung prüfen. Ab 20 min am Ziel wird die Zugbindung aufgehoben.");
        }
      });
    });
  }

  function initTicketForm() {
    var sel = $("#ticket-eva");
    sel.innerHTML = state.stations.map(function (s) { return '<option value="' + s.eva + '">' + esc(s.name) + "</option>"; }).join("");
    var form = $("#ticket-form");
    form.date.value = todayIso();
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var list = readTickets();
      list.push({
        train: normTrain(form.train.value),
        date: form.date.value,
        eva: form.eva.value,
        price: Number(form.price.value) || 0
      });
      writeTickets(list);
      form.train.value = ""; form.price.value = "";
      renderTickets();
    });
  }

  // ---------- Rechner ----------
  function initCalculators() {
    var rf = $("#rights-form");
    function rights() {
      var preis = Number(rf.price.value) || 0, min = Number(rf.delay.value) || 0;
      var e = entschaedigung(preis, min);
      var zb = min >= SCHWELLE ? "Zugbindung aufgehoben." : "Zugbindung gilt noch (" + (SCHWELLE - min) + " min fehlen).";
      var text = e.anteil
        ? (e.betrag ? "<strong>" + euro(e.betrag) + "</strong>" + e.anteil * 100 + " % des Ticketpreises. " : "<strong>0 €</strong>" + euro(e.roh) + " liegt unter dem Mindestbetrag von 4 Euro. ")
        : "<strong>0 €</strong>Entschädigung gibt es ab 60 min. ";
      $("#rights-out").innerHTML = text + zb;
    }
    rf.addEventListener("input", rights); rights();

    var ff = $("#flex-form");
    var trains = ((state.summary && state.summary.trains) || []).filter(function (t) { return t.n >= 3; }).slice(0, 40);
    ff.train.insertAdjacentHTML("beforeend", trains.map(function (t, i) {
      return '<option value="' + i + '">' + esc(t.train) + " in " + esc(t.station) + " (" + pct(t.share) + ", n=" + t.n + ")</option>";
    }).join(""));
    ff.train.addEventListener("change", function () {
      if (ff.train.value !== "") { ff.p.value = Math.round(trains[Number(ff.train.value)].share * 100); }
      flex();
    });
    function flex() {
      var S = Number(ff.spar.value) || 0, F = Number(ff.flex.value) || 0, p = (Number(ff.p.value) || 0) / 100;
      if (F <= 0) { $("#flex-out").textContent = "Flexpreis eingeben."; return; }
      var schwelle = S / F;
      var erwartet = S + (1 - p) * F;
      var lohnt = p > schwelle;
      $("#flex-out").innerHTML = "<strong>Schwelle " + pct(schwelle) + "</strong>" +
        "Sparpreis geteilt durch Flexpreis. Bei " + pct(p) + " kostet der Sparpreis-Weg im Mittel " + euro(erwartet) +
        " statt " + euro(F) + ". " + (lohnt ? "Das lohnt sich im Mittel." : "Das lohnt sich im Mittel nicht.") +
        " Ein Mittelwert, keine Garantie für die einzelne Fahrt.";
    }
    ff.addEventListener("input", flex); flex();
  }

  // ---------- Hell / Dunkel ----------
  function initTheme() {
    var root = document.documentElement;
    try { var saved = localStorage.getItem("gleis20.theme"); if (saved) root.dataset.theme = saved; } catch (e) { /* egal */ }
    $("#theme-toggle").addEventListener("click", function () {
      var dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
      root.dataset.theme = dark ? "light" : "dark";
      try { localStorage.setItem("gleis20.theme", root.dataset.theme); } catch (e) { /* egal */ }
    });
  }

  // ---------- Start ----------
  initTheme();
  Promise.all([
    getJson("data/summary.json").catch(function () { return null; }),
    getJson("data/recent.json").catch(function () { return null; }),
    getJson("data/stations.json").catch(function () { return []; })
  ]).then(function (res) {
    state.summary = res[0]; state.recent = res[1]; state.stations = res[2] || [];
    $("#station-count").textContent = state.stations.length || "mehreren";
    renderStand(); renderKpis(); renderStations(); renderDaily(); renderHeatmap();
    $("#train-search").addEventListener("input", renderTrains);
    $("#min-n").addEventListener("change", renderTrains);
    renderTrains();
    initTicketForm(); renderTickets(); initCalculators();
  });
})();
