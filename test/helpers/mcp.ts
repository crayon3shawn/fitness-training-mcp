import { handleRequest, type Env } from "../../src/index";
import { createTestD1 } from "./d1";

export const TEST_API_KEY = "test-api-key-1234567890";
/** 固定時間：2026-12-24 21:00（台北時間，週四）。 */
export const FIXED_NOW = new Date("2026-12-24T13:00:00Z");

export interface Harness {
  env: Env;
  now: Date;
  setNow(d: Date): void;
  request(path: string, init?: RequestInit): Promise<Response>;
  rpc(method: string, params?: Record<string, unknown>): Promise<any>;
  call(name: string, args?: Record<string, unknown>): Promise<any>;
}

export function createHarness(): Harness {
  const { db } = createTestD1();
  const env: Env = { DB: db, API_KEY: TEST_API_KEY, TIMEZONE: "Asia/Taipei" };
  let now = FIXED_NOW;
  let nextId = 1;

  const harness: Harness = {
    env,
    get now() {
      return now;
    },
    setNow(d) {
      now = d;
    },
    request(path, init = {}) {
      return handleRequest(new Request(`https://example.test${path}`, init), env, () => now);
    },
    async rpc(method, params) {
      const res = await harness.request("/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${TEST_API_KEY}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
      });
      if (res.status !== 200) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      return res.json();
    },
    async call(name, args = {}) {
      const body = await harness.rpc("tools/call", { name, arguments: args });
      if (body.error) throw new Error(`JSON-RPC error: ${JSON.stringify(body.error)}`);
      return body.result;
    },
  };
  return harness;
}
