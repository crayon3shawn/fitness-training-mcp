import { z } from "zod";
import { todayIn } from "../domain/dates";
import { fmt } from "../domain/format";
import {
  EVOLT_GOAL_METRICS,
  evoltMetricLabel,
  evoltMetricUnit,
  formatGoalLine,
  GOAL_CATEGORIES,
  GOAL_CATEGORY_LABELS,
  GOAL_DIRECTIONS,
  GOAL_STATUS_LABELS,
  GOAL_STATUSES,
  isEvoltMetric,
  sortGoals,
  withProgress,
  type FitnessGoal,
  type GoalWithProgress,
} from "../domain/goals";
import type { GoalPatch } from "../db/repo";
import { defineTool, textResult, ToolUserError, type ToolContext } from "./registry";
import { dateSchema, idSchema, limitSchema, timezoneOverrideSchema } from "./schemas";

const titleSchema = z
  .string({ error: "title 必須是字串" })
  .trim()
  .min(1, { message: "目標名稱不可為空" })
  .max(100, { message: "目標名稱最多 100 字" });

const categorySchema = z.enum(GOAL_CATEGORIES, {
  error: `分類必須是 ${GOAL_CATEGORIES.join(" / ")} 其中之一`,
});

const directionSchema = z.enum(GOAL_DIRECTIONS, {
  error: `方向必須是 ${GOAL_DIRECTIONS.join(" / ")} 其中之一`,
});

const statusSchema = z.enum(GOAL_STATUSES, {
  error: `狀態必須是 ${GOAL_STATUSES.join(" / ")} 其中之一`,
});

const metricKeySchema = z
  .string({ error: "metric_key 必須是字串" })
  .trim()
  .regex(/^[a-z][a-z0-9_]{0,49}$/, { message: "metric_key 只能使用小寫英文、數字與底線，例如 body_fat_pct" });

const valueSchema = (label: string) =>
  z
    .number({ error: `${label}必須是數字` })
    .finite({ message: `${label}必須是有限數字` })
    .min(-1_000_000, { message: `${label}超出範圍` })
    .max(1_000_000, { message: `${label}超出範圍` });

const unitSchema = z.string({ error: "unit 必須是字串" }).trim().min(1, { message: "單位不可為空字串" }).max(20, { message: "單位最多 20 字" });

const goalNotesSchema = z.string().trim().max(500, { message: "備註最多 500 字" });

const METRIC_DESC =
  `追蹤的指標代碼（選填）。設為 ${EVOLT_GOAL_METRICS.join(" / ")} 時，目前數值會自動取自最新的 Evolt 量測；` +
  "其他代碼（例如 bench_press_1rm）則使用手動填寫的 current_value。";

function evoltHint(metric: string | null | undefined): string {
  return isEvoltMetric(metric) ? `（${evoltMetricLabel(metric)}，自動連動 Evolt）` : "";
}

/** 為目標計算進度；asOf 指定時只採用該日（含）之前的 Evolt 量測。 */
export async function goalsWithProgress(ctx: ToolContext, goals: FitnessGoal[], asOf?: string): Promise<GoalWithProgress[]> {
  const today = todayIn(ctx.timeZone, ctx.now());
  const needEvolt = goals.some((g) => isEvoltMetric(g.metric_key));
  const readings = needEvolt ? await ctx.repo.latestEvoltReadings(asOf) : {};
  return goals.map((g) => withProgress(g, readings, asOf ?? today));
}

async function oneWithProgress(ctx: ToolContext, goal: FitnessGoal): Promise<GoalWithProgress> {
  const [g] = await goalsWithProgress(ctx, [goal]);
  return g!;
}

function achievedHint(g: GoalWithProgress): string[] {
  return g.target_met && g.status === "active"
    ? ["", `🎉 目前數值已達成目標！可用 update_fitness_goal（id=${g.id}, status="achieved"）標記為已達成。`]
    : [];
}

