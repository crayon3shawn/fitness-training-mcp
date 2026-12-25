import { weekOf, weekdayLabel } from "./dates";
import { fmt, round } from "./format";
import type { WorkoutLog } from "./types";

export interface WorkoutStats {
  session_count: number;
  total_minutes: number;
  avg_rpe: number | null;
  by_split: { split_name: string; count: number }[];
}

export function computeWorkoutStats(logs: readonly WorkoutLog[]): WorkoutStats {
  const counts = new Map<string, number>();
  let minutes = 0;
  let rpeSum = 0;
  let rpeN = 0;
  for (const l of logs) {
    counts.set(l.split_name, (counts.get(l.split_name) ?? 0) + 1);
    minutes += l.duration_min ?? 0;
    if (l.rpe != null) {
      rpeSum += l.rpe;
      rpeN += 1;
    }
  }
  return {
    session_count: logs.length,
    total_minutes: minutes,
    avg_rpe: rpeN > 0 ? round(rpeSum / rpeN, 1) : null,
    by_split: [...counts.entries()]
      .map(([split_name, count]) => ({ split_name, count }))
      .sort((a, b) => b.count - a.count || a.split_name.localeCompare(b.split_name)),
  };
}

export interface WeekCheckinDay {
  date: string;
  weekday: string;
  is_today: boolean;
  is_future: boolean;
  trained: boolean;
  splits: string[];
}

export interface WeekCheckin {
  start: string;
  end: string;
  days: WeekCheckinDay[];
  trained_days: number;
  stats: WorkoutStats;
}

/** 本週（週一～週日）訓練打卡。 */
export function buildWeekCheckin(date: string, today: string, logs: readonly WorkoutLog[]): WeekCheckin {
  const week = weekOf(date);
  const inWeek = logs.filter((l) => l.workout_date >= week.start && l.workout_date <= week.end);
  const days = week.days.map((d) => {
    const splits = inWeek.filter((l) => l.workout_date === d).map((l) => l.split_name);
    return {
      date: d,
      weekday: weekdayLabel(d),
      is_today: d === today,
      is_future: d > today,
      trained: splits.length > 0,
      splits,
    };
  });
  return {
    start: week.start,
    end: week.end,
    days,
    trained_days: days.filter((d) => d.trained).length,
    stats: computeWorkoutStats(inWeek),
  };
}

export function formatWorkoutLine(l: WorkoutLog): string {
  const parts = [`#${l.id} ${l.workout_date}（${weekdayLabel(l.workout_date)}）${l.split_name}`];
  if (l.duration_min != null) parts.push(`${l.duration_min} 分鐘`);
  if (l.rpe != null) parts.push(`RPE ${fmt(l.rpe)}`);
  let line = parts.join("｜");
  if (l.notes) line += `｜${l.notes}`;
  return line;
}

export function formatWeekCheckin(w: WeekCheckin): string {
  const marks = w.days.map((d) => `${d.weekday}${d.trained ? "✅" : d.is_future ? "·" : "⬜"}`).join(" ");
  return `本週打卡（${w.start}～${w.end}）：${marks}｜共 ${w.trained_days} 天`;
}
