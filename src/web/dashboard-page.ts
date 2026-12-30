/**
 * Full read-only web dashboard: GET /dashboard (HTML shell) + GET /dashboard/app.js (client),
 * data from GET /dashboard/api/summary. No write actions.
 *
 * The client builds the DOM with createElement/textContent only (no innerHTML), so user text
 * from D1 is never parsed as HTML. The client script avoids backticks so it can live in a TS template string.
 */
import { UI_THEME_CSS } from "../ui/ui-theme";

export const DASHBOARD_CSP =
  "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const STYLE = /* css */ `
${UI_THEME_CSS}
.wrap { max-width: 1080px; margin: 0 auto; padding: var(--sp-5) var(--sp-4) var(--sp-6); display: grid; gap: var(--sp-4); }
.head { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: var(--sp-2); }
.head h1 { font-size: 22px; }
.grid { display: grid; gap: var(--sp-4); grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: var(--sp-3); }
.stat .v { font-size: 26px; font-weight: 650; letter-spacing: -0.02em; }
.stat .l, .stat .d { font-size: 12px; color: var(--text-2); }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; padding: var(--sp-1) var(--sp-2); border-bottom: 1px solid var(--line); vertical-align: top; }
th { font-weight: 600; color: var(--text-2); }
td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
.scroll { overflow-x: auto; max-height: 520px; overflow-y: auto; }
.filters { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-bottom: var(--sp-3); align-items: center; }
select, input { font: inherit; color: var(--text); background: var(--glass-solid); border: 1px solid var(--glass-border); border-radius: var(--radius-sm); padding: var(--sp-1) var(--sp-2); min-height: 32px; }
svg { width: 100%; height: auto; display: block; }
.axis { fill: var(--text-2); font-size: 10px; }
.gridline { stroke: var(--line); }
.bar { fill: var(--accent); }
.bar.cur { fill: var(--good); }
.line { fill: none; stroke: var(--accent); stroke-width: 2; }
.dot { fill: var(--accent); }
.track { height: 8px; border-radius: 4px; background: var(--line); overflow: hidden; }
.fill { height: 100%; background: var(--accent); }
.fill.met { background: var(--good); }
.goal { padding: var(--sp-2) 0; border-top: 1px solid var(--line); display: grid; gap: var(--sp-1); }
.goal:first-of-type { border-top: 0; }
.row { display: flex; justify-content: space-between; gap: var(--sp-2); flex-wrap: wrap; }
.empty { color: var(--text-2); padding: var(--sp-2) 0; }
.err { color: var(--bad); }
`;

const SCRIPT = /* js */ `
(function () {
  "use strict";
  var app = document.getElementById("app");
  var SVGNS = "http" + "://www.w3.org/2000/svg";

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (attrs[k] == null) continue;
      if (k === "text") el.textContent = String(attrs[k]); else el.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) el.appendChild(c); });
    return el;
  }
  function s(tag, attrs) {
    var el = document.createElementNS(SVGNS, tag);
    for (var k in attrs) if (attrs[k] != null) el.setAttribute(k, attrs[k]);
    return el;
  }
  function txt(x, y, t, cls, anchor) { var e = s("text", { x: x, y: y, class: cls || "axis", "text-anchor": anchor || "start" }); e.textContent = t; return e; }
  function r(v, d) { var f = Math.pow(10, d == null ? 1 : d); return Math.round(v * f) / f; }
  function dash(v, d) { return v == null ? "—" : String(r(v, d)); }
  function card(title, kids) { return h("section", { class: "glass" }, [h("h2", { text: title })].concat(kids)); }

  function bars(points, opts) {
    var W = 600, H = 180, pl = 32, pr = 8, pt = 8, pb = 22;
    var max = Math.max.apply(null, points.map(function (p) { return p.v; }).concat([opts.target || 0, 1]));
    var bw = (W - pl - pr) / points.length;
    var svg = s("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": opts.label });
    [0, 0.5, 1].forEach(function (f) {
      var y = pt + (H - pt - pb) * (1 - f);
      svg.appendChild(s("line", { x1: pl, x2: W - pr, y1: y, y2: y, class: "gridline" }));
      svg.appendChild(txt(pl - 4, y + 3, String(r(max * f, 0)), "axis", "end"));
    });
    points.forEach(function (p, i) {
      var bh = (H - pt - pb) * (p.v / max);
      var rect = s("rect", { x: pl + i * bw + 2, y: H - pb - bh, width: Math.max(1, bw - 4), height: bh, rx: 2, class: "bar" + (i === points.length - 1 ? " cur" : "") });
      var t = s("title", {}); t.textContent = p.label + ": " + p.v + (opts.unit ? " " + opts.unit : ""); rect.appendChild(t);
      svg.appendChild(rect);
    });
    var step = Math.ceil(points.length / 6);
    points.forEach(function (p, i) { if (i % step === 0 || i === points.length - 1) svg.appendChild(txt(pl + i * bw + bw / 2, H - 6, p.label.slice(5), "axis", "middle")); });
    return svg;
  }

  function line(points, opts) {
    var W = 320, H = 140, pl = 36, pr = 8, pt = 10, pb = 20;
    var pts = points.filter(function (p) { return p.v != null; });
    var svg = s("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": opts.label + ", " + pts.length + " points" });
    if (!pts.length) { svg.appendChild(txt(W / 2, H / 2, "No data", "axis", "middle")); return svg; }
    var vs = pts.map(function (p) { return p.v; });
    var min = Math.min.apply(null, vs), max = Math.max.apply(null, vs);
    if (min === max) { min -= 1; max += 1; }
    function x(i) { return pts.length === 1 ? (pl + W - pr) / 2 : pl + (W - pl - pr) * i / (pts.length - 1); }
    function y(v) { return pt + (H - pt - pb) * (1 - (v - min) / (max - min)); }
    [min, (min + max) / 2, max].forEach(function (g) {
      svg.appendChild(s("line", { x1: pl, x2: W - pr, y1: y(g), y2: y(g), class: "gridline" }));
      svg.appendChild(txt(pl - 4, y(g) + 3, String(r(g, 1)), "axis", "end"));
    });
    svg.appendChild(s("polyline", { class: "line", points: pts.map(function (p, i) { return x(i) + "," + y(p.v); }).join(" ") }));
    pts.forEach(function (p, i) {
      var c = s("circle", { cx: x(i), cy: y(p.v), r: 3, class: "dot" });
      var t = s("title", {}); t.textContent = p.date + ": " + r(p.v, 2) + (opts.unit ? " " + opts.unit : ""); c.appendChild(t);
      svg.appendChild(c);
    });
    svg.appendChild(txt(pl, H - 4, pts[0].date, "axis", "start"));
    if (pts.length > 1) svg.appendChild(txt(W - pr, H - 4, pts[pts.length - 1].date, "axis", "end"));
    return svg;
  }

  function table(head, rows, numCols) {
    return h("div", { class: "scroll" }, [h("table", null, [
      h("thead", null, [h("tr", null, head.map(function (t, i) { return h("th", { class: numCols.indexOf(i) >= 0 ? "n" : null, text: t }); }))]),
      h("tbody", null, rows.map(function (row) { return h("tr", null, row.map(function (c, i) { return h("td", { class: numCols.indexOf(i) >= 0 ? "n" : null, text: c }); })); }))
    ])]);
  }

  function statsBlock(g) {
    return h("section", { class: "glass" }, [h("div", { class: "stats" }, (g.stats || []).map(function (st) {
      return h("div", { class: "stat" }, [h("div", { class: "l", text: st.label }), h("div", { class: "v num", text: st.value }), st.detail ? h("div", { class: "d num", text: st.detail }) : null]);
    }).concat((g.next_up || []).length ? [h("div", { class: "stat" }, [h("div", { class: "l", text: "Next up" })].concat(g.next_up.map(function (t) { return h("div", { text: t }); })))] : []))]);
  }

  function historyCard(d) {
    var splitSel = h("select", { "aria-label": "Filter by split" }, [h("option", { value: "", text: "All splits" })].concat(d.splits.map(function (sp) { return h("option", { value: sp.split_name, text: sp.split_name }); })));
    var from = h("input", { type: "date", "aria-label": "From date" });
    var to = h("input", { type: "date", "aria-label": "To date" });
    var count = h("span", { class: "muted small" });
    var holder = h("div");
    function update() {
      var rows = d.workouts.filter(function (w) {
        return (!splitSel.value || w.split_name === splitSel.value) && (!from.value || w.workout_date >= from.value) && (!to.value || w.workout_date <= to.value);
      });
      count.textContent = rows.length + " session" + (rows.length === 1 ? "" : "s");
      holder.textContent = "";
      holder.appendChild(rows.length ? table(["Date", "Split", "Minutes", "RPE", "Notes"], rows.map(function (w) {
        return [w.workout_date, w.split_name, dash(w.duration_min, 0), dash(w.rpe, 1), w.notes || ""];
      }), [2, 3]) : h("div", { class: "empty", text: "No sessions match." }));
    }
    [splitSel, from, to].forEach(function (el) { el.addEventListener("change", update); });
    update();
    return card("Training history", [h("div", { class: "filters" }, [splitSel, from, to, count]), holder]);
  }

  function goalsCard(goals) {
    var sel = h("select", { "aria-label": "Filter goals by status" }, ["active", "achieved", "paused", "dropped", "all"].map(function (v) { return h("option", { value: v, text: v[0].toUpperCase() + v.slice(1) }); }));
    var list = h("div");
    function update() {
      list.textContent = "";
      var gs = goals.filter(function (g) { return sel.value === "all" || g.status === sel.value; });
      if (!gs.length) { list.appendChild(h("div", { class: "empty", text: "No goals." })); return; }
      gs.forEach(function (g) {
        var pct = g.progress_pct == null ? 0 : g.progress_pct;
        var meta = [];
        if (g.effective_current_value != null) meta.push("Now " + r(g.effective_current_value, 2) + (g.unit ? " " + g.unit : ""));
        if (g.target_value != null) meta.push("Target " + r(g.target_value, 2) + (g.unit ? " " + g.unit : ""));
        if (g.days_left != null) meta.push(g.days_left >= 0 ? g.days_left + " days left" : Math.abs(g.days_left) + " days overdue");
        list.appendChild(h("div", { class: "goal" }, [
          h("div", { class: "row" }, [h("strong", { text: g.title }), h("span", { class: "muted small num", text: g.progress_pct == null ? "—" : r(pct, 0) + "%" })]),
          h("div", { class: "track", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(r(pct, 0)), "aria-label": g.title }, [h("div", { class: "fill" + (g.target_met ? " met" : ""), style: "width:" + Math.max(0, Math.min(100, pct)) + "%" })]),
          h("div", { class: "muted small", text: meta.join(" · ") })
        ]));
      });
    }
    sel.addEventListener("change", update);
    update();
    return card("Goals", [h("div", { class: "filters" }, [sel]), list]);
  }

  function render(d) {
    app.textContent = "";
    app.appendChild(h("header", { class: "head" }, [h("h1", { text: "Fitness dashboard" }), h("span", { class: "muted small num", text: d.today + " · " + d.timezone })]));
    app.appendChild(statsBlock(d.glance));

    app.appendChild(h("div", { class: "grid" }, [
      card("Weekly sessions (target " + d.weekly_target + ")", [bars(d.weekly_volume.map(function (w) { return { label: w.week_start, v: w.sessions }; }), { label: "Sessions per week", target: d.weekly_target })]),
      card("Weekly training minutes", [bars(d.weekly_volume.map(function (w) { return { label: w.week_start, v: w.minutes }; }), { label: "Minutes per week", unit: "min" })])
    ]));

    var splitKids = d.splits.length ? [table(["Split", "Sessions", "Minutes", "Last"], d.splits.map(function (sp) { return [sp.split_name, String(sp.sessions), String(sp.minutes), sp.last_date]; }), [1, 2]),
      h("div", { class: "grid", style: "margin-top:12px" }, d.splits.slice(0, 6).map(function (sp) {
        return h("div", null, [h("div", { class: "small muted", text: sp.split_name + " — RPE per session" }), line(sp.rpe_series.map(function (p) { return { date: p.date, v: p.rpe }; }), { label: sp.split_name + " RPE" })]);
      }))] : [h("div", { class: "empty", text: "No workouts logged yet." })];
    app.appendChild(card("Progress by split", splitKids));

    app.appendChild(historyCard(d));

    var sc = d.evolt.scans;
    app.appendChild(card("Body metrics", sc.length ? [
      h("div", { class: "grid" }, [
        h("div", null, [h("div", { class: "small muted", text: "Weight (kg)" }), line(sc.map(function (x) { return { date: x.scan_date, v: x.weight_kg }; }), { label: "Weight", unit: "kg" })]),
        h("div", null, [h("div", { class: "small muted", text: "Body fat (%)" }), line(sc.map(function (x) { return { date: x.scan_date, v: x.body_fat_pct }; }), { label: "Body fat", unit: "%" })]),
        h("div", null, [h("div", { class: "small muted", text: "Skeletal muscle (kg)" }), line(sc.map(function (x) { return { date: x.scan_date, v: x.skeletal_muscle_kg }; }), { label: "Skeletal muscle", unit: "kg" })])
      ]),
      h("div", { class: "muted small", style: "margin:8px 0", text: (d.evolt.trend.highlights || []).join(" · ") }),
      table(["Date", "Weight kg", "Body fat %", "Muscle kg", "Lean kg"], sc.slice().reverse().map(function (x) {
        return [x.scan_date, dash(x.weight_kg, 2), dash(x.body_fat_pct, 2), dash(x.skeletal_muscle_kg, 2), dash(x.lean_body_mass_kg, 2)];
      }), [1, 2, 3, 4])
    ] : [h("div", { class: "empty", text: "No body scans yet." })]));

    app.appendChild(h("div", { class: "grid" }, [
      goalsCard(d.goals),
      card("Calories, last 14 days (target " + r(d.nutrition.today.target.kcal, 0) + ")", [bars(d.nutrition.daily_kcal.map(function (x) { return { label: x.date, v: x.kcal }; }), { label: "Daily calories", unit: "kcal", target: d.nutrition.today.target.kcal })])
    ]));
  }

  fetch("/dashboard/api/summary", { credentials: "same-origin", headers: { Accept: "application/json" } })
    .then(function (res) { if (!res.ok) throw new Error("HTTP " + res.status); return res.json(); })
    .then(render)
    .catch(function (e) { app.textContent = ""; app.appendChild(h("p", { class: "err", text: "Could not load data (" + e.message + ")." })); });
})();
`;

export const DASHBOARD_APP_JS = SCRIPT;

export function renderDashboardPage(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Fitness dashboard</title>
<style>${STYLE}</style>
</head>
<body>
<main id="app" class="wrap"><p class="muted">Loading…</p></main>
<script src="/dashboard/app.js" defer></script>
</body>
</html>`;
}
