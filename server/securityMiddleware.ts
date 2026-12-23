import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import fs from "fs";
import path from "path";
import type { Request, Response, NextFunction, RequestHandler } from "express";
import { getClientIp, logSecurityEvent } from "./auditLogger";

const DATA_DIR = path.join(process.cwd(), "data");
const REVOCATIONS_PATH = path.join(DATA_DIR, "revoked_sessions.json");

// Ephemeral in-memory fallback when AUTH_SECRET / SESSION_SECRET env var is unset;
// never writes secret files inside the project workspace.
const RUNTIME_AUTH_SECRET =
  (process.env.AUTH_SECRET || process.env.SESSION_SECRET || "").trim() ||
  randomBytes(32).toString("hex");

export const SESSION_COOKIE_NAME = "gabarita_session";

export interface SessionTokenPayload {
  uid: string;
  email: string;
  role: "admin" | "user";
  jti: string;
  iat: number;
  exp: number;
}

interface RevocationStore {
  revokedJtis: Record<string, number>; // jti -> exp ms
  userRevokedBefore: Record<string, number>; // uid/email -> ms timestamp
}

let revocationCache: RevocationStore | null = null;

function loadRevocations(): RevocationStore {
  if (revocationCache) return revocationCache;
  try {
    if (fs.existsSync(REVOCATIONS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(REVOCATIONS_PATH, "utf-8")) as RevocationStore;
      if (parsed && typeof parsed === "object") {
        revocationCache = {
          revokedJtis: parsed.revokedJtis || {},
          userRevokedBefore: parsed.userRevokedBefore || {},
        };
        return revocationCache;
      }
    }
  } catch {
    // Fallback to empty revocation store
  }
  revocationCache = { revokedJtis: {}, userRevokedBefore: {} };
  return revocationCache;
}

function saveRevocations(store: RevocationStore): void {
  const now = Date.now();
  for (const [jti, expMs] of Object.entries(store.revokedJtis)) {
    if (expMs < now) delete store.revokedJtis[jti];
  }
  revocationCache = store;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(REVOCATIONS_PATH, JSON.stringify(store, null, 2), "utf-8");
  } catch {
    // Best-effort persistence
  }
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function createSessionToken(params: {
  uid: string;
  email: string;
  role?: "admin" | "user";
  lembrar?: boolean;
}): { token: string; payload: SessionTokenPayload } {
  const now = Date.now();
  const ttlMs = params.lembrar ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  const payload: SessionTokenPayload = {
    uid: params.uid,
    email: params.email.toLowerCase().trim(),
    role: params.role || "user",
    jti: randomBytes(16).toString("hex"),
    iat: now,
    exp: now + ttlMs,
  };
  const b64 = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = createHmac("sha256", RUNTIME_AUTH_SECRET).update(b64).digest("hex");
  return {
    token: `auth_vesthub_${b64}.${sig}`,
    payload,
  };
}

export function revokeTokenJti(jti: string, expMs?: number): void {
  if (!jti) return;
  const store = loadRevocations();
  store.revokedJtis[jti] = expMs || Date.now() + 7 * 24 * 60 * 60 * 1000;
  saveRevocations(store);
}

export function revokeAllUserSessions(uid: string, email?: string): void {
  const store = loadRevocations();
  const now = Date.now();
  if (uid) store.userRevokedBefore[uid] = now;
  if (email) store.userRevokedBefore[email.toLowerCase()] = now;
  saveRevocations(store);
}

export function isUserTokenRevoked(uid: string, email: string | undefined, issuedAtMs: number): boolean {
  const store = loadRevocations();
  const uidCutoff = uid ? store.userRevokedBefore[uid] || 0 : 0;
  const emailCutoff = email ? store.userRevokedBefore[email.toLowerCase()] || 0 : 0;
  const cutoff = Math.max(uidCutoff, emailCutoff);
  return cutoff > 0 && issuedAtMs <= cutoff;
}

export function isTokenRevoked(payload: SessionTokenPayload): boolean {
  const store = loadRevocations();
  if (store.revokedJtis[payload.jti]) return true;
  return isUserTokenRevoked(payload.uid, payload.email, payload.iat);
}

