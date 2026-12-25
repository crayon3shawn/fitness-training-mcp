import { diffDays } from "./dates";
import { TREND_LABELS, TREND_UNITS } from "./evolt";
import { fmt, round } from "./format";

export const GOAL_CATEGORIES = ["body_comp", "strength", "habit", "nutrition", "other"] as const;
export type GoalCategory = (typeof GOAL_CATEGORIES)[number];

export const GOAL_CATEGORY_LABELS: Record<GoalCategory, string> = {
  body_comp: "體態",
  strength: "肌力",
  habit: "習慣",
  nutrition: "飲食",
  other: "其他",
};

export const GOAL_DIRECTIONS = ["increase", "decrease", "reach"] as const;
export type GoalDirection = (typeof GOAL_DIRECTIONS)[number];

export const GOAL_DIRECTION_LABELS: Record<GoalDirection, string> = {
  increase: "增加",
  decrease: "減少",
  reach: "達到",
};

export const GOAL_STATUSES = ["active", "achieved", "paused", "dropped"] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  active: "進行中",
  achieved: "已達成",
  paused: "暫停",
  dropped: "已放棄",
};

/** 可自動從 Evolt 量測取得目前數值的指標。 */
export const EVOLT_GOAL_METRICS = ["weight_kg", "body_fat_pct", "skeletal_muscle_kg", "lean_body_mass_kg"] as const;
export type EvoltGoalMetric = (typeof EVOLT_GOAL_METRICS)[number];

export function isEvoltMetric(key: string | null | undefined): key is EvoltGoalMetric {
  return key != null && (EVOLT_GOAL_METRICS as readonly string[]).includes(key);
}

export function evoltMetricLabel(key: EvoltGoalMetric): string {
  return TREND_LABELS[key];
}

export function evoltMetricUnit(key: EvoltGoalMetric): string {
  return TREND_UNITS[key];
}

