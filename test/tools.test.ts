import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./helpers/mcp";

let h: Harness;
beforeEach(() => {
  h = createHarness();
});

function text(result: any): string {
  return result.content[0].text;
}

describe("工具參數驗證", () => {
  it("缺少必填欄位回傳 isError 與中文訊息", async () => {
    const r = await h.call("log_meal", { meal_type: "lunch" });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain("參數驗證失敗");
    expect(text(r)).toContain("item");
    expect(text(r)).toContain("kcal");
  });

  it("拒絕無效的餐別、負數營養素、不存在的日期", async () => {
    const bad = [
      { meal_type: "brunch", item: "x", kcal: 100 },
      { meal_type: "lunch", item: "x", kcal: -1 },
      { meal_type: "lunch", item: "x", kcal: 100, protein_g: -5 },
      { meal_type: "lunch", item: "x", kcal: 100, log_date: "2026-02-30" },
      { meal_type: "lunch", item: "   ", kcal: 100 },
      { meal_type: "lunch", item: "x", kcal: "100" },
    ];
    for (const args of bad) {
      const r = await h.call("log_meal", args);
      expect(r.isError, JSON.stringify(args)).toBe(true);
    }
    const list = await h.call("list_diet_logs", {});
    expect(list.structuredContent.count).toBe(0);
  });

  it("RPE 必須介於 1-10，時長需為正整數", async () => {
    expect((await h.call("log_workout", { split_name: "推", rpe: 11 })).isError).toBe(true);
    expect((await h.call("log_workout", { split_name: "推", rpe: 0 })).isError).toBe(true);
    expect((await h.call("log_workout", { split_name: "推", duration_min: 30.5 })).isError).toBe(true);
    expect((await h.call("log_workout", { split_name: "" })).isError).toBe(true);
    expect((await h.call("log_workout", { split_name: "推", rpe: 7.5 })).isError).toBeUndefined();
  });

  it("Evolt 體重必填且需為正數，體脂率需合理", async () => {
    expect((await h.call("log_evolt_scan", {})).isError).toBe(true);
    expect((await h.call("log_evolt_scan", { weight_kg: 0 })).isError).toBe(true);
    expect((await h.call("log_evolt_scan", { weight_kg: 80, body_fat_pct: 120 })).isError).toBe(true);
  });

  it("日期區間 start_date 不可晚於 end_date；date 與區間擇一", async () => {
    const r = await h.call("list_diet_logs", { start_date: "2026-12-24", end_date: "2026-12-01" });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain("start_date 不可晚於 end_date");
    expect((await h.call("list_diet_logs", { date: "2026-12-24", start_date: "2026-12-01" })).isError).toBe(true);
    expect((await h.call("list_workouts", { start_date: "2026-12-24", end_date: "2026-12-01" })).isError).toBe(true);
  });

  it("id 必須為正整數", async () => {
    expect((await h.call("delete_diet_log", { id: 0 })).isError).toBe(true);
    expect((await h.call("delete_diet_log", { id: 1.5 })).isError).toBe(true);
    expect((await h.call("delete_diet_log", {})).isError).toBe(true);
  });

  it("update_nutrition_targets 至少需要一個欄位", async () => {
    const r = await h.call("update_nutrition_targets", { notes: "空的" });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain("至少需提供");
  });
});