export function verifySessionToken(rawOrBearer?: string | null): SessionTokenPayload | null {
  if (!rawOrBearer || typeof rawOrBearer !== "string") return null;
  const raw = rawOrBearer.startsWith("Bearer ") ? rawOrBearer.slice(7).trim() : rawOrBearer.trim();
  if (!raw.startsWith("auth_vesthub_")) return null;

  const rest = raw.slice("auth_vesthub_".length);
  const dot = rest.lastIndexOf(".");
  if (dot <= 0) return null;

  const b64 = rest.slice(0, dot);
  const sig = rest.slice(dot + 1);
  const expected = createHmac("sha256", RUNTIME_AUTH_SECRET).update(b64).digest("hex");

  if (!timingSafeEqualStr(sig, expected)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf-8")) as Partial<SessionTokenPayload>;
    if (!parsed || !parsed.email || !parsed.uid || !parsed.exp || !parsed.jti || !parsed.iat) {
      return null;
    }
    if (Date.now() > Number(parsed.exp)) return null;
    const payload: SessionTokenPayload = {
      uid: String(parsed.uid),
      email: String(parsed.email).toLowerCase(),
      role: parsed.role === "admin" ? "admin" : "user",
      jti: String(parsed.jti),
      iat: Number(parsed.iat),
      exp: Number(parsed.exp),
    };
    if (isTokenRevoked(payload)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== "string" || password.length < 8) {
    return { valid: false, reason: "A senha deve ter pelo menos 8 caracteres." };
  }
  if (password.length > 128) {
    return { valid: false, reason: "A senha excede o tamanho máximo permitido." };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: "A senha deve conter pelo menos uma letra maiúscula." };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, reason: "A senha deve conter pelo menos uma letra minúscula." };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, reason: "A senha deve conter pelo menos um número." };
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return { valid: false, reason: "A senha deve conter pelo menos um caractere especial." };
  }
  return { valid: true };
}

export function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString("hex");
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashPassword(password, salt), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

// ===== RFC 6238 TOTP for Admin 2FA =====
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secretBase32: string, timestampMs = Date.now(), stepSec = 30): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSec);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const bin =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(bin % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(secretBase32: string, code: string, timestampMs = Date.now()): boolean {
  const cleanCode = String(code || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleanCode) || !secretBase32.trim()) return false;
  for (const drift of [-1, 0, 1]) {
    const expected = generateTotpCode(secretBase32, timestampMs + drift * 30_000);
    if (timingSafeEqualStr(cleanCode, expected)) return true;
  }
  return false;
}

export function isAdminKeyValid(req: Request): boolean {
  const configuredKey = (process.env.ADMIN_KEY || "").trim();
  if (!configuredKey) return false;
  // Query parameter ?admin_key= is explicitly rejected so secrets never leak in URLs/logs
  const providedHeader = req.headers["x-admin-key"];
  const provided = Array.isArray(providedHeader) ? providedHeader[0] : providedHeader;
  if (!provided || typeof provided !== "string") return false;
  const keyMatch = timingSafeEqualStr(provided.trim(), configuredKey);
  if (!keyMatch) return false;

  const totpSecret = (process.env.ADMIN_2FA_SECRET || "").trim();
  if (totpSecret) {
    const totpHeader = req.headers["x-admin-totp"];
    const totp = Array.isArray(totpHeader) ? totpHeader[0] : totpHeader;
    if (!totp || !verifyTotpCode(totpSecret, totp)) {
      return false;
    }
  }
  return true;
}

// ===== Security Headers =====
export const securityHeadersMiddleware: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  const isSensitiveResetRoute = req.path === "/redefinir-senha";
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", isSensitiveResetRoute ? "no-referrer" : "strict-origin-when-cross-origin");
  if (isSensitiveResetRoute) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
  }
  res.setHeader("Permissions-Policy", "camera=(), geolocation=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");

  const isHttps =
    req.secure ||
    req.headers["x-forwarded-proto"] === "https" ||
    process.env.NODE_ENV === "production";
  if (isHttps) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  const cspDirectives = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://challenges.cloudflare.com https://sdk.scdn.co https://apis.google.com https://www.gstatic.com https://*.firebaseapp.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net",
    "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://www.gstatic.com https://accounts.google.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.mercadopago.com https://api.spotify.com https://accounts.spotify.com https://lrclib.net https://challenges.cloudflare.com https://www.google-analytics.com https://region1.google-analytics.com wss://*.firebaseio.com wss://*.run.app",
    "frame-src 'self' https://open.spotify.com https://*.firebaseapp.com https://accounts.google.com https://challenges.cloudflare.com https://www.mercadopago.com.br https://*.mercadopago.com",
    "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.run.app",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://www.mercadopago.com.br https://accounts.spotify.com",
  ];
  res.setHeader("Content-Security-Policy", cspDirectives.join("; "));
  next();
};

