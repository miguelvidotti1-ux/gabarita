import { createHmac } from "crypto";
import fs from "fs";
import path from "path";
import type { Request, Response } from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createRateLimiter,
  createSessionToken,
  generateTotpCode,
  getTurnstileConfig,
  hashPassword,
  isAdminKeyValid,
  isOriginAllowed,
  isValidTurnstileKey,
  revokeAllUserSessions,
  revokeTokenJti,
  validateImageBuffer,
  validatePasswordStrength,
  validateUploadBuffer,
  verifyPassword,
  verifySessionToken,
  verifyTotpCode,
} from "../../server/securityMiddleware";
import {
  resolveAuthoritativePlan,
  verifyMercadoPagoWebhookSignature,
} from "../../server/mercadoPagoRoutes";
import {
  deleteVerifiedSubscription,
  getVerifiedSubscription,
  isPaymentAlreadyActivated,
  recordActivatedSubscription,
} from "../../server/subscriptionStore";
import { resolveAuthenticatedUser } from "../../server/authMiddleware";
import { resolveSpotifySessionCookieOnly } from "../../server/spotifyRoutes";
import { evaluatePremiumFromDoc } from "../features/sisu/sisuService";

const DATA_DIR = path.join(process.cwd(), "data");
const SNAPSHOT_FILES = [
  "subscriptions.json",
  "mp_payments.json",
  "revoked_sessions.json",
].map((name) => path.join(DATA_DIR, name));

const fileSnapshots = new Map<string, string | null>();

function makeMockReq(overrides: Partial<Request> = {}): Request {
  return {
    headers: {},
    query: {},
    body: {},
    path: "/api/test",
    method: "POST",
    ip: "127.0.0.1",
    socket: { remoteAddress: "127.0.0.1" } as any,
    ...overrides,
  } as Request;
}

function makeMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let jsonBody: unknown = null;
  const res = {
    setHeader(k: string, v: string) {
      headers[k] = String(v);
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
    end() {
      return this;
    },
  } as unknown as Response;

  return {
    res,
    get statusCode() {
      return statusCode;
    },
    get jsonBody() {
      return jsonBody;
    },
    headers,
  };
}

