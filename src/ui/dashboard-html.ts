/**
 * MCP App interactive card: ui://fitness-dashboard
 *
 * A single self-contained HTML page (no external CDN / fonts / images), dark high-contrast theme.
 * Data sources (in order):
 *   1. window.__FITNESS_DATA__ (when the server inlines data via embed_html)
 *   2. MCP Apps protocol: send ui/initialize to the host, receive structuredContent via ui/notifications/tool-result
 *
 * Only renders the sections listed in data.sections (nutrition / workouts / goals / evolt);
 * legacy data without sections renders everything. A single section uses the compact layout (.compact).
 *
 * Note: the client script deliberately avoids backticks and template literals so it can be safely wrapped in a TS template string.
 */

export const DASHBOARD_URI = "ui://fitness-dashboard";
export const MCP_APP_MIME = "text/html;profile=mcp-app";

/** Safely embed data in a <script> (prevents </script> or <!-- from terminating the script early). */
export function serializeForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

const STYLE = /* css */ `
:root {
  color-scheme: dark;
  --bg: #0e0e0e;
  --surface-1: #191919;
  --surface-2: #232323;
  --border: #2e2e2e;
  --text-primary: #efefef;
  --text-secondary: #a8a8a8;
  --grid: #333333;
  /* Categorical colors (assigned in fixed order, validated against the dark background) */
  --c-kcal: #338ced;
  --c-protein: #e76624;
  --c-carbs: #00a888;
  --c-fat: #d28e05;
  /* Status colors (always paired with an icon and text) */
  --good: #0aac23;
  --warning: #fbb315;
  --critical: #dc3c3d;
}
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--bg); color: var(--text-primary);
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.wrap { max-width: 760px; margin: 0 auto; padding: 16px; display: grid; gap: 12px; }
.card { background: var(--surface-1); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
h1 { font-size: 18px; margin: 0; }
h2 { font-size: 14px; margin: 0 0 10px; color: var(--text-secondary); font-weight: 600; letter-spacing: .02em; }
.head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.muted { color: var(--text-secondary); }
.small { font-size: 12px; }
.num { font-variant-numeric: tabular-nums; }
.hero { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
.hero .big { font-size: 34px; font-weight: 700; line-height: 1.1; }
.bar-row { display: grid; grid-template-columns: 72px minmax(0, 1fr) 14em; gap: 10px; align-items: center; margin-top: 10px; }
.bar-row .label { display: flex; align-items: center; gap: 6px; }
.swatch { width: 10px; height: 10px; border-radius: 3px; display: inline-block; flex: none; }
.track { position: relative; height: 10px; background: var(--surface-2); border-radius: 5px; overflow: hidden; }
.fill { position: absolute; inset: 0 auto 0 0; border-radius: 0 5px 5px 0; }
.bar-row .val { text-align: right; white-space: nowrap; }
.status { font-size: 12px; margin-left: 6px; }
.status.over { color: var(--critical); }
.status.on_track { color: var(--good); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { background: var(--surface-2); border: 1px solid var(--border); border-radius: 999px; padding: 3px 10px; font-size: 12px; }
.chip.warn { border-color: var(--warning); }
.chip.ok { border-color: var(--good); }
.meal { border-top: 1px solid var(--border); padding: 8px 0; }
.meal:first-of-type { border-top: 0; padding-top: 0; }
.meal-head { display: flex; justify-content: space-between; gap: 8px; font-weight: 600; }
.meal ul { list-style: none; margin: 4px 0 0; padding: 0; }
.meal li { display: flex; justify-content: space-between; gap: 8px; color: var(--text-secondary); font-size: 13px; padding: 2px 0; }
.meal li .name { color: var(--text-primary); }
.est { font-size: 11px; color: var(--warning); margin-left: 4px; }
.week { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
.day { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 8px 4px; text-align: center; min-height: 72px; }
.day.trained { border-color: var(--good); }
.day.today { outline: 2px solid var(--text-primary); outline-offset: -2px; }
.day.future { opacity: .55; }
.day .wd { font-size: 12px; color: var(--text-secondary); }
.day .mark { font-size: 18px; line-height: 1.6; }
.day .sp { font-size: 11px; word-break: break-all; }
.charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
.chart { background: var(--surface-2); border-radius: 10px; padding: 10px; position: relative; }
.chart-title { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
.chart-title .v { font-size: 18px; font-weight: 700; }
.chart svg { display: block; width: 100%; height: auto; overflow: visible; }
.tip { position: absolute; pointer-events: none; background: #000; border: 1px solid var(--border); border-radius: 6px;
  padding: 4px 8px; font-size: 12px; white-space: nowrap; transform: translate(-50%, -110%); display: none; z-index: 2; }
details { margin-top: 10px; }
summary { cursor: pointer; color: var(--text-secondary); font-size: 12px; }
table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 12px; }
th, td { text-align: right; padding: 4px 6px; border-bottom: 1px solid var(--border); }
th:first-child, td:first-child { text-align: left; }
.goal { border-top: 1px solid var(--border); padding: 10px 0; }
.goal-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.goal-title { display: flex; align-items: center; gap: 6px; font-weight: 600; min-width: 0; }
.goal-title .t { overflow-wrap: anywhere; }
.tag { font-size: 11px; font-weight: 600; border-radius: 999px; padding: 1px 8px; border: 1px solid currentColor; flex: none; }
.tag.body_comp { color: var(--c-kcal); }
.tag.strength { color: var(--c-protein); }
.tag.habit { color: var(--c-carbs); }
.tag.nutrition { color: var(--c-fat); }
.tag.other { color: var(--text-secondary); }
.goal .track { margin: 6px 0 4px; }
.goal-meta { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--text-secondary); }
.src { font-size: 11px; color: var(--text-secondary); margin-left: 4px; }
.due.overdue { color: var(--critical); }
.met { color: var(--good); font-size: 12px; margin-left: 6px; }
.empty { color: var(--text-secondary); padding: 8px 0; }
.loading { text-align: center; color: var(--text-secondary); padding: 40px 0; }
.wrap.compact { padding: 10px; gap: 8px; }
.wrap.compact h1 { font-size: 16px; }
.wrap.compact .card { padding: 12px 14px; }
.inline-chips { margin-top: 12px; }
`;

