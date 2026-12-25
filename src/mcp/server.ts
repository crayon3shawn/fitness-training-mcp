import { z } from "zod";
import { ALL_TOOLS, TOOLS_BY_NAME } from "../tools";
import { errorResult, formatZodError, toJsonSchema, ToolUserError, type ToolContext } from "../tools/registry";
import { resolveTimeZone } from "../tools/settings";
import { DASHBOARD_URI, MCP_APP_MIME, renderDashboardHtml } from "../ui/dashboard-html";

/** 支援的 MCP 協定版本（第一個為最新）。 */
export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

export const SERVER_INFO = {
  name: "fitness-training-mcp",
  title: "健身訓練 MCP App",
  version: "1.0.0",
};

export const SERVER_INSTRUCTIONS = [
  "個人健身與飲食追蹤工具（繁體中文）。「今天」以使用者設定的時區判斷（預設 Australia/Brisbane）。",
  "• 時區：用 get_user_settings 查看、set_user_settings 設定（IANA 名稱，例如 Australia/Sydney）；只想查一次別的時區時，在日期相關工具傳 timezone 參數即可。",
  "• 飲食：log_meal 一個品項一筆；肌酸等補充品用 meal_type=supplement；營養素不確定時估算並設 is_estimated=true。",
  "• 卡片：get_fitness_dashboard 依問題選 view，不要每次都用 all：",
  "  記完餐／問今日熱量 → view=\"nutrition\"；問訓練打卡 → view=\"workouts\"；問目標進度 → view=\"goals\"；問體重體脂／Evolt → view=\"evolt\"；",
  "  需要兩三個主題時用 sections（例如 [\"nutrition\",\"goals\"]）；只有使用者要「整體總覽」時才用 view=\"all\"。",
  "• 刪除前請先用 list_* 工具確認 id。",
  "• 日期格式一律 YYYY-MM-DD，省略時預設今天。",
].join("\n");

export const JSONRPC_ERRORS = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

export type JsonRpcId = string | number | null;

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export function rpcError(id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: data === undefined ? { code, message } : { code, message, data } };
}

function rpcResult(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

const requestSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string().min(1),
  params: z.record(z.string(), z.unknown()).optional(),
});

const DASHBOARD_RESOURCE = {
  uri: DASHBOARD_URI,
  name: "fitness-dashboard",
  title: "健身總覽卡片",
  description: "健身互動卡片：依 get_fitness_dashboard 的 view／sections 只顯示今日營養＋餐點、本週訓練打卡、健身目標或 Evolt 趨勢圖",
  mimeType: MCP_APP_MIME,
};

/** 卡片 UI 的安全設定：不需要任何外部網域。 */
const DASHBOARD_RESOURCE_META = {
  ui: {
    csp: { connectDomains: [], resourceDomains: [] },
    prefersBorder: false,
  },
};

export function negotiateProtocolVersion(requested: unknown): string {
  return typeof requested === "string" && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : LATEST_PROTOCOL_VERSION;
}

export function listToolsPayload() {
  return {
    tools: ALL_TOOLS.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: toJsonSchema(t.inputSchema),
      ...(t.annotations ? { annotations: t.annotations } : {}),
      ...(t._meta ? { _meta: t._meta } : {}),
    })),
  };
}

async function callTool(params: Record<string, unknown> | undefined, ctx: ToolContext, id: JsonRpcId): Promise<JsonRpcResponse> {
  const name = params?.name;
  if (typeof name !== "string") return rpcError(id, JSONRPC_ERRORS.INVALID_PARAMS, "tools/call 需要 name 參數");
  const tool = TOOLS_BY_NAME.get(name);
  if (!tool) return rpcError(id, JSONRPC_ERRORS.INVALID_PARAMS, `未知的工具：${name}`);

  const rawArgs = params?.arguments ?? {};
  const parsed = tool.inputSchema.safeParse(rawArgs);
  if (!parsed.success) return rpcResult(id, errorResult(formatZodError(parsed.error)));

  try {
    let args = parsed.data as Record<string, unknown>;
    let override: string | undefined;
    if (tool.timezoneOverride) {
      const { timezone, ...rest } = args;
      override = typeof timezone === "string" ? timezone : undefined;
      args = rest;
    }
    const callCtx = await resolveTimeZone(ctx, override);
    return rpcResult(id, await tool.handler(args as typeof parsed.data, callCtx));
  } catch (err) {
    if (err instanceof ToolUserError) return rpcResult(id, errorResult(err.message));
    console.error(`[tool:${name}]`, err);
    return rpcResult(id, errorResult("伺服器處理時發生錯誤，請稍後再試。"));
  }
}

/**
 * 處理單一 JSON-RPC 訊息。notification（無 id）回傳 null。
 */
export async function handleJsonRpcMessage(message: unknown, ctx: ToolContext): Promise<JsonRpcResponse | null> {
  const parsed = requestSchema.safeParse(message);
  if (!parsed.success) {
    // JSON-RPC response（client 回覆 server request）或格式錯誤
    const maybe = message as { id?: unknown; result?: unknown; error?: unknown } | null;
    if (maybe && typeof maybe === "object" && ("result" in maybe || "error" in maybe)) return null;
    const rawId = maybe && typeof maybe === "object" ? maybe.id : undefined;
    const id = typeof rawId === "string" || typeof rawId === "number" ? rawId : null;
    return rpcError(id, JSONRPC_ERRORS.INVALID_REQUEST, "Invalid Request");
  }

  const { id, method, params } = parsed.data;
  const isNotification = id === undefined;
  if (isNotification) return null; // notifications/initialized、notifications/cancelled 等皆無需回應
  const rid: JsonRpcId = id;

  switch (method) {
    case "initialize":
      return rpcResult(rid, {
        protocolVersion: negotiateProtocolVersion(params?.protocolVersion),
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false, subscribe: false },
        },
        serverInfo: SERVER_INFO,
        instructions: SERVER_INSTRUCTIONS,
      });
    case "ping":
      return rpcResult(rid, {});
    case "tools/list":
      return rpcResult(rid, listToolsPayload());
    case "tools/call":
      return callTool(params, ctx, rid);
    case "resources/list":
      return rpcResult(rid, { resources: [{ ...DASHBOARD_RESOURCE, _meta: DASHBOARD_RESOURCE_META }] });
    case "resources/templates/list":
      return rpcResult(rid, { resourceTemplates: [] });
    case "resources/read": {
      if (params?.uri !== DASHBOARD_URI) {
        return rpcError(rid, -32002, `找不到資源：${String(params?.uri)}`);
      }
      return rpcResult(rid, {
        contents: [{ uri: DASHBOARD_URI, mimeType: MCP_APP_MIME, text: renderDashboardHtml(), _meta: DASHBOARD_RESOURCE_META }],
      });
    }
    case "prompts/list":
      return rpcResult(rid, { prompts: [] });
    case "logging/setLevel":
      return rpcResult(rid, {});
    default:
      return rpcError(rid, JSONRPC_ERRORS.METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}