describe("Security Controls Verification", () => {
  beforeAll(() => {
    for (const fp of SNAPSHOT_FILES) {
      fileSnapshots.set(fp, fs.existsSync(fp) ? fs.readFileSync(fp, "utf-8") : null);
    }
  });

  afterAll(() => {
    for (const [fp, content] of fileSnapshots.entries()) {
      if (content === null) {
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      } else {
        fs.mkdirSync(path.dirname(fp), { recursive: true });
        fs.writeFileSync(fp, content, "utf-8");
      }
    }
  });

  it("signs, verifies, rejects tampering, and revokes session tokens per-jti and per-user", () => {
    const { token, payload } = createSessionToken({
      uid: "test_uid_sec_1",
      email: "TestUser@Example.com",
      role: "user",
    });

    const verified = verifySessionToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.uid).toBe("test_uid_sec_1");
    expect(verified?.email).toBe("testuser@example.com");

    // Tamper signature
    const tampered = token.slice(0, -4) + "dead";
    expect(verifySessionToken(tampered)).toBeNull();

    // Per-token revocation
    revokeTokenJti(payload.jti, payload.exp);
    expect(verifySessionToken(token)).toBeNull();

    // Global revocation across all devices for a user
    const sessionA = createSessionToken({ uid: "test_uid_sec_2", email: "user2@example.com" });
    expect(verifySessionToken(sessionA.token)).not.toBeNull();
    revokeAllUserSessions("test_uid_sec_2", "user2@example.com");
    expect(verifySessionToken(sessionA.token)).toBeNull();
  });

  it("enforces strong password rules and scrypt verification", () => {
    expect(validatePasswordStrength("123456").valid).toBe(false);
    expect(validatePasswordStrength("somenteletras").valid).toBe(false);
    expect(validatePasswordStrength("SenhaForte123").valid).toBe(true);

    const hash = hashPassword("SenhaForte123", "salt_seguro_test");
    expect(verifyPassword("SenhaForte123", "salt_seguro_test", hash)).toBe(true);
    expect(verifyPassword("SenhaErrada123", "salt_seguro_test", hash)).toBe(false);
  });

  it("validates admin API key via header + RFC 6238 TOTP and rejects ?admin_key= query strings", () => {
    const prevKey = process.env.ADMIN_KEY;
    const prevTotp = process.env.ADMIN_2FA_SECRET;
    process.env.ADMIN_KEY = "super-secret-admin-key-test";
    process.env.ADMIN_2FA_SECRET = "JBSWY3DPEHPK3PXP";

    try {
      const validTotp = generateTotpCode(process.env.ADMIN_2FA_SECRET);
      expect(verifyTotpCode(process.env.ADMIN_2FA_SECRET, validTotp)).toBe(true);
      expect(verifyTotpCode(process.env.ADMIN_2FA_SECRET, "000000")).toBe(false);

      // Query param alone must fail
      const queryOnlyReq = makeMockReq({
        query: { admin_key: "super-secret-admin-key-test" } as any,
      });
      expect(isAdminKeyValid(queryOnlyReq)).toBe(false);

      // Header key without 2FA must fail when ADMIN_2FA_SECRET is set
      const noTotpReq = makeMockReq({
        headers: { "x-admin-key": "super-secret-admin-key-test" },
      });
      expect(isAdminKeyValid(noTotpReq)).toBe(false);

      // Header key + valid TOTP succeeds
      const validReq = makeMockReq({
        headers: {
          "x-admin-key": "super-secret-admin-key-test",
          "x-admin-totp": validTotp,
        },
      });
      expect(isAdminKeyValid(validReq)).toBe(true);
    } finally {
      if (prevKey === undefined) delete process.env.ADMIN_KEY;
      else process.env.ADMIN_KEY = prevKey;
      if (prevTotp === undefined) delete process.env.ADMIN_2FA_SECRET;
      else process.env.ADMIN_2FA_SECRET = prevTotp;
    }
  });

  it("enforces sliding-window rate limits with 429 and Retry-After header", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      max: 2,
      keyPrefix: "test_limit",
    });

    let nextCalls = 0;
    const req = makeMockReq({ ip: "198.51.100.10" });

    const r1 = makeMockRes();
    limiter(req, r1.res, () => nextCalls++);
    const r2 = makeMockRes();
    limiter(req, r2.res, () => nextCalls++);
    expect(nextCalls).toBe(2);

    const r3 = makeMockRes();
    limiter(req, r3.res, () => nextCalls++);
    expect(nextCalls).toBe(2);
    expect(r3.statusCode).toBe(429);
    expect(Number(r3.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
  });

  it("permits trusted origins and blocks untrusted cross-origin requests", () => {
    expect(isOriginAllowed("http://localhost:3000", "localhost:3000")).toBe(true);
    expect(isOriginAllowed("https://ais-dev-example.us-east1.run.app")).toBe(true);
    expect(isOriginAllowed("https://evil-attacker.example.com", "localhost:3000")).toBe(false);
    expect(isOriginAllowed("http://ais-dev-example.us-east1.run.app")).toBe(false);
  });

  it("validates uploaded files by magic bytes and rejects spoofed executables or SVG/HTML scripts", () => {
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const validPdf = Buffer.from("%PDF-1.7\n1 0 obj\n", "ascii");
    const peExecutable = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    const elfBinary = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]);
    const svgXss = Buffer.from('<svg onload="alert(1)"><script>alert(1)</script></svg>', "utf-8");

    expect(validateImageBuffer(validPng)).toEqual({ ok: true, mime: "image/png" });
    expect(validateImageBuffer(peExecutable).ok).toBe(false);
    expect(validateImageBuffer(elfBinary).ok).toBe(false);
    expect(validateImageBuffer(svgXss).ok).toBe(false);

    expect(validateUploadBuffer(validPdf, ["application/pdf", "text/plain"])).toEqual({
      ok: true,
      mime: "application/pdf",
    });
    expect(validateUploadBuffer(svgXss, ["image/png", "text/plain"]).ok).toBe(false);
    expect(validateUploadBuffer(peExecutable, ["image/png", "application/pdf", "text/plain"]).ok).toBe(false);
  });

  it("resolves authoritative plan prices, verifies MP HMAC webhook signatures, and blocks payment replay", () => {
    const anual = resolveAuthoritativePlan("anual");
    expect(anual?.price).toBeGreaterThan(0);
    expect(resolveAuthoritativePlan("plano_inventado")).toBeNull();

    const prevMpSecret = process.env.MP_WEBHOOK_SECRET;
    process.env.MP_WEBHOOK_SECRET = "mp-webhook-test-secret";
    try {
      const dataId = "99887766";
      const reqId = "req-abc-123";
      const ts = "1700000000";
      const manifest = `id:${dataId};request-id:${reqId};ts:${ts};`;
      const v1 = createHmac("sha256", process.env.MP_WEBHOOK_SECRET).update(manifest).digest("hex");

      const validWebhookReq = makeMockReq({
        headers: {
          "x-signature": `ts=${ts},v1=${v1}`,
          "x-request-id": reqId,
        },
      });
      expect(verifyMercadoPagoWebhookSignature(validWebhookReq, dataId)).toBe(true);

      const forgedWebhookReq = makeMockReq({
        headers: {
          "x-signature": `ts=${ts},v1=deadbeef`,
          "x-request-id": reqId,
        },
      });
      expect(verifyMercadoPagoWebhookSignature(forgedWebhookReq, dataId)).toBe(false);
    } finally {
      if (prevMpSecret === undefined) delete process.env.MP_WEBHOOK_SECRET;
      else process.env.MP_WEBHOOK_SECRET = prevMpSecret;
    }

    const first = recordActivatedSubscription({
      paymentId: "mp_test_replay_999",
      uid: "user_alpha",
      email: "alpha@example.com",
      planId: "mensal",
      provider: "mercadopago",
      amount: 39.9,
    });
    expect(first.alreadyActivated).toBe(false);
    expect(isPaymentAlreadyActivated("mp_test_replay_999")?.uid).toBe("user_alpha");
    expect(getVerifiedSubscription("user_alpha")?.planId).toBe("mensal");

    // Replay attempt returns alreadyActivated: true and keeps original owner
    const second = recordActivatedSubscription({
      paymentId: "mp_test_replay_999",
      uid: "attacker_beta",
      email: "beta@example.com",
      planId: "anual",
      provider: "mercadopago",
      amount: 39.9,
    });
    expect(second.alreadyActivated).toBe(true);
    expect(second.record.uid).toBe("user_alpha");

    deleteVerifiedSubscription("user_alpha", "alpha@example.com");
    expect(getVerifiedSubscription("user_alpha")).toBeNull();
  });

  it("blocks admin elevation on unverified custom session tokens even for admin email", async () => {
    const { token } = createSessionToken({
      uid: "user_spoof_test",
      email: "miguelvidotti1@gmail.com",
      role: "user",
    });

    const req = makeMockReq({
      headers: { authorization: `Bearer ${token}` },
    });
    const resolved = await resolveAuthenticatedUser(req);
    expect(resolved).not.toBeNull();
    expect(resolved?.role).toBe("user");
    expect(resolved?.hasActiveSubscription).toBe(false);
    expect(resolved?.emailVerified).toBe(false);

    // Client-side helper must also never promote purely from email string
    const clientEval = evaluatePremiumFromDoc({
      email: "miguelvidotti1@gmail.com",
      role: "user",
    });
    expect(clientEval.isAdmin).toBe(false);
  });

  it("ignores x-session-id headers for Spotify sessions and keeps vip_keys.json free of default keys", () => {
    const spoofedReq = makeMockReq({
      headers: { "x-session-id": "11111111-1111-1111-1111-111111111111" },
      cookies: {},
    } as any);
    expect(resolveSpotifySessionCookieOnly(spoofedReq)).toBeUndefined();

    const cookieReq = makeMockReq({
      cookies: { spotify_session_id: "22222222-2222-4222-8222-222222222222" },
    } as any);
    expect(resolveSpotifySessionCookieOnly(cookieReq)).toBe("22222222-2222-4222-8222-222222222222");

    const vipRaw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "vip_keys.json"), "utf-8"));
    expect(Array.isArray(vipRaw)).toBe(true);
    expect(vipRaw).toHaveLength(0);
  });

  it("rejects malformed Turnstile keys so invalid env values never leak or break login", () => {
    expect(isValidTurnstileKey("M25032010@")).toBe(false);
    expect(isValidTurnstileKey("0x4AAAAAAAbCdEfGhIjKlMnOpQr")).toBe(true);

    const prevSite = process.env.VITE_TURNSTILE_SITE_KEY;
    const prevSecret = process.env.TURNSTILE_SECRET_KEY;
    process.env.VITE_TURNSTILE_SITE_KEY = "M25032010@";
    process.env.TURNSTILE_SECRET_KEY = "not-a-turnstile-secret";
    try {
      expect(getTurnstileConfig()).toEqual({ enabled: false, siteKey: "" });
    } finally {
      if (prevSite === undefined) delete process.env.VITE_TURNSTILE_SITE_KEY;
      else process.env.VITE_TURNSTILE_SITE_KEY = prevSite;
      if (prevSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
      else process.env.TURNSTILE_SECRET_KEY = prevSecret;
    }
  });
});
