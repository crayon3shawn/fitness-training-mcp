import { z } from "zod";
import { todayIn, weekOf } from "../domain/dates";
import { summarizeTrend, sortScansAsc, type TrendSummary } from "../domain/evolt";
import { fmt, fmtSigned } from "../domain/format";
import { formatGoalLine, type GoalWithProgress } from "../domain/goals";
import { formatProgressLine, type DailyNutritionSummary } from "../domain/nutrition";
import { MACRO_KEYS, type EvoltScan } from "../domain/types";
import { buildGlance, type Glance } from "../domain/glance";
import { buildWeekCheckin, formatWeekCheckin, type WeekCheckin } from "../domain/workouts";
import { DASHBOARD_URI, MCP_APP_MIME, renderDashboardHtml } from "../ui/dashboard-html";
import { dailySummary } from "./diet";
import { goalsWithProgress } from "./goals";
import { defineTool, type TimeZoneSource, type ToolContext, type ToolResult } from "./registry";
import { optionalDate, timezoneOverrideSchema } from "./schemas";

/** 趨勢圖最多顯示的量測筆數。 */
export const DASHBOARD_SCAN_LIMIT = 12;
/** 儀表板最多顯示的進行中目標數。 */
export const DASHBOARD_GOAL_LIMIT = 8;

/** 儀表板可個別顯示的區塊。 */
export const DASHBOARD_SECTIONS = ["nutrition", "workouts", "goals", "evolt"] as const;
export type DashboardSection = (typeof DASHBOARD_SECTIONS)[number];
export const DASHBOARD_VIEWS = ["all", ...DASHBOARD_SECTIONS] as const;
export type DashboardView = (typeof DASHBOARD_VIEWS)[number];

export const SECTION_LABELS: Record<DashboardSection, string> = {
  nutrition: "Nutrition + Meals",
  workouts: "Weekly Workouts",
  goals: "Fitness Goals",
  evolt: "Evolt Body Composition",
};

/** 單一區塊時的標題（全部時為「健身總覽」）。 */
const SECTION_TITLES: Record<DashboardSection, string> = {
  nutrition: "🍽️ Today's Nutrition",
  workouts: "🏋️ This Week's Training",
  goals: "🎯 Fitness Goals",
  evolt: "🧬 Evolt Body Composition",
};

/**
 * 依 view / sections 決定要顯示的區塊（固定依 DASHBOARD_SECTIONS 順序、去重）。
 * sections 有值時優先於 view；兩者皆未提供時為全部。
 */
export function resolveSections(view: DashboardView = "all", sections?: readonly DashboardSection[]): DashboardSection[] {
  const wanted = new Set<DashboardSection>(
    sections && sections.length > 0 ? sections : view === "all" ? DASHBOARD_SECTIONS : [view],
  );
  return DASHBOARD_SECTIONS.filter((s) => wanted.has(s));
}

export function dashboardTitle(sections: readonly DashboardSection[]): string {
  if (sections.length === 1) return SECTION_TITLES[sections[0]!];
  if (sections.length === DASHBOARD_SECTIONS.length) return "💪 Fitness Overview";
  return `💪 Fitness Summary (${sections.map((s) => SECTION_LABELS[s]).join(" · ")})`;
}

export interface DashboardData {
  date: string;
  timezone: string;
  timezone_source: TimeZoneSource;
  generated_at: string;
  /** 實際要顯示的區塊；HTML 卡片與文字摘要只渲染這些。 */
  sections: DashboardSection[];
  /** 請求的 view（提供 sections 時為 "custom"）。 */
  view: DashboardView | "custom";
  /** 卡片／摘要標題。 */
  title: string;
  /** 該日是否為（設定時區的）今天。 */
  is_today: boolean;
  nutrition?: DailyNutritionSummary;
  week?: WeekCheckin;
  evolt?: {
    scans: Pick<EvoltScan, "id" | "scan_date" | "weight_kg" | "body_fat_pct" | "skeletal_muscle_kg" | "lean_body_mass_kg">[];
    trend: TrendSummary;
  };
  /** 進行中的健身目標（含進度）。 */
  goals?: GoalWithProgress[];
  /** Slim in-chat card content (≤3 stats, short next-up list, link to /dashboard). */
  glance?: Glance;
}

