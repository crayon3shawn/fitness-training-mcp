import { describe, expect, it } from "vitest";
import { MAX_BATCH_SIZE, MAX_BODY_BYTES } from "../src/index";
import { createHarness, TEST_API_KEY } from "./helpers/mcp";

const headers = {
  Authorization: `Bearer ${TEST_API_KEY}`,
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
};

const EXPECTED_TOOLS = [
  "log_meal",
  "list_diet_logs",
  "delete_diet_log",
  "get_daily_nutrition_summary",
  "update_nutrition_targets",
  "log_evolt_scan",
  "list_evolt_scans",
  "delete_evolt_scan",
  "log_workout",
  "list_workouts",
  "delete_workout",
  "create_fitness_goal",
  "list_fitness_goals",
  "update_fitness_goal",
  "delete_fitness_goal",
  "get_fitness_dashboard",
  "get_user_settings",
  "set_user_settings",
];

describe("MCP Streamable HTTP 協定", () => {
  it("initialize：協商版本並宣告 tools/resources 能力", async () => {
    const h = createHarness();
    const body = await h.rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    expect(body.result.protocolVersion).toBe("2025-06-18");
    expect(body.result.serverInfo.name).toBe("fitness-training-mcp");
    expect(body.result.capabilities.tools).toBeDefined();
    expect(body.result.capabilities.resources).toBeDefined();
    expect(body.result.instructions).toContain("log_meal");
  });

  it("不支援的協定版本改回傳最新版本", async () => {
    const h = createHarness();
    const body = await h.rpc("initialize", { protocolVersion: "1999-01-01" });
    expect(body.result.protocolVersion).toBe("2025-11-25");
  });

  it("notification 回 202 無內容", async () => {
    const h = createHarness();
    const res = await h.request("/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    expect(res.status).toBe(202);
    expect(await res.text()).toBe("");
  });

  it("ping", async () => {
    const h = createHarness();
    expect((await h.rpc("ping")).result).toEqual({});
  });

  it("tools/list 列出全部 18 個工具，含 JSON Schema 與 annotations", async () => {
    const h = createHarness();
    const { result } = await h.rpc("tools/list");
    expect(result.tools.map((t: any) => t.name)).toEqual(EXPECTED_TOOLS);
    for (const t of result.tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.inputSchema.$schema).toBeUndefined();
      expect(t.description.length).toBeGreaterThan(10);
    }
    const logMeal = result.tools.find((t: any) => t.name === "log_meal");
    expect(logMeal.inputSchema.required).toEqual(expect.arrayContaining(["meal_type", "item", "kcal"]));
    expect(logMeal.inputSchema.properties.meal_type.enum).toEqual(["breakfast", "lunch", "dinner", "snack", "supplement"]);
    const del = result.tools.find((t: any) => t.name === "delete_workout");
    expect(del.annotations.destructiveHint).toBe(true);
    const goal = result.tools.find((t: any) => t.name === "create_fitness_goal");
    expect(goal.inputSchema.required).toEqual(["title"]);
    expect(goal.inputSchema.properties.category.enum).toEqual(["body_comp", "strength", "habit", "nutrition", "other"]);
    expect(goal.inputSchema.properties.direction.enum).toEqual(["increase", "decrease", "reach"]);
    expect(result.tools.find((t: any) => t.name === "delete_fitness_goal").annotations.destructiveHint).toBe(true);
    const dash = result.tools.find((t: any) => t.name === "get_fitness_dashboard");
    expect(dash._meta.ui.resourceUri).toBe("ui://fitness-dashboard");
    expect(dash.annotations.readOnlyHint).toBe(true);
    expect(dash.inputSchema.properties.view.enum).toEqual(["all", "nutrition", "workouts", "goals", "evolt"]);
    expect(dash.inputSchema.properties.view.default).toBe("all");
    expect(dash.inputSchema.properties.sections.items.enum).toEqual(["nutrition", "workouts", "goals", "evolt"]);
    expect(dash.description).toContain("不要預設每次都用 all");
    expect(dash.inputSchema.properties.timezone.type).toBe("string");
    const setSettings = result.tools.find((t: any) => t.name === "set_user_settings");
    expect(setSettings.inputSchema.required).toEqual(["timezone"]);
  });

  it("resources/list 與 resources/read 提供 ui://fitness-dashboard", async () => {
    const h = createHarness();
    const list = await h.rpc("resources/list");
    expect(list.result.resources[0]).toMatchObject({ uri: "ui://fitness-dashboard", mimeType: "text/html;profile=mcp-app" });
    const read = await h.rpc("resources/read", { uri: "ui://fitness-dashboard" });
    const content = read.result.contents[0];
    expect(content.mimeType).toBe("text/html;profile=mcp-app");
    expect(content.text).toContain("<!DOCTYPE html>");
    expect(content.text).toContain("ui/initialize");
    const missing = await h.rpc("resources/read", { uri: "ui://nope" });
    expect(missing.error.code).toBe(-32002);
  });

  it("未知 method 回 -32601；未知工具回 -32602", async () => {
    const h = createHarness();
    expect((await h.rpc("foo/bar")).error.code).toBe(-32601);
    expect((await h.rpc("tools/call", { name: "nope", arguments: {} })).error.code).toBe(-32602);
  });

  it("JSON 解析錯誤回 -32700", async () => {
    const h = createHarness();
    const res = await h.request("/mcp", { method: "POST", headers, body: "{not json" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error.code).toBe(-32700);
  });

  it("格式錯誤的 JSON-RPC 回 -32600", async () => {
    const h = createHarness();
    const res = await h.request("/mcp", { method: "POST", headers, body: JSON.stringify({ id: 5, method: "ping" }) });
    const body = (await res.json()) as any;
    expect(body.id).toBe(5);
    expect(body.error.code).toBe(-32600);
  });

  it("支援批次請求", async () => {
    const h = createHarness();
    const res = await h.request("/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify([
        { jsonrpc: "2.0", id: 1, method: "ping" },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 2, method: "tools/list" },
      ]),
    });
    const body = (await res.json()) as any;
    expect(body.map((b: any) => b.id)).toEqual([1, 2]);
  });

  it("GET /mcp 回 405（不提供 SSE 串流）", async () => {
    const h = createHarness();
    const res = await h.request("/mcp", { method: "GET", headers });
    expect(res.status).toBe(405);
  });

  it("錯誤的 Content-Type 回 415；不支援的協定標頭回 400", async () => {
    const h = createHarness();
    const r1 = await h.request("/mcp", { method: "POST", headers: { ...headers, "Content-Type": "text/plain" }, body: "{}" });
    expect(r1.status).toBe(415);
    const r2 = await h.request("/mcp", {
      method: "POST",
      headers: { ...headers, "Mcp-Protocol-Version": "1999-01-01" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });
    expect(r2.status).toBe(400);
  });

  it("未知路徑回 404", async () => {
    const h = createHarness();
    expect((await h.request("/nope")).status).toBe(404);
  });

  it("batch 超過上限回 400，不執行任何請求", async () => {
    const h = createHarness();
    const batch = Array.from({ length: MAX_BATCH_SIZE + 1 }, (_, i) => ({ jsonrpc: "2.0", id: i + 1, method: "ping" }));
    const res = await h.request("/mcp", { method: "POST", headers, body: JSON.stringify(batch) });
    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.error.code).toBe(-32600);
  });

  it("batch 剛好等於上限仍可處理", async () => {
    const h = createHarness();
    const batch = Array.from({ length: MAX_BATCH_SIZE }, (_, i) => ({ jsonrpc: "2.0", id: i + 1, method: "ping" }));
    const res = await h.request("/mcp", { method: "POST", headers, body: JSON.stringify(batch) });
    expect(res.status).toBe(200);
    expect(((await res.json()) as unknown[]).length).toBe(MAX_BATCH_SIZE);
  });

  it("body 超過大小上限回 413", async () => {
    const h = createHarness();
    const big = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: { pad: "x".repeat(MAX_BODY_BYTES) } });
    const res = await h.request("/mcp", { method: "POST", headers, body: big });
    expect(res.status).toBe(413);
  });
});
