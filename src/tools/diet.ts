import { z } from "zod";
import { addDays, hourIn, todayIn } from "../domain/dates";
import { fmt } from "../domain/format";
import {
  buildDailySummary,
  formatDailySummary,
  formatMacros,
  formatProgressLine,
  macroCalorieCheck,
  sumMacros,
} from "../domain/nutrition";
import { MACRO_KEYS, MEAL_LABELS, type DietLog } from "../domain/types";
import { defineTool, textResult, ToolUserError, type ToolContext } from "./registry";
import {
  checkRange,
  dateSchema,
  idSchema,
  limitSchema,
  mealTypeSchema,
  nonNegative,
  notesSchema,
  optionalDate,
  positive,
  rangeError,
  timezoneOverrideSchema,
} from "./schemas";

export async function dailySummary(ctx: ToolContext, date?: string) {
  const now = ctx.now();
  const today = todayIn(ctx.timeZone, now);
  const day = date ?? today;
  const [logs, target] = await Promise.all([ctx.repo.dietLogsOn(day), ctx.repo.getTargetFor(day)]);
  return buildDailySummary({
    date: day,
    today,
    currentHour: hourIn(ctx.timeZone, now),
    logs,
    target: {
      kcal: target.kcal,
      protein_g: target.protein_g,
      carbs_g: target.carbs_g,
      fat_g: target.fat_g,
      effective_date: target.effective_date,
    },
  });
}

