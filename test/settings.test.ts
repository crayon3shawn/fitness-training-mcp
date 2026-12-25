import { beforeEach, describe, expect, it } from "vitest";
import { createContext } from "../src/index";
import {
  DEFAULT_TIMEZONE,
  isValidTimeZone,
  localDateTimeIn,
  normalizeTimeZone,
  todayIn,
  utcOffsetIn,
} from "../src/domain/dates";
import { resolveTimeZone } from "../src/tools/settings";
import { createTestD1 } from "./helpers/d1";
import { createHarness, FIXED_NOW, type Harness } from "./helpers/mcp";

let h: Harness;
beforeEach(() => {
  h = createHarness(); // env.TIMEZONE = Asia/Taipei；FIXED_NOW = 2026-12-24T13:00Z
});

function text(result: any): string {
  return result.content[0].text;
}

describe("時區驗證（domain）", () => {
  it("接受常見 IANA 時區並正規化大小寫", () => {
    for (const tz of ["Australia/Brisbane", "Australia/Sydney", "Asia/Taipei", "UTC", "Etc/GMT+10", "America/Argentina/Buenos_Aires"]) {
      expect(isValidTimeZone(tz), tz).toBe(true);
    }
    expect(normalizeTimeZone("australia/sydney")).toBe("Australia/Sydney");
    expect(normalizeTimeZone("  Asia/Taipei ")).toBe("Asia/Taipei");
  });

  it("拒絕不存在的時區、UTC 偏移字串與非字串樣式", () => {
    for (const tz of ["Mars/Olympus_Mons", "Australia/Brisbaneee", "+10:00", "UTC+10", "GMT+8", "", "   ", "Asia/Taipei; DROP TABLE", "../etc/passwd", "a".repeat(80)]) {
      expect(isValidTimeZone(tz), tz).toBe(false);
    }
  });

  it("程式預設時區為 Australia/Brisbane", () => {
    expect(DEFAULT_TIMEZONE).toBe("Australia/Brisbane");
  });

  it("當地時間與 UTC 偏移（含雪梨夏令時間）", () => {
    expect(localDateTimeIn("Australia/Brisbane", FIXED_NOW)).toBe("2026-12-24 23:00");
    expect(localDateTimeIn("Australia/Sydney", FIXED_NOW)).toBe("2026-12-25 00:00");
    expect(utcOffsetIn("Australia/Brisbane", FIXED_NOW)).toBe("UTC+10:00");
    expect(utcOffsetIn("Australia/Sydney", FIXED_NOW)).toBe("UTC+11:00"); // 12 月為 AEDT
    expect(utcOffsetIn("Australia/Sydney", new Date("2026-07-01T00:00:00Z"))).toBe("UTC+10:00");
    expect(utcOffsetIn("UTC", FIXED_NOW)).toBe("UTC");
    expect(todayIn("Australia/Sydney", FIXED_NOW)).toBe("2026-12-25");
    expect(todayIn("Asia/Taipei", FIXED_NOW)).toBe("2026-12-24");
  });
});

