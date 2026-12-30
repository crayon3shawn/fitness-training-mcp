import { beforeEach, describe, expect, it } from "vitest";
import { clearAccessCertsCache, normalizeTeamDomain, verifyAccessJwt } from "../src/access";
import type { Env } from "../src/index";
import { createHarness, FIXED_NOW, type Harness } from "./helpers/mcp";

const TEAM = "myteam.cloudflareaccess.com";
const AUD = "aud-tag-123";
const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
const nowSec = Math.floor(FIXED_NOW.getTime() / 1000);

const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

async function makeKeys(kid: string) {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  return { pair, jwk: { ...jwk, kid, alg: "RS256", use: "sig" } };
}

async function sign(privateKey: CryptoKey, payload: Record<string, unknown>, header: Record<string, unknown>) {
  const input = `${enc(header)}.${enc(payload)}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(input));
  return `${input}.${Buffer.from(sig).toString("base64url")}`;
}

let keys: Awaited<ReturnType<typeof makeKeys>>;
let other: Awaited<ReturnType<typeof makeKeys>>;
let fetchCount = 0;
const fetcher = async (url: string) => {
  fetchCount++;
  expect(url).toBe(`https://${TEAM}/cdn-cgi/access/certs`);
  return new Response(JSON.stringify({ keys: [keys.jwk] }), { headers: { "Content-Type": "application/json" } });
};
const now = () => FIXED_NOW;
const goodPayload = () => ({ aud: [AUD], exp: nowSec + 600, iat: nowSec - 10, iss: `https://${TEAM}`, email: "me@example.com" });

beforeEach(async () => {
  clearAccessCertsCache();
  fetchCount = 0;
  keys ??= await makeKeys("k1");
  other ??= await makeKeys("k1");
});

describe("verifyAccessJwt", () => {
  it("accepts a valid RS256 token with matching aud and future exp", async () => {
    const token = await sign(keys.pair.privateKey, goodPayload(), { alg: "RS256", kid: "k1" });
    expect(await verifyAccessJwt(token, env, { fetcher, now })).toEqual({ ok: true, email: "me@example.com" });
    // certs are cached
    await verifyAccessJwt(token, env, { fetcher, now });
    expect(fetchCount).toBe(1);
  });

  it("accepts aud as a string and a team domain given as a URL", async () => {
    const token = await sign(keys.pair.privateKey, { ...goodPayload(), aud: AUD }, { alg: "RS256", kid: "k1" });
    const r = await verifyAccessJwt(token, { ACCESS_TEAM_DOMAIN: `https://${TEAM}/`, ACCESS_AUD: AUD }, { fetcher, now });
    expect(r.ok).toBe(true);
    expect(normalizeTeamDomain(" https://x.cloudflareaccess.com// ")).toBe("x.cloudflareaccess.com");
  });

  it("rejects the wrong aud", async () => {
    const token = await sign(keys.pair.privateKey, { ...goodPayload(), aud: ["someone-else"] }, { alg: "RS256", kid: "k1" });
    expect(await verifyAccessJwt(token, env, { fetcher, now })).toEqual({ ok: false, reason: "wrong_aud" });
  });

  it("rejects an expired token", async () => {
    const token = await sign(keys.pair.privateKey, { ...goodPayload(), exp: nowSec - 1 }, { alg: "RS256", kid: "k1" });
    expect(await verifyAccessJwt(token, env, { fetcher, now })).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a token without exp", async () => {
    const { exp: _exp, ...noExp } = goodPayload();
    const token = await sign(keys.pair.privateKey, noExp, { alg: "RS256", kid: "k1" });
    expect((await verifyAccessJwt(token, env, { fetcher, now })).ok).toBe(false);
  });

  it("rejects a token signed by a different key with the same kid", async () => {
    const token = await sign(other.pair.privateKey, goodPayload(), { alg: "RS256", kid: "k1" });
    expect(await verifyAccessJwt(token, env, { fetcher, now })).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects alg none / HS256 and unknown kid", async () => {
    const none = `${enc({ alg: "none" })}.${enc(goodPayload())}.`;
    expect((await verifyAccessJwt(none, env, { fetcher, now })).ok).toBe(false);
    const unknown = await sign(keys.pair.privateKey, goodPayload(), { alg: "RS256", kid: "nope" });
    expect(await verifyAccessJwt(unknown, env, { fetcher, now })).toEqual({ ok: false, reason: "unknown_key" });
  });

  it("rejects a missing or malformed token", async () => {
    expect(await verifyAccessJwt(null, env, { fetcher, now })).toEqual({ ok: false, reason: "missing_token" });
    expect((await verifyAccessJwt("abc", env, { fetcher, now })).ok).toBe(false);
  });

  it("fails closed when ACCESS_TEAM_DOMAIN or ACCESS_AUD is unset", async () => {
    const token = await sign(keys.pair.privateKey, goodPayload(), { alg: "RS256", kid: "k1" });
    for (const e of [{}, { ACCESS_TEAM_DOMAIN: TEAM }, { ACCESS_AUD: AUD }, { ACCESS_TEAM_DOMAIN: " ", ACCESS_AUD: AUD }]) {
      expect(await verifyAccessJwt(token, e, { fetcher, now })).toEqual({ ok: false, reason: "access_not_configured" });
    }
    expect(fetchCount).toBe(0);
  });

  it("fails closed when the certs endpoint is down", async () => {
    const token = await sign(keys.pair.privateKey, goodPayload(), { alg: "RS256", kid: "k1" });
    const down = async () => new Response("nope", { status: 500 });
    expect(await verifyAccessJwt(token, env, { fetcher: down, now })).toEqual({ ok: false, reason: "certs_unavailable" });
  });
});