export const logMeal = defineTool({
  name: "log_meal",
  title: "記錄飲食",
  description:
    "記錄一筆飲食或補充品（一個品項一筆）。未提供日期時預設為今天（使用者設定的時區）。" +
    "肌酸等補充品請用 meal_type=supplement。營養素不確定時請估算並設 is_estimated=true。" +
    "回傳新紀錄 id 與當日累計達標進度。記完後若要顯示卡片，請用 get_fitness_dashboard 搭配 view=\"nutrition\"（只顯示今日營養＋餐點），不要開整張總覽。",
  inputSchema: z.object({
    log_date: optionalDate("日期 YYYY-MM-DD，預設今天"),
    meal_type: mealTypeSchema.describe("餐別：breakfast 早餐 / lunch 午餐 / dinner 晚餐 / snack 點心 / supplement 補充品"),
    item: z
      .string({ error: "item 必須是字串" })
      .trim()
      .min(1, { message: "品項名稱不可為空" })
      .max(200, { message: "品項名稱最多 200 字" })
      .describe("品項名稱，例如「雞胸肉便當」「肌酸 5g」"),
    kcal: nonNegative("熱量", 10000).describe("熱量 kcal"),
    carbs_g: nonNegative("碳水", 2000).default(0).describe("碳水化合物 g"),
    protein_g: nonNegative("蛋白質", 1000).default(0).describe("蛋白質 g"),
    fat_g: nonNegative("脂肪", 1000).default(0).describe("脂肪 g"),
    is_estimated: z.boolean().default(false).describe("營養素是否為估算值"),
    notes: notesSchema,
    timezone: timezoneOverrideSchema,
  }),
  timezoneOverride: true,
  annotations: { title: "記錄飲食", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  async handler(args, ctx) {
    const log_date = args.log_date ?? todayIn(ctx.timeZone, ctx.now());
    const log = await ctx.repo.insertDietLog({ ...args, log_date });
    const summary = await dailySummary(ctx, log_date);
    const lines = [
      `✅ 已記錄 #${log.id}｜${log.log_date} ${MEAL_LABELS[log.meal_type]}：${log.item}`,
      `   ${formatMacros(log)}${log.is_estimated ? "（估算）" : ""}`,
      "",
      `📊 ${log_date} 累計：`,
      ...MACRO_KEYS.map((k) => `• ${formatProgressLine(k, summary.progress[k])}`),
    ];
    if (summary.reminders.length > 0) lines.push("", ...summary.reminders.map((r) => `🔔 ${r}`));
    return textResult(lines.join("\n"), { log, daily: { totals: summary.totals, progress: summary.progress } });
  },
});

export const listDietLogs = defineTool({
  name: "list_diet_logs",
  title: "列出飲食紀錄",
  description:
    "列出飲食紀錄，依日期分組並附每日加總。可用 date 查單日，或用 start_date/end_date 查區間；" +
    "都不提供時預設最近 7 天。可再以 meal_type 篩選。",
  inputSchema: z
    .object({
      date: optionalDate("查詢單日 YYYY-MM-DD（與 start_date/end_date 擇一）"),
      start_date: optionalDate("區間起日 YYYY-MM-DD"),
      end_date: optionalDate("區間迄日 YYYY-MM-DD"),
      meal_type: mealTypeSchema.optional().describe("只看特定餐別"),
      limit: limitSchema(100, 500),
      timezone: timezoneOverrideSchema,
    })
    .refine(checkRange, rangeError)
    .refine((v) => !(v.date && (v.start_date || v.end_date)), {
      message: "date 與 start_date/end_date 請擇一使用",
      path: ["date"],
    }),
  timezoneOverride: true,
  annotations: { title: "列出飲食紀錄", readOnlyHint: true, openWorldHint: false },
  async handler(args, ctx) {
    const today = todayIn(ctx.timeZone, ctx.now());
    let start = args.start_date;
    let end = args.end_date;
    if (args.date) start = end = args.date;
    if (!start && !end) {
      start = addDays(today, -6);
      end = today;
    }
    const logs = await ctx.repo.listDietLogs({ start_date: start, end_date: end, meal_type: args.meal_type, limit: args.limit });
    const byDate = new Map<string, DietLog[]>();
    for (const l of logs) {
      const arr = byDate.get(l.log_date) ?? [];
      arr.push(l);
      byDate.set(l.log_date, arr);
    }
    const days = [...byDate.entries()].map(([date, items]) => ({ date, totals: sumMacros(items), items }));
    const rangeText = `${start ?? "最早"} ～ ${end ?? "最新"}${args.meal_type ? `（${MEAL_LABELS[args.meal_type]}）` : ""}`;
    if (logs.length === 0) {
      return textResult(`📭 ${rangeText} 沒有飲食紀錄。`, { range: { start_date: start, end_date: end }, count: 0, days: [] });
    }
    const lines = [`🍽️ 飲食紀錄 ${rangeText}，共 ${logs.length} 筆`];
    for (const d of days) {
      lines.push("", `📅 ${d.date}｜${formatMacros(d.totals)}`);
      for (const it of d.items) {
        lines.push(
          `  - #${it.id} [${MEAL_LABELS[it.meal_type]}] ${it.item}：${formatMacros(it)}${it.is_estimated ? "（估算）" : ""}${it.notes ? `｜${it.notes}` : ""}`,
        );
      }
    }
    if (logs.length >= args.limit) lines.push("", `（已達 limit=${args.limit} 上限，可能還有更多紀錄）`);
    return textResult(lines.join("\n"), { range: { start_date: start, end_date: end }, count: logs.length, days });
  },
});

export const deleteDietLog = defineTool({
  name: "delete_diet_log",
  title: "刪除飲食紀錄",
  description: "依 id 刪除一筆飲食紀錄（id 可從 list_diet_logs 或 get_daily_nutrition_summary 取得）。",
  inputSchema: z.object({ id: idSchema }),
  annotations: { title: "刪除飲食紀錄", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async handler({ id }, ctx) {
    const deleted = await ctx.repo.deleteDietLog(id);
    if (!deleted) throw new ToolUserError(`找不到 id=${id} 的飲食紀錄`);
    return textResult(
      `🗑️ 已刪除飲食紀錄 #${deleted.id}｜${deleted.log_date} ${MEAL_LABELS[deleted.meal_type]}：${deleted.item}（${formatMacros(deleted)}）`,
      { deleted },
    );
  },
});

export const getDailyNutritionSummary = defineTool({
  name: "get_daily_nutrition_summary",
  title: "每日營養摘要",
  description:
    "取得某日（預設今天）的熱量與三大營養素達標進度、各餐明細、缺餐提醒，以及是否已記錄肌酸／補充品（純文字＋結構化資料）。" +
    "若要同時顯示精簡的互動卡片，改用 get_fitness_dashboard 並帶 view=\"nutrition\"。",
  inputSchema: z.object({ date: optionalDate("日期 YYYY-MM-DD，預設今天"), timezone: timezoneOverrideSchema }),
  timezoneOverride: true,
  annotations: { title: "每日營養摘要", readOnlyHint: true, openWorldHint: false },
  async handler({ date }, ctx) {
    const summary = await dailySummary(ctx, date);
    return textResult(formatDailySummary(summary), summary as unknown as Record<string, unknown>);
  },
});

export const updateNutritionTargets = defineTool({
  name: "update_nutrition_targets",
  title: "更新營養目標",
  description:
    "更新每日熱量與三大營養素目標。可只更新部分欄位，其餘沿用目前目標。" +
    "新目標自 effective_date（預設今天）起生效，不影響之前日期的達標判斷；同一生效日重複設定會覆寫。",
  inputSchema: z
    .object({
      kcal: positive("熱量目標", 10000).optional().describe("每日熱量目標 kcal"),
      protein_g: nonNegative("蛋白質目標", 1000).optional().describe("蛋白質目標 g"),
      carbs_g: nonNegative("碳水目標", 2000).optional().describe("碳水目標 g"),
      fat_g: nonNegative("脂肪目標", 1000).optional().describe("脂肪目標 g"),
      effective_date: dateSchema.optional().describe("生效日 YYYY-MM-DD，預設今天"),
      notes: notesSchema,
      timezone: timezoneOverrideSchema,
    })
    .refine((v) => [v.kcal, v.protein_g, v.carbs_g, v.fat_g].some((x) => x !== undefined), {
      message: "至少需提供 kcal、protein_g、carbs_g、fat_g 其中一項",
    }),
  timezoneOverride: true,
  annotations: { title: "更新營養目標", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async handler(args, ctx) {
    const effective_date = args.effective_date ?? todayIn(ctx.timeZone, ctx.now());
    const current = await ctx.repo.getTargetFor(effective_date);
    const saved = await ctx.repo.upsertTarget({
      effective_date,
      kcal: args.kcal ?? current.kcal,
      protein_g: args.protein_g ?? current.protein_g,
      carbs_g: args.carbs_g ?? current.carbs_g,
      fat_g: args.fat_g ?? current.fat_g,
      notes: args.notes,
    });
    const check = macroCalorieCheck(saved);
    const history = await ctx.repo.listTargets(5);
    const lines = [
      `🎯 營養目標已更新（自 ${saved.effective_date} 起生效）`,
      `• 熱量 ${fmt(saved.kcal, 0)} kcal（原 ${fmt(current.kcal, 0)}）`,
      `• 蛋白質 ${fmt(saved.protein_g)} g（原 ${fmt(current.protein_g)}）`,
      `• 碳水 ${fmt(saved.carbs_g)} g（原 ${fmt(current.carbs_g)}）`,
      `• 脂肪 ${fmt(saved.fat_g)} g（原 ${fmt(current.fat_g)}）`,
    ];
    if (Math.abs(check.diff_pct) > 10) {
      lines.push(
        "",
        `⚠️ 三大營養素換算約 ${check.macro_kcal} kcal，與熱量目標相差 ${check.diff_pct > 0 ? "+" : ""}${check.diff_pct}%，請確認是否正確。`,
      );
    }
    lines.push("", "📜 目標歷史：", ...history.map((t) => `• ${t.effective_date} 起：${formatMacros(t)}${t.notes ? `｜${t.notes}` : ""}`));
    return textResult(lines.join("\n"), { target: saved, previous: current, macro_check: check, history });
  },
});

export const dietTools = [logMeal, listDietLogs, deleteDietLog, getDailyNutritionSummary, updateNutritionTargets];
