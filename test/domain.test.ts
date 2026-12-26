import { describe, expect, it } from "vitest";
import { addDays, diffDays, hourIn, isValidDate, todayIn, weekOf, weekdayLabel } from "../src/domain/dates";
import { diffScans, fatMassKg, summarizeTrend, withTrends } from "../src/domain/evolt";
import { fmtSigned, round } from "../src/domain/format";
import {
  buildDailySummary,
  computeProgress,
  detectSupplements,
  findMissingMeals,
  groupByMeal,
  macroCalorieCheck,
  progressStatus,
  sumMacros,
} from "../src/domain/nutrition";
import { FALLBACK_TARGET } from "../src/db/repo";
import type { DietLog, EvoltScan, WorkoutLog } from "../src/domain/types";
import { buildWeekCheckin, computeWorkoutStats } from "../src/domain/workouts";

const DEFAULT_TARGET = { kcal: 2600, protein_g: 150, carbs_g: 347, fat_g: 67 };

let seq = 1;
function diet(partial: Partial<DietLog>): DietLog {
  return {
    id: seq++,
    log_date: "2026-12-24",
    meal_type: "lunch",
    item: "測試",
    kcal: 0,
    protein_g: 0,
    carbs_g: 0,
    fat_g: 0,
    is_estimated: false,
    notes: null,
    created_at: "2026-12-24T00:00:00Z",
    ...partial,
  };
}

function scan(partial: Partial<EvoltScan> & Pick<EvoltScan, "id" | "scan_date" | "weight_kg">): EvoltScan {
  return {
    body_fat_pct: null,
    skeletal_muscle_kg: null,
    lean_body_mass_kg: null,
    bmr_kcal: null,
    tee_kcal: null,
    notes: null,
    created_at: "2026-01-01T00:00:00Z",
    ...partial,
  };
}

describe("dates", () => {
  it("驗證日期格式與真實日曆日", () => {
    expect(isValidDate("2026-12-24")).toBe(true);
    expect(isValidDate("2024-02-29")).toBe(true);
    expect(isValidDate("2026-02-29")).toBe(false);
    expect(isValidDate("2026-13-01")).toBe(false);
    expect(isValidDate("2026/12/24")).toBe(false);
    expect(isValidDate("20261224")).toBe(false);
  });

  it("以台北時區判斷今天與小時（UTC 跨日）", () => {
    const utcLate = new Date("2026-12-24T17:30:00Z"); // 台北 12/25 01:30
    expect(todayIn("Asia/Taipei", utcLate)).toBe("2026-12-25");
    expect(hourIn("Asia/Taipei", utcLate)).toBe(1);
    expect(todayIn("UTC", utcLate)).toBe("2026-12-24");
  });

  it("加減日期、差距天數、週一起算的一週", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(diffDays("2026-12-01", "2026-12-24")).toBe(23);
    const w = weekOf("2026-12-24"); // 週四
    expect(w.start).toBe("2026-12-21");
    expect(w.end).toBe("2026-12-27");
    expect(w.days).toHaveLength(7);
    expect(weekOf("2026-12-27").start).toBe("2026-12-21"); // 週日屬於同一週
    expect(weekdayLabel("2026-12-24")).toBe("四");
  });
});

describe("format", () => {
  it("四捨五入並消除 -0、帶正負號", () => {
    expect(round(1.005, 2)).toBe(1.01);
    expect(round(-0.04, 1)).toBe(0);
    expect(fmtSigned(1.25, 1)).toBe("+1.3");
    expect(fmtSigned(-0.5)).toBe("-0.5");
    expect(fmtSigned(0.001)).toBe("±0");
  });
});