export interface FitnessGoal {
  id: number;
  title: string;
  category: GoalCategory;
  metric_key: string | null;
  start_value: number | null;
  current_value: number | null;
  target_value: number | null;
  unit: string | null;
  direction: GoalDirection;
  target_date: string | null;
  status: GoalStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/** 某指標最新一筆 Evolt 數值。 */
export interface EvoltMetricReading {
  value: number;
  scan_id: number;
  scan_date: string;
}

export type EvoltReadings = Partial<Record<EvoltGoalMetric, EvoltMetricReading>>;

export interface GoalWithProgress extends FitnessGoal {
  /** 實際用於計算進度的目前數值（Evolt 優先，其次 current_value）。 */
  effective_current_value: number | null;
  /** 目前數值來源。 */
  current_source: "evolt" | "manual" | null;
  /** 來源為 Evolt 時，對應的量測。 */
  evolt_scan: { id: number; scan_date: string } | null;
  /** 0～100 的進度百分比；資料不足時為 null。 */
  progress_pct: number | null;
  /** 目前數值是否已達成目標。 */
  target_met: boolean;
  /** 距離目標的差距（目標 − 目前）；資料不足時為 null。 */
  remaining: number | null;
  /** 距離目標日期的天數（負數代表已過期）；無目標日期時為 null。 */
  days_left: number | null;
}

const clampPct = (v: number) => round(Math.min(100, Math.max(0, v)), 1);

/** 依方向判斷目前數值是否已達成目標。 */
export function isTargetMet(direction: GoalDirection, current: number, target: number): boolean {
  const c = round(current, 6);
  const t = round(target, 6);
  if (direction === "increase") return c >= t;
  if (direction === "decrease") return c <= t;
  return c === t;
}

/**
 * 計算進度百分比（0～100）。
 *
 * - 有起始值時：以「起始 → 目標」的區間計算已完成比例。
 *   - increase / decrease：(目前 − 起始) / (目標 − 起始)；往反方向走則為 0%。
 *     若區間為 0 或與方向矛盾（例如 decrease 但目標高於起始），則以是否達標判定 100% / 0%。
 *   - reach：1 − |目標 − 目前| / |目標 − 起始|（越接近目標越高，超過也會扣分）。
 * - 沒有起始值時：以比例估算。
 *   - increase：目前 / 目標；decrease：目標 / 目前；reach：較小值 / 較大值。
 */
export function computeProgressPct(
  direction: GoalDirection,
  start: number | null,
  current: number | null,
  target: number | null,
): number | null {
  if (current == null || target == null) return null;
  const met = isTargetMet(direction, current, target);

  if (start != null) {
    const span = target - start;
    if (direction === "reach") {
      if (span === 0) return met ? 100 : 0;
      return clampPct((1 - Math.abs(target - current) / Math.abs(span)) * 100);
    }
    const consistent = direction === "increase" ? span > 0 : span < 0;
    if (!consistent) return met ? 100 : 0;
    return clampPct(((current - start) / span) * 100);
  }

  if (met) return 100;
  if (direction === "increase") return target > 0 && current >= 0 ? clampPct((current / target) * 100) : 0;
  if (direction === "decrease") return current > 0 && target >= 0 ? clampPct((target / current) * 100) : 0;
  const lo = Math.min(Math.abs(current), Math.abs(target));
  const hi = Math.max(Math.abs(current), Math.abs(target));
  return hi > 0 && Math.sign(current) === Math.sign(target) ? clampPct((lo / hi) * 100) : 0;
}

/** 為目標加上目前數值來源與進度。 */
export function withProgress(goal: FitnessGoal, readings: EvoltReadings, today: string): GoalWithProgress {
  const reading = isEvoltMetric(goal.metric_key) ? readings[goal.metric_key] : undefined;
  let current: number | null = null;
  let source: GoalWithProgress["current_source"] = null;
  if (reading) {
    current = reading.value;
    source = "evolt";
  } else if (goal.current_value != null) {
    current = goal.current_value;
    source = "manual";
  }
  const target = goal.target_value;
  return {
    ...goal,
    effective_current_value: current,
    current_source: source,
    evolt_scan: reading ? { id: reading.scan_id, scan_date: reading.scan_date } : null,
    progress_pct: computeProgressPct(goal.direction, goal.start_value, current, target),
    target_met: current != null && target != null && isTargetMet(goal.direction, current, target),
    remaining: current != null && target != null ? round(target - current, 2) : null,
    days_left: goal.target_date ? diffDays(today, goal.target_date) : null,
  };
}

const STATUS_ORDER: Record<GoalStatus, number> = { active: 0, paused: 1, achieved: 2, dropped: 3 };

/** 排序：狀態（進行中優先）→ 目標日期（近的優先，無日期在後）→ id。 */
export function sortGoals<T extends Pick<FitnessGoal, "status" | "target_date" | "id">>(goals: readonly T[]): T[] {
  return [...goals].sort((a, b) => {
    const s = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (s !== 0) return s;
    if (a.target_date !== b.target_date) {
      if (a.target_date == null) return 1;
      if (b.target_date == null) return -1;
      return a.target_date < b.target_date ? -1 : 1;
    }
    return a.id - b.id;
  });
}

function valueWithUnit(v: number, unit: string | null): string {
  return unit ? `${fmt(v, 2)} ${unit}` : fmt(v, 2);
}

/** 單一目標的文字描述，例如「#1 [體態] 體脂降到 15%｜目前 18 %（Evolt 2026-12-01）→ 目標 15 %｜進度 40%｜剩 30 天」。 */
export function formatGoalLine(g: GoalWithProgress): string {
  const parts = [`#${g.id} [${GOAL_CATEGORY_LABELS[g.category]}] ${g.title}`];
  if (g.status !== "active") parts[0] += `（${GOAL_STATUS_LABELS[g.status]}）`;
  const values: string[] = [];
  if (g.effective_current_value != null) {
    let cur = `目前 ${valueWithUnit(g.effective_current_value, g.unit)}`;
    if (g.current_source === "evolt" && g.evolt_scan) cur += `（Evolt ${g.evolt_scan.scan_date}）`;
    values.push(cur);
  }
  if (g.target_value != null) values.push(`${GOAL_DIRECTION_LABELS[g.direction]} ${valueWithUnit(g.target_value, g.unit)}`);
  if (values.length > 0) parts.push(values.join(" → "));
  if (g.progress_pct != null) parts.push(`進度 ${fmt(g.progress_pct, 1)}%${g.target_met ? " ✅" : ""}`);
  if (g.target_date) {
    const d = g.days_left!;
    parts.push(d > 0 ? `${g.target_date}（剩 ${d} 天）` : d === 0 ? `${g.target_date}（今天到期）` : `${g.target_date}（已過 ${-d} 天）`);
  }
  return parts.join("｜");
}
