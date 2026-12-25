/**
 * 日期工具：所有日期皆為 YYYY-MM-DD 字串，以使用者設定的時區判斷「今天」。
 * 時區優先順序：單次查詢的 timezone 參數 → D1 user_settings.timezone → env.TIMEZONE → DEFAULT_TIMEZONE。
 */

/** 未設定 user_settings 且未設定 env.TIMEZONE 時使用的時區。 */
export const DEFAULT_TIMEZONE = "Australia/Brisbane";

/** IANA 時區名稱的外觀（例如 Australia/Brisbane、America/Argentina/Buenos_Aires、Etc/GMT+10、UTC）。 */
const IANA_TZ_RE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/;

/**
 * 驗證並正規化 IANA 時區；不合法時回傳 null。
 * 會拒絕 "+10:00" 這類 UTC 偏移字串（請改用 IANA 名稱），並把大小寫正規化（australia/sydney → Australia/Sydney）。
 */
export function normalizeTimeZone(value: string): string | null {
  const tz = value.trim();
  if (tz.length === 0 || tz.length > 64 || !IANA_TZ_RE.test(tz)) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export function isValidTimeZone(value: string): boolean {
  return normalizeTimeZone(value) !== null;
}

/** 指定時區的目前當地時間 "YYYY-MM-DD HH:mm"。 */
export function localDateTimeIn(timeZone: string, now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(now)) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day} ${String(Number(p.hour) % 24).padStart(2, "0")}:${p.minute}`;
}

/** 指定時區目前的 UTC 偏移，例如 "UTC+10:00"、"UTC+11:00"（夏令時間）、"UTC"。 */
export function utcOffsetIn(timeZone: string, now: Date = new Date()): string {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(now)
    .find((p) => p.type === "timeZoneName")?.value;
  if (!name || name === "GMT" || name === "GMT+00:00") return "UTC";
  return name.replace(/^GMT/, "UTC");
}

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
