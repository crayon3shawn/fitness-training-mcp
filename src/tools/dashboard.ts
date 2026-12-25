import { z } from "zod";
import { todayIn, weekOf } from "../domain/dates";
import { summarizeTrend, sortScansAsc, type TrendSummary } from "../domain/evolt";
import { fmt, fmtSigned } from "../domain/format";
import { formatGoalLine, type GoalWithProgress } from "../domain/goals";
import { formatProgressLine, type DailyNutritionSummary } from "../domain/nutrition";
import { MACRO_KEYS, type EvoltScan } from "../domain/types";
import { buildWeekCheckin, formatWeekCheckin, type WeekCheckin } from "../domain/workouts";
import { DASHBOARD_URI, MCP_APP_MIME, renderDashboardHtml } from "../ui/dashboard-html";
import { dailySummary } from "./diet";
import { goalsWithProgress } from "./goals";
import { defineTool, type ToolContext, type ToolResult } from "./registry";
import { optionalDate } from "./schemas";

/** 趨勢圖最多顯示的量測筆數。 */
export const DASHBOARD_SCAN_LIMIT = 12;
/** 儀表板最多顯示的進行中目標數。 */
export const DASHBOARD_GOAL_LIMIT = 8;

export interface DashboardData {
  date: string;
  timezone: string;
  generated_at: string;
  nutrition: DailyNutritionSummary;
  week: WeekCheckin;
  evolt: {
    scans: Pick<EvoltScan, "id" | "scan_date" | "weight_kg" | "body_fat_pct" | "skeletal_muscle_kg" | "lean_body_mass_kg">[];
    trend: TrendSummary;
  };
  /** 進行中的健身目標（含進度）。 */
  goals: GoalWithProgress[];
}

export async function buildDashboardData(ctx: ToolContext, date?: string): Promise<DashboardData> {
  const now = ctx.now();
  const today = todayIn(ctx.timeZone, now);
  const day = date ?? today;
  const week = weekOf(day);
  const [nutrition, weekLogs, scansDesc, first, activeGoals] = await Promise.all([
    dailySummary(ctx, day),
    ctx.repo.listWorkouts({ start_date: week.start, end_date: week.end, limit: 100 }),
    ctx.repo.listEvoltScans({ end_date: day, limit: DASHBOARD_SCAN_LIMIT }),
    ctx.repo.firstEvoltScan(),
    ctx.repo.listGoals({ status: "active", limit: DASHBOARD_GOAL_LIMIT }),
  ]);
  // 檢視過去日期時，目標的 Evolt 數值與剩餘天數也以該日為準
  const goals = await goalsWithProgress(ctx, activeGoals, day);
  const scans = sortScansAsc(scansDesc).map((s) => ({
    id: s.id,
    scan_date: s.scan_date,
    weight_kg: s.weight_kg,
    body_fat_pct: s.body_fat_pct,
    skeletal_muscle_kg: s.skeletal_muscle_kg,
    lean_body_mass_kg: s.lean_body_mass_kg,
  }));
  return {
    date: day,
    timezone: ctx.timeZone,
    generated_at: now.toISOString(),
    nutrition,
    week: buildWeekCheckin(day, today, weekLogs),
    evolt: {
      scans,
      trend: summarizeTrend(scansDesc, first && first.scan_date <= day ? first : null),
    },
    goals,
  };
}

export function formatDashboardText(d: DashboardData): string {
  const n = d.nutrition;
  const lines = [`💪 健身總覽｜${d.date}${n.is_today ? "（今天）" : ""}`, ""];
  for (const k of MACRO_KEYS) lines.push(`• ${formatProgressLine(k, n.progress[k])}`);
  lines.push(
    `• 餐點 ${n.log_count} 筆｜肌酸 ${n.supplements.creatine_logged ? "已記錄 ✅" : "未記錄"}`,
    "",
    `📆 ${formatWeekCheckin(d.week)}`,
  );
  const latest = d.evolt.scans[d.evolt.scans.length - 1];
  if (latest) {
    const t = d.evolt.trend.total_change;
    let evolt = `🧬 最新 Evolt（${latest.scan_date}）：體重 ${fmt(latest.weight_kg, 2)} kg`;
    if (latest.body_fat_pct != null) evolt += `｜體脂 ${fmt(latest.body_fat_pct, 2)}%`;
    if (latest.skeletal_muscle_kg != null) evolt += `｜骨骼肌 ${fmt(latest.skeletal_muscle_kg, 2)} kg`;
    lines.push("", evolt);
    if (t && t.weight_kg != null) lines.push(`   較首筆：體重 ${fmtSigned(t.weight_kg, 2)} kg`);
  } else {
    lines.push("", "🧬 尚無 Evolt 量測紀錄");
  }
  if (d.goals.length > 0) {
    lines.push("", `🎯 進行中目標 ${d.goals.length} 個`, ...d.goals.map((g) => `• ${formatGoalLine(g)}`));
  }
  if (n.reminders.length > 0) lines.push("", ...n.reminders.map((r) => `🔔 ${r}`));
  return lines.join("\n");
}

export const DASHBOARD_UI_META = {
  ui: { resourceUri: DASHBOARD_URI },
  // 舊版 MCP Apps 草案使用的扁平鍵，保留以相容較舊的 host
  "ui/resourceUri": DASHBOARD_URI,
};

export const getFitnessDashboard = defineTool({
  name: "get_fitness_dashboard",
  title: "健身總覽儀表板",
  description:
    "顯示健身總覽互動卡片（ui://fitness-dashboard）：今日熱量／三大營養素進度條、今日餐點明細、本週訓練打卡、" +
    "Evolt 體重／體脂率／骨骼肌趨勢圖、進行中健身目標的進度條。同時回傳文字摘要。embed_html=true 時會額外內嵌完整 HTML（供不支援 MCP Apps 的 client）。",
  inputSchema: z.object({
    date: optionalDate("檢視日期 YYYY-MM-DD，預設今天"),
    embed_html: z.boolean().default(false).describe("是否在結果中內嵌完整 HTML 卡片（預設 false）"),
  }),
  annotations: { title: "健身總覽儀表板", readOnlyHint: true, openWorldHint: false },
  _meta: DASHBOARD_UI_META,
  async handler({ date, embed_html }, ctx): Promise<ToolResult> {
    const data = await buildDashboardData(ctx, date);
    const result: ToolResult = {
      content: [{ type: "text", text: formatDashboardText(data) }],
      structuredContent: data as unknown as Record<string, unknown>,
      _meta: DASHBOARD_UI_META,
    };
    if (embed_html) {
      result.content.push({
        type: "resource",
        resource: { uri: DASHBOARD_URI, mimeType: MCP_APP_MIME, text: renderDashboardHtml(data) },
      });
    }
    return result;
  },
});