describe("/dashboard routes", () => {
  let h: Harness;
  beforeEach(() => {
    h = createHarness();
  });

  const get = (path: string, token: string | null, e: Env = { ...h.env, ...env }) =>
    import("../src/index").then(({ handleRequest }) =>
      handleRequest(
        new Request(`https://example.test${path}`, { headers: token ? { "Cf-Access-Jwt-Assertion": token } : {} }),
        e,
        now,
        { fetcher },
      ),
    );

  it("returns 403 without a token, with a bad token, or when Access vars are unset", async () => {
    const good = await sign(keys.pair.privateKey, goodPayload(), { alg: "RS256", kid: "k1" });
    const expired = await sign(keys.pair.privateKey, { ...goodPayload(), exp: nowSec - 5 }, { alg: "RS256", kid: "k1" });
    const wrongAud = await sign(keys.pair.privateKey, { ...goodPayload(), aud: "x" }, { alg: "RS256", kid: "k1" });
    for (const path of ["/dashboard", "/dashboard/", "/dashboard/app.js", "/dashboard/api/summary", "/dashboard/api/anything"]) {
      expect((await get(path, null)).status).toBe(403);
      expect((await get(path, expired)).status).toBe(403);
      expect((await get(path, wrongAud)).status).toBe(403);
      expect((await get(path, good, { ...h.env })).status).toBe(403); // vars unset
    }
  });

  it("does not accept the MCP API key in place of Access", async () => {
    const res = await (await import("../src/index")).handleRequest(
      new Request("https://example.test/dashboard/api/summary", { headers: { Authorization: "Bearer test-api-key-1234567890" } }),
      { ...h.env, ...env },
      now,
      { fetcher },
    );
    expect(res.status).toBe(403);
  });

  it("serves the page, client and JSON summary with a valid token (read-only)", async () => {
    await h.call("log_workout", { workout_date: "2026-12-22", split_name: "Legs", duration_min: 60, rpe: 8 });
    await h.call("log_workout", { workout_date: "2026-12-15", split_name: "Push", duration_min: 45 });
    await h.call("log_evolt_scan", { scan_date: "2026-12-01", weight_kg: 78, body_fat_pct: 18 });
    const token = await sign(keys.pair.privateKey, goodPayload(), { alg: "RS256", kid: "k1" });

    const page = await get("/dashboard", token);
    expect(page.status).toBe(200);
    expect(page.headers.get("Content-Type")).toContain("text/html");
    expect(page.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(page.headers.get("Cache-Control")).toBe("no-store");
    const html = await page.text();
    expect(html).toContain('<script src="/dashboard/app.js"');
    expect(html).toContain("prefers-reduced-transparency");

    const js = await get("/dashboard/app.js", token);
    expect(js.status).toBe(200);
    const code = await js.text();
    expect(code).toContain("/dashboard/api/summary");
    expect(code).not.toContain("innerHTML");
    expect(code).not.toMatch(/method:\s*"(POST|PUT|DELETE)"/);

    const api = await get("/dashboard/api/summary", token);
    expect(api.status).toBe(200);
    const d: any = await api.json();
    expect(d.workouts.map((w: any) => w.split_name)).toEqual(["Legs", "Push"]);
    expect(d.weekly_volume).toHaveLength(26);
    expect(d.weekly_volume.at(-1)).toMatchObject({ sessions: 1, minutes: 60 });
    expect(d.splits.map((s: any) => s.split_name).sort()).toEqual(["Legs", "Push"]);
    expect(d.evolt.scans).toHaveLength(1);
    expect(d.nutrition.daily_kcal).toHaveLength(14);
    expect(d.glance.stats.length).toBeLessThanOrEqual(3);
  });

  it("rejects writes on /dashboard/*", async () => {
    const token = await sign(keys.pair.privateKey, goodPayload(), { alg: "RS256", kid: "k1" });
    const res = await (await import("../src/index")).handleRequest(
      new Request("https://example.test/dashboard/api/summary", { method: "POST", headers: { "Cf-Access-Jwt-Assertion": token } }),
      { ...h.env, ...env },
      now,
      { fetcher },
    );
    expect(res.status).toBe(405);
  });
});
