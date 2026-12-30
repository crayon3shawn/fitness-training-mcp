/**
 * Cloudflare Access JWT verification for /dashboard and /dashboard/api/*.
 *
 * Access sits in front of the workers.dev hostname; the Worker also checks the
 * Cf-Access-Jwt-Assertion header itself (defense in depth). Fails closed: unset
 * ACCESS_TEAM_DOMAIN / ACCESS_AUD, a missing token or any verification failure → not ok.
 */

export interface AccessEnv {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
}

export type AccessResult = { ok: true; email?: string } | { ok: false; reason: string };

interface Jwk extends JsonWebKey {
  kid?: string;
}

type Fetcher = (input: string) => Promise<Response>;

const CERTS_TTL_MS = 10 * 60 * 1000;
const certsCache = new Map<string, { at: number; keys: Jwk[] }>();

/** For tests. */
export function clearAccessCertsCache(): void {
  certsCache.clear();
}

/** Accepts "team.cloudflareaccess.com" or "https://team.cloudflareaccess.com/". */
export function normalizeTeamDomain(raw: string): string {
  return raw.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

function b64urlDecode(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson(s: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(new TextDecoder().decode(b64urlDecode(s)));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

async function getKeys(teamDomain: string, fetcher: Fetcher, nowMs: number, forceRefresh = false): Promise<Jwk[]> {
  const cached = certsCache.get(teamDomain);
  if (!forceRefresh && cached && nowMs - cached.at < CERTS_TTL_MS) return cached.keys;
  const res = await fetcher(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`certs fetch failed: ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  certsCache.set(teamDomain, { at: nowMs, keys });
  return keys;
}

export async function verifyAccessJwt(
  token: string | null,
  env: AccessEnv,
  opts: { fetcher?: Fetcher; now?: () => Date } = {},
): Promise<AccessResult> {
  const teamDomain = env.ACCESS_TEAM_DOMAIN ? normalizeTeamDomain(env.ACCESS_TEAM_DOMAIN) : "";
  const aud = env.ACCESS_AUD?.trim() ?? "";
  if (!teamDomain || !aud) return { ok: false, reason: "access_not_configured" };
  if (!token) return { ok: false, reason: "missing_token" };

  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed_token" };
  const [h, p, sig] = parts as [string, string, string];
  const header = b64urlJson(h);
  const payload = b64urlJson(p);
  if (!header || !payload) return { ok: false, reason: "malformed_token" };
  if (header.alg !== "RS256") return { ok: false, reason: "unsupported_alg" };

  const fetcher: Fetcher = opts.fetcher ?? ((u) => fetch(u));
  const nowMs = (opts.now?.() ?? new Date()).getTime();

  let signature: Uint8Array;
  try {
    signature = b64urlDecode(sig);
  } catch {
    return { ok: false, reason: "malformed_token" };
  }

  const kid = typeof header.kid === "string" ? header.kid : undefined;
  let jwk: Jwk | undefined;
  try {
    let keys = await getKeys(teamDomain, fetcher, nowMs);
    jwk = keys.find((k) => k.kid === kid);
    if (!jwk) {
      // key rotation: refresh once
      keys = await getKeys(teamDomain, fetcher, nowMs, true);
      jwk = keys.find((k) => k.kid === kid);
    }
  } catch {
    return { ok: false, reason: "certs_unavailable" };
  }
  if (!jwk || jwk.kty !== "RSA") return { ok: false, reason: "unknown_key" };

  let valid = false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, new TextEncoder().encode(`${h}.${p}`));
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: "bad_signature" };

  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return { ok: false, reason: "wrong_aud" };

  const nowSec = Math.floor(nowMs / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) return { ok: false, reason: "expired" };
  if (typeof payload.nbf === "number" && payload.nbf > nowSec + 60) return { ok: false, reason: "not_yet_valid" };
  if (typeof payload.iss === "string" && payload.iss !== `https://${teamDomain}`) return { ok: false, reason: "wrong_issuer" };

  return { ok: true, email: typeof payload.email === "string" ? payload.email : undefined };
}