const SCRIPT = /* js */ `
(function () {
  "use strict";
  var root = document.getElementById("app");
  var MEALS = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack", supplement: "Supplements" };
  var MACROS = [
    { key: "kcal", label: "Calories", unit: "kcal", color: "var(--c-kcal)", d: 0 },
    { key: "protein_g", label: "Protein", unit: "g", color: "var(--c-protein)", d: 1 },
    { key: "carbs_g", label: "Carbs", unit: "g", color: "var(--c-carbs)", d: 1 },
    { key: "fat_g", label: "Fat", unit: "g", color: "var(--c-fat)", d: 1 }
  ];
  var SVGNS = "http://www.w3.org/2000/svg";

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === "text") el.textContent = attrs[k];
      else if (k === "style") el.setAttribute("style", attrs[k]);
      else el.setAttribute(k, attrs[k]);
    }
    (children || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function s(tag, attrs) {
    var el = document.createElementNS(SVGNS, tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }
  function r(v, d) { var f = Math.pow(10, d || 0); return Math.round(v * f) / f; }
  var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function weekdayOf(date) { return WEEKDAYS[new Date(date + "T00:00:00Z").getUTCDay()]; }
  function signed(v, d) { var x = r(v, d); return x === 0 ? "±0" : (x > 0 ? "+" + x : String(x)); }

  function renderNutrition(n, inlineReminders) {
    var kcal = n.progress.kcal;
    var card = h("section", { class: "card", "data-section": "nutrition" }, [h("h2", { text: (n.is_today ? "Today's " : n.date + " ") + "Calories & Macros" })]);
    var remain = kcal.remaining >= 0 ? r(kcal.remaining) + " kcal remaining" : r(-kcal.remaining) + " kcal over";
    card.appendChild(h("div", { class: "hero" }, [
      h("span", { class: "big num", text: String(r(kcal.consumed)) }),
      h("span", { class: "muted num", text: "/ " + r(kcal.target) + " kcal" }),
      h("span", { class: "muted small", text: "· " + remain })
    ]));
    MACROS.forEach(function (m) {
      var p = n.progress[m.key];
      var pct = Math.max(0, Math.min(100, p.pct));
      var over = p.status === "over";
      var statusText = over ? "⚠ Over" : (p.status === "on_track" ? "✓ On track" : "");
      card.appendChild(h("div", { class: "bar-row", role: "img",
        "aria-label": m.label + " " + r(p.consumed, m.d) + " / " + r(p.target, m.d) + " " + m.unit + ", " + p.pct + "%" }, [
        h("span", { class: "label" }, [h("span", { class: "swatch", style: "background:" + m.color }), m.label]),
        h("div", { class: "track" }, [h("div", { class: "fill", style: "width:" + pct + "%;background:" + (over ? "var(--critical)" : m.color) })]),
        h("span", { class: "val num small" }, [
          r(p.consumed, m.d) + " / " + r(p.target, m.d) + " " + m.unit + " · " + p.pct + "%",
          statusText ? h("span", { class: "status " + p.status, text: statusText }) : null
        ])
      ]));
    });
    if (inlineReminders) card.appendChild(h("div", { class: "chips inline-chips" }, reminderChips(n)));
    return card;
  }

  function reminderChips(n) {
    var chips = [];
    var sup = n.supplements;
    chips.push(h("span", { class: "chip " + (sup.creatine_logged ? "ok" : "warn"), text: sup.creatine_logged ? "✓ Creatine logged" : "⚠ Creatine not logged" }));
    if (sup.logged) chips.push(h("span", { class: "chip", text: "💊 " + sup.items.join(", ") }));
    n.missing_meals.forEach(function (m) { chips.push(h("span", { class: "chip warn", text: "⚠ " + (MEALS[m.meal_type] || m.label) + " not logged" })); });
    if (n.estimated_count > 0) chips.push(h("span", { class: "chip", text: "≈ " + n.estimated_count + (n.estimated_count === 1 ? " entry" : " entries") + " estimated" }));
    return chips;
  }

  function renderReminders(n) {
    return h("section", { class: "card", "data-section": "nutrition" }, [h("h2", { text: "Reminders" }), h("div", { class: "chips" }, reminderChips(n))]);
  }

  function macroLine(m) { return r(m.kcal) + " kcal · P" + r(m.protein_g, 1) + " C" + r(m.carbs_g, 1) + " F" + r(m.fat_g, 1); }

  function renderMeals(n) {
    var card = h("section", { class: "card", "data-section": "nutrition" }, [h("h2", { text: (n.is_today ? "Today's " : n.date + " ") + "Meals" })]);
    if (!n.meals.length) { card.appendChild(h("div", { class: "empty", text: "No meals logged yet" })); return card; }
    n.meals.forEach(function (g) {
      var ul = h("ul", null, g.items.map(function (it) {
        return h("li", null, [
          h("span", null, [h("span", { class: "name", text: it.item }), it.is_estimated ? h("span", { class: "est", title: "Estimated", text: "est." }) : null]),
          h("span", { class: "num", text: macroLine(it) })
        ]);
      }));
      card.appendChild(h("div", { class: "meal" }, [
        h("div", { class: "meal-head" }, [h("span", { text: MEALS[g.meal_type] || g.label }), h("span", { class: "num small muted", text: macroLine(g.totals) })]),
        ul
      ]));
    });
    return card;
  }

  function renderWeek(w) {
    var card = h("section", { class: "card", "data-section": "workouts" }, [
      h("div", { class: "head" }, [h("h2", { text: "This Week's Workouts" }),
        h("span", { class: "small muted num", text: w.trained_days + " / 7 days · " + w.stats.total_minutes + " min" + (w.stats.avg_rpe != null ? " · avg RPE " + w.stats.avg_rpe : "") })])
    ]);
    card.appendChild(h("div", { class: "week" }, w.days.map(function (d) {
      var cls = "day" + (d.trained ? " trained" : "") + (d.is_today ? " today" : "") + (d.is_future ? " future" : "");
      return h("div", { class: cls, title: d.date }, [
        h("div", { class: "wd", text: weekdayOf(d.date) }),
        h("div", { class: "mark", text: d.trained ? "✅" : (d.is_future ? "·" : "—") }),
        h("div", { class: "sp", text: d.splits.join("/") })
      ]);
    })));
    return card;
  }

  var GOAL_CATEGORIES = { body_comp: "Body", strength: "Strength", habit: "Habit", nutrition: "Nutrition", other: "Other" };
  var GOAL_DIRECTIONS = { increase: "increase to", decrease: "decrease to", reach: "reach" };

  function withUnit(v, unit) { return v == null ? "—" : String(r(v, 2)) + (unit ? " " + unit : ""); }

  function dueText(g) {
    if (!g.target_date) return null;
    var d = g.days_left;
    if (d > 0) return { text: "Due " + g.target_date + " · " + d + (d === 1 ? " day" : " days") + " left", overdue: false };
    if (d === 0) return { text: "Due " + g.target_date + " · due today", overdue: false };
    return { text: "Due " + g.target_date + " · " + (-d) + (d === -1 ? " day" : " days") + " overdue", overdue: true };
  }

  function renderGoals(goals) {
    var card = h("section", { class: "card", "data-section": "goals" }, [
      h("div", { class: "head" }, [h("h2", { text: "Fitness Goals" }),
        h("span", { class: "small muted num", text: goals.length + " active" })])
    ]);
    if (!goals.length) { card.appendChild(h("div", { class: "empty", text: "No active goals yet" })); return card; }
    goals.forEach(function (g) {
      var pct = g.progress_pct == null ? null : Math.max(0, Math.min(100, g.progress_pct));
      var label = g.title + ", " + (pct == null ? "no progress yet" : "progress " + r(pct, 1) + "%");
      var cur = h("span", { class: "num" }, [
        "Current " + withUnit(g.effective_current_value, g.unit),
        g.current_source === "evolt" && g.evolt_scan ? h("span", { class: "src", text: "Evolt " + g.evolt_scan.scan_date.slice(5) }) : null,
        g.target_value != null ? " → " + GOAL_DIRECTIONS[g.direction] + " " + withUnit(g.target_value, g.unit) : null
      ]);
      var due = dueText(g);
      card.appendChild(h("div", { class: "goal", role: "group", "aria-label": label }, [
        h("div", { class: "goal-head" }, [
          h("span", { class: "goal-title" }, [h("span", { class: "tag " + g.category, text: GOAL_CATEGORIES[g.category] || g.category }), h("span", { class: "t", text: g.title })]),
          h("span", { class: "num small" }, [
            pct == null ? "—" : r(pct, 1) + "%",
            g.target_met ? h("span", { class: "met", text: "✓ Target met" }) : null
          ])
        ]),
        h("div", { class: "track", role: "img", "aria-label": label }, pct == null ? [] : [
          h("div", { class: "fill", style: "width:" + pct + "%;background:" + (g.target_met ? "var(--good)" : "var(--c-kcal)") })
        ]),
        h("div", { class: "goal-meta" }, [cur, due ? h("span", { class: "due num" + (due.overdue ? " overdue" : ""), text: due.text }) : null])
      ]));
    });
    return card;
  }

  var CHARTS = [
    { key: "weight_kg", label: "Weight", unit: "kg", color: "var(--c-kcal)" },
    { key: "body_fat_pct", label: "Body fat", unit: "%", color: "var(--c-protein)" },
    { key: "skeletal_muscle_kg", label: "Skeletal muscle", unit: "kg", color: "var(--c-carbs)" }
  ];

  function lineChart(scans, cfg) {
    var pts = scans.filter(function (x) { return x[cfg.key] != null; }).map(function (x) { return { date: x.scan_date, v: x[cfg.key] }; });
    var box = h("div", { class: "chart" });
    var latest = pts.length ? pts[pts.length - 1] : null;
    var delta = pts.length > 1 ? signed(latest.v - pts[0].v, 2) + " " + cfg.unit + " since first scan" : "";
    box.appendChild(h("div", { class: "chart-title" }, [
      h("span", null, [h("span", { class: "swatch", style: "background:" + cfg.color + ";margin-right:6px" }), cfg.label]),
      h("span", { class: "v num", text: latest ? r(latest.v, 2) + " " + cfg.unit : "—" })
    ]));
    box.appendChild(h("div", { class: "small muted num", text: delta || (pts.length === 1 ? "Only one scan" : "No data") }));
    if (pts.length === 0) return box;

    var W = 240, H = 110, padL = 34, padR = 8, padT = 10, padB = 20;
    var vals = pts.map(function (p) { return p.v; });
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (max - min < 0.5) { var mid = (max + min) / 2; min = mid - 0.25; max = mid + 0.25; }
    var padV = (max - min) * 0.12; min -= padV; max += padV;
    var x = function (i) { return pts.length === 1 ? (padL + W - padR) / 2 : padL + (i * (W - padL - padR)) / (pts.length - 1); };
    var y = function (v) { return padT + (1 - (v - min) / (max - min)) * (H - padT - padB); };

    var svg = s("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": cfg.label + " trend chart, " + pts.length + (pts.length === 1 ? " scan" : " scans") });
    [min + (max - min) * 0.1, (min + max) / 2, max - (max - min) * 0.1].forEach(function (gv) {
      svg.appendChild(s("line", { x1: padL, x2: W - padR, y1: y(gv), y2: y(gv), stroke: "var(--grid)", "stroke-width": 1, "stroke-dasharray": "2 3" }));
      var t = s("text", { x: padL - 4, y: y(gv) + 3, "text-anchor": "end", "font-size": 9, fill: "var(--text-secondary)" });
      t.textContent = String(r(gv, 1)); svg.appendChild(t);
    });
    var first = s("text", { x: x(0), y: H - 4, "text-anchor": pts.length === 1 ? "middle" : "start", "font-size": 9, fill: "var(--text-secondary)" });
    first.textContent = pts[0].date.slice(5); svg.appendChild(first);
    if (pts.length > 1) {
      var last = s("text", { x: x(pts.length - 1), y: H - 4, "text-anchor": "end", "font-size": 9, fill: "var(--text-secondary)" });
      last.textContent = latest.date.slice(5); svg.appendChild(last);
      svg.appendChild(s("polyline", { points: pts.map(function (p, i) { return x(i) + "," + y(p.v); }).join(" "),
        fill: "none", stroke: cfg.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    }
    pts.forEach(function (p, i) {
      svg.appendChild(s("circle", { cx: x(i), cy: y(p.v), r: i === pts.length - 1 ? 4 : 2.5, fill: cfg.color, stroke: "var(--surface-2)", "stroke-width": 2 }));
    });
    var cross = s("line", { y1: padT, y2: H - padB, stroke: "var(--text-secondary)", "stroke-width": 1, visibility: "hidden" });
    var focus = s("circle", { r: 5, fill: cfg.color, stroke: "var(--text-primary)", "stroke-width": 2, visibility: "hidden" });
    svg.appendChild(cross); svg.appendChild(focus);
    var hit = s("rect", { x: 0, y: 0, width: W, height: H, fill: "transparent" });
    svg.appendChild(hit);
    var tip = h("div", { class: "tip num" });
    function show(evt) {
      var rect = svg.getBoundingClientRect();
      var px = ((evt.clientX - rect.left) / rect.width) * W;
      var best = 0;
      for (var i = 1; i < pts.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
      var cx = x(best), cy = y(pts[best].v);
      cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.setAttribute("visibility", "visible");
      focus.setAttribute("cx", cx); focus.setAttribute("cy", cy); focus.setAttribute("visibility", "visible");
      tip.textContent = pts[best].date + "  " + r(pts[best].v, 2) + " " + cfg.unit;
      var scale = rect.width / W;
      tip.style.left = (svg.offsetLeft + cx * scale) + "px";
      tip.style.top = (svg.offsetTop + cy * scale) + "px";
      tip.style.display = "block";
    }
    function hide() { cross.setAttribute("visibility", "hidden"); focus.setAttribute("visibility", "hidden"); tip.style.display = "none"; }
    hit.addEventListener("pointermove", show);
    hit.addEventListener("pointerdown", show);
    hit.addEventListener("pointerleave", hide);
    box.appendChild(svg);
    box.appendChild(tip);
    return box;
  }

  function renderEvolt(e) {
    var card = h("section", { class: "card", "data-section": "evolt" }, [h("h2", { text: "Evolt Body Composition Trend" })]);
    if (!e.scans.length) { card.appendChild(h("div", { class: "empty", text: "No Evolt scans yet" })); return card; }
    card.appendChild(h("div", { class: "charts" }, CHARTS.map(function (c) { return lineChart(e.scans, c); })));
    if (e.trend && e.trend.highlights && e.trend.highlights.length) {
      card.appendChild(h("div", { class: "chips", style: "margin-top:10px" }, e.trend.highlights.map(function (t) { return h("span", { class: "chip", text: t }); })));
    }
    var rows = e.scans.slice().reverse().map(function (sc) {
      function c(v, d) { return h("td", { class: "num", text: v == null ? "—" : String(r(v, d)) }); }
      return h("tr", null, [h("td", { text: sc.scan_date }), c(sc.weight_kg, 2), c(sc.body_fat_pct, 2), c(sc.skeletal_muscle_kg, 2), c(sc.lean_body_mass_kg, 2)]);
    });
    card.appendChild(h("details", null, [h("summary", { text: "Show data table" }), h("table", null, [
      h("thead", null, [h("tr", null, ["Date", "Weight kg", "Body fat %", "Skeletal muscle kg", "Lean mass kg"].map(function (t) { return h("th", { text: t }); }))]),
      h("tbody", null, rows)
    ])]));
    return card;
  }

  var ALL_SECTIONS = ["nutrition", "workouts", "goals", "evolt"];

  /** Sections to render (fixed order); legacy data without sections renders all of them. */
  function sectionsOf(data) {
    var wanted = Array.isArray(data.sections) && data.sections.length ? data.sections : ALL_SECTIONS;
    return ALL_SECTIONS.filter(function (x) { return wanted.indexOf(x) >= 0; });
  }

  function render(data) {
    if (!data || !data.date) return;
    var secs = sectionsOf(data);
    var compact = secs.length === 1;
    root.textContent = "";
    root.setAttribute("class", "wrap" + (compact ? " compact" : ""));
    root.setAttribute("data-sections", secs.join(","));
    var isToday = data.is_today != null ? data.is_today : !!(data.nutrition && data.nutrition.is_today);
    root.appendChild(h("header", { class: "head" }, [
      h("h1", { text: data.title || "💪 Fitness Overview" }),
      h("span", { class: "muted small num", text: data.date + (isToday ? " (today)" : "") + (data.timezone ? " · " + data.timezone : "") })
    ]));
    secs.forEach(function (sec) {
      if (sec === "nutrition" && data.nutrition) {
        // With a single topic, merge reminders into the nutrition card to keep it compact
        root.appendChild(renderNutrition(data.nutrition, compact));
        if (!compact) root.appendChild(renderReminders(data.nutrition));
        root.appendChild(renderMeals(data.nutrition));
      } else if (sec === "workouts" && data.week) {
        root.appendChild(renderWeek(data.week));
      } else if (sec === "goals" && data.goals) {
        root.appendChild(renderGoals(data.goals));
      } else if (sec === "evolt" && data.evolt) {
        root.appendChild(renderEvolt(data.evolt));
      }
    });
    notifySize();
  }

  // ---- MCP Apps protocol (host <-> iframe postMessage JSON-RPC) ----
  var nextId = 1, initId = null;
  function post(msg) { try { window.parent.postMessage(msg, "*"); } catch (_) {} }
  function notifySize() {
    if (window.parent === window) return;
    post({ jsonrpc: "2.0", method: "ui/notifications/size-changed",
      params: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight } });
  }
  window.addEventListener("message", function (ev) {
    // Only accept messages from the host (parent) window.
    if (ev.source !== window.parent) return;
    var m = ev.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (m.method === "ui/notifications/tool-result" && m.params) {
      render(m.params.structuredContent);
    } else if (initId !== null && m.id === initId && m.result) {
      post({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
    }
  });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(notifySize).observe(document.documentElement);

  if (window.__FITNESS_DATA__) {
    render(window.__FITNESS_DATA__);
  } else if (window.parent !== window) {
    initId = nextId++;
    post({ jsonrpc: "2.0", id: initId, method: "ui/initialize", params: {
      protocolVersion: "2026-01-26",
      appInfo: { name: "fitness-dashboard", version: "1.0.0" },
      appCapabilities: {}
    } });
  }
})();
`;

/** Render the dashboard HTML; when data is provided it is inlined (the page can be opened standalone). */
export function renderDashboardHtml(data?: unknown): string {
  const inject = data === undefined ? "" : `<script>window.__FITNESS_DATA__ = ${serializeForScript(data)};</script>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fitness Dashboard</title>
<style>${STYLE}</style>
</head>
<body>
<main id="app" class="wrap"><div class="loading">Loading fitness data…</div></main>
${inject}
<script>${SCRIPT}</script>
</body>
</html>`;
}
