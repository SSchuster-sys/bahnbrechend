/* Gleis 20: gemeinsame Hilfsfunktionen für alle Seiten. Kein Server, kein Schlüssel. */
var G20 = (function () {
  "use strict";

  var SCHWELLE = 20;       // Minuten: ab hier ist die Zugbindung aufgehoben
  var MINDESTBETRAG = 4;   // Euro: kleinere Entschädigungen werden nicht ausgezahlt

  function $(sel) { return document.querySelector(sel); }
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
  function addYear(iso) { var p = iso.split("-"); return (Number(p[0]) + 1) + "-" + p[1] + "-" + p[2]; }
  function normTrain(s) {
    var m = String(s || "").toUpperCase().replace(/\s+/g, " ").trim().match(/^([A-Z]+)\s?(\d+)$/);
    return m ? m[1] + " " + m[2] : String(s || "").toUpperCase().trim();
  }

  function entschaedigung(preis, minuten) {
    var anteil = minuten >= 120 ? 0.5 : minuten >= 60 ? 0.25 : 0;
    var betrag = Math.round(preis * anteil * 100) / 100;
    return { anteil: anteil, betrag: betrag >= MINDESTBETRAG ? betrag : 0, roh: betrag };
  }

  // Speicher im Browser: darf fehlen (privates Fenster), die Seite läuft trotzdem
  function load(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* egal */ }
  }

  function getJson(path) {
    return fetch(path, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error(path + " " + r.status);
      return r.json();
    }).catch(function () { return null; });
  }

  // Farbe einer Quote: grün, gelb, rot
  function tone(share) { return share >= 0.3 ? "hot" : share >= 0.1 ? "warm" : "cool"; }
  function pill(share) { return '<span class="pill ' + tone(share) + '">' + pct(share) + "</span>"; }

  // Mini-Balken der letzten Fahrten
  function spark(history) {
    return '<span class="spark" aria-hidden="true">' + (history || []).map(function (d) {
      if (d === null) return '<i class="x" title="Ausfall"></i>';
      var h = Math.max(3, Math.min(22, 3 + Math.max(d, 0) * 0.5));
      return '<i class="' + (d >= SCHWELLE ? "late" : "") + '" style="height:' + h + 'px" title="+' + d + ' min"></i>';
    }).join("") + "</span>";
  }

  // Waagrechte Balken mit optionaler 95-%-Spanne
  function bars(items, opts) {
    opts = opts || {};
    if (!items.length) return '<p class="empty">Noch zu wenige Messungen.</p>';
    var max = opts.max || Math.max.apply(null, items.map(function (i) { return i.hi || i.value; }).concat([0.05]));
    return '<div class="bars">' + items.map(function (i) {
      var w = (i.value / max * 100).toFixed(1);
      var ci = i.hi != null ? '<span class="ci" style="left:' + (i.lo / max * 100).toFixed(1) + "%;width:" +
        ((i.hi - i.lo) / max * 100).toFixed(1) + '%"></span>' : "";
      return '<div class="bar-row" title="' + esc(i.title || "") + '"><span class="name">' + esc(i.label) +
        '</span><div class="bar-track"><div class="bar-fill ' + (opts.tone ? tone(i.value) : "") + '" style="width:' + w + '%"></div>' + ci +
        '</div><span class="pct">' + (opts.fmt ? opts.fmt(i) : pct(i.value)) + "</span></div>";
    }).join("") + "</div>";
  }

  function initChrome(summary) {
    var page = document.body.dataset.page;
    document.querySelectorAll("[data-nav]").forEach(function (a) {
      if (a.dataset.nav === page) a.classList.add("on");
    });
    var root = document.documentElement;
    var saved = load("gleis20.theme", null);
    if (saved) root.dataset.theme = saved;
    $("#theme-toggle").addEventListener("click", function () {
      var dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
      root.dataset.theme = dark ? "light" : "dark";
      save("gleis20.theme", root.dataset.theme);
    });
    var el = $("#stand");
    if (summary && summary.total.n) {
      var t = summary.generated_at.split("T");
      el.textContent = "Stand " + dateDe(t[0]) + ", " + t[1] + " Uhr · " + num(summary.total.n) +
        " Ankünfte seit " + dateDe(summary.period.from);
    } else {
      el.textContent = "Die Messung läuft. Erste Zahlen folgen.";
    }
  }

  // Lädt die Daten einmal und startet die Seite
  function start(fn) {
    Promise.all([getJson("data/summary.json"), getJson("data/recent.json"), getJson("data/stations.json")])
      .then(function (r) {
        var data = { summary: r[0], recent: r[1], stations: r[2] || [] };
        initChrome(data.summary);
        fn(data);
      });
  }

  return {
    SCHWELLE: SCHWELLE, $: $, pct: pct, num: num, euro: euro, esc: esc, dateDe: dateDe, todayIso: todayIso,
    addYear: addYear, normTrain: normTrain, entschaedigung: entschaedigung, load: load, save: save,
    pill: pill, tone: tone, spark: spark, bars: bars, start: start
  };
})();