// ===== Strict CORS =====
export function isOriginAllowed(origin: string, hostHeader?: string): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (hostHeader && parsed.host === hostHeader) return true;
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") return true;
    if (
      parsed.protocol === "https:" &&
      (parsed.hostname.endsWith(".run.app") ||
        parsed.hostname === "aistudio.google.com" ||
        parsed.hostname === "gabarita.ai.studio")
    ) {
      return true;
    }
    const appUrl = (process.env.APP_URL || "").trim();
    if (appUrl) {
      try {
        if (new URL(appUrl).origin === parsed.origin) return true;
      } catch {
        // Ignore invalid APP_URL
      }
    }
    const extraOrigins = (process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (extraOrigins.includes(parsed.origin)) return true;
  } catch {
    return false;
  }
  return false;
}

export const strictCorsMiddleware: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  res.setHeader("Vary", "Origin");

  if (!origin) {
    return next();
  }

  const hostHeader = typeof req.headers.host === "string" ? req.headers.host : undefined;
  if (isOriginAllowed(origin, hostHeader)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Admin-Key, X-Admin-TOTP");
    if (req.method === "OPTIONS") {
      return res.status(204).end();
    }
    return next();
  }

  if (req.path.startsWith("/api/")) {
    logSecurityEvent({
      level: "warn",
      event: "cors_blocked",
      ip: getClientIp(req),
      path: req.path,
      method: req.method,
      status: 403,
      detail: { origin },
    });
    return res.status(403).json({ erro: "Origem não autorizada." });
  }
  return next();
};

// ===== Sliding-Window Rate Limiter =====
export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  keyPrefix: string;
  keyFn?: (req: Request) => string;
  message?: string;
}

export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const hits = new Map<string, number[]>();
  let opsCount = 0;

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const rawKey = options.keyFn ? options.keyFn(req) : getClientIp(req) || "unknown";
    const key = `${options.keyPrefix}:${rawKey}`;
    const recent = (hits.get(key) || []).filter((ts) => now - ts < options.windowMs);

    if (recent.length >= options.max) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((options.windowMs - (now - oldest)) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.setHeader("X-RateLimit-Limit", String(options.max));
      res.setHeader("X-RateLimit-Remaining", "0");
      logSecurityEvent({
        level: "warn",
        event: "rate_limit_exceeded",
        ip: getClientIp(req),
        path: req.path,
        method: req.method,
        status: 429,
        detail: { limiter: options.keyPrefix },
      });
      return res.status(429).json({
        erro: options.message || "Muitas requisições. Aguarde alguns instantes e tente novamente.",
      });
    }

    recent.push(now);
    hits.set(key, recent);
    res.setHeader("X-RateLimit-Limit", String(options.max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, options.max - recent.length)));

    opsCount++;
    if (opsCount % 500 === 0) {
      for (const [k, arr] of hits.entries()) {
        if (!arr.some((ts) => now - ts < options.windowMs)) {
          hits.delete(k);
        }
      }
    }
    next();
  };
}

// ===== Magic-Byte Upload Validation =====
export function detectBufferMime(buf: Buffer): string | null {
  if (!buf || buf.length < 4) return null;
  // Reject executable binaries & active HTML/SVG payloads upfront
  if (buf[0] === 0x4d && buf[1] === 0x5a) return null; // PE/MZ
  if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return null; // ELF

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // WEBP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  // PDF: %PDF-
  if (buf.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf";
  }
  return null;
}

