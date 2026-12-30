import { describe, expect, it } from "vitest";
import { renderDashboardHtml, serializeForScript } from "../src/ui/dashboard-html";
import { UI_THEME_CSS } from "../src/ui/ui-theme";

describe("dashboard HTML", () => {
  it("自包含：不引用任何外部資源", () => {
    const html = renderDashboardHtml();
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link[^>]+href=/i);
    expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/i);
    expect(html).not.toMatch(/@import/i);
  });

  it("English UI, shared ui-theme (light + dark, glass with solid fallback)", () => {
    const html = renderDashboardHtml();
    expect(html).toContain('lang="en"');
    expect(html).toContain(UI_THEME_CSS);
    expect(html).toContain("color-scheme: light dark");
    expect(html).toContain("prefers-color-scheme: dark");
    expect(html).toContain("prefers-reduced-transparency: reduce");
    expect(html).toContain("backdrop-filter");
  });

  it("slim card: no charts, tables or filters", () => {
    const html = renderDashboardHtml();
    for (const s of ["<svg", "createElementNS", "<table", "\"table\"", "<select", "\"select\"", "details"]) expect(html).not.toContain(s);
  });

  it("實作 MCP Apps 握手與 tool-result 監聽", () => {
    const html = renderDashboardHtml();
    expect(html).toContain("ui/initialize");
    expect(html).toContain("ui/notifications/initialized");
    expect(html).toContain("ui/notifications/tool-result");
    expect(html).toContain("ui/notifications/size-changed");
  });

  it("only processes postMessage events from the parent window", () => {
    const html = renderDashboardHtml();
    expect(html).toContain("if (ev.source !== window.parent) return;");
  });

  it("內嵌資料時跳脫 </script>，避免 XSS", () => {
    const html = renderDashboardHtml({ nutrition: { item: "</script><script>alert(1)</script>" } });
    expect(html).not.toContain("</script><script>alert(1)");
    expect(html).toContain("\\u003c/script\\u003e");
    expect(serializeForScript({ a: "<!--&" })).toBe('{"a":"\\u003c!--\\u0026"}');
  });

  it("目標名稱內嵌時同樣跳脫", () => {
    const html = renderDashboardHtml({ goals: [{ title: "</script><img src=x onerror=alert(1)>" }] });
    expect(html).not.toContain("</script><img");
  });

  it("client 端只用 textContent／DOM API 寫入資料，不用 innerHTML", () => {
    expect(renderDashboardHtml()).not.toContain("innerHTML");
  });
});