export const createFitnessGoal = defineTool({
  name: "create_fitness_goal",
  title: "新增健身目標",
  description:
    "新增一個健身目標，例如「體脂率降到 15%」「深蹲 1RM 達到 140 kg」「每週訓練 4 次」。" +
    "分類：body_comp（體態）/ strength（肌力）/ habit（習慣）/ nutrition（飲食）/ other。" +
    "方向：increase（越高越好）/ decrease（越低越好）/ reach（達到特定值，預設）。" +
    `metric_key 設為 Evolt 指標（${EVOLT_GOAL_METRICS.join("、")}）時，未提供 start_value 會自動以最新 Evolt 數值作為起始值，單位也會自動帶入。`,
  inputSchema: z.object({
    title: titleSchema.describe("目標名稱，例如「體脂率降到 15%」"),
    category: categorySchema.default("other").describe("分類（預設 other）"),
    metric_key: metricKeySchema.optional().describe(METRIC_DESC),
    start_value: valueSchema("起始值").optional().describe("起始值（選填；用於計算進度百分比）"),
    current_value: valueSchema("目前值").optional().describe("目前值（選填；綁定 Evolt 指標時以 Evolt 數值為準）"),
    target_value: valueSchema("目標值").optional().describe("目標值（選填）"),
    unit: unitSchema.optional().describe("單位，例如 kg、%、下、次/週"),
    direction: directionSchema.default("reach").describe("方向（預設 reach）"),
    target_date: dateSchema.optional().describe("目標日期 YYYY-MM-DD（選填）"),
    status: statusSchema.default("active").describe("狀態（預設 active）"),
    notes: goalNotesSchema.optional().describe("備註（選填）"),
  }),
  annotations: { title: "新增健身目標", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  async handler(args, ctx) {
    let { start_value, unit } = args;
    let autoStart: string | null = null;
    if (isEvoltMetric(args.metric_key)) {
      unit ??= evoltMetricUnit(args.metric_key);
      if (start_value === undefined) {
        const reading = (await ctx.repo.latestEvoltReadings())[args.metric_key];
        if (reading) {
          start_value = reading.value;
          autoStart = `起始值自動帶入 Evolt ${reading.scan_date} 的${evoltMetricLabel(args.metric_key)} ${fmt(reading.value, 2)} ${unit}`;
        }
      }
    }
    const goal = await ctx.repo.insertGoal({ ...args, start_value, unit });
    const g = await oneWithProgress(ctx, goal);
    const lines = [`✅ 已新增健身目標${evoltHint(g.metric_key)}`, formatGoalLine(g)];
    if (autoStart) lines.push(`ℹ️ ${autoStart}`);
    if (g.target_value == null) lines.push("💡 尚未設定 target_value，補上後就能計算進度百分比。");
    lines.push(...achievedHint(g));
    return textResult(lines.join("\n"), { goal: g });
  },
});

export const listFitnessGoals = defineTool({
  name: "list_fitness_goals",
  title: "列出健身目標",
  description:
    "列出健身目標（進行中優先，再依目標日期排序），可依 status、category 篩選。每個目標自動計算 progress_pct（0～100）、" +
    "距離目標差距與剩餘天數；綁定 Evolt 指標的目標會以最新 Evolt 數值為目前值，並以 current_source=\"evolt\" 標示來源。" +
    "只想看進行中目標的進度條卡片時，可改用 get_fitness_dashboard 搭配 view=\"goals\"。",
  inputSchema: z.object({
    status: statusSchema.optional().describe("只看特定狀態（預設全部）"),
    category: categorySchema.optional().describe("只看特定分類"),
    limit: limitSchema(50, 200),
    timezone: timezoneOverrideSchema,
  }),
  timezoneOverride: true,
  annotations: { title: "列出健身目標", readOnlyHint: true, openWorldHint: false },
  async handler(args, ctx) {
    const goals = sortGoals(await goalsWithProgress(ctx, await ctx.repo.listGoals(args)));
    const filters: string[] = [];
    if (args.status) filters.push(GOAL_STATUS_LABELS[args.status]);
    if (args.category) filters.push(GOAL_CATEGORY_LABELS[args.category]);
    const scope = filters.length > 0 ? `（${filters.join("・")}）` : "";
    if (goals.length === 0) {
      return textResult(`📭 目前沒有符合條件的健身目標${scope}。可用 create_fitness_goal 新增。`, { count: 0, goals: [] });
    }
    const active = goals.filter((g) => g.status === "active").length;
    const lines = [`🎯 健身目標 ${goals.length} 個${scope}，進行中 ${active} 個`, "", ...goals.map(formatGoalLine)];
    const reached = goals.filter((g) => g.status === "active" && g.target_met);
    if (reached.length > 0) {
      lines.push("", `🎉 已達成但仍標記為進行中：${reached.map((g) => `#${g.id}`).join("、")}（可用 update_fitness_goal 改為 achieved）`);
    }
    return textResult(lines.join("\n"), { count: goals.length, goals });
  },
});

export const updateFitnessGoal = defineTool({
  name: "update_fitness_goal",
  title: "更新健身目標",
  description:
    "依 id 更新健身目標：進度（current_value）、目標值、起始值、狀態（active/achieved/paused/dropped）、目標日期、備註等，只需提供要改的欄位。" +
    "metric_key、start_value、current_value、target_value、unit、target_date、notes 可傳 null 清除。",
  inputSchema: z
    .object({
      id: idSchema,
      title: titleSchema.optional().describe("目標名稱"),
      category: categorySchema.optional().describe("分類"),
      metric_key: metricKeySchema.nullable().optional().describe(METRIC_DESC + " 傳 null 取消綁定。"),
      start_value: valueSchema("起始值").nullable().optional().describe("起始值"),
      current_value: valueSchema("目前值").nullable().optional().describe("目前值（手動更新進度）"),
      target_value: valueSchema("目標值").nullable().optional().describe("目標值"),
      unit: unitSchema.nullable().optional().describe("單位"),
      direction: directionSchema.optional().describe("方向"),
      target_date: dateSchema.nullable().optional().describe("目標日期 YYYY-MM-DD"),
      status: statusSchema.optional().describe("狀態"),
      notes: goalNotesSchema.nullable().optional().describe("備註"),
    })
    .refine((v) => Object.entries(v).some(([k, val]) => k !== "id" && val !== undefined), {
      message: "至少需提供一個要更新的欄位",
      path: ["id"],
    }),
  annotations: { title: "更新健身目標", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async handler({ id, ...patch }, ctx) {
    const before = await ctx.repo.getGoal(id);
    if (!before) throw new ToolUserError(`找不到 id=${id} 的健身目標`);
    const p: GoalPatch = patch;
    // 新綁定 Evolt 指標且目前沒有單位時，自動帶入單位
    if (isEvoltMetric(p.metric_key) && p.unit === undefined && before.unit == null) p.unit = evoltMetricUnit(p.metric_key);
    const updated = await ctx.repo.updateGoal(id, p);
    if (!updated) throw new ToolUserError(`找不到 id=${id} 的健身目標`);
    const g = await oneWithProgress(ctx, updated);
    const lines = [`✏️ 已更新健身目標${evoltHint(g.metric_key)}`, formatGoalLine(g)];
    if (before.status !== g.status) lines.push(`狀態：${GOAL_STATUS_LABELS[before.status]} → ${GOAL_STATUS_LABELS[g.status]}`);
    if (g.status === "achieved" && before.status !== "achieved") lines.push("🏆 恭喜達成目標！");
    if (patch.current_value !== undefined && g.current_source === "evolt") {
      lines.push("ℹ️ 此目標綁定 Evolt 指標，進度以最新 Evolt 量測為準；手動填寫的 current_value 僅在沒有 Evolt 數值時使用。");
    }
    lines.push(...achievedHint(g));
    return textResult(lines.join("\n"), { goal: g, previous: before });
  },
});

export const deleteFitnessGoal = defineTool({
  name: "delete_fitness_goal",
  title: "刪除健身目標",
  description: "依 id 刪除一個健身目標（id 可從 list_fitness_goals 取得）。若只是暫停或放棄，建議改用 update_fitness_goal 調整狀態以保留紀錄。",
  inputSchema: z.object({ id: idSchema }),
  annotations: { title: "刪除健身目標", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async handler({ id }, ctx) {
    const deleted = await ctx.repo.deleteGoal(id);
    if (!deleted) throw new ToolUserError(`找不到 id=${id} 的健身目標`);
    return textResult(`🗑️ 已刪除健身目標 #${deleted.id}（${deleted.title}）`, { deleted });
  },
});

export const goalTools = [createFitnessGoal, listFitnessGoals, updateFitnessGoal, deleteFitnessGoal];
