import { z } from "zod";
import { todayIn } from "../domain/dates";
import { formatScanLine, summarizeTrend, withTrends, type TrendSummary } from "../domain/evolt";
import { fmt, fmtSigned } from "../domain/format";
import { defineTool, textResult, ToolUserError } from "./registry";
import { checkRange, idSchema, limitSchema, notesSchema, optionalDate, positive, rangeError, timezoneOverrideSchema } from "./schemas";

function formatSummary(t: TrendSummary): string[] {
  if (!t.total_change || !t.first || !t.latest) return t.highlights.map((h) => `💡 ${h}`);
  const d = t.total_change;
  const lines = [`📈 整體趨勢（${t.first.scan_date} → ${t.latest.scan_date}，${t.days} 天）`];
  const parts: string[] = [];
  if (d.weight_kg != null) parts.push(`體重 ${fmtSigned(d.weight_kg, 2)} kg`);
  if (d.body_fat_pct != null) parts.push(`體脂率 ${fmtSigned(d.body_fat_pct, 2)} %`);
  if (d.skeletal_muscle_kg != null) parts.push(`骨骼肌 ${fmtSigned(d.skeletal_muscle_kg, 2)} kg`);
  if (d.fat_mass_kg != null) parts.push(`體脂肪量 ${fmtSigned(d.fat_mass_kg, 2)} kg`);
  lines.push(`   ${parts.join("、")}`);
  for (const h of t.highlights) lines.push(`💡 ${h}`);
  return lines;
}

export const logEvoltScan = defineTool({
  name: "log_evolt_scan",
  title: "記錄 Evolt 量測",
  description:
    "記錄一筆 Evolt 360 身體組成量測。weight_kg 必填，其餘選填。未提供日期時預設今天。回傳與前次及首筆的變化。",
  inputSchema: z.object({
    scan_date: optionalDate("量測日期 YYYY-MM-DD，預設今天"),
    weight_kg: positive("體重", 400).describe("體重 kg"),
    body_fat_pct: positive("體脂率", 80).optional().describe("體脂率 %"),
    skeletal_muscle_kg: positive("骨骼肌量", 200).optional().describe("骨骼肌量 kg（SMM）"),
    lean_body_mass_kg: positive("去脂體重", 300).optional().describe("去脂體重 kg（LBM）"),
    bmr_kcal: positive("基礎代謝率", 6000).optional().describe("基礎代謝率 BMR kcal"),
    tee_kcal: positive("每日總消耗", 10000).optional().describe("每日總消耗 TEE kcal"),
    notes: notesSchema,
    timezone: timezoneOverrideSchema,
  }),
  timezoneOverride: true,
  annotations: { title: "記錄 Evolt 量測", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  async handler(args, ctx) {
    const scan_date = args.scan_date ?? todayIn(ctx.timeZone, ctx.now());
    const scan = await ctx.repo.insertEvoltScan({ ...args, scan_date });
    const [previous, first] = await Promise.all([ctx.repo.evoltScanBefore(scan), ctx.repo.firstEvoltScan()]);
    const [withTrend] = withTrends([scan], { previousOfOldest: previous, first });
    const lines = [`✅ 已記錄 Evolt 量測`, formatScanLine(withTrend!)];
    if (!previous) lines.push("", "💡 這是第一筆（或最早的一筆）量測，之後就能看到變化趨勢。");
    return textResult(lines.join("\n"), { scan: withTrend });
  },
});

export const listEvoltScans = defineTool({
  name: "list_evolt_scans",
  title: "列出 Evolt 量測",
  description:
    "列出 Evolt 360 量測（由新到舊），每筆附與前次、與首筆的體重／體脂率／骨骼肌／去脂體重／體脂肪量變化，以及整體趨勢解讀（文字）。要顯示體重／體脂率／骨骼肌趨勢圖卡片時，改用 get_fitness_dashboard 搭配 view=\"evolt\"。",
  inputSchema: z
    .object({
      start_date: optionalDate("區間起日 YYYY-MM-DD"),
      end_date: optionalDate("區間迄日 YYYY-MM-DD"),
      limit: limitSchema(10, 100),
    })
    .refine(checkRange, rangeError),
  annotations: { title: "列出 Evolt 量測", readOnlyHint: true, openWorldHint: false },
  async handler(args, ctx) {
    const scansDesc = await ctx.repo.listEvoltScans(args);
    if (scansDesc.length === 0) {
      return textResult("📭 目前沒有符合條件的 Evolt 量測紀錄。", { count: 0, scans: [], trend: summarizeTrend([]) });
    }
    const oldest = scansDesc[scansDesc.length - 1]!;
    const [previousOfOldest, first] = await Promise.all([ctx.repo.evoltScanBefore(oldest), ctx.repo.firstEvoltScan()]);
    const trended = withTrends(scansDesc, { previousOfOldest, first });
    const trend = summarizeTrend(scansDesc, first);
    const newestFirst = [...trended].reverse();
    const latest = newestFirst[0]!;
    const lines = [
      `🧬 Evolt 量測 ${newestFirst.length} 筆（最新 ${latest.scan_date}：體重 ${fmt(latest.weight_kg, 2)} kg）`,
      "",
      ...newestFirst.map(formatScanLine),
      "",
      ...formatSummary(trend),
    ];
    return textResult(lines.join("\n"), { count: newestFirst.length, scans: newestFirst, trend });
  },
});

export const deleteEvoltScan = defineTool({
  name: "delete_evolt_scan",
  title: "刪除 Evolt 量測",
  description: "依 id 刪除一筆 Evolt 量測（id 可從 list_evolt_scans 取得）。",
  inputSchema: z.object({ id: idSchema }),
  annotations: { title: "刪除 Evolt 量測", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async handler({ id }, ctx) {
    const deleted = await ctx.repo.deleteEvoltScan(id);
    if (!deleted) throw new ToolUserError(`找不到 id=${id} 的 Evolt 量測`);
    return textResult(`🗑️ 已刪除 Evolt 量測 #${deleted.id}（${deleted.scan_date}，體重 ${fmt(deleted.weight_kg, 2)} kg）`, {
      deleted,
    });
  },
});

export const evoltTools = [logEvoltScan, listEvoltScans, deleteEvoltScan];
