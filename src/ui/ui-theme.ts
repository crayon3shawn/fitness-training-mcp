/**
 * ui-theme — the visual tokens shared by sub-tracker-mcp, milestones-mcp and fitness-training-mcp.
 *
 * Copy this whole file between repos; keep app-specific rules out of it.
 * - Frosted glass: `.glass` surfaces blur a soft gradient background.
 * - Light + dark via prefers-color-scheme.
 * - Solid fallback when backdrop-filter is unsupported or the user prefers reduced transparency,
 *   so text contrast never depends on what sits behind the glass (WCAG AA on both).
 * - System font stack, 4px spacing scale.
 */
export const UI_THEME_CSS = `
:root {
  color-scheme: light dark;
  --font: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans TC", sans-serif;
  --font-num: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 24px; --sp-6: 32px;
  --radius: 14px; --radius-sm: 8px;
  --bg-a: #e9eef7; --bg-b: #f6efe9; --bg-c: #e8f3ef;
  --glass: rgba(255, 255, 255, 0.62);
  --glass-solid: #ffffff;
  --glass-border: rgba(15, 23, 42, 0.10);
  --text: #0f172a;
  --text-2: #475569;
  --line: rgba(15, 23, 42, 0.10);
  --accent: #1d4ed8;
  --good: #15803d;
  --warn: #a16207;
  --bad: #b91c1c;
  --shadow: 0 1px 2px rgba(15, 23, 42, 0.06), 0 8px 24px rgba(15, 23, 42, 0.06);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg-a: #0b1020; --bg-b: #161021; --bg-c: #0b1a17;
    --glass: rgba(24, 28, 40, 0.58);
    --glass-solid: #171b26;
    --glass-border: rgba(255, 255, 255, 0.08);
    --text: #f1f5f9;
    --text-2: #a7b0c0;
    --line: rgba(255, 255, 255, 0.09);
    --accent: #8ab4ff;
    --good: #4ade80;
    --warn: #facc15;
    --bad: #f87171;
    --shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 8px 24px rgba(0, 0, 0, 0.25);
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body {
  font: 14px/1.45 var(--font); color: var(--text);
  background: radial-gradient(120% 80% at 0% 0%, var(--bg-a), transparent 60%),
              radial-gradient(100% 70% at 100% 10%, var(--bg-b), transparent 60%),
              radial-gradient(120% 90% at 50% 100%, var(--bg-c), transparent 60%),
              var(--glass-solid);
  background-attachment: fixed;
  -webkit-font-smoothing: antialiased;
}
.glass {
  background: var(--glass-solid);
  border: 1px solid var(--glass-border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  padding: var(--sp-3) var(--sp-4);
}
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .glass { background: var(--glass); -webkit-backdrop-filter: blur(18px) saturate(140%); backdrop-filter: blur(18px) saturate(140%); }
}
@media (prefers-reduced-transparency: reduce) {
  .glass { background: var(--glass-solid); -webkit-backdrop-filter: none; backdrop-filter: none; }
}
h1 { font-size: 16px; font-weight: 650; margin: 0; letter-spacing: -0.01em; }
h2 { font-size: 13px; font-weight: 600; margin: 0 0 var(--sp-2); color: var(--text-2); }
.muted { color: var(--text-2); }
.small { font-size: 12px; }
.num { font-variant-numeric: tabular-nums; }
a { color: var(--accent); }
a:focus-visible, button:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-2);
  min-height: 40px; padding: var(--sp-2) var(--sp-4); border-radius: var(--radius-sm);
  background: var(--accent); color: var(--glass-solid); font-weight: 600; text-decoration: none;
}
`;
