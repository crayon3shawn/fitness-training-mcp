import { diffDays } from "./dates";
import { fmt, fmtSigned, round } from "./format";
import type { EvoltScan } from "./types";

export const TREND_METRICS = [
  "weight_kg",
  "body_fat_pct",
  "skeletal_muscle_kg",
  "lean_body_mass_kg",
  "fat_mass_kg",
] as const;
export type TrendMetric = (typeof TREND_METRICS)[number];

export const TREND_LABELS: Record<TrendMetric, string> = {
  weight_kg: "體重",
  body_fat_pct: "體脂率",
  skeletal_muscle_kg: "骨骼肌",
  lean_body_mass_kg: "去脂體重",
  fat_mass_kg: "體脂肪量",
};

export const TREND_UNITS: Record<TrendMetric, string> = {
  weight_kg: "kg",
  body_fat_pct: "%",
  skeletal_muscle_kg: "kg",
  lean_body_mass_kg: "kg",
  fat_mass_kg: "kg",
};

export type MetricDelta = Record<TrendMetric, number | null>;

export interface ScanChange {
  from_scan_id: number;
  from_date: string;
  days: number;
  delta: MetricDelta;
}

export interface EvoltScanWithTrend extends EvoltScan {
  fat_mass_kg: number | null;
  change_from_previous: ScanChange | null;
  change_from_first: ScanChange | null;
}

/** 體脂肪量 = 體重 × 體脂率。 */
export function fatMassKg(scan: Pick<EvoltScan, "weight_kg" | "body_fat_pct">): number | null {
  if (scan.body_fat_pct == null) return null;
  return round((scan.weight_kg * scan.body_fat_pct) / 100, 2);
}

function metricValue(scan: EvoltScan, metric: TrendMetric): number | null {
  if (metric === "fat_mass_kg") return fatMassKg(scan);
  return scan[metric];
}

/** 依日期（同日再依 id）由舊到新排序。 */
export function sortScansAsc<T extends Pick<EvoltScan, "scan_date" | "id">>(scans: readonly T[]): T[] {
  return [...scans].sort((a, b) => (a.scan_date === b.scan_date ? a.id - b.id : a.scan_date < b.scan_date ? -1 : 1));
}

/** current 相對於 base 的變化；任一方缺值時該指標為 null。 */
export function diffScans(current: EvoltScan, base: EvoltScan): ScanChange {
  const delta = {} as MetricDelta;
  for (const m of TREND_METRICS) {
    const a = metricValue(current, m);
    const b = metricValue(base, m);
    delta[m] = a == null || b == null ? null : round(a - b, 2);
  }
  return {
    from_scan_id: base.id,
    from_date: base.scan_date,
    days: diffDays(base.scan_date, current.scan_date),
    delta,
  };
}

/**
 * 為每筆量測加上「與前次」及「與首筆」的變化。
 * @param scans 任意順序的量測
 * @param options.previousOfOldest 視窗外、比最舊一筆更早的一筆（分頁時用來計算最舊一筆的前次變化）
 * @param options.first 全部紀錄中的第一筆（若不提供則以 scans 中最舊者為首筆）
 * @returns 由舊到新排序的結果
 */
export function withTrends(
  scans: readonly EvoltScan[],
  options: { previousOfOldest?: EvoltScan | null; first?: EvoltScan | null } = {},
): EvoltScanWithTrend[] {
  const asc = sortScansAsc(scans);
  const first = options.first ?? asc[0] ?? null;
  return asc.map((scan, i) => {
    const prev = i > 0 ? asc[i - 1]! : (options.previousOfOldest ?? null);
    return {
      ...scan,
      fat_mass_kg: fatMassKg(scan),
      change_from_previous: prev ? diffScans(scan, prev) : null,
      change_from_first: first && first.id !== scan.id ? diffScans(scan, first) : null,
    };
  });
}

