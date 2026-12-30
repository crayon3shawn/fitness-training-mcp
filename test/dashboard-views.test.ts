import { beforeEach, describe, expect, it } from "vitest";
import { dashboardTitle, resolveSections } from "../src/tools/dashboard";
import { renderDashboardHtml } from "../src/ui/dashboard-html";
import { runDashboardHtml } from "./helpers/fake-dom";
import { createHarness, type Harness } from "./helpers/mcp";

let h: Harness;
beforeEach(() => {
  h = createHarness();
});

function text(result: any): string {
  return result.content[0].text;
}

async function seed() {
  await h.call("log_meal", { meal_type: "breakfast", item: "蛋餅", kcal: 350, protein_g: 12, carbs_g: 40, fat_g: 15 });
  await h.call("log_meal", { meal_type: "supplement", item: "肌酸", kcal: 0 });
  await h.call("log_workout", { workout_date: "2026-12-22", split_name: "腿", duration_min: 60, rpe: 8 });
  await h.call("log_evolt_scan", { scan_date: "2026-11-01", weight_kg: 79, body_fat_pct: 19, skeletal_muscle_kg: 36.2 });
  await h.call("log_evolt_scan", { scan_date: "2026-12-01", weight_kg: 78, body_fat_pct: 18, skeletal_muscle_kg: 36.5 });
  await h.call("create_fitness_goal", { title: "體重 75", category: "body_comp", metric_key: "weight_kg", start_value: 80, target_value: 75, direction: "decrease" });
}

/** 以 embed_html 取得卡片 HTML，並在假 DOM 中實際執行渲染。 */
async function renderCard(args: Record<string, unknown>) {
  const r = await h.call("get_fitness_dashboard", { ...args, embed_html: true });
  expect(r.isError).toBeUndefined();
  return { result: r, card: runDashboardHtml(r.content[1].resource.text) };
}

describe("resolveSections / dashboardTitle", () => {
  it("view 對應單一區塊，all 為全部（固定順序）", () => {
    expect(resolveSections()).toEqual(["nutrition", "workouts", "goals", "evolt"]);
    expect(resolveSections("all")).toEqual(["nutrition", "workouts", "goals", "evolt"]);
    expect(resolveSections("goals")).toEqual(["goals"]);
    expect(resolveSections("evolt")).toEqual(["evolt"]);
  });

  it("sections 優先於 view，且依固定順序排列", () => {
    expect(resolveSections("evolt", ["goals", "nutrition"])).toEqual(["nutrition", "goals"]);
    expect(resolveSections("all", [])).toEqual(["nutrition", "workouts", "goals", "evolt"]);
  });

  it("標題依區塊數量變化", () => {
    expect(dashboardTitle(["nutrition"])).toBe("🍽️ Today's Nutrition");
    expect(dashboardTitle(["evolt"])).toBe("🧬 Evolt Body Composition");
    expect(dashboardTitle(["nutrition", "workouts", "goals", "evolt"])).toBe("💪 Fitness Overview");
    expect(dashboardTitle(["nutrition", "goals"])).toBe("💪 Fitness Summary (Nutrition + Meals · Fitness Goals)");
  });
});