describe("飲食工具", () => {
  it("log_meal 預設今天（台北時間），回傳 id 與當日累計", async () => {
    const r = await h.call("log_meal", { meal_type: "breakfast", item: "蛋餅", kcal: 350, protein_g: 12, carbs_g: 40, fat_g: 15 });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent.log).toMatchObject({ id: 1, log_date: "2026-12-24", meal_type: "breakfast", is_estimated: false });
    expect(r.structuredContent.daily.totals.kcal).toBe(350);
    expect(text(r)).toContain("已記錄 #1");
    expect(text(r)).toContain("熱量 350/2600 kcal");
  });

  it("UTC 跨日時以台北日期為準", async () => {
    h.setNow(new Date("2026-12-24T16:30:00Z")); // 台北 12/25 00:30
    const r = await h.call("log_meal", { meal_type: "snack", item: "宵夜", kcal: 200 });
    expect(r.structuredContent.log.log_date).toBe("2026-12-25");
  });

  it("list_diet_logs 依日期分組並加總，可篩選餐別", async () => {
    await h.call("log_meal", { log_date: "2026-12-23", meal_type: "lunch", item: "便當", kcal: 700, protein_g: 30 });
    await h.call("log_meal", { log_date: "2026-12-24", meal_type: "dinner", item: "牛排", kcal: 800, protein_g: 60 });
    await h.call("log_meal", { log_date: "2026-12-24", meal_type: "breakfast", item: "燕麥", kcal: 300, protein_g: 10 });
    await h.call("log_meal", { log_date: "2026-11-01", meal_type: "lunch", item: "很久以前", kcal: 100 });

    const r = await h.call("list_diet_logs", {});
    expect(r.structuredContent.count).toBe(3); // 預設最近 7 天
    const days = r.structuredContent.days;
    expect(days.map((d: any) => d.date)).toEqual(["2026-12-24", "2026-12-23"]);
    expect(days[0].items.map((i: any) => i.item)).toEqual(["燕麥", "牛排"]); // 依餐別順序
    expect(days[0].totals).toMatchObject({ kcal: 1100, protein_g: 70 });

    const single = await h.call("list_diet_logs", { date: "2026-11-01" });
    expect(single.structuredContent.count).toBe(1);

    const lunch = await h.call("list_diet_logs", { start_date: "2026-01-01", end_date: "2026-12-31", meal_type: "lunch" });
    expect(lunch.structuredContent.count).toBe(2);
  });

  it("delete_diet_log 刪除並回報；找不到時回 isError", async () => {
    const r = await h.call("log_meal", { meal_type: "lunch", item: "拉麵", kcal: 650 });
    const id = r.structuredContent.log.id;
    const del = await h.call("delete_diet_log", { id });
    expect(text(del)).toContain(`已刪除飲食紀錄 #${id}`);
    const again = await h.call("delete_diet_log", { id });
    expect(again.isError).toBe(true);
    expect(text(again)).toContain(`找不到 id=${id}`);
  });

  it("get_daily_nutrition_summary 含達標進度、缺餐提醒、肌酸狀態", async () => {
    // 台北 21:00：三餐都應該已記錄
    await h.call("log_meal", { meal_type: "breakfast", item: "早餐", kcal: 500, protein_g: 30, carbs_g: 60, fat_g: 15 });
    await h.call("log_meal", { meal_type: "lunch", item: "午餐", kcal: 800, protein_g: 45, carbs_g: 100, fat_g: 20, is_estimated: true });
    let s = (await h.call("get_daily_nutrition_summary", {})).structuredContent;
    expect(s.date).toBe("2026-12-24");
    expect(s.totals).toEqual({ kcal: 1300, protein_g: 75, carbs_g: 160, fat_g: 35 });
    expect(s.progress.protein_g).toMatchObject({ target: 150, remaining: 75, pct: 50, status: "under" });
    expect(s.missing_meals.map((m: any) => m.meal_type)).toEqual(["dinner"]);
    expect(s.supplements.creatine_logged).toBe(false);
    expect(s.estimated_count).toBe(1);

    await h.call("log_meal", { meal_type: "supplement", item: "肌酸 5g", kcal: 0 });
    await h.call("log_meal", { meal_type: "dinner", item: "晚餐", kcal: 1200, protein_g: 70, carbs_g: 180, fat_g: 30 });
    const r = await h.call("get_daily_nutrition_summary", {});
    s = r.structuredContent;
    expect(s.missing_meals).toEqual([]);
    expect(s.supplements).toEqual({ logged: true, creatine_logged: true, items: ["肌酸 5g"] });
    expect(s.progress.kcal.status).toBe("on_track");
    expect(text(r)).toContain("肌酸：已記錄 ✅");
    expect(text(r)).toContain("【晚餐】");
  });

  it("update_nutrition_targets 部分更新、依生效日套用、不影響歷史", async () => {
    await h.call("log_meal", { log_date: "2026-12-01", meal_type: "lunch", item: "舊", kcal: 2600 });
    const r = await h.call("update_nutrition_targets", { kcal: 2400, carbs_g: 297, effective_date: "2026-12-20", notes: "減脂期" });
    expect(r.structuredContent.target).toMatchObject({ kcal: 2400, protein_g: 150, carbs_g: 297, fat_g: 67, effective_date: "2026-12-20" });
    expect(r.structuredContent.previous.kcal).toBe(2600);
    expect(r.structuredContent.history).toHaveLength(2);

    const today = (await h.call("get_daily_nutrition_summary", {})).structuredContent;
    expect(today.target).toMatchObject({ kcal: 2400, effective_date: "2026-12-20" });
    const old = (await h.call("get_daily_nutrition_summary", { date: "2026-12-01" })).structuredContent;
    expect(old.target).toMatchObject({ kcal: 2600, effective_date: "2000-01-01" });
    expect(old.progress.kcal.pct).toBe(100);
  });

  it("同一生效日重複設定會覆寫；營養素與熱量不一致時警告", async () => {
    await h.call("update_nutrition_targets", { kcal: 2400 });
    const r = await h.call("update_nutrition_targets", { kcal: 3500 });
    expect(r.structuredContent.history).toHaveLength(2);
    expect(r.structuredContent.target.effective_date).toBe("2026-12-24");
    expect(text(r)).toContain("⚠️");
  });

  it("預設目標為 2600 / 150 / 347 / 67", async () => {
    const s = (await h.call("get_daily_nutrition_summary", {})).structuredContent;
    expect(s.target).toMatchObject({ kcal: 2600, protein_g: 150, carbs_g: 347, fat_g: 67 });
  });
});