export interface DashboardOptions {
  date?: string;
  view?: DashboardView;
  sections?: readonly DashboardSection[];
}

/** 只查詢被要求的區塊所需的資料。 */
export async function buildDashboardData(ctx: ToolContext, opts: DashboardOptions = {}): Promise<DashboardData> {
  const { date, view = "all", sections: requested } = opts;
  const sections = resolveSections(view, requested);
  const want = (s: DashboardSection) => sections.includes(s);
  const now = ctx.now();
  const today = todayIn(ctx.timeZone, now);
  const day = date ?? today;
  const data: DashboardData = {
    date: day,
    timezone: ctx.timeZone,
    timezone_source: ctx.timeZoneSource,
    generated_at: now.toISOString(),
    sections,
    view: requested && requested.length > 0 ? "custom" : view,
    title: dashboardTitle(sections),
    is_today: day === today,
  };

  const tasks: Promise<void>[] = [];
  if (want("nutrition")) {
    tasks.push(dailySummary(ctx, day).then((n) => void (data.nutrition = n)));
  }
  if (want("workouts")) {
    const week = weekOf(day);
    tasks.push(
      ctx.repo
        .listWorkouts({ start_date: week.start, end_date: week.end, limit: 100 })
        .then((logs) => void (data.week = buildWeekCheckin(day, today, logs))),
    );
  }
  if (want("evolt")) {
    tasks.push(
      Promise.all([ctx.repo.listEvoltScans({ end_date: day, limit: DASHBOARD_SCAN_LIMIT }), ctx.repo.firstEvoltScan()]).then(
        ([scansDesc, first]) => {
          data.evolt = {
            scans: sortScansAsc(scansDesc).map((s) => ({
              id: s.id,
              scan_date: s.scan_date,
              weight_kg: s.weight_kg,
              body_fat_pct: s.body_fat_pct,
              skeletal_muscle_kg: s.skeletal_muscle_kg,
              lean_body_mass_kg: s.lean_body_mass_kg,
            })),
            trend: summarizeTrend(scansDesc, first && first.scan_date <= day ? first : null),
          };
        },
      ),
    );
  }
  if (want("goals")) {
    tasks.push(
      ctx.repo
        .listGoals({ status: "active", limit: DASHBOARD_GOAL_LIMIT })
        // 檢視過去日期時，目標的 Evolt 數值與剩餘天數也以該日為準
        .then((active) => goalsWithProgress(ctx, active, day))
        .then((g) => void (data.goals = g)),
    );
  }
  await Promise.all(tasks);
  data.glance = buildGlance({ ...data, dashboardUrl: ctx.dashboardUrl ?? null });
  return data;
}

function nutritionLines(n: DailyNutritionSummary): string[] {
  const lines = MACRO_KEYS.map((k) => `• ${formatProgressLine(k, n.progress[k])}`);
  lines.push(`• Meals: ${n.log_count} logged | Creatine: ${n.supplements.creatine_logged ? "logged ✅" : "not logged"}`);
  for (const g of n.meals) {
    lines.push(`   ${g.label}: ${g.items.map((it) => `${it.item}${it.is_estimated ? " (est.)" : ""}`).join(", ")}`);
  }
  return lines;
}

function evoltLines(e: NonNullable<DashboardData["evolt"]>): string[] {
  const latest = e.scans[e.scans.length - 1];
  if (!latest) return ["🧬 No Evolt scans yet"];
  let line = `🧬 Latest Evolt (${latest.scan_date}): weight ${fmt(latest.weight_kg, 2)} kg`;
  if (latest.body_fat_pct != null) line += ` | body fat ${fmt(latest.body_fat_pct, 2)}%`;
  if (latest.skeletal_muscle_kg != null) line += ` | skeletal muscle ${fmt(latest.skeletal_muscle_kg, 2)} kg`;
  const lines = [line];
  const t = e.trend.total_change;
  if (t && t.weight_kg != null) lines.push(`   Since first scan: weight ${fmtSigned(t.weight_kg, 2)} kg`);
  if (e.trend.highlights.length > 0) lines.push(...e.trend.highlights.map((h) => `   • ${h}`));
  return lines;
}

