/** 日期工具：所有日期皆為 YYYY-MM-DD 字串，以設定的時區（預設 Asia/Taipei）判斷「今天」。 */

export const DEFAULT_TIMEZONE = "Asia/Taipei";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 是否為真實存在的日曆日期（例如拒絕 2026-02-30）。 */
export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function zonedParts(timeZone: string, now: Date): Record<string, string> {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const out: Record<string, string> = {};
  for (const p of fmt.formatToParts(now)) out[p.type] = p.value;
  return out;
}

/** 指定時區的今天日期。 */
export function todayIn(timeZone: string = DEFAULT_TIMEZONE, now: Date = new Date()): string {
  const p = zonedParts(timeZone, now);
  return `${p.year}-${p.month}-${p.day}`;
}

/** 指定時區的目前小時（0-23）。 */
export function hourIn(timeZone: string = DEFAULT_TIMEZONE, now: Date = new Date()): number {
  return Number(zonedParts(timeZone, now).hour) % 24;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 兩個日期相差天數（b - a）。 */
export function diffDays(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

const WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"] as const;

/** 星期幾的中文標籤（一～日）。 */
export function weekdayLabel(date: string): string {
  return WEEKDAY_LABELS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
}

/** 以週一為一週起點，回傳包含該日期的一週（週一～週日）。 */
export function weekOf(date: string): { start: string; end: string; days: string[] } {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = 週日
  const offset = dow === 0 ? -6 : 1 - dow;
  const start = addDays(date, offset);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return { start, end: days[6]!, days };
}