/** 變化的簡短描述，例如「體重 -1.2 kg、體脂率 -0.8 %、骨骼肌 +0.3 kg」。 */
export function formatDelta(delta: MetricDelta, metrics: readonly TrendMetric[] = TREND_METRICS): string {
  const parts: string[] = [];
  for (const m of metrics) {
    const v = delta[m];
    if (v == null) continue;
    parts.push(`${TREND_LABELS[m]} ${fmtSigned(v, 2)} ${TREND_UNITS[m]}`);
  }
  return parts.length > 0 ? parts.join("、") : "無可比較的指標";
}

const KEY_METRICS: readonly TrendMetric[] = ["weight_kg", "body_fat_pct", "skeletal_muscle_kg"];

export function formatScanLine(s: EvoltScanWithTrend): string {
  const parts = [`體重 ${fmt(s.weight_kg, 2)} kg`];
  if (s.body_fat_pct != null) parts.push(`體脂 ${fmt(s.body_fat_pct, 2)}%`);
  if (s.skeletal_muscle_kg != null) parts.push(`骨骼肌 ${fmt(s.skeletal_muscle_kg, 2)} kg`);
  if (s.lean_body_mass_kg != null) parts.push(`去脂 ${fmt(s.lean_body_mass_kg, 2)} kg`);
  if (s.bmr_kcal != null) parts.push(`BMR ${fmt(s.bmr_kcal, 0)}`);
  if (s.tee_kcal != null) parts.push(`TEE ${fmt(s.tee_kcal, 0)}`);
  let line = `#${s.id} ${s.scan_date}｜${parts.join("｜")}`;
  if (s.change_from_previous) {
    line += `\n   ↳ 較前次（${s.change_from_previous.days} 天）：${formatDelta(s.change_from_previous.delta, KEY_METRICS)}`;
  }
  if (s.change_from_first) {
    line += `\n   ↳ 較首筆（${s.change_from_first.from_date}）：${formatDelta(s.change_from_first.delta, KEY_METRICS)}`;
  }
  return line;
}

export interface TrendSummary {
  scan_count: number;
  first: { id: number; scan_date: string } | null;
  latest: { id: number; scan_date: string } | null;
  days: number;
  total_change: MetricDelta | null;
  highlights: string[];
}

/** 首筆 → 最新一筆的整體趨勢與重點解讀。 */
export function summarizeTrend(scans: readonly EvoltScan[], first?: EvoltScan | null): TrendSummary {
  const asc = sortScansAsc(scans);
  const latest = asc[asc.length - 1] ?? null;
  const base = first ?? asc[0] ?? null;
  if (!latest || !base || latest.id === base.id) {
    return {
      scan_count: asc.length,
      first: base ? { id: base.id, scan_date: base.scan_date } : null,
      latest: latest ? { id: latest.id, scan_date: latest.scan_date } : null,
      days: 0,
      total_change: null,
      highlights: asc.length > 0 ? ["Only one scan so far — scan again to see a trend"] : [],
    };
  }
  const change = diffScans(latest, base);
  const d = change.delta;
  const highlights: string[] = [];
  if (d.fat_mass_kg != null && d.skeletal_muscle_kg != null) {
    if (d.fat_mass_kg < 0 && d.skeletal_muscle_kg >= 0) highlights.push("Losing fat while maintaining/gaining muscle 💪");
    else if (d.fat_mass_kg > 0 && d.skeletal_muscle_kg > 0) highlights.push("Bulking: muscle and fat both increasing");
    else if (d.skeletal_muscle_kg < 0) highlights.push("Skeletal muscle is dropping — watch protein intake and training volume");
  }
  if (d.weight_kg != null && change.days >= 7) {
    const perWeek = round((d.weight_kg / change.days) * 7, 2);
    highlights.push(`Average weekly weight change: ${fmtSigned(perWeek, 2)} kg`);
  }
  return {
    scan_count: asc.length,
    first: { id: base.id, scan_date: base.scan_date },
    latest: { id: latest.id, scan_date: latest.scan_date },
    days: change.days,
    total_change: d,
    highlights,
  };
}
