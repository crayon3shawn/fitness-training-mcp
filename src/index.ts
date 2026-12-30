import { verifyAccessJwt } from "./access";
import { authorize } from "./auth";
import { Repo } from "./db/repo";
import { DEFAULT_TIMEZONE, normalizeTimeZone } from "./domain/dates";
import {
  handleJsonRpcMessage,
  JSONRPC_ERRORS,
  rpcError,
  SERVER_INFO,
  SUPPORTED_PROTOCOL_VERSIONS,
  type JsonRpcResponse,
} from "./mcp/server";
import type { ToolContext } from "./tools/registry";
import { resolveTimeZone } from "./tools/settings";
import { buildDashboardSummary } from "./web/dashboard-api";
import { DASHBOARD_APP_JS, DASHBOARD_CSP, renderDashboardPage } from "./web/dashboard-page";

export interface Env {
  DB: D1Database;
  API_KEY?: string;
  TIMEZONE?: string;
  /** Cloudflare Access team domain, e.g. "myteam.cloudflareaccess.com" (protects /dashboard). */
  ACCESS_TEAM_DOMAIN?: string;
  /** Application Audience (AUD) tag of the Access application. */
  ACCESS_AUD?: string;
}

/** Fetch override for tests (Access certs). */
export interface RequestOptions {
  fetcher?: (input: string) => Promise<Response>;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version, WWW-Authenticate",
  "Access-Control-Max-Age": "86400",
};

/** 單次請求 body 上限（bytes）與 JSON-RPC batch 筆數上限，避免單一請求灌爆 D1。 */
export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_BATCH_SIZE = 20;

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...extra },
  });
}

function empty(status: number, extra: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { ...CORS_HEADERS, ...extra } });
}

export function createContext(env: Env, now: () => Date = () => new Date(), dashboardUrl?: string): ToolContext {
  // env.TIMEZONE 不合法時忽略，改用程式預設，避免每個工具都因 RangeError 失敗
  const envTz = env.TIMEZONE ? normalizeTimeZone(env.TIMEZONE) : null;
  const fallbackTimeZone = envTz ?? DEFAULT_TIMEZONE;
  const fallbackTimeZoneSource = envTz ? "env" : "default";
  // timeZone 會在每次 tools/call 時依 timezone 參數 → user_settings → fallback 重新解析
  return { repo: new Repo(env.DB), timeZone: fallbackTimeZone, timeZoneSource: fallbackTimeZoneSource, fallbackTimeZone, fallbackTimeZoneSource, now, dashboardUrl };
}

/** Streamable HTTP（無狀態、僅 JSON 回應）。 */
export async function handleMcp(request: Request, ctx: ToolContext): Promise<Response> {
  if (request.method === "GET" || request.method === "DELETE") {
    // 本伺服器不提供 server→client SSE 串流，也不維護 session
    return empty(405, { Allow: "POST, OPTIONS" });
  }
  if (request.method !== "POST") return empty(405, { Allow: "POST, OPTIONS" });

  const protocolHeader = request.headers.get("Mcp-Protocol-Version");
  if (protocolHeader && !(SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(protocolHeader)) {
    return json(rpcError(null, JSONRPC_ERRORS.INVALID_REQUEST, `不支援的 MCP-Protocol-Version：${protocolHeader}`), 400);
  }

  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return json(rpcError(null, JSONRPC_ERRORS.INVALID_REQUEST, "Content-Type 必須是 application/json"), 415);
  }

  const declaredLength = Number(request.headers.get("Content-Length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) {
    return json(rpcError(null, JSONRPC_ERRORS.INVALID_REQUEST, `Request body 超過 ${MAX_BODY_BYTES} bytes`), 413);
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
      return json(rpcError(null, JSONRPC_ERRORS.INVALID_REQUEST, `Request body 超過 ${MAX_BODY_BYTES} bytes`), 413);
    }
    body = JSON.parse(raw);
  } catch {
    return json(rpcError(null, JSONRPC_ERRORS.PARSE_ERROR, "Parse error"), 400);
  }

  if (Array.isArray(body)) {
    if (body.length === 0) return json(rpcError(null, JSONRPC_ERRORS.INVALID_REQUEST, "Invalid Request"), 400);
    if (body.length > MAX_BATCH_SIZE) {
      return json(rpcError(null, JSONRPC_ERRORS.INVALID_REQUEST, `Batch 最多 ${MAX_BATCH_SIZE} 筆`), 400);
    }
    const responses = (await Promise.all(body.map((m) => handleJsonRpcMessage(m, ctx)))).filter(
      (r): r is JsonRpcResponse => r !== null,
    );
    return responses.length === 0 ? empty(202) : json(responses);
  }

  const response = await handleJsonRpcMessage(body, ctx);
  return response === null ? empty(202) : json(response);
}

const DASHBOARD_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": DASHBOARD_CSP,
};

function dashboardResponse(body: string, contentType: string, status = 200): Response {
  return new Response(body, { status, headers: { "Content-Type": contentType, ...DASHBOARD_HEADERS } });
}

/** Read-only web dashboard, behind Cloudflare Access (verified here too; fails closed). */
export async function handleDashboard(
  request: Request,
  env: Env,
  url: URL,
  now: () => Date,
  opts: RequestOptions = {},
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return dashboardResponse(JSON.stringify({ error: "method_not_allowed" }), "application/json; charset=utf-8", 405);
  }
  const access = await verifyAccessJwt(request.headers.get("Cf-Access-Jwt-Assertion"), env, { fetcher: opts.fetcher, now });
  if (!access.ok) {
    return dashboardResponse(JSON.stringify({ error: "forbidden" }), "application/json; charset=utf-8", 403);
  }
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/dashboard") return dashboardResponse(renderDashboardPage(), "text/html; charset=utf-8");
  if (path === "/dashboard/app.js") return dashboardResponse(DASHBOARD_APP_JS, "text/javascript; charset=utf-8");
  if (path === "/dashboard/api/summary") {
    const ctx = await resolveTimeZone(createContext(env, now));
    return dashboardResponse(JSON.stringify(await buildDashboardSummary(ctx)), "application/json; charset=utf-8");
  }
  return dashboardResponse(JSON.stringify({ error: "not_found" }), "application/json; charset=utf-8", 404);
}

export async function handleRequest(request: Request, env: Env, now?: () => Date, opts: RequestOptions = {}): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === "/dashboard" || url.pathname.startsWith("/dashboard/")) {
    return handleDashboard(request, env, url, now ?? (() => new Date()), opts);
  }

  if (request.method === "OPTIONS") return empty(204);

  if (url.pathname === "/health" || url.pathname === "/") {
    if (request.method !== "GET" && request.method !== "HEAD") return empty(405, { Allow: "GET, HEAD" });
    return json({
      status: "ok",
      service: SERVER_INFO.name,
      version: SERVER_INFO.version,
      mcp_endpoint: "/mcp",
      time: new Date().toISOString(),
    });
  }

  if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
    const auth = await authorize(request, env.API_KEY);
    if (!auth.ok) {
      const headers: Record<string, string> =
        auth.status === 401 ? { "WWW-Authenticate": `Bearer realm="${SERVER_INFO.name}"` } : {};
      return json({ error: auth.status === 401 ? "unauthorized" : "server_misconfigured", message: auth.message }, auth.status, headers);
    }
    return handleMcp(request, createContext(env, now, `${url.origin}/dashboard`));
  }

  return json({ error: "not_found", message: `找不到路徑 ${url.pathname}` }, 404);
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
} satisfies ExportedHandler<Env>;
