import { z } from "zod";
import { localDateTimeIn, normalizeTimeZone, todayIn, utcOffsetIn } from "../domain/dates";
import { defineTool, textResult, type TimeZoneSource, type ToolContext } from "./registry";
import { timeZoneSchema } from "./schemas";

const SOURCE_LABELS: Record<TimeZoneSource, string> = {
  override: "本次查詢的 timezone 參數",
  user_settings: "使用者設定（D1 user_settings）",
  env: "伺服器預設（env.TIMEZONE）",
  default: "程式預設",
};

/**
 * 依優先順序解析本次呼叫的時區：timezone 參數 → D1 user_settings.timezone → env.TIMEZONE → 程式預設。
 * user_settings 讀取失敗（例如尚未套用 0002 migration）或內容不合法時，會退回 env 時區，不讓工具整個失敗。
 */
export async function resolveTimeZone(ctx: ToolContext, override?: string): Promise<ToolContext> {
  if (override) {
    const tz = normalizeTimeZone(override);
    if (tz) return { ...ctx, timeZone: tz, timeZoneSource: "override" };
  }
  try {
    const settings = await ctx.repo.getUserSettings();
    const tz = settings ? normalizeTimeZone(settings.timezone) : null;
    if (tz) return { ...ctx, timeZone: tz, timeZoneSource: "user_settings" };
  } catch (err) {
    console.warn("[user_settings] 讀取失敗，改用預設時區（是否尚未套用 0002_user_settings.sql？）", err);
  }
  return { ...ctx, timeZone: ctx.fallbackTimeZone, timeZoneSource: ctx.fallbackTimeZoneSource };
}

function describeTimeZone(ctx: ToolContext, tz: string): { local_time: string; utc_offset: string; today: string } {
  const now = ctx.now();
  return { local_time: localDateTimeIn(tz, now), utc_offset: utcOffsetIn(tz, now), today: todayIn(tz, now) };
}

export const getUserSettings = defineTool({
  name: "get_user_settings",
  title: "查看使用者設定",
  description:
    "查看目前生效的使用者設定：時區（IANA 名稱）、來源（使用者設定或伺服器預設）、當地目前時間與今天日期。" +
    "使用者問「現在用哪個時區」「今天是幾號（以哪裡為準）」時使用。",
  inputSchema: z.object({}),
  annotations: { title: "查看使用者設定", readOnlyHint: true, openWorldHint: false },
  async handler(_args, ctx) {
    const info = describeTimeZone(ctx, ctx.timeZone);
    const lines = [
      "⚙️ 使用者設定",
      `• 時區：${ctx.timeZone}（${info.utc_offset}）`,
      `• 來源：${SOURCE_LABELS[ctx.timeZoneSource]}`,
      `• 當地時間：${info.local_time}（今天 ${info.today}）`,
    ];
    if (ctx.timeZoneSource !== "user_settings") {
      lines.push("", `💡 尚未自訂時區，目前沿用 ${ctx.fallbackTimeZone}。可用 set_user_settings 設定，例如 timezone="Australia/Sydney"。`);
    }
    return textResult(lines.join("\n"), {
      timezone: ctx.timeZone,
      timezone_source: ctx.timeZoneSource,
      fallback_timezone: ctx.fallbackTimeZone,
      ...info,
    });
  },
});

export const setUserSettings = defineTool({
  name: "set_user_settings",
  title: "更新使用者設定（時區）",
  description:
    "設定使用者時區（IANA 名稱，例如 Australia/Brisbane、Australia/Sydney、Asia/Taipei、UTC），儲存在 D1 並套用到之後所有工具判斷「今天」、" +
    "缺餐提醒時間與本週範圍。使用者搬家、出差或說「我在雪梨／布里斯本／台北」時使用。" +
    "傳 timezone=null 可清除自訂時區，回到伺服器預設（env.TIMEZONE）。只想查一次別的時區時，不必改設定，直接在日期相關工具傳 timezone 參數即可。",
  inputSchema: z.object({
    timezone: timeZoneSchema
      .nullable()
      .describe("IANA 時區名稱，例如 Australia/Brisbane、Australia/Sydney、Asia/Taipei、UTC；null 代表清除自訂、改用伺服器預設"),
  }),
  annotations: { title: "更新使用者設定", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async handler({ timezone }, ctx) {
    const previous = { timezone: ctx.timeZone, source: ctx.timeZoneSource };
    if (timezone === null) {
      await ctx.repo.clearUserSettings();
      const tz = ctx.fallbackTimeZone;
      const info = describeTimeZone(ctx, tz);
      return textResult(
        [
          `⚙️ 已清除自訂時區，改用伺服器預設 ${tz}（${info.utc_offset}）`,
          `• 原本：${previous.timezone}`,
          `• 當地時間：${info.local_time}（今天 ${info.today}）`,
        ].join("\n"),
        { timezone: tz, timezone_source: ctx.fallbackTimeZoneSource, previous, settings: null, ...info },
      );
    }
    const settings = await ctx.repo.upsertUserSettings({ timezone });
    const info = describeTimeZone(ctx, timezone);
    const lines = [
      `⚙️ 時區已設定為 ${timezone}（${info.utc_offset}）`,
      `• 原本：${previous.timezone}（${SOURCE_LABELS[previous.source]}）`,
      `• 當地時間：${info.local_time}（今天 ${info.today}）`,
    ];
    if (info.today !== todayIn(previous.timezone, ctx.now())) {
      lines.push("", `📅 注意：切換後「今天」由 ${todayIn(previous.timezone, ctx.now())} 變為 ${info.today}。`);
    }
    return textResult(lines.join("\n"), { timezone, timezone_source: "user_settings", previous, settings, ...info });
  },
});

export const settingsTools = [getUserSettings, setUserSettings];