describe("營養素加總", () => {
  it("加總後才四捨五入，避免浮點誤差", () => {
    const logs = [
      diet({ kcal: 100.4, protein_g: 0.1, carbs_g: 0.2, fat_g: 0.7 }),
      diet({ kcal: 200.4, protein_g: 0.2, carbs_g: 0.1, fat_g: 0.6 }),
    ];
    expect(sumMacros(logs)).toEqual({ kcal: 301, protein_g: 0.3, carbs_g: 0.3, fat_g: 1.3 });
  });

  it("空陣列為 0", () => {
    expect(sumMacros([])).toEqual({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
  });

  it("依固定餐別順序分組，僅包含有紀錄的餐別", () => {
    const groups = groupByMeal([
      diet({ meal_type: "dinner", kcal: 700 }),
      diet({ meal_type: "breakfast", kcal: 400 }),
      diet({ meal_type: "breakfast", kcal: 100 }),
    ]);
    expect(groups.map((g) => g.meal_type)).toEqual(["breakfast", "dinner"]);
    expect(groups[0]!.totals.kcal).toBe(500);
    expect(groups[0]!.label).toBe("早餐");
  });
});

describe("目標進度", () => {
  it("90%～110% 為達標", () => {
    expect(progressStatus(89)).toBe("under");
    expect(progressStatus(90)).toBe("on_track");
    expect(progressStatus(110)).toBe("on_track");
    expect(progressStatus(111)).toBe("over");
  });

  it("計算達成率、剩餘量與狀態", () => {
    const p = computeProgress({ kcal: 2000, protein_g: 150, carbs_g: 400, fat_g: 33.5 }, DEFAULT_TARGET);
    expect(p.kcal).toEqual({ consumed: 2000, target: 2600, remaining: 600, pct: 77, status: "under" });
    expect(p.protein_g.status).toBe("on_track");
    expect(p.protein_g.remaining).toBe(0);
    expect(p.carbs_g.status).toBe("over");
    expect(p.carbs_g.remaining).toBe(-53);
    expect(p.fat_g.pct).toBe(50);
  });

  it("目標為 0 時不會除以零", () => {
    const p = computeProgress({ kcal: 100, protein_g: 10, carbs_g: 0, fat_g: 0 }, { ...DEFAULT_TARGET, fat_g: 0 });
    expect(p.fat_g.pct).toBe(0);
    expect(p.fat_g.status).toBe("on_track");
  });

  it("檢查三大營養素熱量與熱量目標的一致性", () => {
    const c = macroCalorieCheck(DEFAULT_TARGET);
    expect(c.macro_kcal).toBe(2591);
    expect(Math.abs(c.diff_pct)).toBeLessThan(1);
  });
});

describe("缺餐與補充品提醒", () => {
  it("今天只提醒已過提醒時間的正餐", () => {
    expect(findMissingMeals([], "2026-12-24", "2026-12-24", 9)).toEqual([]);
    expect(findMissingMeals([], "2026-12-24", "2026-12-24", 10)).toEqual(["breakfast"]);
    expect(findMissingMeals([{ meal_type: "breakfast" }], "2026-12-24", "2026-12-24", 15)).toEqual(["lunch"]);
    expect(findMissingMeals([], "2026-12-24", "2026-12-24", 21)).toEqual(["breakfast", "lunch", "dinner"]);
  });

  it("過去日期提醒所有缺少的正餐；未來日期不提醒；點心不算正餐", () => {
    expect(findMissingMeals([{ meal_type: "snack" }], "2026-12-20", "2026-12-24", 0)).toEqual([
      "breakfast",
      "lunch",
      "dinner",
    ]);
    expect(findMissingMeals([], "2026-12-25", "2026-12-24", 23)).toEqual([]);
  });

  it("偵測肌酸（中英文、不分大小寫）與補充品", () => {
    expect(detectSupplements([{ meal_type: "supplement", item: "肌酸 5g" }]).creatine_logged).toBe(true);
    expect(detectSupplements([{ meal_type: "supplement", item: "Creatine Monohydrate" }]).creatine_logged).toBe(true);
    const s = detectSupplements([
      { meal_type: "supplement", item: "魚油" },
      { meal_type: "lunch", item: "便當" },
    ]);
    expect(s).toEqual({ logged: true, creatine_logged: false, items: ["魚油"] });
  });

  it("每日摘要整合提醒", () => {
    const s = buildDailySummary({
      date: "2026-12-24",
      today: "2026-12-24",
      currentHour: 15,
      target: DEFAULT_TARGET,
      logs: [diet({ meal_type: "breakfast", kcal: 500, protein_g: 30, is_estimated: true })],
    });
    expect(s.is_today).toBe(true);
    expect(s.missing_meals).toEqual([{ meal_type: "lunch", label: "午餐" }]);
    expect(s.estimated_count).toBe(1);
    expect(s.reminders.some((r) => r.includes("午餐"))).toBe(true);
    expect(s.reminders.some((r) => r.includes("肌酸"))).toBe(true);
    expect(s.reminders.some((r) => r.includes("蛋白質還差 120"))).toBe(true);
  });

  it("熱量超標時提醒", () => {
    const s = buildDailySummary({
      date: "2026-12-24",
      today: "2026-12-24",
      currentHour: 8,
      target: DEFAULT_TARGET,
      logs: [diet({ kcal: 3000, item: "肌酸" })],
    });
    expect(s.progress.kcal.status).toBe("over");
    expect(s.reminders).toContain("熱量已超標 400 kcal");
    expect(s.reminders.some((r) => r.includes("肌酸"))).toBe(false);
  });
});

describe("Evolt 趨勢計算", () => {
  const s1 = scan({ id: 1, scan_date: "2026-10-01", weight_kg: 80, body_fat_pct: 20, skeletal_muscle_kg: 36 });
  const s2 = scan({ id: 2, scan_date: "2026-11-01", weight_kg: 78.5, body_fat_pct: 18.5, skeletal_muscle_kg: 36.4 });
  const s3 = scan({ id: 3, scan_date: "2026-12-01", weight_kg: 77.8, body_fat_pct: 17.2, skeletal_muscle_kg: 36.6 });

  it("體脂肪量 = 體重 × 體脂率", () => {
    expect(fatMassKg(s1)).toBe(16);
    expect(fatMassKg({ weight_kg: 80, body_fat_pct: null })).toBeNull();
  });

  it("兩次量測之間的差異，缺值指標為 null", () => {
    const d = diffScans(s2, s1);
    expect(d.days).toBe(31);
    expect(d.delta.weight_kg).toBe(-1.5);
    expect(d.delta.body_fat_pct).toBe(-1.5);
    expect(d.delta.skeletal_muscle_kg).toBe(0.4);
    expect(d.delta.fat_mass_kg).toBe(round(78.5 * 0.185 - 16, 2));
    expect(d.delta.lean_body_mass_kg).toBeNull();
  });

  it("排序後附加與前次／首筆的變化（輸入順序不影響）", () => {
    const t = withTrends([s3, s1, s2]);
    expect(t.map((x) => x.id)).toEqual([1, 2, 3]);
    expect(t[0]!.change_from_previous).toBeNull();
    expect(t[0]!.change_from_first).toBeNull();
    expect(t[2]!.change_from_previous!.from_scan_id).toBe(2);
    expect(t[2]!.change_from_previous!.delta.weight_kg).toBe(-0.7);
    expect(t[2]!.change_from_first!.from_scan_id).toBe(1);
    expect(t[2]!.change_from_first!.delta.weight_kg).toBe(-2.2);
  });

  it("分頁時使用視窗外的前次與全域首筆", () => {
    const t = withTrends([s3], { previousOfOldest: s2, first: s1 });
    expect(t[0]!.change_from_previous!.from_scan_id).toBe(2);
    expect(t[0]!.change_from_first!.from_scan_id).toBe(1);
  });

  it("同日多筆依 id 排序", () => {
    const a = scan({ id: 10, scan_date: "2026-12-01", weight_kg: 77 });
    const b = scan({ id: 11, scan_date: "2026-12-01", weight_kg: 76.5 });
    const t = withTrends([b, a]);
    expect(t[1]!.change_from_previous!.delta.weight_kg).toBe(-0.5);
  });

  it("整體趨勢摘要與重點解讀", () => {
    const t = summarizeTrend([s1, s2, s3]);
    expect(t.scan_count).toBe(3);
    expect(t.days).toBe(61);
    expect(t.total_change!.weight_kg).toBe(-2.2);
    expect(t.highlights.some((h) => h.includes("Losing fat while maintaining"))).toBe(true);
    expect(t.highlights.some((h) => h.includes("weekly weight change: -0.25"))).toBe(true);
  });

  it("只有一筆或沒有資料時", () => {
    expect(summarizeTrend([s1]).total_change).toBeNull();
    expect(summarizeTrend([s1]).highlights[0]).toContain("Only one scan");
    expect(summarizeTrend([]).highlights).toEqual([]);
  });
});

describe("訓練統計與打卡", () => {
  const w = (id: number, date: string, split: string, dur: number | null, rpe: number | null): WorkoutLog => ({
    id,
    workout_date: date,
    split_name: split,
    duration_min: dur,
    rpe,
    notes: null,
    created_at: "",
  });

  it("統計次數、總時長、平均 RPE、分類", () => {
    const s = computeWorkoutStats([w(1, "2026-12-21", "推", 60, 8), w(2, "2026-12-22", "拉", null, 7), w(3, "2026-12-23", "推", 45, null)]);
    expect(s).toEqual({
      session_count: 3,
      total_minutes: 105,
      avg_rpe: 7.5,
      by_split: [
        { split_name: "推", count: 2 },
        { split_name: "拉", count: 1 },
      ],
    });
  });

  it("本週打卡只計入週一～週日", () => {
    const c = buildWeekCheckin("2026-12-24", "2026-12-24", [
      w(1, "2026-12-20", "腿", 60, 8), // 上週日
      w(2, "2026-12-21", "推", 60, 8),
      w(3, "2026-12-24", "拉", 50, 7),
      w(4, "2026-12-24", "有氧", 20, 5),
    ]);
    expect(c.start).toBe("2026-12-21");
    expect(c.trained_days).toBe(2);
    expect(c.days[3]).toMatchObject({ weekday: "四", is_today: true, trained: true, splits: ["拉", "有氧"] });
    expect(c.days[4]!.is_future).toBe(true);
    expect(c.stats.session_count).toBe(3);
  });
});

describe("FALLBACK_TARGET", () => {
  it("uses neutral example defaults", () => {
    expect(FALLBACK_TARGET).toMatchObject({ kcal: 2000, protein_g: 120, carbs_g: 250, fat_g: 65 });
  });
});
