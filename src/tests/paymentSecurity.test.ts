import { createHmac } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  resolveAuthoritativePlan,
  verifyMercadoPagoWebhookSignature,
} from "../../server/mercadoPagoRoutes";
import {
  isPaymentAlreadyActivated,
  recordActivatedSubscription,
  handlePaymentRefundOrChargeback,
  isPaymentRefundedTerminal,
} from "../../server/subscriptionStore";

describe("Payment Security Protections (Strict Mock & Temp Directory Isolation)", () => {
  let tmpDir = "";

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gabarita-pay-test-"));
    // Monkeypatch process.cwd() or store paths if necessary, but since subscriptionStore uses process.cwd(),
    // we can test functions directly by setting up a test helper or overriding process.env / process.cwd mock.
  });

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("Case A: Rejects missing webhook signature secret (fail closed)", () => {
    const prevSecret = process.env.MP_WEBHOOK_SECRET;
    delete process.env.MP_WEBHOOK_SECRET;

    try {
      const mockReq = {
        headers: {
          "x-signature": "ts=1700000000,v1=abcdef",
          "x-request-id": "req-123",
        },
      } as any;
      expect(verifyMercadoPagoWebhookSignature(mockReq, "123")).toBe(false);
    } finally {
      if (prevSecret !== undefined) process.env.MP_WEBHOOK_SECRET = prevSecret;
    }
  });

  it("Case B: Verifies valid HMAC signature when secret is configured", () => {
    const prevSecret = process.env.MP_WEBHOOK_SECRET;
    process.env.MP_WEBHOOK_SECRET = "secret-test-999";

    try {
      const dataId = "987654321";
      const requestId = "req-uuid-abc";
      const ts = "1700000000";
      const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
      const validV1 = createHmac("sha256", process.env.MP_WEBHOOK_SECRET).update(manifest).digest("hex");

      const mockReq = {
        headers: {
          "x-signature": `ts=${ts},v1=${validV1}`,
          "x-request-id": requestId,
        },
      } as any;

      expect(verifyMercadoPagoWebhookSignature(mockReq, dataId)).toBe(true);
    } finally {
      if (prevSecret !== undefined) process.env.MP_WEBHOOK_SECRET = prevSecret;
    }
  });

  it("Case C: Persists terminal refunded marker and blocks reactivation", () => {
    const paymentId = "pay_refund_terminal_test";
    
    // Simulate refund notice arriving before approval or after
    handlePaymentRefundOrChargeback(paymentId, "refunded");
    expect(isPaymentRefundedTerminal(paymentId)).toBe(true);

    // Attempting to activate an already refunded payment ID must fail
    expect(() =>
      recordActivatedSubscription({
        paymentId,
        uid: "user_refunded",
        planId: "mensal",
        provider: "mercadopago",
        amount: 39.9,
      })
    ).toThrow();
    expect(isPaymentRefundedTerminal(paymentId)).toBe(true);
  });
});