describe("時區解析優先順序", () => {
  it("override → user_settings → env.TIMEZONE → 程式預設", async () => {
    const { db } = createTestD1();
    const now = () => FIXED_NOW;

    const noEnv = createContext({ DB: db }, now);
    expect(await resolveTimeZone(noEnv)).toMatchObject({ timeZone: "Australia/Brisbane", timeZoneSource: "default" });

    const withEnv = createContext({ DB: db, TIMEZONE: "Asia/Taipei" }, now);
    expect(await resolveTimeZone(withEnv)).toMatchObject({ timeZone: "Asia/Taipei", timeZoneSource: "env" });

    await withEnv.repo.upsertUserSettings({ timezone: "Australia/Sydney" });
    expect(await resolveTimeZone(withEnv)).toMatchObject({ timeZone: "Australia/Sydney", timeZoneSource: "user_settings" });
    expect(await resolveTimeZone(withEnv, "UTC")).toMatchObject({ timeZone: "UTC", timeZoneSource: "override" });
  });

  it("env.TIMEZONE 不合法時改用程式預設", async () => {
    const { db } = createTestD1();
    const ctx = createContext({ DB: db, TIMEZONE: "Not/AZone" });
    expect(ctx.fallbackTimeZone).toBe("Australia/Brisbane");
    expect(ctx.fallbackTimeZoneSource).toBe("default");
  });

  it("尚未套用 0002 migration（user_settings 不存在）時退回 env 時區而不是失敗", async () => {
    const { db, raw } = createTestD1();
    raw.exec("DROP TABLE user_settings");
    const ctx = createContext({ DB: db, TIMEZONE: "Asia/Taipei" }, () => FIXED_NOW);
    const warn = console.warn;
    console.warn = () => {};
    try {
      expect(await resolveTimeZone(ctx)).toMatchObject({ timeZone: "Asia/Taipei", timeZoneSource: "env" });
    } finally {
      console.warn = warn;
    }
  });

  it("user_settings 內含不合法時區（手動改資料庫）時忽略", async () => {
    const { db, raw } = createTestD1();
    raw.exec("INSERT INTO user_settings (id, timezone) VALUES (1, 'Bogus/Zone')");
    const ctx = createContext({ DB: db, TIMEZONE: "Asia/Taipei" }, () => FIXED_NOW);
    expect(await resolveTimeZone(ctx)).toMatchObject({ timeZone: "Asia/Taipei", timeZoneSource: "env" });
  });

  it("migration：user_settings 只允許單一資料列（id = 1），且預設時區為 Australia/Brisbane", () => {
    const { raw } = createTestD1();
    expect(raw.prepare("SELECT COUNT(*) AS c FROM user_settings").get()).toMatchObject({ c: 0 });
    raw.exec("INSERT INTO user_settings (id) VALUES (1)");
    expect(raw.prepare("SELECT timezone FROM user_settings").get()).toMatchObject({ timezone: "Australia/Brisbane" });
    expect(() => raw.exec("INSERT INTO user_settings (id, timezone) VALUES (2, 'UTC')")).toThrow();
  });
});

describe("get_user_settings / set_user_settings", () => {
  it("未設定時顯示 env 預設時區與來源", async () => {
    const r = await h.call("get_user_settings", {});
    expect(r.structuredContent).toMatchObject({
      timezone: "Asia/Taipei",
      timezone_source: "env",
      fallback_timezone: "Asia/Taipei",
      today: "2026-12-24",
      local_time: "2026-12-24 21:00",
      utc_offset: "UTC+08:00",
    });
    expect(text(r)).toContain("尚未自訂時區");
  });

  it("設定合法時區後儲存於 D1，並套用到之後的工具", async () => {
    const r = await h.call("set_user_settings", { timezone: "Australia/Brisbane" });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent).toMatchObject({
      timezone: "Australia/Brisbane",
      timezone_source: "user_settings",
      previous: { timezone: "Asia/Taipei", source: "env" },
      local_time: "2026-12-24 23:00",
    });
    expect(text(r)).toContain("Australia/Brisbane（UTC+10:00）");

    const g = await h.call("get_user_settings", {});
    expect(g.structuredContent).toMatchObject({ timezone: "Australia/Brisbane", timezone_source: "user_settings" });
    expect(text(g)).not.toContain("尚未自訂時區");

    const dash = await h.call("get_fitness_dashboard", { view: "nutrition" });
    expect(dash.structuredContent).toMatchObject({ timezone: "Australia/Brisbane", timezone_source: "user_settings" });
  });

  it("切換到雪梨後「今天」跨日：log_meal 預設日期跟著改變", async () => {
    await h.call("log_meal", { meal_type: "dinner", item: "台北晚餐", kcal: 700 });
    const r = await h.call("set_user_settings", { timezone: "Australia/Sydney" });
    expect(r.structuredContent.today).toBe("2026-12-25");
    expect(text(r)).toContain("由 2026-12-24 變為 2026-12-25");

    const meal = await h.call("log_meal", { meal_type: "breakfast", item: "雪梨早餐", kcal: 400 });
    expect(meal.structuredContent.log.log_date).toBe("2026-12-25");

    const s = await h.call("get_daily_nutrition_summary", {});
    expect(s.structuredContent.date).toBe("2026-12-25");
    expect(s.structuredContent.totals.kcal).toBe(400);
  });

  it("大小寫不同也能接受並正規化", async () => {
    const r = await h.call("set_user_settings", { timezone: "australia/sydney" });
    expect(r.structuredContent.timezone).toBe("Australia/Sydney");
    expect(r.structuredContent.settings.timezone).toBe("Australia/Sydney");
  });

  it("重複設定會更新同一列，不會新增", async () => {
    await h.call("set_user_settings", { timezone: "UTC" });
    const r = await h.call("set_user_settings", { timezone: "Asia/Taipei" });
    expect(r.structuredContent.previous).toEqual({ timezone: "UTC", source: "user_settings" });
    expect((await h.call("get_user_settings", {})).structuredContent.timezone).toBe("Asia/Taipei");
  });

  it("拒絕不合法時區，且不寫入資料", async () => {
    for (const timezone of ["Mars/Phobos", "+10:00", "", 10]) {
      const r = await h.call("set_user_settings", { timezone });
      expect(r.isError, String(timezone)).toBe(true);
    }
    const bad = await h.call("set_user_settings", { timezone: "Brisbane" });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toContain("IANA");
    expect((await h.call("set_user_settings", {})).isError).toBe(true);
    expect((await h.call("get_user_settings", {})).structuredContent.timezone_source).toBe("env");
  });

  it("timezone=null 清除自訂，回到 env 預設", async () => {
    await h.call("set_user_settings", { timezone: "Australia/Sydney" });
    const r = await h.call("set_user_settings", { timezone: null });
    expect(r.isError).toBeUndefined();
    expect(r.structuredContent).toMatchObject({ timezone: "Asia/Taipei", timezone_source: "env", settings: null });
    expect(text(r)).toContain("已清除自訂時區");
    expect((await h.call("get_user_settings", {})).structuredContent.timezone_source).toBe("env");
  });
});

