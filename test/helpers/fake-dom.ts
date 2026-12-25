/**
 * 極簡 DOM 替身：只實作 ui://fitness-dashboard 客戶端腳本用到的 API，
 * 讓測試能在 Node 中實際執行卡片腳本，檢查渲染出哪些卡片（不需要 jsdom）。
 */
import { runInNewContext } from "node:vm";

export class FakeNode {
  children: FakeNode[] = [];
  attrs: Record<string, string> = {};
  style: Record<string, string> = {};
  private ownText = "";

  constructor(
    readonly tagName: string,
    text = "",
  ) {
    this.ownText = text;
  }

  setAttribute(name: string, value: unknown): void {
    this.attrs[name] = String(value);
  }

  getAttribute(name: string): string | null {
    return name in this.attrs ? this.attrs[name]! : null;
  }

  appendChild(child: FakeNode): FakeNode {
    this.children.push(child);
    return child;
  }

  addEventListener(): void {}

  getBoundingClientRect() {
    return { left: 0, top: 0, width: 240, height: 110 };
  }

  get offsetLeft(): number {
    return 0;
  }

  get offsetTop(): number {
    return 0;
  }

  get textContent(): string {
    return this.ownText + this.children.map((c) => c.textContent).join("");
  }

  set textContent(value: string) {
    this.ownText = String(value);
    this.children = [];
  }

  /** 依條件找出所有子孫節點。 */
  findAll(pred: (n: FakeNode) => boolean): FakeNode[] {
    const out: FakeNode[] = [];
    for (const c of this.children) {
      if (pred(c)) out.push(c);
      out.push(...c.findAll(pred));
    }
    return out;
  }
}

export interface RenderedCard {
  root: FakeNode;
  /** 頂層卡片（<section>）的 data-section，依顯示順序。 */
  cardSections: string[];
  /** 每張卡片的 h2 標題。 */
  cardTitles: string[];
  /** 頁首標題（h1）。 */
  title: string;
  text: string;
}

/** 從 renderDashboardHtml(data) 的輸出取出所有 <script> 並在假 DOM 中執行。 */
export function runDashboardHtml(html: string): RenderedCard {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  const root = new FakeNode("main");
  root.setAttribute("id", "app");
  const document = {
    getElementById: (id: string) => (id === "app" ? root : null),
    createElement: (tag: string) => new FakeNode(tag),
    createElementNS: (_ns: string, tag: string) => new FakeNode(tag),
    createTextNode: (text: string) => new FakeNode("#text", text),
    documentElement: { scrollWidth: 0, scrollHeight: 0 },
  };
  const window: Record<string, unknown> = { addEventListener() {} };
  window.parent = window; // 獨立開啟（非 iframe）
  const context: Record<string, unknown> = { window, document, Math, JSON, Array, String, Object };
  for (const code of scripts) {
    // window.__FITNESS_DATA__ = ... 需要寫到 window 上
    runInNewContext(code, Object.assign(context, { window }), { timeout: 2000 });
  }
  const sections = root.children.filter((c) => c.tagName === "section");
  const titleOf = (n: FakeNode) => n.findAll((x) => x.tagName === "h2")[0]?.textContent ?? "";
  return {
    root,
    cardSections: sections.map((c) => c.getAttribute("data-section") ?? ""),
    cardTitles: sections.map(titleOf),
    title: root.findAll((x) => x.tagName === "h1")[0]?.textContent ?? "",
    text: root.textContent,
  };
}
