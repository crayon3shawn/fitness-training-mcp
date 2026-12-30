/**
 * Full read-only web dashboard: GET /dashboard (HTML shell) + GET /dashboard/app.js (client),
 * data from GET /dashboard/api/summary. No write actions.
 *
 * The client builds the DOM with createElement/textContent only (no innerHTML), so user text
 * from D1 is never parsed as HTML. The client script avoids backticks so it can live in a TS template string.
 */
export const DASHBOARD_CSP =
  "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const STYLE = /* css */ `
:root {
  color-scheme: light dark;
  --font: Inter, "Inter var", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans TC", sans-serif;
  --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 24px; --sp-6: 32px;
  --bg: #f7f5f0; --surface: #fbfaf7; --raised: #ffffff;
  --border: #e6e2d9; --line: rgba(20, 18, 12, 0.07);
  --text: #111111; --text-2: #6b6860;
  --accent: #111111; --chart: #3f3d38; --good: #1f7a3d; --warn: #9a6400; --bad: #b42318;
  --pill-bg: #efece5;
  --drawer-shadow: 0 24px 80px rgba(30, 25, 10, 0.16), 0 4px 16px rgba(30, 25, 10, 0.06);
  --r-card: 14px; --r-drawer: 28px; --r-row: 14px;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #121211; --surface: #181817; --raised: #222220;
    --border: #2c2b28; --line: rgba(255, 255, 255, 0.07);
    --text: #f4f3ef; --text-2: #a19e96;
    --accent: #f4f3ef; --chart: #cfccc4; --good: #5fc27f; --warn: #e0a440; --bad: #f07a6c;
    --pill-bg: #2a2926;
    --drawer-shadow: 0 24px 80px rgba(0, 0, 0, 0.55), 0 4px 16px rgba(0, 0, 0, 0.3);
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.5 var(--font); -webkit-font-smoothing: antialiased; }
h1, h2, h3 { margin: 0; color: var(--text); font-weight: 700; letter-spacing: -0.015em; }
h2 { font-size: 15px; margin-bottom: var(--sp-3); }
.muted { color: var(--text-2); } .small { font-size: 12px; }
.num { font-variant-numeric: tabular-nums; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-card); padding: var(--sp-4) var(--sp-5); }
.wrap { max-width: 1080px; margin: 0 auto; padding: var(--sp-5) var(--sp-4) var(--sp-6); display: grid; gap: var(--sp-4); }
.head { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: var(--sp-2); }
.head h1 { font-size: 24px; }
.grid { display: grid; gap: var(--sp-4); grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: var(--sp-3); }
.stat { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-card); padding: var(--sp-3) var(--sp-4); }
.stat .v { font-size: 26px; font-weight: 700; letter-spacing: -0.02em; }
.stat .l, .stat .d { font-size: 12px; color: var(--text-2); }
table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
th, td { text-align: left; padding: 10px var(--sp-2); border-bottom: 1px solid var(--line); vertical-align: top; }
tbody tr:last-child td { border-bottom: 0; }
th { font-weight: 500; color: var(--text-2); font-size: 12px; }
td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
.scroll { overflow-x: auto; max-height: 520px; overflow-y: auto; }
tr.rowbtn { cursor: pointer; }
tr.rowbtn:hover td { background: var(--line); }
tr.rowbtn:focus-visible { outline: none; }
tr.rowbtn:focus-visible td { box-shadow: inset 0 2px 0 var(--accent), inset 0 -2px 0 var(--accent); }
.filters { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-bottom: var(--sp-3); align-items: center; }
select, input { font: inherit; color: var(--text); background: var(--raised); border: 1px solid var(--border); border-radius: 10px; padding: var(--sp-1) var(--sp-2); min-height: 34px; }
svg { width: 100%; height: auto; display: block; }
.axis { fill: var(--text-2); font-size: 10px; }
.gridline { stroke: var(--line); }
.bar { fill: var(--chart); opacity: .35; } .bar.cur { opacity: 1; }
.line { fill: none; stroke: var(--chart); stroke-width: 2; } .dot { fill: var(--chart); }
.track { height: 6px; border-radius: 3px; background: var(--line); overflow: hidden; }
.fill { height: 100%; background: var(--text); } .fill.met { background: var(--good); }
.goal { padding: 10px var(--sp-2); border-top: 1px solid var(--line); display: grid; gap: var(--sp-1); cursor: pointer; border-radius: 0; }
.goal:first-of-type { border-top: 0; }
.goal:hover { background: var(--line); }
.goal:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.row { display: flex; justify-content: space-between; gap: var(--sp-2); flex-wrap: wrap; align-items: center; }
.pill { display: inline-block; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: var(--pill-bg); color: var(--text-2); text-transform: capitalize; }
.pill.good { color: var(--good); } .pill.warn { color: var(--warn); } .pill.bad { color: var(--bad); }
.empty { color: var(--text-2); padding: var(--sp-2) 0; }
.err { color: var(--bad); }
.btn { display: block; width: 100%; border: 0; border-radius: 999px; background: var(--accent); color: var(--bg); font: inherit; font-weight: 600; padding: 12px; cursor: pointer; }
.btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }

/* ---- detail drawer + connected selected row ---- */
.drawer { position: fixed; top: 16px; bottom: 16px; right: 16px; width: min(420px, calc(100vw - 32px)); z-index: 30;
  background: var(--raised); border: 1px solid var(--border); border-radius: var(--r-drawer); box-shadow: var(--drawer-shadow);
  display: flex; flex-direction: column; transform: translateX(calc(100% + 24px)); transition: transform .28s cubic-bezier(.2,.8,.2,1); visibility: hidden; }
.drawer.open { transform: none; visibility: visible; }
.drawer .dh { padding: var(--sp-5) var(--sp-5) var(--sp-3); display: grid; gap: var(--sp-1); }
.drawer .dh h3 { font-size: 20px; }
.drawer .db { padding: 0 var(--sp-5); overflow-y: auto; flex: 1; }
.drawer .df { padding: var(--sp-4) var(--sp-5) var(--sp-5); }
.kv { display: grid; grid-template-columns: 1fr auto; border-top: 1px solid var(--line); }
.kv > div { padding: 10px 0; border-bottom: 1px solid var(--line); }
.kv > div:nth-child(odd) { color: var(--text-2); }
.kv > div:nth-child(even) { text-align: right; font-variant-numeric: tabular-nums; font-weight: 500; }
.drawer h4 { margin: var(--sp-5) 0 var(--sp-2); font-size: 13px; }
.note { white-space: pre-wrap; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: var(--sp-3); }
.scrim { position: fixed; inset: 0; z-index: 20; display: none; }
.scrim.open { display: block; }
.bridge { position: fixed; z-index: 31; background: var(--raised); display: none; pointer-events: none; }
.bridge.on { display: block; }
.bridge::before, .bridge::after { content: ""; position: absolute; right: 0; width: 16px; height: 16px; }
.bridge::before { bottom: 100%; background: radial-gradient(circle at 0 0, transparent 15.5px, var(--raised) 16px); }
.bridge::after { top: 100%; background: radial-gradient(circle at 0 100%, transparent 15.5px, var(--raised) 16px); }
tr.sel td { background: var(--raised) !important; position: relative; z-index: 32; border-bottom-color: transparent; }
tr.sel td:first-child { border-radius: var(--r-row) 0 0 var(--r-row); }
.goal.sel { background: var(--raised); border-radius: var(--r-row) 0 0 var(--r-row); position: relative; z-index: 32; }
body.has-drawer { overflow: hidden; }
body.has-drawer .wrap > * { transition: filter .25s, opacity .25s; }
body.has-drawer .wrap > :not(.host) { filter: blur(7px); opacity: .35; }
body.has-drawer .host .scroll { overflow: visible; max-height: none; }
.fade { transition: filter .25s, opacity .25s; }
@media (prefers-reduced-motion: reduce) { .drawer, .fade, body.has-drawer .wrap > * { transition: none; } }
@media (prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce) {
  body.has-drawer .wrap > :not(.host), .fade { filter: none !important; }
  body.has-drawer .wrap > :not(.host) { opacity: .4; }
}
@media (max-width: 760px) {
  .drawer { top: auto; left: 0; right: 0; bottom: 0; width: 100%; height: calc(100dvh - 12px); border-radius: var(--r-drawer) var(--r-drawer) 0 0; transform: translateY(100%); }
  .bridge { display: none !important; }
  tr.sel td, .goal.sel { background: transparent !important; z-index: auto; position: static; }
  .scrim.open { background: rgba(0, 0, 0, .35); }
}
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
  function card(title, kids) { return h("section", { class: "card" }, [h("h2", { text: title })].concat(kids)); }


  // ---- detail drawer ----
  var NARROW = window.matchMedia("(max-width: 760px)");
  var scrim = h("div", { class: "scrim", "aria-hidden": "true" });
  var bridge = h("div", { class: "bridge", "aria-hidden": "true" });
  var dTitle = h("h3", { id: "drawer-title" });
  var dSub = h("div", { class: "muted small" });
  var dBody = h("div", { class: "db" });
  var dClose = h("button", { type: "button", class: "btn", text: "Close" });
  var drawer = h("aside", { class: "drawer", role: "dialog", "aria-modal": "true", "aria-labelledby": "drawer-title", tabindex: "-1" },
    [h("div", { class: "dh" }, [dTitle, dSub]), dBody, h("div", { class: "df" }, [dClose])]);
  document.body.appendChild(scrim); document.body.appendChild(bridge); document.body.appendChild(drawer);
  var cur = null; // { el, items, host, opener }

  function placeBridge() {
    if (!cur || NARROW.matches) { bridge.className = "bridge"; return; }
    var rr = cur.el.getBoundingClientRect(), dr = drawer.getBoundingClientRect();
    var left = Math.min(rr.right, dr.left - 2), width = dr.left - left + 2;
    if (rr.bottom < dr.top + 24 || rr.top > dr.bottom - 24) { bridge.className = "bridge"; return; }
    bridge.style.top = rr.top + "px"; bridge.style.height = rr.height + "px";
    bridge.style.left = left + "px"; bridge.style.width = width + "px";
    bridge.className = "bridge on";
  }
  function applyBlur() {
    if (!cur) return;
    var idx = cur.items.indexOf(cur.el);
    cur.items.forEach(function (it, i) {
      it.classList.add("fade");
      if (i === idx) { it.style.filter = ""; it.style.opacity = ""; return; }
      var d = Math.abs(i - idx);
      it.style.filter = "blur(" + Math.min(1 + d * 0.9, 7).toFixed(1) + "px)";
      it.style.opacity = String(Math.max(0.85 - d * 0.1, 0.3));
    });
  }
  function closeDrawer() {
    if (!cur) return;
    cur.items.forEach(function (it) { it.style.filter = ""; it.style.opacity = ""; it.classList.remove("fade"); });
    cur.el.classList.remove("sel"); cur.el.setAttribute("aria-expanded", "false");
    if (cur.host) cur.host.classList.remove("host");
    document.body.classList.remove("has-drawer");
    drawer.classList.remove("open"); scrim.classList.remove("open"); bridge.className = "bridge";
    var opener = cur.el; cur = null;
    opener.focus();
  }
  function openDrawer(el, items, host, fill) {
    if (cur) closeDrawer();
    dBody.textContent = ""; dSub.textContent = "";
    fill(dTitle, dSub, dBody);
    cur = { el: el, items: items, host: host };
    el.classList.add("sel"); el.setAttribute("aria-expanded", "true");
    if (host) host.classList.add("host");
    document.body.classList.add("has-drawer");
    drawer.classList.add("open"); scrim.classList.add("open");
    applyBlur();
    if (el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
    placeBridge();
    setTimeout(placeBridge, 300);
    drawer.focus();
  }
  dClose.addEventListener("click", closeDrawer);
  scrim.addEventListener("click", closeDrawer);
  document.addEventListener("keydown", function (e) {
    if (!cur) return;
    if (e.key === "Escape") { e.preventDefault(); closeDrawer(); return; }
    if (e.key === "Tab") {
      var f = drawer.querySelectorAll("button, [href], input, select, [tabindex]:not([tabindex='-1'])");
      var first = f[0], last = f[f.length - 1];
      if (!first) { e.preventDefault(); return; }
      if (e.shiftKey && (document.activeElement === first || document.activeElement === drawer)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  window.addEventListener("resize", placeBridge);
  window.addEventListener("scroll", placeBridge, true);
  NARROW.addEventListener && NARROW.addEventListener("change", placeBridge);

  function clickable(el, items, label, fill) {
    el.setAttribute("tabindex", "0"); el.setAttribute("role", "button");
    el.setAttribute("aria-haspopup", "dialog"); el.setAttribute("aria-expanded", "false");
    el.setAttribute("aria-label", label);
    function go() { var host = el.closest(".card"); openDrawer(el, items, host, fill); }
    el.addEventListener("click", go);
    el.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  }
  function kv(pairs) {
    return h("div", { class: "kv" }, [].concat.apply([], pairs.filter(function (p) { return p; }).map(function (p) { return [h("div", { text: p[0] }), h("div", { text: p[1] })]; })));
  }
  function pill(t, tone) { return h("span", { class: "pill" + (tone ? " " + tone : ""), text: t }); }
  var data = null;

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

  function table(head, rows, numCols, onRow) {
    var trs = rows.map(function (row) { return h("tr", onRow ? { class: "rowbtn" } : null, row.map(function (c, i) { return h("td", { class: numCols.indexOf(i) >= 0 ? "n" : null, text: c }); })); });
    if (onRow) trs.forEach(function (tr, i) { onRow(tr, i, trs); });
    return h("div", { class: "scroll" }, [h("table", null, [
      h("thead", null, [h("tr", null, head.map(function (t, i) { return h("th", { class: numCols.indexOf(i) >= 0 ? "n" : null, text: t }); }))]),
      h("tbody", null, trs)
    ])]);
  }

  function rpeTone(v) { return v == null ? "" : v >= 9 ? "bad" : v >= 7 ? "warn" : "good"; }
  function workoutDetail(w) {
    return function (title, sub, body) {
      title.textContent = w.split_name;
      sub.textContent = w.workout_date;
      body.appendChild(h("div", { class: "row", style: "margin-bottom:12px" }, [pill(w.rpe == null ? "RPE not logged" : "RPE " + r(w.rpe, 1), rpeTone(w.rpe))]));
      body.appendChild(kv([["Date", w.workout_date], ["Split", w.split_name], ["Duration", w.duration_min == null ? "—" : r(w.duration_min, 0) + " min"], ["RPE", dash(w.rpe, 1)], ["Logged", (w.created_at || "").slice(0, 16).replace("T", " ")]]));
      body.appendChild(h("h4", { text: "Session notes" }));
      body.appendChild(w.notes ? h("div", { class: "note", text: w.notes }) : h("div", { class: "empty", text: "No notes for this session." }));
      var same = data.workouts.filter(function (x) { return x.split_name === w.split_name && x.id !== w.id; }).slice(0, 8);
      body.appendChild(h("h4", { text: "Other " + w.split_name + " sessions" }));
      body.appendChild(same.length ? table(["Date", "Min", "RPE"], same.map(function (x) { return [x.workout_date, dash(x.duration_min, 0), dash(x.rpe, 1)]; }), [1, 2]) : h("div", { class: "empty", text: "None yet." }));
    };
  }
  function scanDetail(x) {
    return function (title, sub, body) {
      title.textContent = "Body scan"; sub.textContent = x.scan_date;
      var pairs = [];
      for (var k in x) if (k !== "id" && k !== "created_at" && x[k] != null && k !== "scan_date") pairs.push([k.replace(/_/g, " "), typeof x[k] === "number" ? String(r(x[k], 2)) : String(x[k])]);
      body.appendChild(kv([["Date", x.scan_date]].concat(pairs)));
    };
  }
  var goalTone = { active: "", achieved: "good", paused: "warn", dropped: "bad" };
  function goalDetail(g) {
    return function (title, sub, body) {
      title.textContent = g.title;
      sub.textContent = g.target_date ? "Target date " + g.target_date : "";
      body.appendChild(h("div", { class: "row", style: "margin-bottom:12px" }, [pill(g.status, goalTone[g.status]), g.target_met ? pill("Target met", "good") : null]));
      var u = g.unit ? " " + g.unit : "";
      body.appendChild(kv([
        ["Progress", g.progress_pct == null ? "—" : r(g.progress_pct, 0) + "%"],
        g.start_value != null ? ["Start", r(g.start_value, 2) + u] : null,
        g.effective_current_value != null ? ["Current", r(g.effective_current_value, 2) + u + (g.current_source === "evolt" && g.evolt_scan ? " (Evolt " + g.evolt_scan.scan_date + ")" : "")] : null,
        g.target_value != null ? ["Target", r(g.target_value, 2) + u] : null,
        g.days_left != null ? ["Days left", String(g.days_left)] : null,
        g.remaining != null ? ["Remaining", r(g.remaining, 2) + u] : null,
        g.category ? ["Category", String(g.category)] : null,
        ["Direction", String(g.direction || "—")],
        ["Updated", (g.updated_at || "").slice(0, 10)]
      ]));
      var notes = g.notes || g.description;
      body.appendChild(h("h4", { text: "Notes" }));
      body.appendChild(notes ? h("div", { class: "note", text: notes }) : h("div", { class: "empty", text: "No notes." }));
    };
  }

  function statsBlock(g) {
    return h("section", { class: "card" }, [h("div", { class: "stats" }, (g.stats || []).map(function (st) {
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
      }), [2, 3], function (tr, i, all) { clickable(tr, all, rows[i].split_name + " on " + rows[i].workout_date + ", open details", workoutDetail(rows[i])); }) : h("div", { class: "empty", text: "No sessions match." }));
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
          h("div", { class: "row" }, [h("strong", { text: g.title }), h("span", { class: "row" }, [pill(g.status, goalTone[g.status]), h("span", { class: "muted small num", text: g.progress_pct == null ? "—" : r(pct, 0) + "%" })])]),
          h("div", { class: "track", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(r(pct, 0)), "aria-label": g.title }, [h("div", { class: "fill" + (g.target_met ? " met" : ""), style: "width:" + Math.max(0, Math.min(100, pct)) + "%" })]),
          h("div", { class: "muted small", text: meta.join(" · ") })
        ]));
      });
      var items = Array.prototype.slice.call(list.children);
      items.forEach(function (el, i) { clickable(el, items, gs[i].title + ", open details", goalDetail(gs[i])); });
    }
    sel.addEventListener("change", update);
    update();
    return card("Goals", [h("div", { class: "filters" }, [sel]), list]);
  }

  function render(d) {
    data = d;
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
    var scDesc = sc.slice().reverse();
    app.appendChild(card("Body metrics", sc.length ? [
      h("div", { class: "grid" }, [
        h("div", null, [h("div", { class: "small muted", text: "Weight (kg)" }), line(sc.map(function (x) { return { date: x.scan_date, v: x.weight_kg }; }), { label: "Weight", unit: "kg" })]),
        h("div", null, [h("div", { class: "small muted", text: "Body fat (%)" }), line(sc.map(function (x) { return { date: x.scan_date, v: x.body_fat_pct }; }), { label: "Body fat", unit: "%" })]),
        h("div", null, [h("div", { class: "small muted", text: "Skeletal muscle (kg)" }), line(sc.map(function (x) { return { date: x.scan_date, v: x.skeletal_muscle_kg }; }), { label: "Skeletal muscle", unit: "kg" })])
      ]),
      h("div", { class: "muted small", style: "margin:8px 0", text: (d.evolt.trend.highlights || []).join(" · ") }),
      table(["Date", "Weight kg", "Body fat %", "Muscle kg", "Lean kg"], scDesc.map(function (x) {
        return [x.scan_date, dash(x.weight_kg, 2), dash(x.body_fat_pct, 2), dash(x.skeletal_muscle_kg, 2), dash(x.lean_body_mass_kg, 2)];
      }), [1, 2, 3, 4], function (tr, i, all) { clickable(tr, all, "Scan " + scDesc[i].scan_date + ", open details", scanDetail(scDesc[i])); })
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