export function validateImageBuffer(buf: Buffer, maxBytes = 8 * 1024 * 1024): { ok: boolean; mime?: string; reason?: string } {
  if (!buf || buf.length === 0) return { ok: false, reason: "Arquivo vazio." };
  if (buf.length > maxBytes) return { ok: false, reason: "Imagem excede o limite máximo permitido." };
  const detected = detectBufferMime(buf);
  if (!detected || !detected.startsWith("image/")) {
    return { ok: false, reason: "Formato de imagem inválido (assinatura de arquivo não reconhecida)." };
  }
  return { ok: true, mime: detected };
}

export function validateUploadBuffer(
  buf: Buffer,
  allowedMimes: string[],
  maxBytes = 8 * 1024 * 1024
): { ok: boolean; mime?: string; reason?: string } {
  if (!buf || buf.length === 0) return { ok: false, reason: "Arquivo vazio." };
  if (buf.length > maxBytes) return { ok: false, reason: "Arquivo excede o limite de tamanho permitido." };

  const magic = detectBufferMime(buf);
  if (magic && allowedMimes.includes(magic)) {
    return { ok: true, mime: magic };
  }

  // Plain-text fallback only if text/plain is allowed and buffer has no null bytes or active script tags
  if (allowedMimes.includes("text/plain")) {
    if (buf.includes(0)) {
      return { ok: false, reason: "Arquivo binário não permitido neste formato." };
    }
    const textPreview = buf.subarray(0, Math.min(buf.length, 4096)).toString("utf-8").toLowerCase();
    if (textPreview.includes("<script") || textPreview.includes("<svg") || textPreview.includes("<?php")) {
      return { ok: false, reason: "Conteúdo potencialmente malicioso bloqueado." };
    }
    return { ok: true, mime: "text/plain" };
  }

  return { ok: false, reason: "Tipo de arquivo não suportado ou assinatura inválida." };
}

// ===== Cloudflare Turnstile Verification =====
export function isValidTurnstileKey(value?: string): boolean {
  if (!value || typeof value !== "string") return false;
  return /^[0-3]x[0-9A-Za-z_-]{16,}$/.test(value.trim());
}

export function getTurnstileConfig(): { enabled: boolean; siteKey: string } {
  const secret = (process.env.TURNSTILE_SECRET_KEY || "").trim();
  const siteKey = (process.env.VITE_TURNSTILE_SITE_KEY || process.env.TURNSTILE_SITE_KEY || "").trim();
  const validPair = isValidTurnstileKey(secret) && isValidTurnstileKey(siteKey);
  return {
    enabled: validPair,
    siteKey: validPair ? siteKey : "",
  };
}

export async function verifyTurnstileToken(
  token?: string | null,
  ip?: string
): Promise<{ enabled: boolean; ok: boolean; reason?: string }> {
  const { enabled } = getTurnstileConfig();
  const secret = (process.env.TURNSTILE_SECRET_KEY || "").trim();
  if (!enabled || !isValidTurnstileKey(secret)) {
    return { enabled: false, ok: true };
  }
  if (!token || typeof token !== "string" || token.trim().length < 10) {
    return { enabled: true, ok: false, reason: "Confirme a verificação anti-robô para continuar." };
  }
  try {
    const form = new URLSearchParams();
    form.set("secret", secret);
    form.set("response", token.trim());
    if (ip) form.set("remoteip", ip);

    const resp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
    });
    const data = (await resp.json()) as { success?: boolean };
    if (!data?.success) {
      return { enabled: true, ok: false, reason: "Verificação anti-robô falhou. Tente novamente." };
    }
    return { enabled: true, ok: true };
  } catch {
    return { enabled: true, ok: false, reason: "Não foi possível validar o anti-robô no momento." };
  }
}

export function getAllowedAppOrigin(req?: Request): string {
  const envOrigin = (process.env.APP_URL || "").trim();
  if (envOrigin) {
    try {
      return new URL(envOrigin).origin;
    } catch {
      // Ignore invalid env URL
    }
  }
  if (req) {
    const host = req.headers.host;
    const proto = req.headers["x-forwarded-proto"] === "https" || req.secure ? "https" : "http";
    if (host) return `${proto}://${host}`;
  }
  return "http://localhost:3000";
}
