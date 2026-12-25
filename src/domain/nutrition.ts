import { fmt, round } from "./format";
import {
  MACRO_KEYS,
  MACRO_LABELS,
  MACRO_UNITS,
  MAIN_MEALS,
  MEAL_LABELS,
  MEAL_TYPES,
  type DietLog,
  type MacroKey,
  type Macros,
  type MealType,
} from "./types";

export type ProgressStatus = "under" | "on_track" | "over";

export interface MacroProgress {
  consumed: number;
  target: number;
  remaining: number;
  pct: number;
  status: ProgressStatus;
}

export type NutritionProgress = Record<MacroKey, MacroProgress>;

/** 達標判斷：達成率 90%～110% 視為達標。 */
export const ON_TRACK_MIN_PCT = 90;
export const ON_TRACK_MAX_PCT = 110;

/** 正餐的提醒時間（當地時間幾點後仍未記錄就提醒）。 */
export const MEAL_REMINDER_HOUR: Record<(typeof MAIN_MEALS)[number], number> = {
  breakfast: 10,
  lunch: 14,
  dinner: 20,
};

const CREATINE_RE = /肌酸|creatine/i;

export function emptyMacros(): Macros {
  return { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
}

/** 加總營養素（加總後才四捨五入，避免累積誤差）。 */
export function sumMacros(logs: readonly Macros[]): Macros {
  const total = emptyMacros();
  for (const log of logs) {
    for (const k of MACRO_KEYS) total[k] += Number(log[k]) || 0;
  }
  return {
    kcal: round(total.kcal, 0),
    protein_g: round(total.protein_g, 1),
    carbs_g: round(total.carbs_g, 1),
    fat_g: round(total.fat_g, 1),
  };
}

export function progressStatus(pct: number): ProgressStatus {
  if (pct < ON_TRACK_MIN_PCT) return "under";
  if (pct > ON_TRACK_MAX_PCT) return "over";
  return "on_track";
}

/** 計算各營養素相對目標的達成進度。 */
export function computeProgress(totals: Macros, target: Macros): NutritionProgress {
  const out = {} as NutritionProgress;
  for (const k of MACRO_KEYS) {
    const consumed = totals[k];
    const goal = target[k];
    const pct = goal > 0 ? round((consumed / goal) * 100, 0) : 0;
    out[k] = {
      consumed,
      target: goal,
      remaining: round(goal - consumed, k === "kcal" ? 0 : 1),
      pct,
      status: goal > 0 ? progressStatus(pct) : "on_track",
    };
  }
  return out;
}

export interface MealGroup {
  meal_type: MealType;
  label: string;
  totals: Macros;
  items: DietLog[];
}

/** 依餐別分組（固定順序：早餐、午餐、晚餐、點心、補充品），僅回傳有紀錄的餐別。 */
export function groupByMeal(logs: readonly DietLog[]): MealGroup[] {
  return MEAL_TYPES.map((meal_type) => {
    const items = logs.filter((l) => l.meal_type === meal_type);
    return { meal_type, label: MEAL_LABELS[meal_type], totals: sumMacros(items), items };
  }).filter((g) => g.items.length > 0);
}

/**
 * 找出缺少的正餐。
 * - 過去日期：所有未記錄的正餐都算缺餐。
 * - 今天：只提醒已過提醒時間（早餐 10 點、午餐 14 點、晚餐 20 點）的正餐。
 * - 未來日期：不提醒。
 */
export function findMissingMeals(
  logs: readonly Pick<DietLog, "meal_type">[],
  date: string,
  today: string,
  currentHour: number,
): MealType[] {
  if (date > today) return [];
  const logged = new Set(logs.map((l) => l.meal_type));
  return MAIN_MEALS.filter((meal) => {
    if (logged.has(meal)) return false;
    return date < today || currentHour >= MEAL_REMINDER_HOUR[meal];
  });
}

export interface SupplementStatus {
  logged: boolean;
  creatine_logged: boolean;
  items: string[];
}

/** 補充品狀態：是否記錄任何補充品、是否已記錄肌酸（名稱含「肌酸」或 creatine）。 */
export function detectSupplements(logs: readonly Pick<DietLog, "meal_type" | "item">[]): SupplementStatus {
  const supplements = logs.filter((l) => l.meal_type === "supplement");
  return {
    logged: supplements.length > 0,
    creatine_logged: logs.some((l) => CREATINE_RE.test(l.item)),
    items: supplements.map((l) => l.item),
  };
}

/** 以 4/4/9 換算三大營養素熱量，檢查與熱量目標是否一致。 */
export function macroCalorieCheck(target: Macros): { macro_kcal: number; diff_pct: number } {
  const macroKcal = target.protein_g * 4 + target.carbs_g * 4 + target.fat_g * 9;
  return {
    macro_kcal: round(macroKcal, 0),
    diff_pct: target.kcal > 0 ? round(((macroKcal - target.kcal) / target.kcal) * 100, 1) : 0,
  };
}

export interface DailySummaryInput {
  date: string;
  today: string;
  currentHour: number;
  logs: readonly DietLog[];
  target: Macros & { effective_date?: string };
}

export interface DailyNutritionSummary {
  date: string;
  is_today: boolean;
  target: Macros & { effective_date?: string };
  totals: Macros;
  progress: NutritionProgress;
  meals: MealGroup[];
  log_count: number;
  estimated_count: number;
  missing_meals: { meal_type: MealType; label: string }[];
  supplements: SupplementStatus;
  reminders: string[];
}

export function buildDailySummary(input: DailySummaryInput): DailyNutritionSummary {
  const { date, today, currentHour, logs, target } = input;
  const totals = sumMacros(logs);
  const progress = computeProgress(totals, target);
  const missing = findMissingMeals(logs, date, today, currentHour);
  const supplements = detectSupplements(logs);
  const reminders: string[] = [];

  if (missing.length > 0) {
    reminders.push(`尚未記錄：${missing.map((m) => MEAL_LABELS[m]).join("、")}`);
  }
  if (date <= today && !supplements.creatine_logged) {
    reminders.push("今天還沒記錄肌酸，記得補充（記錄為 supplement）");
  }
  const protein = progress.protein_g;
  if (date === today && protein.remaining > 0) {
    reminders.push(`蛋白質還差 ${fmt(protein.remaining)} g`);
  }
  if (progress.kcal.status === "over") {
    reminders.push(`熱量已超標 ${fmt(-progress.kcal.remaining, 0)} kcal`);
  }

  return {
    date,
    is_today: date === today,
    target,
    totals,
    progress,
    meals: groupByMeal(logs),
    log_count: logs.length,
    estimated_count: logs.filter((l) => l.is_estimated).length,
    missing_meals: missing.map((m) => ({ meal_type: m, label: MEAL_LABELS[m] })),
    supplements,
    reminders,
  };
}

const STATUS_ICON: Record<ProgressStatus, string> = { under: "⬜", on_track: "✅", over: "⚠️" };

/** 單行進度文字，例如「蛋白質 120/150 g（80%）⬜」。 */
export function formatProgressLine(key: MacroKey, p: MacroProgress): string {
  const d = key === "kcal" ? 0 : 1;
  return `${MACRO_LABELS[key]} ${fmt(p.consumed, d)}/${fmt(p.target, d)} ${MACRO_UNITS[key]}（${p.pct}%）${STATUS_ICON[p.status]}`;
}

export function formatMacros(m: Macros): string {
  return `${fmt(m.kcal, 0)} kcal｜P ${fmt(m.protein_g)}g｜C ${fmt(m.carbs_g)}g｜F ${fmt(m.fat_g)}g`;
}

/** 給 LLM / 使用者閱讀的每日摘要文字。 */
export function formatDailySummary(s: DailyNutritionSummary): string {
  const lines: string[] = [];
  lines.push(`📅 ${s.date}${s.is_today ? "（今天）" : ""} 營養摘要`);
  for (const k of MACRO_KEYS) lines.push(`• ${formatProgressLine(k, s.progress[k])}`);
  if (s.meals.length === 0) {
    lines.push("", "尚無飲食紀錄。");
  } else {
    lines.push("", "🍽️ 餐點明細：");
    for (const g of s.meals) {
      lines.push(`【${g.label}】${formatMacros(g.totals)}`);
      for (const it of g.items) {
        lines.push(`  - #${it.id} ${it.item}：${formatMacros(it)}${it.is_estimated ? "（估算）" : ""}`);
      }
    }
  }
  lines.push(
    "",
    `💊 補充品：${s.supplements.logged ? s.supplements.items.join("、") : "未記錄"}｜肌酸：${s.supplements.creatine_logged ? "已記錄 ✅" : "未記錄"}`,
  );
  if (s.reminders.length > 0) {
    lines.push("", "🔔 提醒：");
    for (const r of s.reminders) lines.push(`• ${r}`);
  }
  return lines.join("\n");
}
