/**
 * MCP App card: ui://fitness-dashboard — the slim, glance-only in-chat view.
 *
 * Shows at most 3 key numbers, a short "next up" list and an "Open full view" link to the
 * read-only web dashboard (GET /dashboard on the same Worker). Charts, history and filters
 * live only on that page.
 *
 * Self-contained (no external CDN / fonts / images). Data sources, in order:
 *   1. window.__FITNESS_DATA__ (when the server inlines data via embed_html)
 *   2. MCP Apps protocol: ui/initialize to the host, structuredContent via ui/notifications/tool-result
 *
 * The client script avoids backticks so it can be wrapped in a TS template string.
 */
import { UI_THEME_CSS } from "./ui-theme";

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
${UI_THEME_CSS}
body { background-attachment: scroll; }
.wrap { max-width: 520px; margin: 0 auto; padding: var(--sp-3); }
.card { display: grid; gap: var(--sp-3); }
.head { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-2); flex-wrap: wrap; }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: var(--sp-2); }
.stat { border-top: 1px solid var(--line); padding-top: var(--sp-2); min-width: 0; }
.stat .v { font-size: 22px; font-weight: 650; letter-spacing: -0.02em; }
.stat .l, .stat .d { font-size: 12px; color: var(--text-2); overflow-wrap: anywhere; }
.next { list-style: none; margin: 0; padding: 0; }
.next li { padding: var(--sp-1) 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
.next li:first-child { border-top: 0; }
.open { width: 100%; }
.loading { padding: var(--sp-5); text-align: center; color: var(--text-2); }
`;

const SCRIPT = /* js */ `
(function () {
  "use strict";
  var root = document.getElementById("app");

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (attrs[k] == null) continue;
      if (k === "text") el.textContent = String(attrs[k]);
      else el.setAttribute(k, attrs[k]);
    }
    (children || []).forEach(function (c) { if (c) el.appendChild(c); });
    return el;
  }

  function safeUrl(u) { return typeof u === "string" && /^https?:[/][/]/.test(u) ? u : null; }

  function render(data) {
    if (!data || !data.date) return;
    var g = data.glance || { stats: [], next_up: [], dashboard_url: null };
    var isToday = data.is_today != null ? data.is_today : false;
    root.textContent = "";
    root.setAttribute("class", "wrap");
    var card = h("section", { class: "card glass", "data-section": "glance" }, [
      h("header", { class: "head" }, [
        h("h1", { text: "Fitness" }),
        h("span", { class: "muted small num", text: data.date + (isToday ? " (today)" : "") + (data.timezone ? " · " + data.timezone : "") })
      ])
    ]);
    var stats = (g.stats || []).slice(0, 3);
    if (stats.length) {
      card.appendChild(h("div", { class: "stats" }, stats.map(function (s) {
        return h("div", { class: "stat" }, [
          h("div", { class: "l", text: s.label }),
          h("div", { class: "v num", text: s.value }),
          s.detail ? h("div", { class: "d num", text: s.detail }) : null
        ]);
      })));
    } else {
      card.appendChild(h("div", { class: "muted", text: "Nothing logged yet." }));
    }
    var next = (g.next_up || []).slice(0, 5);
    if (next.length) {
      card.appendChild(h("div", null, [
        h("h2", { text: "Next up" }),
        h("ul", { class: "next" }, next.map(function (t) { return h("li", { text: t }); }))
      ]));
    }
    var url = safeUrl(g.dashboard_url);
    if (url) {
      var a = h("a", { class: "btn open", href: url, target: "_blank", rel: "noopener noreferrer", text: "Open full view" });
      a.addEventListener("click", function (ev) {
        if (window.parent === window) return;
        if (ev && ev.preventDefault) ev.preventDefault();
        post({ jsonrpc: "2.0", id: nextId++, method: "ui/open-link", params: { url: url } });
      });
      card.appendChild(a);
    }
    root.appendChild(card);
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
      appInfo: { name: "fitness-dashboard", version: "2.0.0" },
      appCapabilities: {}
    } });
  }
})();
`;

/** Render the card HTML; when data is provided it is inlined (the page can be opened standalone). */
export function renderDashboardHtml(data?: unknown): string {
  const inject = data === undefined ? "" : `<script>window.__FITNESS_DATA__ = ${serializeForScript(data)};</script>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fitness</title>
<style>${STYLE}</style>
</head>
<body>
<main id="app" class="wrap"><div class="loading">Loading fitness data…</div></main>
${inject}
<script>${SCRIPT}</script>
</body>
</html>`;
}
