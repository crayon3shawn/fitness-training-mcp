/** Read-only data for the full web dashboard (GET /dashboard/api/summary). */
import { addDays, todayIn, weekOf } from "../domain/dates";
import { sortScansAsc, summarizeTrend, type TrendSummary } from "../domain/evolt";
import { round } from "../domain/format";
import { buildGlance, WEEKLY_TARGET_DAYS, type Glance } from "../domain/glance";
import type { GoalWithProgress } from "../domain/goals";
import type { DailyNutritionSummary } from "../domain/nutrition";
import type { EvoltScan, WorkoutLog } from "../domain/types";
import { buildWeekCheckin, type WeekCheckin } from "../domain/workouts";
import { dailySummary } from "../tools/diet";
import { goalsWithProgress } from "../tools/goals";
import type { ToolContext } from "../tools/registry";

export const HISTORY_LIMIT = 1000;
export const WEEKS_SHOWN = 26;
export const NUTRITION_DAYS = 14;

export interface WeeklyVolume {
  week_start: string;
  sessions: number;
  minutes: number;
}

export interface SplitProgress {
  split_name: string;
  sessions: number;
  minutes: number;
  last_date: string;
  /** Average RPE per session, oldest → newest (null where not logged). */
  rpe_series: { date: string; rpe: number | null; duration_min: number | null }[];
}

export interface DashboardSummary {
  generated_at: string;
  today: string;
  timezone: string;
  weekly_target: number;
  glance: Glance;
  week: WeekCheckin;
  workouts: WorkoutLog[];
  weekly_volume: WeeklyVolume[];
  splits: SplitProgress[];
  evolt: { scans: EvoltScan[]; trend: TrendSummary };
  goals: GoalWithProgress[];
  nutrition: { today: DailyNutritionSummary; daily_kcal: { date: string; kcal: number; protein_g: number }[] };
}

export function weeklyVolume(logs: readonly WorkoutLog[], today: string, weeks = WEEKS_SHOWN): WeeklyVolume[] {
  const start = weekOf(today).start;
  const out: WeeklyVolume[] = [];
  for (let i = weeks - 1; i >= 0; i--) out.push({ week_start: addDays(start, -7 * i), sessions: 0, minutes: 0 });
  const byStart = new Map(out.map((w) => [w.week_start, w]));
  for (const l of logs) {
    const w = byStart.get(weekOf(l.workout_date).start);
    if (!w) continue;
    w.sessions += 1;
    w.minutes += l.duration_min ?? 0;
  }
  return out;
}

export function splitProgress(logs: readonly WorkoutLog[]): SplitProgress[] {
  const map = new Map<string, SplitProgress>();
  const asc = [...logs].sort((a, b) => a.workout_date.localeCompare(b.workout_date) || a.id - b.id);
  for (const l of asc) {
    let s = map.get(l.split_name);
    if (!s) map.set(l.split_name, (s = { split_name: l.split_name, sessions: 0, minutes: 0, last_date: l.workout_date, rpe_series: [] }));
    s.sessions += 1;
    s.minutes += l.duration_min ?? 0;
    s.last_date = l.workout_date;
    s.rpe_series.push({ date: l.workout_date, rpe: l.rpe, duration_min: l.duration_min });
  }
  return [...map.values()].sort((a, b) => b.sessions - a.sessions || a.split_name.localeCompare(b.split_name));
}

export async function buildDashboardSummary(ctx: ToolContext): Promise<DashboardSummary> {
  const now = ctx.now();
  const today = todayIn(ctx.timeZone, now);
  const since = addDays(today, -(NUTRITION_DAYS - 1));
  const [workouts, scansDesc, goals, todayNutrition, diet] = await Promise.all([
    ctx.repo.listWorkouts({ end_date: today, limit: HISTORY_LIMIT }),
    ctx.repo.listEvoltScans({ end_date: today, limit: HISTORY_LIMIT }),
    ctx.repo.listGoals({ limit: 200 }).then((g) => goalsWithProgress(ctx, g, today)),
    dailySummary(ctx, today),
    ctx.repo.listDietLogs({ start_date: since, end_date: today, limit: 2000 }),
  ]);
  const week = buildWeekCheckin(today, today, workouts);
  const scans = sortScansAsc(scansDesc);
  const trend = summarizeTrend(scansDesc, scans[0] ?? null);

  const daily = new Map<string, { kcal: number; protein_g: number }>();
  for (let i = 0; i < NUTRITION_DAYS; i++) daily.set(addDays(since, i), { kcal: 0, protein_g: 0 });
  for (const d of diet) {
    const t = daily.get(d.log_date);
    if (!t) continue;
    t.kcal += d.kcal ?? 0;
    t.protein_g += d.protein_g ?? 0;
  }

  const activeGoals = goals.filter((g) => g.status === "active");
  return {
    generated_at: now.toISOString(),
    today,
    timezone: ctx.timeZone,
    weekly_target: WEEKLY_TARGET_DAYS,
    glance: buildGlance({ week, nutrition: todayNutrition, goals: activeGoals, evolt: { scans, trend } }),
    week,
    workouts,
    weekly_volume: weeklyVolume(workouts, today),
    splits: splitProgress(workouts),
    evolt: { scans, trend },
    goals,
    nutrition: {
      today: todayNutrition,
      daily_kcal: [...daily.entries()].map(([date, t]) => ({ date, kcal: round(t.kcal, 0), protein_g: round(t.protein_g, 1) })),
    },
  };
}
