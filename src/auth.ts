/** Bearer Token 驗證。 */

export function extractBearerToken(header: string | null): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = m?.[1]?.trim();
  return token ? token : null;
}

/** 以 SHA-256 摘要後逐位元比較，避免長度與內容的時序側通道。 */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const va = new Uint8Array(da);
  const vb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i]! ^ vb[i]!;
  return diff === 0;
}

export type AuthResult = { ok: true } | { ok: false; status: 401 | 500; message: string };

/** 驗證請求。未設定 API_KEY 時一律拒絕（fail closed）。 */
export async function authorize(request: Request, apiKey: string | undefined): Promise<AuthResult> {
  if (!apiKey) {
    return { ok: false, status: 500, message: "伺服器尚未設定 API_KEY（請執行 wrangler secret put API_KEY）" };
  }
  const token = extractBearerToken(request.headers.get("Authorization"));
  if (!token) return { ok: false, status: 401, message: "缺少 Authorization: Bearer <API_KEY>" };
  if (!(await timingSafeEqual(token, apiKey))) return { ok: false, status: 401, message: "API Key 無效" };
  return { ok: true };
}