describe("Evolt 工具", () => {
  it("log_evolt_scan 回傳與前次／首筆的變化", async () => {
    const first = await h.call("log_evolt_scan", { scan_date: "2026-10-01", weight_kg: 80, body_fat_pct: 20, skeletal_muscle_kg: 36 });
    expect(first.structuredContent.scan.change_from_previous).toBeNull();
    expect(text(first)).toContain("第一筆");

    await h.call("log_evolt_scan", { scan_date: "2026-11-01", weight_kg: 79, body_fat_pct: 19, skeletal_muscle_kg: 36.2 });
    const third = await h.call("log_evolt_scan", { scan_date: "2026-12-01", weight_kg: 78, body_fat_pct: 18, skeletal_muscle_kg: 36.5, bmr_kcal: 1800, tee_kcal: 2700 });
    const s = third.structuredContent.scan;
    expect(s.change_from_previous.delta.weight_kg).toBe(-1);
    expect(s.change_from_first.delta.weight_kg).toBe(-2);
    expect(s.change_from_first.delta.skeletal_muscle_kg).toBe(0.5);
    expect(text(third)).toContain("較前次");
    expect(text(third)).toContain("較首筆");
  });

  it("補登較早日期的量測時，前次以日期判斷", async () => {
    await h.call("log_evolt_scan", { scan_date: "2026-12-01", weight_kg: 78 });
    const back = await h.call("log_evolt_scan", { scan_date: "2026-11-01", weight_kg: 79 });
    expect(back.structuredContent.scan.change_from_previous).toBeNull();
  });

  it("list_evolt_scans 由新到舊，分頁時仍以全域首筆與視窗外前次計算", async () => {
    const data = [
      ["2026-09-01", 82, 22, 35.5],
      ["2026-10-01", 80, 20, 36],
      ["2026-11-01", 79, 19, 36.2],
      ["2026-12-01", 78, 18, 36.5],
    ] as const;
    for (const [scan_date, weight_kg, body_fat_pct, skeletal_muscle_kg] of data) {
      await h.call("log_evolt_scan", { scan_date, weight_kg, body_fat_pct, skeletal_muscle_kg });
    }
    const r = await h.call("list_evolt_scans", { limit: 2 });
    const scans = r.structuredContent.scans;
    expect(scans.map((s: any) => s.scan_date)).toEqual(["2026-12-01", "2026-11-01"]);
    expect(scans[1].change_from_previous.from_date).toBe("2026-10-01");
    expect(scans[1].change_from_previous.delta.weight_kg).toBe(-1);
    expect(scans[0].change_from_first.from_date).toBe("2026-09-01");
    expect(scans[0].change_from_first.delta.weight_kg).toBe(-4);
    expect(r.structuredContent.trend.total_change.weight_kg).toBe(-4);
    expect(text(r)).toContain("整體趨勢");
  });

  it("list_evolt_scans 沒有資料時", async () => {
    const r = await h.call("list_evolt_scans", {});
    expect(r.structuredContent.count).toBe(0);
    expect(text(r)).toContain("沒有");
  });

  it("delete_evolt_scan", async () => {
    const r = await h.call("log_evolt_scan", { weight_kg: 80 });
    const id = r.structuredContent.scan.id;
    expect(text(await h.call("delete_evolt_scan", { id }))).toContain("已刪除");
    expect((await h.call("delete_evolt_scan", { id })).isError).toBe(true);
  });
});