describe("日期工具的單次 timezone 覆蓋", () => {
  it("get_fitness_dashboard 傳 timezone 只影響該次查詢", async () => {
    await h.call("set_user_settings", { timezone: "Australia/Brisbane" });
    const syd = await h.call("get_fitness_dashboard", { view: "nutrition", timezone: "Australia/Sydney" });
    expect(syd.structuredContent).toMatchObject({ date: "2026-12-25", timezone: "Australia/Sydney", timezone_source: "override" });
    const after = await h.call("get_fitness_dashboard", { view: "nutrition" });
    expect(after.structuredContent).toMatchObject({ date: "2026-12-24", timezone: "Australia/Brisbane", timezone_source: "user_settings" });
    expect((await h.call("get_user_settings", {})).structuredContent.timezone).toBe("Australia/Brisbane");
  });

  it("get_daily_nutrition_summary / log_meal / log_workout / list_diet_logs 支援 timezone", async () => {
    const s = await h.call("get_daily_nutrition_summary", { timezone: "Australia/Sydney" });
    expect(s.structuredContent.date).toBe("2026-12-25");
    const m = await h.call("log_meal", { meal_type: "lunch", item: "x", kcal: 100, timezone: "Australia/Sydney" });
    expect(m.structuredContent.log.log_date).toBe("2026-12-25");
    expect(m.structuredContent.log).not.toHaveProperty("timezone");
    const w = await h.call("log_workout", { split_name: "推", timezone: "Australia/Sydney" });
    expect(w.structuredContent.workout.workout_date).toBe("2026-12-25");
    const l = await h.call("list_diet_logs", { timezone: "UTC" });
    expect(l.structuredContent.range).toEqual({ start_date: "2026-12-18", end_date: "2026-12-24" });
  });

  it("覆蓋用的 timezone 同樣會驗證", async () => {
    const r = await h.call("get_fitness_dashboard", { timezone: "Nowhere/Land" });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain("timezone");
    expect((await h.call("get_daily_nutrition_summary", { timezone: "+08:00" })).isError).toBe(true);
  });
});