/** 文字摘要：只包含 sections 指定的區塊。 */
export function formatDashboardText(d: DashboardData): string {
  const blocks: string[][] = [[`${d.title} | ${d.date}${d.is_today ? " (today)" : ""}`]];
  for (const section of d.sections) {
    if (section === "nutrition" && d.nutrition) {
      const n = d.nutrition;
      const block = nutritionLines(n);
      if (n.reminders.length > 0) block.push("", ...n.reminders.map((r) => `🔔 ${r}`));
      blocks.push(block);
    } else if (section === "workouts" && d.week) {
      blocks.push([`📆 ${formatWeekCheckin(d.week)}`]);
    } else if (section === "goals" && d.goals) {
      blocks.push(
        d.goals.length > 0
          ? [`🎯 Active goals: ${d.goals.length}`, ...d.goals.map((g) => `• ${formatGoalLine(g)}`)]
          : ["🎯 No active fitness goals yet (add one with create_fitness_goal)"],
      );
    } else if (section === "evolt" && d.evolt) {
      blocks.push(evoltLines(d.evolt));
    }
  }
  return blocks.map((b) => b.join("\n")).join("\n\n");
}

export const DASHBOARD_UI_META = {
  ui: { resourceUri: DASHBOARD_URI },
  // 舊版 MCP Apps 草案使用的扁平鍵，保留以相容較舊的 host
  "ui/resourceUri": DASHBOARD_URI,
};

const sectionSchema = z.enum(DASHBOARD_SECTIONS, {
  error: `區塊必須是 ${DASHBOARD_SECTIONS.join(" / ")} 其中之一`,
});

export const getFitnessDashboard = defineTool({
  name: "get_fitness_dashboard",
  title: "健身卡片（可選主題）",
  description:
    "顯示健身互動卡片（ui://fitness-dashboard）＋文字摘要，可只顯示需要的主題卡片。請依使用者的問題選 view，不要預設每次都用 all：\n" +
    "• view=\"nutrition\"：今日熱量／三大營養素進度條＋提醒＋餐點明細（記完餐、問今天吃多少／還能吃多少時用）\n" +
    "• view=\"workouts\"：本週（週一～週日）訓練打卡（問這週練了幾天時用）\n" +
    "• view=\"goals\"：進行中健身目標的進度條（問目標進度時用）\n" +
    "• view=\"evolt\"：Evolt 體重／體脂率／骨骼肌趨勢圖（問體組成、體重變化時用）\n" +
    "• view=\"all\"：整張總覽，只在使用者要求「總覽／全部／整體狀況」時用\n" +
    "需要組合時改用 sections 陣列（例如 [\"nutrition\",\"goals\"]），sections 優先於 view。" +
    "文字摘要也只包含被選的區塊。embed_html=true 時會額外內嵌完整 HTML（供不支援 MCP Apps 的 client）。",
  inputSchema: z.object({
    view: z
      .enum(DASHBOARD_VIEWS, { error: `view 必須是 ${DASHBOARD_VIEWS.join(" / ")} 其中之一` })
      .default("all")
      .describe("要顯示的主題卡片：all / nutrition / workouts / goals / evolt（預設 all，但請依問題選最相關的單一主題）"),
    sections: z
      .array(sectionSchema)
      .min(1, { message: "sections 至少要有一個區塊" })
      .max(DASHBOARD_SECTIONS.length)
      .refine((v) => new Set(v).size === v.length, { message: "sections 不可重複" })
      .optional()
      .describe("多選組合區塊，例如 [\"nutrition\",\"goals\"]；提供時優先於 view"),
    date: optionalDate("檢視日期 YYYY-MM-DD，預設今天"),
    timezone: timezoneOverrideSchema,
    embed_html: z.boolean().default(false).describe("是否在結果中內嵌完整 HTML 卡片（預設 false）"),
  }),
  timezoneOverride: true,
  annotations: { title: "Fitness Dashboard", readOnlyHint: true, openWorldHint: false },
  _meta: DASHBOARD_UI_META,
  async handler({ date, view, sections, embed_html }, ctx): Promise<ToolResult> {
    const data = await buildDashboardData(ctx, { date, view, sections });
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