describe("訓練工具", () => {
  it("log_workout 回傳本週打卡", async () => {
    await h.call("log_workout", { workout_date: "2026-12-21", split_name: "推", duration_min: 60, rpe: 8 });
    const r = await h.call("log_workout", { split_name: "拉", duration_min: 55, rpe: 7.5, notes: "引體向上進步" });
    expect(r.structuredContent.workout).toMatchObject({ workout_date: "2026-12-24", split_name: "拉", rpe: 7.5 });
    expect(r.structuredContent.week.trained_days).toBe(2);
    expect(text(r)).toContain("本週打卡");
  });

  it("list_workouts 含統計，可篩選分類", async () => {
    await h.call("log_workout", { workout_date: "2026-12-20", split_name: "腿", duration_min: 70, rpe: 9 });
    await h.call("log_workout", { workout_date: "2026-12-21", split_name: "推", duration_min: 60, rpe: 8 });
    await h.call("log_workout", { workout_date: "2026-12-23", split_name: "推", duration_min: 50 });
    const r = await h.call("list_workouts", {});
    expect(r.structuredContent.workouts.map((w: any) => w.workout_date)).toEqual(["2026-12-23", "2026-12-21", "2026-12-20"]);
    expect(r.structuredContent.stats).toMatchObject({ session_count: 3, total_minutes: 180, avg_rpe: 8.5 });
    const push = await h.call("list_workouts", { split_name: "推" });
    expect(push.structuredContent.stats.session_count).toBe(2);
  });

  it("delete_workout", async () => {
    const r = await h.call("log_workout", { split_name: "上肢" });
    const id = r.structuredContent.workout.id;
    expect(text(await h.call("delete_workout", { id }))).toContain("已刪除訓練紀錄");
    expect((await h.call("delete_workout", { id })).isError).toBe(true);
  });
});

describe("get_fitness_dashboard", () => {
  async function seed() {
    await h.call("log_meal", { meal_type: "breakfast", item: "蛋餅", kcal: 350, protein_g: 12, carbs_g: 40, fat_g: 15 });
    await h.call("log_meal", { meal_type: "supplement", item: "肌酸", kcal: 0 });
    await h.call("log_workout", { workout_date: "2026-12-22", split_name: "腿", duration_min: 60, rpe: 8 });
    await h.call("log_evolt_scan", { scan_date: "2026-11-01", weight_kg: 79, body_fat_pct: 19, skeletal_muscle_kg: 36.2 });
    await h.call("log_evolt_scan", { scan_date: "2026-12-01", weight_kg: 78, body_fat_pct: 18, skeletal_muscle_kg: 36.5 });
  }

  it("回傳結構化資料、文字摘要與 UI 資源連結", async () => {
    await seed();
    const r = await h.call("get_fitness_dashboard", {});
    expect(r._meta.ui.resourceUri).toBe("ui://fitness-dashboard");
    const d = r.structuredContent;
    expect(d.date).toBe("2026-12-24");
    expect(d.nutrition.totals.kcal).toBe(350);
    expect(d.nutrition.meals.map((m: any) => m.meal_type)).toEqual(["breakfast", "supplement"]);
    expect(d.week.days).toHaveLength(7);
    expect(d.week.days[1]).toMatchObject({ date: "2026-12-22", trained: true, splits: ["腿"] });
    expect(d.evolt.scans.map((s: any) => s.scan_date)).toEqual(["2026-11-01", "2026-12-01"]);
    expect(d.evolt.trend.total_change.weight_kg).toBe(-1);
    expect(text(r)).toContain("Fitness Overview");
    expect(text(r)).toContain("Latest Evolt");
    expect(r.content).toHaveLength(1); // 預設不內嵌 HTML
  });

  it("embed_html=true 時內嵌已注入資料的 HTML", async () => {
    await seed();
    const r = await h.call("get_fitness_dashboard", { embed_html: true });
    const res = r.content[1];
    expect(res.type).toBe("resource");
    expect(res.resource.uri).toBe("ui://fitness-dashboard");
    expect(res.resource.mimeType).toBe("text/html;profile=mcp-app");
    expect(res.resource.text).toContain("window.__FITNESS_DATA__");
    expect(res.resource.text).toContain("蛋餅");
  });

  it("沒有任何資料時也能正常回傳", async () => {
    const r = await h.call("get_fitness_dashboard", {});
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent.evolt.scans).toEqual([]);
    expect(text(r)).toContain("No Evolt scans yet");
  });

  it("檢視過去日期時不包含之後的量測", async () => {
    await seed();
    const d = (await h.call("get_fitness_dashboard", { date: "2026-11-15" })).structuredContent;
    expect(d.evolt.scans.map((s: any) => s.scan_date)).toEqual(["2026-11-01"]);
    expect(d.nutrition.is_today).toBe(false);
  });
});
