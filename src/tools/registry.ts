import { z } from "zod";
import type { Repo } from "../db/repo";

export interface ToolContext {
  repo: Repo;
  timeZone: string;
  /** 可注入的目前時間（方便測試）。 */
  now: () => Date;
}

export interface TextContent {
  type: "text";
  text: string;
}

export interface EmbeddedResourceContent {
  type: "resource";
  resource: { uri: string; mimeType: string; text: string };
}

export interface ToolResult {
  content: (TextContent | EmbeddedResourceContent)[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
}

export interface ToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface ToolDefinition<S extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  description: string;
  inputSchema: S;
  annotations?: ToolAnnotations;
  _meta?: Record<string, unknown>;
  handler: (args: z.output<S>, ctx: ToolContext) => Promise<ToolResult>;
}

/** 保留泛型推導的定義輔助函式。 */
export function defineTool<S extends z.ZodObject>(def: ToolDefinition<S>): ToolDefinition {
  return def as unknown as ToolDefinition;
}

/** 使用者可預期的錯誤（例如找不到 id），會以 isError 工具結果回傳，而不是 JSON-RPC 錯誤。 */
export class ToolUserError extends Error {}

export function textResult(text: string, structuredContent?: Record<string, unknown>): ToolResult {
  return structuredContent ? { content: [{ type: "text", text }], structuredContent } : { content: [{ type: "text", text }] };
}

export function errorResult(text: string): ToolResult {
  return { content: [{ type: "text", text: `❌ ${text}` }], isError: true };
}

/** 將 zod 驗證錯誤轉為易讀的中文訊息。 */
export function formatZodError(error: z.ZodError): string {
  const lines = error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "(參數)";
    return `• ${path}：${issue.message}`;
  });
  return `參數驗證失敗：\n${lines.join("\n")}`;
}

/** 轉為 MCP tools/list 所需的 JSON Schema。 */
export function toJsonSchema(schema: z.ZodObject): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}
