import { z } from "zod";
import { addDays, todayIn, weekOf } from "../domain/dates";
import { buildWeekCheckin, computeWorkoutStats, formatWeekCheckin, formatWorkoutLine } from "../domain/workouts";
import { defineTool, textResult, ToolUserError } from "./registry";
import { checkRange, idSchema, limitSchema, notesSchema, optionalDate, rangeError, timezoneOverrideSchema } from "./schemas";

const splitNameSchema = z
  .string({ error: "split_name 必須是字串" })
  .trim()
  .min(1, { message: "訓練分類不可為空" })
  .max(50, { message: "訓練分類最多 50 字" });

export const logWorkout = defineTool({
  name: "log_workout",
  title: "記錄訓練",
  description:
    "記錄一次訓練（輕量紀錄，不含逐組重量）：分類（例如 推、拉、腿、上肢、下肢、有氧）、時長、RPE 1-10。未提供日期時預設今天。",
  inputSchema: z.object({
    workout_date: optionalDate("訓練日期 YYYY-MM-DD，預設今天"),
    split_name: splitNameSchema.describe("訓練分類，例如 推 / 拉 / 腿 / 上肢 / 下肢 / 全身 / 有氧"),
    duration_min: z
      .number({ error: "時長必須是數字" })
      .int({ message: "時長請填整數分鐘" })
      .min(1, { message: "時長至少 1 分鐘" })
      .max(600, { message: "時長最多 600 分鐘" })
      .optional()
      .describe("訓練時長（分鐘）"),
    rpe: z
      .number({ error: "RPE 必須是數字" })
      .min(1, { message: "RPE 需介於 1-10" })
      .max(10, { message: "RPE 需介於 1-10" })
      .optional()
      .describe("自覺強度 RPE 1-10（可含 .5）"),
    notes: notesSchema,
    timezone: timezoneOverrideSchema,
  }),
  timezoneOverride: true,
  annotations: { title: "記錄訓練", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  async handler(args, ctx) {
    const today = todayIn(ctx.timeZone, ctx.now());
    const workout_date = args.workout_date ?? today;
    const workout = await ctx.repo.insertWorkout({ ...args, workout_date });
    const week = weekOf(workout_date);
    const weekLogs = await ctx.repo.listWorkouts({ start_date: week.start, end_date: week.end, limit: 100 });
    const checkin = buildWeekCheckin(workout_date, today, weekLogs);
    const text = [`✅ 已記錄訓練 ${formatWorkoutLine(workout)}`, "", `📆 ${formatWeekCheckin(checkin)}`].join("\n");
    return textResult(text, { workout, week: checkin });
  },
});

export const listWorkouts = defineTool({
  name: "list_workouts",
  title: "列出訓練紀錄",
  description: "列出訓練紀錄（由新到舊），附次數、總時長、平均 RPE 與各分類次數統計。未指定區間時預設最近 28 天。只想看本週打卡卡片時，可改用 get_fitness_dashboard 搭配 view=\"workouts\"。",
  inputSchema: z
    .object({
      start_date: optionalDate("區間起日 YYYY-MM-DD"),
      end_date: optionalDate("區間迄日 YYYY-MM-DD"),
      split_name: splitNameSchema.optional().describe("只看特定訓練分類"),
      limit: limitSchema(30, 200),
      timezone: timezoneOverrideSchema,
    })
    .refine(checkRange, rangeError),
  timezoneOverride: true,
  annotations: { title: "列出訓練紀錄", readOnlyHint: true, openWorldHint: false },
  async handler(args, ctx) {
    const today = todayIn(ctx.timeZone, ctx.now());
    let { start_date, end_date } = args;
    if (!start_date && !end_date) {
      start_date = addDays(today, -27);
      end_date = today;
    }
    const logs = await ctx.repo.listWorkouts({ start_date, end_date, split_name: args.split_name, limit: args.limit });
    const stats = computeWorkoutStats(logs);
    const range = `${start_date ?? "最早"} ～ ${end_date ?? "最新"}`;
    if (logs.length === 0) {
      return textResult(`📭 ${range} 沒有訓練紀錄。`, { range: { start_date, end_date }, workouts: [], stats });
    }
    const lines = [
      `🏋️ 訓練紀錄 ${range}：${stats.session_count} 次｜總時長 ${stats.total_minutes} 分鐘｜平均 RPE ${stats.avg_rpe ?? "—"}`,
      `分類：${stats.by_split.map((s) => `${s.split_name}×${s.count}`).join("、")}`,
      "",
      ...logs.map((l) => `• ${formatWorkoutLine(l)}`),
    ];
    if (logs.length >= args.limit) lines.push("", `（已達 limit=${args.limit} 上限，可能還有更多紀錄）`);
    return textResult(lines.join("\n"), { range: { start_date, end_date }, workouts: logs, stats });
  },
});

export const deleteWorkout = defineTool({
  name: "delete_workout",
  title: "刪除訓練紀錄",
  description: "依 id 刪除一筆訓練紀錄（id 可從 list_workouts 取得）。",
  inputSchema: z.object({ id: idSchema }),
  annotations: { title: "刪除訓練紀錄", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async handler({ id }, ctx) {
    const deleted = await ctx.repo.deleteWorkout(id);
    if (!deleted) throw new ToolUserError(`找不到 id=${id} 的訓練紀錄`);
    return textResult(`🗑️ 已刪除訓練紀錄 ${formatWorkoutLine(deleted)}`, { deleted });
  },
});

export const workoutTools = [logWorkout, listWorkouts, deleteWorkout];
