import fs from "fs";
import path from "path";
import type { Request } from "express";

const DATA_DIR = path.join(process.cwd(), "data");
const AUDIT_LOG_PATH = path.join(DATA_DIR, "security_audit.log");
const MAX_LOG_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_MEMORY_ENTRIES = 250;

export type SecurityLevel = "info" | "warn" | "critical";

export interface SecurityAuditEntry {
  ts: string;
  level: SecurityLevel;
  event: string;
  actor?: string;
  ip?: string;
  path?: string;
  method?: string;
  status?: number;
  detail?: Record<string, unknown>;
}

const recentEntries: SecurityAuditEntry[] = [];

const SENSITIVE_KEY_RE =
  /^(password|senha|senha_hash|token|access_token|refresh_token|id_token|secret|api[_-]?key|admin[_-]?key|authorization|cookie|set-cookie|client_secret|mp_access_token|qr_code|code_verifier)$/i;

export function maskEmail(email?: string | null): string {
  if (!email || typeof email !== "string") return "";
  const clean = email.trim().toLowerCase();
  const at = clean.indexOf("@");
  if (at <= 1) return "***" + (at >= 0 ? clean.slice(at) : "");
  return `${clean[0]}***${clean.slice(at)}`;
}

export function getClientIp(req?: Request): string {
  if (!req) return "";
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && xf.length > 0) {
    return xf.split(",")[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket?.remoteAddress || "").slice(0, 64);
}

export function sanitizeAuditDetail(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[max-depth]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (value.length > 300) return `${value.slice(0, 297)}...`;
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeAuditDetail(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = "[REDACTED]";
      } else if (k.toLowerCase().includes("email") && typeof v === "string") {
        out[k] = maskEmail(v);
      } else {
        out[k] = sanitizeAuditDetail(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

function rotateIfNeeded(): void {
  try {
    if (!fs.existsSync(AUDIT_LOG_PATH)) return;
    const stat = fs.statSync(AUDIT_LOG_PATH);
    if (stat.size > MAX_LOG_BYTES) {
      const content = fs.readFileSync(AUDIT_LOG_PATH, "utf-8");
      const lines = content.trim().split("\n");
      const kept = lines.slice(Math.floor(lines.length / 2)).join("\n") + "\n";
      fs.writeFileSync(AUDIT_LOG_PATH, kept, "utf-8");
    }
  } catch {
    // Non-blocking audit log maintenance
  }
}

export function logSecurityEvent(entry: Omit<SecurityAuditEntry, "ts">): void {
  const sanitized: SecurityAuditEntry = {
    ts: new Date().toISOString(),
    level: entry.level,
    event: entry.event,
    actor: entry.actor ? (entry.actor.includes("@") ? maskEmail(entry.actor) : entry.actor.slice(0, 80)) : undefined,
    ip: entry.ip?.slice(0, 64),
    path: entry.path?.slice(0, 160),
    method: entry.method?.slice(0, 16),
    status: entry.status,
    detail: entry.detail
      ? (sanitizeAuditDetail(entry.detail) as Record<string, unknown>)
      : undefined,
  };

  recentEntries.push(sanitized);
  if (recentEntries.length > MAX_MEMORY_ENTRIES) {
    recentEntries.shift();
  }

  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    rotateIfNeeded();
    fs.appendFileSync(AUDIT_LOG_PATH, JSON.stringify(sanitized) + "\n", "utf-8");
  } catch {
    // Do not crash application flow on audit file write failure
  }
}

export function getRecentAuditLogs(limit = 100): SecurityAuditEntry[] {
  const safeLimit = Math.max(1, Math.min(250, Number(limit) || 100));
  if (recentEntries.length > 0) {
    return recentEntries.slice(-safeLimit).reverse();
  }
  try {
    if (!fs.existsSync(AUDIT_LOG_PATH)) return [];
    const lines = fs.readFileSync(AUDIT_LOG_PATH, "utf-8").trim().split("\n").filter(Boolean);
    return lines
      .slice(-safeLimit)
      .reverse()
      .map((line) => JSON.parse(line) as SecurityAuditEntry);
  } catch {
    return [];
  }
}
