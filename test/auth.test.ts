import { describe, expect, it } from "vitest";
import { authorize, extractBearerToken, timingSafeEqual } from "../src/auth";
import { createHarness, TEST_API_KEY } from "./helpers/mcp";

const initBody = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });

describe("auth 工具函式", () => {
  it("解析 Bearer token", () => {
    expect(extractBearerToken("Bearer abc")).toBe("abc");
    expect(extractBearerToken("bearer   abc  ")).toBe("abc");
    expect(extractBearerToken("Basic abc")).toBeNull();
    expect(extractBearerToken("Bearer ")).toBeNull();
    expect(extractBearerToken(null)).toBeNull();
  });

  it("timingSafeEqual 比較", async () => {
    expect(await timingSafeEqual("secret", "secret")).toBe(true);
    expect(await timingSafeEqual("secret", "secreT")).toBe(false);
    expect(await timingSafeEqual("secret", "secret-longer")).toBe(false);
  });

  it("未設定 API_KEY 時 fail closed", async () => {
    const req = new Request("https://x/mcp", { headers: { Authorization: "Bearer anything" } });
    expect(await authorize(req, undefined)).toMatchObject({ ok: false, status: 500 });
    expect(await authorize(req, "")).toMatchObject({ ok: false, status: 500 });
  });
});

describe("/mcp 驗證保護", () => {
  it("缺少 Authorization 回 401 並帶 WWW-Authenticate", async () => {
    const h = createHarness();
    const res = await h.request("/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: initBody });
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toContain("Bearer");
    expect(((await res.json()) as any).error).toBe("unauthorized");
  });

  it("錯誤的 token 回 401", async () => {
    const h = createHarness();
    const res = await h.request("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer wrong-key" },
      body: initBody,
    });
    expect(res.status).toBe(401);
  });

  it("非 Bearer 方案回 401", async () => {
    const h = createHarness();
    const res = await h.request("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Basic ${TEST_API_KEY}` },
      body: initBody,
    });
    expect(res.status).toBe(401);
  });

  it("未設定 API_KEY 時回 500 且不執行工具", async () => {
    const h = createHarness();
    h.env.API_KEY = undefined;
    const res = await h.request("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer anything" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "log_meal", arguments: {} } }),
    });
    expect(res.status).toBe(500);
    expect(((await res.json()) as any).error).toBe("server_misconfigured");
  });

  it("未授權的請求不會寫入資料", async () => {
    const h = createHarness();
    await h.request("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer nope" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "log_meal", arguments: { meal_type: "lunch", item: "x", kcal: 1 } },
      }),
    });
    const list = await h.call("list_diet_logs", {});
    expect(list.structuredContent.count).toBe(0);
  });

  it("正確的 token 可以存取", async () => {
    const h = createHarness();
    const res = await h.request("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TEST_API_KEY}` },
      body: initBody,
    });
    expect(res.status).toBe(200);
  });

  it("/health 不需驗證", async () => {
    const h = createHarness();
    const res = await h.request("/health");
    expect(res.status).toBe(200);
    expect((await res.json()) as any).toMatchObject({ status: "ok", service: "fitness-training-mcp" });
  });

  it("CORS preflight 不需驗證", async () => {
    const h = createHarness();
    const res = await h.request("/mcp", { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
  });
});
