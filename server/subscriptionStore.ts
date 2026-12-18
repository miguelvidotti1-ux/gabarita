import fs from "fs";
import os from "os";
import path from "path";
import { PLANOS_CONFIG, PlanoId } from "../shared/planos";

let runtimeVitestDataDir: string | null = null;
if (process.env.VITEST === "true") {
  runtimeVitestDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "gabarita-pay-test-"));
}

const DATA_DIR = runtimeVitestDataDir || path.join(process.cwd(), "data");
const SUBSCRIPTIONS_PATH = path.join(DATA_DIR, "subscriptions.json");
const MP_PAYMENTS_PATH = path.join(DATA_DIR, "mp_payments.json");

export function getActiveDataDir(): string {
  return DATA_DIR;
}

export interface VerifiedSubscriptionRecord {
  uid: string;
  email?: string;
  planId: string;
  paymentId: string;
  provider: "mercadopago" | "vip";
  status: "approved" | "active";
  amount?: number;
  activatedAt: string;
  expiresAt: string;
}

export interface ActivatedPaymentRecord {
  paymentId: string;
  uid: string;
  email?: string;
  planId: string;
  amount: number;
  activatedAt: string;
  status?: "approved" | "refunded" | "charged_back";
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, "utf-8");
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
  } catch {
    // Ignore storage error without leaking secrets
  }
}

export function getPlanDurationDays(planId: string): number {
  const rawKey = planId.toLowerCase();
  if (rawKey in PLANOS_CONFIG) {
    return PLANOS_CONFIG[rawKey as PlanoId].duracao_dias;
  }
  if (rawKey === "vip_pro") return 365;
  return 30;
}

export function isPaymentAlreadyActivated(paymentId: string): ActivatedPaymentRecord | null {
  const map = readJsonFile<Record<string, ActivatedPaymentRecord>>(MP_PAYMENTS_PATH, {});
  return map[String(paymentId)] || null;
}

export function isPaymentRefundedTerminal(paymentId: string): boolean {
  const map = readJsonFile<Record<string, ActivatedPaymentRecord>>(MP_PAYMENTS_PATH, {});
  const record = map[String(paymentId)];
  return Boolean(record && (record.status === "refunded" || record.status === "charged_back"));
}

export function recordActivatedSubscription(params: {
  paymentId: string;
  uid: string;
  email?: string;
  planId: string;
  provider: "mercadopago" | "vip";
  amount?: number;
}): { alreadyActivated: boolean; record: VerifiedSubscriptionRecord } {
  const paymentKey = String(params.paymentId);

  // Recuse explicitly if paymentId is terminal refunded or charged_back before any write or success
  if (isPaymentRefundedTerminal(paymentKey)) {
    throw new Error("Pagamento estornado (terminal). Ativação recusada.");
  }

  const payments = readJsonFile<Record<string, ActivatedPaymentRecord>>(MP_PAYMENTS_PATH, {});
  const subs = readJsonFile<Record<string, VerifiedSubscriptionRecord>>(SUBSCRIPTIONS_PATH, {});

  const existingPayment = payments[paymentKey];
  if (existingPayment) {
    const existingSub = subs[existingPayment.uid] || {
      uid: existingPayment.uid,
      email: existingPayment.email,
      planId: existingPayment.planId,
      paymentId: paymentKey,
      provider: params.provider,
      status: "approved",
      amount: existingPayment.amount,
      activatedAt: existingPayment.activatedAt,
      expiresAt: new Date(
        new Date(existingPayment.activatedAt).getTime() +
          getPlanDurationDays(existingPayment.planId) * 86400_000
      ).toISOString(),
    };
    return { alreadyActivated: true, record: existingSub };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + getPlanDurationDays(params.planId) * 86400_000);

  payments[paymentKey] = {
    paymentId: paymentKey,
    uid: params.uid,
    email: params.email?.toLowerCase(),
    planId: params.planId,
    amount: Number(params.amount || 0),
    activatedAt: now.toISOString(),
    status: "approved",
  };
  writeJsonFile(MP_PAYMENTS_PATH, payments);

  const subRecord: VerifiedSubscriptionRecord = {
    uid: params.uid,
    email: params.email?.toLowerCase(),
    planId: params.planId,
    paymentId: paymentKey,
    provider: params.provider,
    status: "approved",
    amount: params.amount,
    activatedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };

  if (params.uid) {
    subs[params.uid] = subRecord;
  }
  if (params.email) {
    subs[`email:${params.email.toLowerCase()}`] = subRecord;
  }
  writeJsonFile(SUBSCRIPTIONS_PATH, subs);

  return { alreadyActivated: false, record: subRecord };
}

