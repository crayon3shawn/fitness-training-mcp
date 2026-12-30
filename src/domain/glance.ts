/**
 * Glance content for the slim in-chat card: at most 3 key numbers and a short "next up" list.
 * Everything else lives on the full /dashboard page.
 */
import { fmt, fmtSigned } from "./format";
import type { GoalWithProgress } from "./goals";
import type { DailyNutritionSummary } from "./nutrition";
import type { TrendSummary } from "./evolt";
import type { WeekCheckin } from "./workouts";

/** Training days per week the card measures against. */
export const WEEKLY_TARGET_DAYS = 4;
export const GLANCE_MAX_STATS = 3;
export const GLANCE_MAX_NEXT = 4;

export interface GlanceStat {
  label: string;
  value: string;
  detail?: string;
}

export interface Glance {
  stats: GlanceStat[];
  next_up: string[];
  dashboard_url: string | null;
}

export interface GlanceInput {
  week?: WeekCheckin;
  nutrition?: DailyNutritionSummary;
  goals?: GoalWithProgress[];
  evolt?: { scans: { scan_date: string; weight_kg: number }[]; trend: TrendSummary };
  dashboardUrl?: string | null;
  weeklyTarget?: number;
}

export function buildGlance(input: GlanceInput): Glance {
  const target = input.weeklyTarget ?? WEEKLY_TARGET_DAYS;
  const stats: GlanceStat[] = [];
  const next: string[] = [];

  const { week, nutrition, goals, evolt } = input;
  if (week) {
    stats.push({ label: "Sessions this week", value: `${week.trained_days}/${target}` });
    const today = week.days.find((d) => d.is_today);
    const left = Math.max(0, target - week.trained_days);
    if (today?.trained) {
      next.push(`Today: done (${today.splits.join(", ")})`);
    } else if (left > 0) {
      const daysLeft = week.days.filter((d) => d.is_today || d.is_future).length;
      next.push(`Next session: ${today ? "today" : "this week"} — ${left} to go, ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`);
    }
  }
  if (nutrition) {
    const k = nutrition.progress.kcal;
    stats.push({ label: "Calories", value: `${fmt(k.consumed, 0)}`, detail: `of ${fmt(k.target, 0)} kcal` });
    if (nutrition.is_today) for (const m of nutrition.missing_meals) next.push(`Log ${m.label.toLowerCase()}`);
  }
  const latest = evolt?.scans[evolt.scans.length - 1];
  if (latest) {
    const change = evolt?.trend.total_change?.weight_kg;
    stats.push({
      label: "Weight",
      value: `${fmt(latest.weight_kg, 1)} kg`,
      detail: change != null ? `${fmtSigned(change, 1)} since first scan` : latest.scan_date,
    });
  }
  if (goals && goals.length > 0) {
    const top = [...goals].filter((g) => !g.target_met).sort((a, b) => (b.progress_pct ?? -1) - (a.progress_pct ?? -1))[0];
    if (top) next.push(`${top.title}${top.progress_pct != null ? ` — ${fmt(top.progress_pct, 0)}%` : ""}`);
    if (!latest && top?.progress_pct != null) stats.push({ label: "Top goal", value: `${fmt(top.progress_pct, 0)}%`, detail: top.title });
  }

  return {
    stats: stats.slice(0, GLANCE_MAX_STATS),
    next_up: next.slice(0, GLANCE_MAX_NEXT),
    dashboard_url: input.dashboardUrl ?? null,
  };
}
