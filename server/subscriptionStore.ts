import fs from "fs";
import path from "path";
import { PLANOS_CONFIG, PlanoId } from "../shared/planos";

const DATA_DIR = path.join(process.cwd(), "data");
const SUBSCRIPTIONS_PATH = path.join(DATA_DIR, "subscriptions.json");
const MP_PAYMENTS_PATH = path.join(DATA_DIR, "mp_payments.json");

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

export function recordActivatedSubscription(params: {
  paymentId: string;
  uid: string;
  email?: string;
  planId: string;
  provider: "mercadopago" | "vip";
  amount?: number;
}): { alreadyActivated: boolean; record: VerifiedSubscriptionRecord } {
  const paymentKey = String(params.paymentId);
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