describe("get_fitness_dashboard view / sections：結構化資料與文字摘要", () => {
  it("預設 view=all：包含全部區塊（相容舊行為）", async () => {
    await seed();
    const r = await h.call("get_fitness_dashboard", {});
    const d = r.structuredContent;
    expect(d.view).toBe("all");
    expect(d.sections).toEqual(["nutrition", "workouts", "goals", "evolt"]);
    for (const k of ["nutrition", "week", "goals", "evolt"]) expect(d).toHaveProperty(k);
    expect(text(r)).toContain("💪 Fitness Overview");
    for (const s of ["熱量", "📆", "🎯 Active goals", "🧬 Latest Evolt"]) expect(text(r)).toContain(s);
  });

  it("view=nutrition：只有今日營養＋餐點", async () => {
    await seed();
    const r = await h.call("get_fitness_dashboard", { view: "nutrition" });
    const d = r.structuredContent;
    expect(d.sections).toEqual(["nutrition"]);
    expect(d.title).toBe("🍽️ Today's Nutrition");
    expect(d.nutrition.totals.kcal).toBe(350);
    expect(d).not.toHaveProperty("week");
    expect(d).not.toHaveProperty("goals");
    expect(d).not.toHaveProperty("evolt");
    const t = text(r);
    expect(t).toContain("🍽️ Today's Nutrition | 2026-12-24 (today)");
    expect(t).toContain("蛋餅");
    expect(t).toContain("Creatine: logged");
    expect(t).not.toContain("📆");
    expect(t).not.toContain("Evolt");
    expect(t).not.toContain("🎯");
  });

  it("view=goals：只有健身目標", async () => {
    await seed();
    const r = await h.call("get_fitness_dashboard", { view: "goals" });
    expect(r.structuredContent.sections).toEqual(["goals"]);
    expect(Object.keys(r.structuredContent)).not.toEqual(expect.arrayContaining(["nutrition"]));
    expect(r.structuredContent.goals[0]).toMatchObject({ title: "體重 75", current_source: "evolt" });
    const t = text(r);
    expect(t).toContain("🎯 Active goals: 1");
    expect(t).not.toContain("熱量");
    expect(t).not.toContain("🔔");
  });

  it("view=evolt：只有 Evolt 趨勢", async () => {
    await seed();
    const r = await h.call("get_fitness_dashboard", { view: "evolt" });
    expect(r.structuredContent.sections).toEqual(["evolt"]);
    expect(r.structuredContent.evolt.scans).toHaveLength(2);
    expect(r.structuredContent.nutrition).toBeUndefined();
    const t = text(r);
    expect(t).toContain("🧬 Latest Evolt (2026-12-01)");
    expect(t).toMatch(/Since first scan: weight -1(\.0+)? kg/);
    expect(t).not.toContain("熱量");
    expect(t).not.toContain("🎯");
  });

  it("view=workouts：只有本週訓練打卡", async () => {
    await seed();
    const r = await h.call("get_fitness_dashboard", { view: "workouts" });
    expect(r.structuredContent.sections).toEqual(["workouts"]);
    expect(r.structuredContent.week.days[1]).toMatchObject({ date: "2026-12-22", trained: true });
    expect(text(r)).toContain("📆");
    expect(text(r)).not.toContain("熱量");
  });

  it("sections 多選組合（優先於 view）", async () => {
    await seed();
    const r = await h.call("get_fitness_dashboard", { view: "evolt", sections: ["goals", "nutrition"] });
    const d = r.structuredContent;
    expect(d.view).toBe("custom");
    expect(d.sections).toEqual(["nutrition", "goals"]);
    expect(d.nutrition).toBeDefined();
    expect(d.goals).toBeDefined();
    expect(d.evolt).toBeUndefined();
    expect(d.week).toBeUndefined();
    const t = text(r);
    expect(t).toContain("Fitness Summary");
    expect(t.indexOf("熱量")).toBeLessThan(t.indexOf("🎯"));
    expect(t).not.toContain("Evolt (");
  });

  it("拒絕不合法的 view / sections", async () => {
    for (const args of [{ view: "diet" }, { sections: [] }, { sections: ["nutrition", "nutrition"] }, { sections: ["sleep"] }, { sections: "goals" }]) {
      const r = await h.call("get_fitness_dashboard", args);
      expect(r.isError, JSON.stringify(args)).toBe(true);
    }
  });

  it("沒有資料時單一區塊也能正常回傳", async () => {
    const g = await h.call("get_fitness_dashboard", { view: "goals" });
    expect(g.structuredContent.goals).toEqual([]);
    expect(text(g)).toContain("No active fitness goals yet");
    const e = await h.call("get_fitness_dashboard", { view: "evolt" });
    expect(text(e)).toContain("No Evolt scans yet");
  });
});

describe("ui://fitness-dashboard slim card", () => {
  it("view=all: one glance card with at most 3 stats, short next-up list and the full-view link", async () => {
    await seed();
    const { result, card } = await renderCard({});
    expect(card.cardSections).toEqual(["glance"]);
    expect(card.title).toBe("Fitness");
    const stats = card.root.findAll((n) => n.getAttribute("class") === "stat");
    expect(stats.length).toBeGreaterThan(0);
    expect(stats.length).toBeLessThanOrEqual(3);
    expect(card.text).toContain("Sessions this week");
    expect(card.text).toContain("1/4");
    expect(card.text).toContain("78 kg");
    const items = card.root.findAll((n) => n.tagName === "li");
    expect(items.length).toBeLessThanOrEqual(5);
    const link = card.root.findAll((n) => n.tagName === "a")[0]!;
    expect(link.textContent).toBe("Open full view");
    expect(link.getAttribute("href")).toBe("https://example.test/dashboard");
    expect(result.structuredContent.glance.dashboard_url).toBe("https://example.test/dashboard");
    // secondary sections are gone from the card
    expect(card.root.findAll((n) => n.tagName === "svg" || n.tagName === "table" || n.tagName === "select")).toEqual([]);
    expect(card.text).not.toContain("蛋餅");
  });

  it("view=nutrition: still the slim card, calories only", async () => {
    await seed();
    const { card } = await renderCard({ view: "nutrition" });
    expect(card.cardSections).toEqual(["glance"]);
    expect(card.text).toContain("Calories");
    expect(card.text).toContain("of ");
    expect(card.text).not.toContain("Sessions this week");
  });

  it("header shows date and effective timezone", async () => {
    await h.call("set_user_settings", { timezone: "Australia/Brisbane" });
    const { card } = await renderCard({ view: "workouts" });
    expect(card.text).toContain("2026-12-24 (today) · Australia/Brisbane");
  });

  it("ignores a non-http dashboard_url", () => {
    const card = runDashboardHtml(renderDashboardHtml({ date: "2026-12-24", glance: { stats: [], next_up: [], dashboard_url: "javascript:alert(1)" } }));
    expect(card.root.findAll((n) => n.tagName === "a")).toEqual([]);
    expect(card.text).toContain("Nothing logged yet.");
  });

  it("keeps the loading screen until the host sends a tool-result", () => {
    const card = runDashboardHtml(renderDashboardHtml());
    expect(card.root.children).toEqual([]);
    expect(renderDashboardHtml()).toContain("Loading fitness data");
  });
});