export function getVerifiedSubscription(uid?: string, email?: string): VerifiedSubscriptionRecord | null {
  const subs = readJsonFile<Record<string, VerifiedSubscriptionRecord>>(SUBSCRIPTIONS_PATH, {});
  const candidate =
    (uid && subs[uid]) ||
    (email && subs[`email:${email.toLowerCase()}`]) ||
    null;

  if (!candidate) return null;
  if (candidate.expiresAt && new Date(candidate.expiresAt).getTime() <= Date.now()) {
    return null;
  }
  return candidate;
}


export function handlePaymentRefundOrChargeback(paymentId: string, status: "refunded" | "charged_back" = "refunded"): { revoked: boolean; remainingActive: boolean } {
  const paymentKey = String(paymentId);
  const payments = readJsonFile<Record<string, ActivatedPaymentRecord>>(MP_PAYMENTS_PATH, {});
  const subs = readJsonFile<Record<string, VerifiedSubscriptionRecord>>(SUBSCRIPTIONS_PATH, {});

  const existing = payments[paymentKey];
  if (!existing) {
    // Persist terminal refunded marker even if notice arrived before approval record
    payments[paymentKey] = {
      paymentId: paymentKey,
      uid: "unknown",
      planId: "unknown",
      amount: 0,
      activatedAt: new Date().toISOString(),
      status,
    };
    writeJsonFile(MP_PAYMENTS_PATH, payments);
    return { revoked: true, remainingActive: false };
  }

  // Mark as terminal refunded/charged_back instead of deleting
  existing.status = status;
  payments[paymentKey] = existing;
  writeJsonFile(MP_PAYMENTS_PATH, payments);

  const affectedUid = existing.uid;
  const affectedEmail = existing.email;

  // Recalculate other valid active payments excluding terminal refunds/chargebacks
  const now = Date.now();
  let hasOtherActive = false;
  let latestSub: VerifiedSubscriptionRecord | null = null;

  for (const [pKey, p] of Object.entries(payments)) {
    if (p.status === "refunded" || p.status === "charged_back") continue;
    if (p.uid === affectedUid || (affectedEmail && p.email === affectedEmail)) {
      const pExpires = new Date(p.activatedAt).getTime() + getPlanDurationDays(p.planId) * 86400_000;
      if (pExpires > now) {
        hasOtherActive = true;
        latestSub = {
          uid: p.uid,
          email: p.email,
          planId: p.planId,
          paymentId: pKey,
          provider: "mercadopago",
          status: "approved",
          amount: p.amount,
          activatedAt: p.activatedAt,
          expiresAt: new Date(pExpires).toISOString(),
        };
      }
    }
  }

  if (hasOtherActive && latestSub) {
    if (affectedUid && affectedUid !== "unknown") subs[affectedUid] = latestSub;
    if (affectedEmail) subs[`email:${affectedEmail}`] = latestSub;
    writeJsonFile(SUBSCRIPTIONS_PATH, subs);
    return { revoked: true, remainingActive: true };
  } else {
    deleteVerifiedSubscription(affectedUid, affectedEmail);
    return { revoked: true, remainingActive: false };
  }
}

export function deleteVerifiedSubscription(uid?: string, email?: string): void {
  const subs = readJsonFile<Record<string, VerifiedSubscriptionRecord>>(SUBSCRIPTIONS_PATH, {});
  let changed = false;
  if (uid && subs[uid]) {
    delete subs[uid];
    changed = true;
  }
  if (email && subs[`email:${email.toLowerCase()}`]) {
    delete subs[`email:${email.toLowerCase()}`];
    changed = true;
  }
  if (changed) writeJsonFile(SUBSCRIPTIONS_PATH, subs);
}
