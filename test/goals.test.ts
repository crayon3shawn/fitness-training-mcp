import { beforeEach, describe, expect, it } from "vitest";
import {
  computeProgressPct,
  formatGoalLine,
  isTargetMet,
  sortGoals,
  withProgress,
  type FitnessGoal,
} from "../src/domain/goals";
import { createHarness, type Harness } from "./helpers/mcp";

function text(result: any): string {
  return result.content[0].text;
}

function goal(overrides: Partial<FitnessGoal> = {}): FitnessGoal {
  return {
    id: 1,
    title: "測試目標",
    category: "other",
    metric_key: null,
    start_value: null,
    current_value: null,
    target_value: null,
    unit: null,
    direction: "reach",
    target_date: null,
    status: "active",
    notes: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("目標進度百分比計算（domain）", () => {
  it("decrease：有起始值時以起始→目標區間計算", () => {
    // 體脂 20% → 15%，目前 18% → 完成 40%
    expect(computeProgressPct("decrease", 20, 18, 15)).toBe(40);
    expect(computeProgressPct("decrease", 20, 15, 15)).toBe(100);
    expect(computeProgressPct("decrease", 20, 14, 15)).toBe(100); // 超越目標仍為 100
    expect(computeProgressPct("decrease", 20, 21, 15)).toBe(0); // 反方向為 0
    expect(computeProgressPct("decrease", 80, 78.5, 75)).toBe(30);
  });

  it("increase：有起始值時以起始→目標區間計算", () => {
    // 骨骼肌 34 → 38 kg，目前 35 → 25%
    expect(computeProgressPct("increase", 34, 35, 38)).toBe(25);
    expect(computeProgressPct("increase", 100, 120, 140)).toBe(50);
    expect(computeProgressPct("increase", 100, 150, 140)).toBe(100);
    expect(computeProgressPct("increase", 100, 90, 140)).toBe(0);
    // 小數四捨五入到 0.1
    expect(computeProgressPct("increase", 0, 1, 3)).toBe(33.3);
  });

  it("increase / decrease：區間與方向矛盾或為 0 時，以是否達標判定", () => {
    expect(computeProgressPct("decrease", 74, 74, 75)).toBe(100); // 起始已低於目標
    expect(computeProgressPct("decrease", 74, 76, 75)).toBe(0);
    expect(computeProgressPct("increase", 50, 50, 50)).toBe(100);
    expect(computeProgressPct("increase", 50, 49, 50)).toBe(0);
  });

  it("沒有起始值時以比例估算", () => {
    expect(computeProgressPct("increase", null, 3, 4)).toBe(75); // 每週 3 次 / 目標 4 次
    expect(computeProgressPct("increase", null, 5, 4)).toBe(100);
    expect(computeProgressPct("decrease", null, 20, 15)).toBe(75);
    expect(computeProgressPct("decrease", null, 0, 15)).toBe(100);
    expect(computeProgressPct("reach", null, 70, 100)).toBe(70);
    expect(computeProgressPct("reach", null, 125, 100)).toBe(80);
  });

  it("reach：越接近目標越高，超過也會扣分", () => {
    expect(computeProgressPct("reach", 60, 65, 70)).toBe(50);
    expect(computeProgressPct("reach", 60, 70, 70)).toBe(100);
    expect(computeProgressPct("reach", 60, 75, 70)).toBe(50);
    expect(computeProgressPct("reach", 60, 85, 70)).toBe(0);
    expect(computeProgressPct("reach", 70, 70, 70)).toBe(100);
  });

  it("缺少目前值或目標值時為 null", () => {
    expect(computeProgressPct("increase", 1, null, 3)).toBeNull();
    expect(computeProgressPct("increase", 1, 2, null)).toBeNull();
  });

  it("isTargetMet 依方向判斷，並容忍浮點誤差", () => {
    expect(isTargetMet("increase", 140, 140)).toBe(true);
    expect(isTargetMet("decrease", 15.1, 15)).toBe(false);
    expect(isTargetMet("reach", 0.1 + 0.2, 0.3)).toBe(true);
  });

  it("withProgress：綁定 Evolt 指標時以 Evolt 數值優先並標示來源", () => {
    const g = goal({ metric_key: "body_fat_pct", direction: "decrease", start_value: 20, current_value: 19.5, target_value: 15, unit: "%", target_date: "2027-01-23" });
    const withEvolt = withProgress(g, { body_fat_pct: { value: 18, scan_id: 7, scan_date: "2026-12-20" } }, "2026-12-24");
    expect(withEvolt).toMatchObject({
      effective_current_value: 18,
      current_source: "evolt",
      evolt_scan: { id: 7, scan_date: "2026-12-20" },
      progress_pct: 40,
      target_met: false,
      remaining: -3,
      days_left: 30,
    });
    // 沒有 Evolt 數值時退回手動 current_value
    const manual = withProgress(g, {}, "2026-12-24");
    expect(manual).toMatchObject({ effective_current_value: 19.5, current_source: "manual", evolt_scan: null, progress_pct: 10 });
    // 非 Evolt 指標不會被 Evolt 數值影響
    const other = withProgress(goal({ metric_key: "bench_press_1rm", current_value: 80 }), { weight_kg: { value: 78, scan_id: 1, scan_date: "2026-12-01" } }, "2026-12-24");
    expect(other.current_source).toBe("manual");
    expect(withProgress(goal(), {}, "2026-12-24")).toMatchObject({ current_source: null, progress_pct: null, days_left: null });
  });

  it("formatGoalLine 與 sortGoals", () => {
    const g = withProgress(
      goal({ id: 3, title: "體脂降到 15%", category: "body_comp", metric_key: "body_fat_pct", direction: "decrease", start_value: 20, target_value: 15, unit: "%", target_date: "2026-12-20" }),
      { body_fat_pct: { value: 18, scan_id: 2, scan_date: "2026-12-01" } },
      "2026-12-24",
    );
    const line = formatGoalLine(g);
    expect(line).toContain("#3 [體態] 體脂降到 15%");
    expect(line).toContain("目前 18 %（Evolt 2026-12-01）");
    expect(line).toContain("減少 15 %");
    expect(line).toContain("進度 40%");
    expect(line).toContain("已過 4 天");
    const sorted = sortGoals([
      goal({ id: 1, status: "achieved" }),
      goal({ id: 2, target_date: null }),
      goal({ id: 3, target_date: "2027-03-01" }),
      goal({ id: 4, target_date: "2027-01-01" }),
      goal({ id: 5, status: "paused" }),
    ]);
    expect(sorted.map((x) => x.id)).toEqual([4, 3, 2, 5, 1]);
  });
});

describe("健身目標工具", () => {
  let h: Harness;
  beforeEach(() => {
    h = createHarness();
  });

  it("CRUD：新增 → 列出 → 更新 → 刪除", async () => {
    const created = await h.call("create_fitness_goal", {
      title: "深蹲 1RM 達到 140 kg",
      category: "strength",
      metric_key: "squat_1rm",
      start_value: 100,
      current_value: 120,
      target_value: 140,
      unit: "kg",
      direction: "increase",
      target_date: "2027-03-31",
      notes: "每週兩次腿日",
    });
    expect(created.isError).toBeUndefined();
    const g = created.structuredContent.goal;
    expect(g).toMatchObject({
      id: 1,
      title: "深蹲 1RM 達到 140 kg",
      category: "strength",
      status: "active",
      direction: "increase",
      progress_pct: 50,
      current_source: "manual",
      remaining: 20,
      days_left: 97,
    });
    expect(text(created)).toContain("已新增健身目標");
    expect(text(created)).toContain("進度 50%");

    // 預設值：category=other、direction=reach、status=active
    const habit = await h.call("create_fitness_goal", { title: "早睡" });
    expect(habit.structuredContent.goal).toMatchObject({ id: 2, category: "other", direction: "reach", status: "active", progress_pct: null });
    expect(text(habit)).toContain("尚未設定 target_value");

    const list = await h.call("list_fitness_goals", {});
    expect(list.structuredContent.count).toBe(2);
    expect(list.structuredContent.goals.map((x: any) => x.id)).toEqual([1, 2]); // 有目標日期者優先

    const updated = await h.call("update_fitness_goal", { id: 1, current_value: 130, notes: null, target_date: "2027-04-30" });
    expect(updated.structuredContent.goal).toMatchObject({ current_value: 130, progress_pct: 75, notes: null, target_date: "2027-04-30" });
    expect(updated.structuredContent.previous.current_value).toBe(120);
    expect(updated.structuredContent.goal.updated_at >= updated.structuredContent.previous.updated_at).toBe(true);

    const achieved = await h.call("update_fitness_goal", { id: 1, current_value: 142, status: "achieved" });
    expect(achieved.structuredContent.goal).toMatchObject({ status: "achieved", target_met: true, progress_pct: 100 });
    expect(text(achieved)).toContain("進行中 → 已達成");
    expect(text(achieved)).toContain("恭喜達成目標");

    const del = await h.call("delete_fitness_goal", { id: 1 });
    expect(text(del)).toContain("已刪除健身目標 #1");
    expect(del.structuredContent.deleted.title).toBe("深蹲 1RM 達到 140 kg");
    expect((await h.call("delete_fitness_goal", { id: 1 })).isError).toBe(true);
    expect((await h.call("update_fitness_goal", { id: 1, status: "paused" })).isError).toBe(true);
    expect((await h.call("list_fitness_goals", {})).structuredContent.count).toBe(1);
  });

  it("list_fitness_goals 依 status / category 篩選", async () => {
    await h.call("create_fitness_goal", { title: "體脂 15%", category: "body_comp" });
    await h.call("create_fitness_goal", { title: "臥推 100", category: "strength" });
    await h.call("create_fitness_goal", { title: "每週 4 練", category: "habit", status: "paused" });
    await h.call("create_fitness_goal", { title: "硬舉 180", category: "strength", status: "achieved" });

    const strength = await h.call("list_fitness_goals", { category: "strength" });
    expect(strength.structuredContent.goals.map((g: any) => g.title)).toEqual(["臥推 100", "硬舉 180"]);
    const active = await h.call("list_fitness_goals", { status: "active" });
    expect(active.structuredContent.goals.map((g: any) => g.title)).toEqual(["體脂 15%", "臥推 100"]);
    const both = await h.call("list_fitness_goals", { status: "achieved", category: "strength" });
    expect(both.structuredContent.goals.map((g: any) => g.title)).toEqual(["硬舉 180"]);
    expect(text(both)).toContain("（已達成・肌力）");
    const none = await h.call("list_fitness_goals", { category: "nutrition" });
    expect(none.structuredContent).toEqual({ count: 0, goals: [] });
    expect(text(none)).toContain("沒有符合條件");
    // 全部：進行中 → 暫停 → 已達成
    const all = await h.call("list_fitness_goals", {});
    expect(all.structuredContent.goals.map((g: any) => g.status)).toEqual(["active", "active", "paused", "achieved"]);
  });

  it("參數驗證", async () => {
    expect((await h.call("create_fitness_goal", {})).isError).toBe(true);
    expect((await h.call("create_fitness_goal", { title: "   " })).isError).toBe(true);
    expect((await h.call("create_fitness_goal", { title: "x", category: "cardio" })).isError).toBe(true);
    expect((await h.call("create_fitness_goal", { title: "x", direction: "up" })).isError).toBe(true);
    expect((await h.call("create_fitness_goal", { title: "x", status: "done" })).isError).toBe(true);
    expect((await h.call("create_fitness_goal", { title: "x", target_date: "2027-02-30" })).isError).toBe(true);
    expect((await h.call("create_fitness_goal", { title: "x", target_value: "15" })).isError).toBe(true);
    expect((await h.call("create_fitness_goal", { title: "x", metric_key: "Body Fat" })).isError).toBe(true);
    expect((await h.call("list_fitness_goals", { status: "done" })).isError).toBe(true);
    expect((await h.call("delete_fitness_goal", { id: 0 })).isError).toBe(true);
    await h.call("create_fitness_goal", { title: "x" });
    const empty = await h.call("update_fitness_goal", { id: 1 });
    expect(empty.isError).toBe(true);
    expect(text(empty)).toContain("至少需提供");
    expect((await h.call("list_fitness_goals", {})).structuredContent.count).toBe(1);
  });

  it("Evolt 連動：自動帶入起始值與單位，並以最新量測計算進度", async () => {
    await h.call("log_evolt_scan", { scan_date: "2026-11-01", weight_kg: 80, body_fat_pct: 20, skeletal_muscle_kg: 34 });
    const created = await h.call("create_fitness_goal", {
      title: "體脂率降到 15%",
      category: "body_comp",
      metric_key: "body_fat_pct",
      target_value: 15,
      direction: "decrease",
      target_date: "2027-03-01",
    });
    const g = created.structuredContent.goal;
    expect(g).toMatchObject({ start_value: 20, unit: "%", effective_current_value: 20, current_source: "evolt", progress_pct: 0 });
    expect(g.evolt_scan).toMatchObject({ scan_date: "2026-11-01" });
    expect(text(created)).toContain("起始值自動帶入 Evolt 2026-11-01");

    // 新的量測 → 進度自動更新
    await h.call("log_evolt_scan", { scan_date: "2026-12-20", weight_kg: 78, body_fat_pct: 18 });
    let listed = (await h.call("list_fitness_goals", {})).structuredContent.goals[0];
    expect(listed).toMatchObject({ effective_current_value: 18, current_source: "evolt", progress_pct: 40, remaining: -3 });
    expect(listed.evolt_scan.scan_date).toBe("2026-12-20");

    // 最新量測沒有體脂率時，取更早一筆有填的量測
    await h.call("log_evolt_scan", { scan_date: "2026-12-23", weight_kg: 77.5 });
    listed = (await h.call("list_fitness_goals", {})).structuredContent.goals[0];
    expect(listed).toMatchObject({ effective_current_value: 18, progress_pct: 40 });
    expect(listed.evolt_scan.scan_date).toBe("2026-12-20");

    // 手動 current_value 不會覆蓋 Evolt 數值，並提示來源
    const upd = await h.call("update_fitness_goal", { id: 1, current_value: 16 });
    expect(upd.structuredContent.goal).toMatchObject({ current_value: 16, effective_current_value: 18, current_source: "evolt" });
    expect(text(upd)).toContain("以最新 Evolt 量測為準");

    // 刪除 Evolt 量測後，退回手動 current_value
    await h.call("delete_evolt_scan", { id: 1 });
    await h.call("delete_evolt_scan", { id: 2 });
    listed = (await h.call("list_fitness_goals", {})).structuredContent.goals[0];
    expect(listed).toMatchObject({ effective_current_value: 16, current_source: "manual", evolt_scan: null, progress_pct: 80 });

    // 達標時提示可標記為 achieved
    await h.call("log_evolt_scan", { scan_date: "2026-12-24", weight_kg: 76, body_fat_pct: 14.8 });
    const met = await h.call("list_fitness_goals", { status: "active" });
    expect(met.structuredContent.goals[0]).toMatchObject({ target_met: true, progress_pct: 100 });
    expect(text(met)).toContain("已達成但仍標記為進行中：#1");
  });

  it("Evolt 連動：increase 指標、手動起始值優先、沒有量測時不自動帶入", async () => {
    const noScan = await h.call("create_fitness_goal", { title: "骨骼肌 38", metric_key: "skeletal_muscle_kg", target_value: 38, direction: "increase" });
    expect(noScan.structuredContent.goal).toMatchObject({ start_value: null, unit: "kg", current_source: null, progress_pct: null });

    await h.call("log_evolt_scan", { scan_date: "2026-12-01", weight_kg: 78, skeletal_muscle_kg: 35, lean_body_mass_kg: 62 });
    const listed = (await h.call("list_fitness_goals", {})).structuredContent.goals[0];
    // 無起始值時以比例估算：35 / 38
    expect(listed).toMatchObject({ effective_current_value: 35, current_source: "evolt", progress_pct: 92.1 });

    const explicit = await h.call("create_fitness_goal", {
      title: "去脂體重 65",
      metric_key: "lean_body_mass_kg",
      start_value: 60,
      target_value: 65,
      unit: "公斤",
      direction: "increase",
    });
    expect(explicit.structuredContent.goal).toMatchObject({ start_value: 60, unit: "公斤", effective_current_value: 62, progress_pct: 40 });
    expect(text(explicit)).not.toContain("起始值自動帶入");

    // 改綁 Evolt 指標：沒有單位時自動帶入；改為 null 取消綁定
    await h.call("create_fitness_goal", { title: "體重 75", target_value: 75, direction: "decrease", start_value: 80 });
    const bound = await h.call("update_fitness_goal", { id: 3, metric_key: "weight_kg" });
    expect(bound.structuredContent.goal).toMatchObject({ unit: "kg", effective_current_value: 78, current_source: "evolt", progress_pct: 40 });
    const unbound = await h.call("update_fitness_goal", { id: 3, metric_key: null });
    expect(unbound.structuredContent.goal).toMatchObject({ metric_key: null, current_source: null, progress_pct: null });
  });
});

describe("儀表板的健身目標區塊", () => {
  let h: Harness;
  beforeEach(() => {
    h = createHarness();
  });

  it("只顯示進行中目標，含進度、Evolt 來源與文字摘要", async () => {
    await h.call("log_evolt_scan", { scan_date: "2026-11-01", weight_kg: 80 });
    await h.call("log_evolt_scan", { scan_date: "2026-12-01", weight_kg: 78 });
    await h.call("create_fitness_goal", { title: "體重 75", category: "body_comp", metric_key: "weight_kg", start_value: 80, target_value: 75, direction: "decrease", target_date: "2027-01-31" });
    await h.call("create_fitness_goal", { title: "每週訓練 4 次", category: "habit", current_value: 3, target_value: 4, unit: "次/週", direction: "increase" });
    await h.call("create_fitness_goal", { title: "已暫停", status: "paused" });

    const r = await h.call("get_fitness_dashboard", {});
    const goals = r.structuredContent.goals;
    expect(goals.map((g: any) => g.title)).toEqual(["體重 75", "每週訓練 4 次"]);
    expect(goals[0]).toMatchObject({ progress_pct: 40, current_source: "evolt", days_left: 38, category: "body_comp" });
    expect(goals[1]).toMatchObject({ progress_pct: 75, current_source: "manual", unit: "次/週" });
    expect(text(r)).toContain("🎯 Active goals: 2");
    expect(text(r)).toContain("體重 75");

    // 檢視過去日期時，以該日之前的 Evolt 量測與剩餘天數計算
    const past = (await h.call("get_fitness_dashboard", { date: "2026-11-15" })).structuredContent.goals[0];
    expect(past).toMatchObject({ effective_current_value: 80, progress_pct: 0, days_left: 77 });

    const html = (await h.call("get_fitness_dashboard", { embed_html: true })).content[1].resource.text;
    expect(html).toContain("每週訓練 4 次");
    expect(html).toContain("Open full view");
  });

  it("沒有目標時回傳空陣列", async () => {
    const r = await h.call("get_fitness_dashboard", {});
    expect(r.structuredContent.goals).toEqual([]);
    expect(text(r)).not.toContain("進行中目標");
  });
});
