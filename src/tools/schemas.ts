import { z } from "zod";
import { isValidDate, normalizeTimeZone } from "../domain/dates";
import { MEAL_TYPES } from "../domain/types";

/** 中文錯誤訊息的共用 schema 片段。 */

export const dateSchema = z
  .string({ error: "日期必須是字串" })
  .trim()
  .refine(isValidDate, { message: "日期格式需為有效的 YYYY-MM-DD，例如 2026-12-24" });

export const optionalDate = (desc: string) => dateSchema.optional().describe(desc);

export const idSchema = z
  .number({ error: "id 必須是數字" })
  .int({ message: "id 必須是整數" })
  .positive({ message: "id 必須大於 0" })
  .describe("紀錄 id（可從列表工具取得）");

export const mealTypeSchema = z.enum(MEAL_TYPES, {
  error: `餐別必須是 ${MEAL_TYPES.join(" / ")} 其中之一`,
});

export const nonNegative = (label: string, max: number) =>
  z
    .number({ error: `${label}必須是數字` })
    .finite()
    .min(0, { message: `${label}不可為負數` })
    .max(max, { message: `${label}不可超過 ${max}` });

export const positive = (label: string, max: number) =>
  z
    .number({ error: `${label}必須是數字` })
    .finite()
    .gt(0, { message: `${label}必須大於 0` })
    .max(max, { message: `${label}不可超過 ${max}` });

export const notesSchema = z.string().trim().max(500, { message: "備註最多 500 字" }).optional().describe("備註（選填）");

export const limitSchema = (def: number, max: number) =>
  z
    .number()
    .int()
    .min(1, { message: "limit 至少為 1" })
    .max(max, { message: `limit 最多 ${max}` })
    .default(def)
    .describe(`最多回傳筆數（預設 ${def}，上限 ${max}）`);

/** 日期區間：start_date <= end_date。 */
export function checkRange(v: { start_date?: string; end_date?: string }): boolean {
  return !v.start_date || !v.end_date || v.start_date <= v.end_date;
}
export const rangeError = { message: "start_date 不可晚於 end_date", path: ["start_date"] };

/** IANA 時區（驗證並正規化大小寫）。 */
export const timeZoneSchema = z
  .string({ error: "時區必須是字串" })
  .trim()
  .refine((v) => normalizeTimeZone(v) !== null, {
    message: "時區需為合法的 IANA 名稱，例如 Australia/Brisbane、Australia/Sydney、Asia/Taipei、UTC（不接受 +10:00 這類偏移）",
  })
  .transform((v) => normalizeTimeZone(v)!);

/** 日期相關工具的選填 timezone 參數：只覆蓋本次查詢，不會改變已儲存的設定。 */
export const timezoneOverrideSchema = timeZoneSchema
  .optional()
  .describe("選填：只在本次呼叫使用的 IANA 時區（例如 Australia/Sydney），用來判斷「今天」；不會改變已儲存的時區設定（要永久變更請用 set_user_settings）");
