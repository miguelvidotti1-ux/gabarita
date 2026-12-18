import { Router, Request, Response } from "express";
import { createHmac, randomBytes } from "crypto";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { PLANOS_CONFIG, PLANOS_LISTA, PlanoConfig, PlanoId, gerarPixEmvComValor } from "../shared/planos";
import { AuthenticatedRequest, requireAdmin, requireAuth } from "./authMiddleware";
import {
  createRateLimiter,
  getAllowedAppOrigin,
  timingSafeEqualStr,
} from "./securityMiddleware";
import {
  handlePaymentRefundOrChargeback,
  isPaymentAlreadyActivated,
  recordActivatedSubscription,
} from "./subscriptionStore";
import { getClientIp, logSecurityEvent, maskEmail } from "./auditLogger";

export const mercadoPagoRouter = Router();

const checkoutRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 25,
  keyPrefix: "mp_checkout",
});

const verifyRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 40,
  keyPrefix: "mp_verify",
});

const isValidMpToken = (t?: string) => {
  if (!t) return false;
  const clean = t.replace(/^["']|["']$/g, "").trim();
  return clean.startsWith("APP_USR-") || clean.startsWith("TEST-");
};

const getAccessToken = () => {
  // 1. Process environment variables & cloud secrets
  let token = (
    process.env.MP_ACCESS_TOKEN ||
    process.env.MERCADOPAGO_ACCESS_TOKEN ||
    process.env.MERCADO_PAGO_ACCESS_TOKEN ||
    process.env.MP_TOKEN ||
    ""
  ).trim();

  // 2. Secret Manager file mount locations (e.g. /etc/secrets, /run/secrets)
  if (!isValidMpToken(token)) {
    const secretPaths = [
      "/etc/secrets/mp_access_token",
      "/etc/secrets/MP_ACCESS_TOKEN",
      "/run/secrets/mp_access_token",
      path.resolve(process.cwd(), ".secrets", "mp_access_token"),
    ];
    for (const sp of secretPaths) {
      try {
        if (fs.existsSync(sp)) {
          const secretContent = fs.readFileSync(sp, "utf-8").trim();
          if (isValidMpToken(secretContent)) {
            token = secretContent;
            process.env.MP_ACCESS_TOKEN = token;
            break;
          }
        }
      } catch {
        // Ignore unreadable secret mount
      }
    }
  }

  // 3. Check local .env file if available (never falls back to hardcoded credential)
  if (!isValidMpToken(token)) {
    try {
      const envPath = path.resolve(process.cwd(), ".env");
      if (fs.existsSync(envPath)) {
        const envConfig = dotenv.parse(fs.readFileSync(envPath));
        const envCandidate = envConfig.MP_ACCESS_TOKEN || envConfig.MERCADOPAGO_ACCESS_TOKEN;
        if (isValidMpToken(envCandidate)) {
          token = envCandidate;
          process.env.MP_ACCESS_TOKEN = token;
        }
      }
    } catch {
      // Ignore .env read errors
    }
  }

  return isValidMpToken(token) ? token.replace(/^["']|["']$/g, "").trim() : "";
};

const getApiBearerToken = () => {
  const token = getAccessToken();
  if (!token) return "";
  if (token.startsWith("TEST-APP_USR-")) {
    return token.replace(/^TEST-/, "");
  }
  return token;
};

const getAppUrl = (req?: Request) => {
  const envUrl = (process.env.APP_URL || "").replace(/^["']|["']$/g, "").replace(/\/+$/, "");
  if (envUrl) return envUrl;
  return getAllowedAppOrigin(req);
};

export function resolveAuthoritativePlan(planId: unknown): PlanoConfig | null {
  if (typeof planId !== "string") return null;
  const clean = planId.trim().toLowerCase() as PlanoId;
  if (clean in PLANOS_CONFIG) {
    return PLANOS_CONFIG[clean];
  }
  return null;
}

export function verifyMercadoPagoWebhookSignature(req: Request, dataId: string): boolean {
  const webhookSecret = (process.env.MP_WEBHOOK_SECRET || "").trim();
  if (!webhookSecret) return false; // Fail closed if secret is not configured in production

  const xSig = req.headers["x-signature"];
  const xReqId = req.headers["x-request-id"];
  if (typeof xSig !== "string" || !xSig.trim()) return false;

  let ts = "";
  let v1 = "";
  for (const part of xSig.split(",")) {
    const [k, v] = part.split("=");
    if (k?.trim() === "ts") ts = (v || "").trim();
    if (k?.trim() === "v1") v1 = (v || "").trim();
  }
  if (!ts || !v1) return false;

  const requestId = typeof xReqId === "string" ? xReqId.trim() : "";
  const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const computed = createHmac("sha256", webhookSecret).update(manifest).digest("hex");
  return timingSafeEqualStr(computed, v1);
}

interface TransactionRecord {
  id: string;
  type: "preference" | "pix";
  planId: string;
  planName: string;
  price: number;
  userUid?: string;
  userEmail?: string;
  userName?: string;
  externalReference?: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  initPoint?: string;
  pixQrCode?: string;
  pixQrCodeBase64?: string;
  createdAt: string;
}

const recentTransactions: Map<string, TransactionRecord> = new Map();

export const PLAN_PIX_KEYS: Record<
  string,
  { code: string; price: number; formattedPrice: string; beneficiary: string; city: string; txid: string }
> = {
  mensal: {
    price: PLANOS_CONFIG.mensal.price,
    formattedPrice: PLANOS_CONFIG.mensal.formattedPrice,
    beneficiary: "Luiz De Luca",
    city: "São Paulo",
    txid: "1745077504960226",
    code: gerarPixEmvComValor(PLANOS_CONFIG.mensal.price, "daqr1745077504960226"),
  },
  trimestral: {
    price: PLANOS_CONFIG.trimestral.price,
    formattedPrice: PLANOS_CONFIG.trimestral.formattedPrice,
    beneficiary: "Luiz De Luca",
    city: "São Paulo",
    txid: "1745077506510046",
    code: gerarPixEmvComValor(PLANOS_CONFIG.trimestral.price, "daqr1745077506510046"),
  },
  semestral: {
    price: PLANOS_CONFIG.semestral.price,
    formattedPrice: PLANOS_CONFIG.semestral.formattedPrice,
    beneficiary: "Luiz De Luca",
    city: "São Paulo",
    txid: "1745077507226366",
    code: gerarPixEmvComValor(PLANOS_CONFIG.semestral.price, "daqr1745077507226366"),
  },
  anual: {
    price: PLANOS_CONFIG.anual.price,
    formattedPrice: PLANOS_CONFIG.anual.formattedPrice,
    beneficiary: "Luiz De Luca",
    city: "São Paulo",
    txid: "1745077507570396",
    code: gerarPixEmvComValor(PLANOS_CONFIG.anual.price, "daqr1745077507570396"),
  },
};

export const PLANOS_PADRAO = PLANOS_LISTA.map((p) => ({
  nome: p.id,
  preco_centavos: p.preco_centavos,
  preco_reais: p.price,
  duracao_dias: p.duracao_dias,
  descricao: p.descricao,
  subtext: p.subtext,
  destaque: p.destaque || false,
}));

/**
 * GET /api/mercadopago/planos
 */
mercadoPagoRouter.get("/planos", (_req: Request, res: Response) => {
  return res.json({ planos: PLANOS_PADRAO });
});

/**
 * GET /api/mercadopago/chaves-pix
 */
mercadoPagoRouter.get("/chaves-pix", (_req: Request, res: Response) => {
  return res.json({ chaves: PLAN_PIX_KEYS });
});

/**
 * GET /api/mercadopago/config
 */
mercadoPagoRouter.get("/config", (req: Request, res: Response) => {
  const token = getAccessToken();
  res.json({
    configured: Boolean(token && token.length > 10),
    appUrl: getAppUrl(req),
    publicKeyAvailable: false,
    environment: token ? (token.startsWith("TEST-") ? "sandbox" : "production") : "unconfigured",
    webhookSignatureEnforced: Boolean((process.env.MP_WEBHOOK_SECRET || "").trim()),
  });
});

/**
 * POST /api/mercadopago/configurar-token (ADMIN ONLY, memory-only runtime update)
 */
mercadoPagoRouter.post("/configurar-token", requireAdmin, (req: Request, res: Response) => {
  const { token } = req.body || {};
  if (!token || typeof token !== "string") {
    return res.status(400).json({ erro: "Token inválido fornecido." });
  }
  const clean = token.replace(/^["']|["']$/g, "").trim();
  if (!clean.startsWith("APP_USR-") && !clean.startsWith("TEST-")) {
    return res.status(400).json({
      erro: "Formato do Access Token inválido. Deve iniciar com APP_USR- ou TEST-",
    });
  }
  process.env.MP_ACCESS_TOKEN = clean;

  logSecurityEvent({
    level: "info",
    event: "mercadopago_token_updated",
    ip: getClientIp(req),
    path: req.path,
    method: req.method,
    status: 200,
    detail: { environment: clean.startsWith("TEST-") ? "sandbox" : "production" },
  });

  return res.json({
    sucesso: true,
    mensagem: "Access Token do Mercado Pago atualizado na memória do servidor.",
    ambiente: clean.startsWith("TEST-") ? "sandbox" : "production",
  });
});

/**
 * POST /api/mercadopago/criar-preferencia
 * Authoritative price comes ONLY from PLANOS_CONFIG (never trusts client price).
 */
mercadoPagoRouter.post("/criar-preferencia", requireAuth, checkoutRateLimiter, async (req: Request, res: Response) => {
  try {
    const rawToken = getAccessToken();
    const token = getApiBearerToken();
    if (!token) {
      return res.status(503).json({
        erro: "Pagamento via Mercado Pago ainda não está configurado neste ambiente (MP_ACCESS_TOKEN ausente).",
      });
    }

    const authUser = (req as AuthenticatedRequest).authUser!;
    const { planId, userName, couponCode, cupom } = req.body || {};
    const planConfig = resolveAuthoritativePlan(planId);
    if (!planConfig) {
      return res.status(400).json({ erro: "Plano selecionado inválido." });
    }

    if ((couponCode && String(couponCode).trim()) || (cupom && String(cupom).trim())) {
      return res.status(400).json({ erro: "Cupons de desconto não são suportados nesta modalidade." });
    }

    const finalPrice = planConfig.price;

    const effectiveEmail = (authUser.email || "").trim().toLowerCase().slice(0, 160);
    const effectiveName = (typeof userName === "string" ? userName.trim() : "Estudante Gabarita").slice(0, 120);
    const ownerId = authUser.uid;
    const nonce = randomBytes(6).toString("hex");
    const externalReference = `${ownerId}|${planConfig.id}|${nonce}`;

    const appUrl = getAppUrl(req);
    const preferencePayload = {
      items: [
        {
          id: planConfig.id,
          title: `Gabarita Vestibulares — Plano ${planConfig.nome}`,
          description: `Assinatura de estudos preparatórios Gabarita (${planConfig.nome})`,
          quantity: 1,
          currency_id: "BRL",
          unit_price: Number(finalPrice.toFixed(2)),
        },
      ],
      payer: {
        name: effectiveName || "Estudante Gabarita",
        email: effectiveEmail && effectiveEmail.includes("@") ? effectiveEmail : "aluno@gabarita.com.br",
      },
      back_urls: {
        success: `${appUrl}/?mp_return=success&plan=${encodeURIComponent(planConfig.id)}`,
        pending: `${appUrl}/?mp_return=pending&plan=${encodeURIComponent(planConfig.id)}`,
        failure: `${appUrl}/?mp_return=failure&plan=${encodeURIComponent(planConfig.id)}`,
      },
      auto_return: "all",
      external_reference: externalReference,
      notification_url: `${appUrl}/api/mercadopago/webhook`,
      statement_descriptor: "GABARITA",
      payment_methods: {
        excluded_payment_types: [],
        installments: 12,
      },
      metadata: {
        plan_id: planConfig.id,
        user_uid: authUser?.uid || "",
        user_email: effectiveEmail,
        user_name: effectiveName,
      },
    };

    const mpResponse = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "Gabarita-App/1.0",
      },
      body: JSON.stringify(preferencePayload),
    });

    const rawText = await mpResponse.text();
    let data: any = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      return res.status(502).json({
        erro: `Mercado Pago retornou resposta inválida (HTTP ${mpResponse.status}).`,
      });
    }

    if (!mpResponse.ok) {
      return res.status(mpResponse.status).json({
        erro: data.message || `Erro ao conectar com Mercado Pago (HTTP ${mpResponse.status}).`,
        status: mpResponse.status,
      });
    }

    if (data.id) {
      recentTransactions.set(String(data.id), {
        id: String(data.id),
        type: "preference",
        planId: planConfig.id,
        planName: planConfig.nome,
        price: planConfig.price,
        userUid: authUser?.uid,
        userEmail: effectiveEmail || undefined,
        userName: effectiveName,
        externalReference,
        status: "pending",
        initPoint: data.init_point,
        createdAt: new Date().toISOString(),
      });
    }

    const isSandbox = rawToken.startsWith("TEST-");
    const activeInitPoint = isSandbox && data.sandbox_init_point ? data.sandbox_init_point : data.init_point;

    return res.json({
      id: data.id,
      init_point: activeInitPoint,
      production_init_point: data.init_point,
      sandbox_init_point: data.sandbox_init_point,
      planId: planConfig.id,
      price: planConfig.price,
    });
  } catch (error: any) {
    console.error("[MercadoPago] Exceção criar-preferencia:", error);
    return res.status(500).json({ erro: "Erro interno ao iniciar pagamento." });
  }
});

/**
 * POST /api/mercadopago/criar-pix
 * Authoritative price comes ONLY from PLANOS_CONFIG.
 */
mercadoPagoRouter.post("/criar-pix", requireAuth, checkoutRateLimiter, async (req: Request, res: Response) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const { planId, userName } = req.body || {};
    const planConfig = resolveAuthoritativePlan(planId);
    if (!planConfig) {
      return res.status(400).json({ erro: "Plano selecionado inválido." });
    }

    const effectiveEmail = (authUser.email || "").trim().toLowerCase().slice(0, 160);
    const effectiveName = (typeof userName === "string" ? userName.trim() : "Estudante Gabarita").slice(0, 120);

    const token = getApiBearerToken();

    // Official static/EMV PIX fallback when MP API key isn't required or matches configured plan keys
    const planKey = PLAN_PIX_KEYS[planConfig.id];
    if (planKey && !token) {
      const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=8&data=${encodeURIComponent(planKey.code)}`;
      const txId = `pix_luiz_${planConfig.id}_${Date.now()}`;
      recentTransactions.set(txId, {
        id: txId,
        type: "pix",
        planId: planConfig.id,
        planName: planConfig.nome,
        price: planKey.price,
        userUid: authUser?.uid,
        userEmail: effectiveEmail || undefined,
        userName: effectiveName,
        status: "pending",
        pixQrCode: planKey.code,
        createdAt: new Date().toISOString(),
      });

      return res.json({
        id: txId,
        status: "pending",
        qr_code: planKey.code,
        qr_code_image_url: qrCodeUrl,
        beneficiary: planKey.beneficiary,
        city: planKey.city,
        price: planKey.price,
        formatted_price: planKey.formattedPrice,
        planId: planConfig.id,
      });
    }

    if (!token) {
      return res.status(503).json({
        erro: "Pagamento via Mercado Pago não configurado no servidor.",
      });
    }

    // Prefer official PLAN_PIX_KEYS EMV flow when configured for the exact plan
    if (planKey) {
      const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=8&data=${encodeURIComponent(planKey.code)}`;
      const txId = `pix_luiz_${planConfig.id}_${Date.now()}`;
      recentTransactions.set(txId, {
        id: txId,
        type: "pix",
        planId: planConfig.id,
        planName: planConfig.nome,
        price: planKey.price,
        userUid: authUser?.uid,
        userEmail: effectiveEmail || undefined,
        userName: effectiveName,
        status: "pending",
        pixQrCode: planKey.code,
        createdAt: new Date().toISOString(),
      });

      return res.json({
        id: txId,
        status: "pending",
        qr_code: planKey.code,
        qr_code_image_url: qrCodeUrl,
        beneficiary: planKey.beneficiary,
        city: planKey.city,
        price: planKey.price,
        formatted_price: planKey.formattedPrice,
        planId: planConfig.id,
      });
    }

    const appUrl = getAppUrl(req);
    const nameParts = effectiveName.split(/\s+/);
    const firstName = nameParts[0] || "Estudante";
    const lastName = nameParts.slice(1).join(" ") || "Gabarita";
    const ownerId = authUser?.uid || (effectiveEmail ? `email:${effectiveEmail}` : "anon");
    const externalReference = `${ownerId}|${planConfig.id}|${randomBytes(6).toString("hex")}`;

    const paymentPayload = {
      transaction_amount: Number(planConfig.price.toFixed(2)),
      description: `Gabarita Vestibulares — Plano ${planConfig.nome}`,
      payment_method_id: "pix",
      external_reference: externalReference,
      payer: {
        email: effectiveEmail && effectiveEmail.includes("@") ? effectiveEmail : "aluno@gabarita.com.br",
        first_name: firstName,
        last_name: lastName,
      },
      notification_url: `${appUrl}/api/mercadopago/webhook`,
      metadata: {
        plan_id: planConfig.id,
        user_uid: authUser?.uid || "",
        user_email: effectiveEmail,
        user_name: effectiveName,
      },
    };

    const idempotencyKey = `pix_${planConfig.id}_${Date.now()}_${randomBytes(4).toString("hex")}`;
    const mpResponse = await fetch("https://api.mercadopago.com/v1/payments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "Gabarita-App/1.0",
        "X-Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(paymentPayload),
    });

    const rawPixText = await mpResponse.text();
    let data: any = {};
    try {
      data = rawPixText ? JSON.parse(rawPixText) : {};
    } catch {
      return res.status(502).json({
        erro: `Mercado Pago retornou resposta inválida ao gerar PIX (HTTP ${mpResponse.status}).`,
        fallbackToCheckout: true,
      });
    }

    if (!mpResponse.ok) {
      return res.status(mpResponse.status).json({
        erro: data.message || "Não foi possível gerar PIX direto.",
        fallbackToCheckout: true,
      });
    }

    const txData = data.point_of_interaction?.transaction_data;
    recentTransactions.set(String(data.id), {
      id: String(data.id),
      type: "pix",
      planId: planConfig.id,
      planName: planConfig.nome,
      price: planConfig.price,
      userUid: authUser?.uid,
      userEmail: effectiveEmail || undefined,
      userName: effectiveName,
      externalReference,
      status: data.status === "approved" ? "approved" : "pending",
      pixQrCode: txData?.qr_code,
      pixQrCodeBase64: txData?.qr_code_base64,
      createdAt: new Date().toISOString(),
    });

    return res.json({
      id: data.id,
      status: data.status,
      qr_code: txData?.qr_code,
      qr_code_base64: txData?.qr_code_base64,
      ticket_url: txData?.ticket_url,
      planId: planConfig.id,
      price: planConfig.price,
    });
  } catch (error: any) {
    console.error("[MercadoPago] Exceção criar-pix:", error);
    return res.status(500).json({ erro: "Erro interno ao gerar PIX." });
  }
});

/**
 * GET /api/mercadopago/consultar-pagamento/:id
 */
mercadoPagoRouter.get("/consultar-pagamento/:id", requireAuth, verifyRateLimiter, async (req: Request, res: Response) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const token = getApiBearerToken();
    const paymentId = String(req.params.id || "").replace(/[^a-zA-Z0-9_-]/g, "");
    if (!paymentId) return res.status(400).json({ erro: "ID de pagamento inválido." });

    const local = recentTransactions.get(paymentId);
    const activated = isPaymentAlreadyActivated(paymentId);
    const isAdminUser = authUser.role === "admin";

    const localOwned =
      local &&
      ((local.userUid && local.userUid === authUser.uid) ||
        (local.userEmail && authUser.email && local.userEmail === authUser.email));
    const activatedOwned =
      activated &&
      ((activated.uid && activated.uid === authUser.uid) ||
        (activated.email && authUser.email && activated.email === authUser.email));

    if ((local && !localOwned && !isAdminUser) || (activated && !activatedOwned && !isAdminUser)) {
      return res.status(403).json({ erro: "Acesso negado a este pagamento." });
    }

    if (!token) {
      if (local && (localOwned || isAdminUser)) {
        return res.json({ id: paymentId, status: local.status, planId: local.planId });
      }
      return res.status(503).json({ erro: "Mercado Pago não configurado." });
    }

    const mpResponse = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!mpResponse.ok) {
      if (local && (localOwned || isAdminUser)) {
        return res.json({ id: paymentId, status: local.status, planId: local.planId });
      }
      return res.status(mpResponse.status).json({ erro: "Pagamento não encontrado no Mercado Pago." });
    }

    const data: any = await mpResponse.json();
    const extRef = String(data.external_reference || "");
    const metaUid = String(data.metadata?.user_uid || "");
    const metaEmail = String(data.metadata?.user_email || data.payer?.email || "").toLowerCase();
    const mpOwned =
      isAdminUser ||
      Boolean(localOwned) ||
      Boolean(activatedOwned) ||
      metaUid === authUser.uid ||
      extRef.startsWith(`${authUser.uid}|`) ||
      (authUser.email && (metaEmail === authUser.email || extRef.startsWith(`email:${authUser.email}|`)));

    if (!mpOwned) {
      return res.status(403).json({ erro: "Acesso negado a este pagamento." });
    }

    return res.json({
      id: data.id,
      status: data.status,
      status_detail: data.status_detail,
      planId: data.metadata?.plan_id,
      date_approved: data.date_approved,
    });
  } catch {
    return res.status(500).json({ erro: "Erro ao consultar pagamento." });
  }
});

/**
 * POST /api/mercadopago/verificar-status
 * Verifies real payment approval via Mercado Pago API with strict ownership & replay checks.
 */
mercadoPagoRouter.post("/verificar-status", requireAuth, verifyRateLimiter, async (req: Request, res: Response) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const { planId, paymentId } = req.body || {};
    const token = getApiBearerToken();

    if (!token) {
      return res.status(503).json({ approved: false, erro: "Token do Mercado Pago não configurado." });
    }

    const planConfig = resolveAuthoritativePlan(planId);
    const targetPrice = planConfig?.price;
    const callerUid = authUser.uid;
    const callerEmail = (authUser.email || "").trim().toLowerCase();

    if (!callerUid && !callerEmail) {
      return res.status(401).json({
        approved: false,
        erro: "Identificação de usuário necessária para validar pagamento.",
      });
    }

    // 1. Check specific paymentId against Mercado Pago API (never grant unverified pix_ strings)
    if (paymentId) {
      const pIdStr = String(paymentId).replace(/[^a-zA-Z0-9_-]/g, "");
      if (pIdStr && !pIdStr.startsWith("pix_luiz_")) {
        const alreadyUsed = isPaymentAlreadyActivated(pIdStr);
        if (alreadyUsed) {
          const sameOwner =
            (callerUid && alreadyUsed.uid === callerUid) ||
            (callerEmail && alreadyUsed.email === callerEmail);
          if (!sameOwner) {
            logSecurityEvent({
              level: "critical",
              event: "mp_payment_replay_blocked",
              actor: callerUid || maskEmail(callerEmail),
              ip: getClientIp(req),
              path: req.path,
              method: req.method,
              status: 403,
              detail: { paymentId: pIdStr },
            });
            return res.status(403).json({
              approved: false,
              erro: "Este pagamento já foi utilizado por outra conta.",
            });
          }
          return res.json({
            approved: true,
            status: "approved",
            alreadyActivated: true,
            planId: alreadyUsed.planId,
            paymentId: alreadyUsed.paymentId,
            amount: alreadyUsed.amount,
            date_approved: alreadyUsed.activatedAt,
          });
        }

        const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(pIdStr)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (mpRes.ok) {
          const data: any = await mpRes.json();
          if (data.status === "approved") {
            const pAmount = Number(data.transaction_amount || 0);
            const resolvedPlanId = String(data.metadata?.plan_id || planConfig?.id || "mensal").toLowerCase();
            const resolvedPlan = resolveAuthoritativePlan(resolvedPlanId) || planConfig;
            if (resolvedPlan && pAmount + 0.05 < resolvedPlan.price) {
              return res.status(400).json({
                approved: false,
                erro: "Valor pago divergente do valor oficial do plano.",
              });
            }

            const extRef = String(data.external_reference || "");
            const metaUid = String(data.metadata?.user_uid || "");
            const metaEmail = String(data.metadata?.user_email || data.payer?.email || "").toLowerCase();
            const ownerMatches =
              (callerUid && (metaUid === callerUid || extRef.startsWith(`${callerUid}|`))) ||
              (callerEmail && (metaEmail === callerEmail || extRef.startsWith(`email:${callerEmail}|`)));

            if ((metaUid || metaEmail || extRef.includes("|")) && !ownerMatches) {
              logSecurityEvent({
                level: "critical",
                event: "mp_payment_owner_mismatch",
                actor: callerUid || maskEmail(callerEmail),
                ip: getClientIp(req),
                path: req.path,
                method: req.method,
                status: 403,
                detail: { paymentId: pIdStr },
              });
              return res.status(403).json({
                approved: false,
                erro: "Pagamento pertence a outro usuário.",
              });
            }

            const targetUid = callerUid || metaUid || `email:${callerEmail}`;
            const { record } = recordActivatedSubscription({
              paymentId: String(data.id),
              uid: targetUid,
              email: callerEmail || metaEmail,
              planId: resolvedPlan?.id || resolvedPlanId,
              provider: "mercadopago",
              amount: pAmount,
            });

            return res.json({
              approved: true,
              status: "approved",
              planId: record.planId,
              paymentId: String(data.id),
              amount: pAmount,
              date_approved: data.date_approved,
            });
          }
        }
      }
    }

    // 2. Query recent approved payments ONLY matching verified uid/email AND exact plan price (never || true)
    try {
      const searchRes = await fetch(
        "https://api.mercadopago.com/v1/payments/search?sort=date_created&criteria=desc&limit=15",
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (searchRes.ok) {
        const searchData: any = await searchRes.json();
        const payments: any[] = searchData.results || [];

        for (const p of payments) {
          if (p.status !== "approved") continue;
          const pIdStr = String(p.id);
          const alreadyUsed = isPaymentAlreadyActivated(pIdStr);
          if (alreadyUsed) continue;

          const pAmount = Number(p.transaction_amount || 0);
          const pEmail = String(p.payer?.email || "").toLowerCase();
          const metaEmail = String(p.metadata?.user_email || "").toLowerCase();
          const metaUid = String(p.metadata?.user_uid || "");
          const extRef = String(p.external_reference || "");
          const metaPlan = String(p.metadata?.plan_id || "").toLowerCase();

          const paymentTime = new Date(p.date_approved || p.date_created).getTime();
          const threeHoursAgo = Date.now() - 3 * 60 * 60 * 1000;
          if (paymentTime <= threeHoursAgo) continue;

          const priceMatches = targetPrice ? Math.abs(pAmount - targetPrice) < 0.05 : false;
          const planMatches = planConfig ? metaPlan === planConfig.id : false;
          const uidMatches = Boolean(callerUid && (metaUid === callerUid || extRef.startsWith(`${callerUid}|`)));
          const emailMatches = Boolean(
            callerEmail &&
              (pEmail === callerEmail ||
                metaEmail === callerEmail ||
                extRef.startsWith(`email:${callerEmail}|`))
          );

          if ((uidMatches || emailMatches) && (planMatches || priceMatches)) {
            const finalPlan = resolveAuthoritativePlan(metaPlan) || planConfig;
            if (!finalPlan || pAmount + 0.05 < finalPlan.price) continue;

            const { record } = recordActivatedSubscription({
              paymentId: pIdStr,
              uid: callerUid || metaUid || `email:${callerEmail}`,
              email: callerEmail || metaEmail || pEmail,
              planId: finalPlan.id,
              provider: "mercadopago",
              amount: pAmount,
            });

            return res.json({
              approved: true,
              status: "approved",
              planId: record.planId,
              paymentId: pIdStr,
              amount: pAmount,
              date_approved: p.date_approved || p.date_created,
              payment_method: p.payment_method_id,
            });
          }
        }
      }
    } catch (err) {
      console.warn("[MercadoPago] Erro ao buscar pagamentos recentes:", err);
    }

    return res.json({
      approved: false,
      status: "pending",
      message: "Nenhum pagamento correspondente aprovado ainda. Aguardando compensação.",
    });
  } catch {
    return res.status(500).json({ approved: false, erro: "Erro ao verificar status do pagamento." });
  }
});

/**
 * POST /api/mercadopago/webhook
 * Verifies x-signature when MP_WEBHOOK_SECRET is configured, then checks MP API and grants idempotently.
 */
mercadoPagoRouter.post("/webhook", async (req: Request, res: Response) => {
  try {
    const { type, data, action } = req.body || {};
    const paymentId = String(data?.id || req.query["data.id"] || req.query.id || "");

    if (paymentId && !verifyMercadoPagoWebhookSignature(req, paymentId)) {
      logSecurityEvent({
        level: "critical",
        event: "mp_webhook_invalid_signature",
        ip: getClientIp(req),
        path: req.path,
        method: req.method,
        status: 401,
        detail: { paymentId },
      });
      return res.status(401).json({ erro: "Assinatura do webhook inválida." });
    }

    res.status(200).send("OK");

    if (paymentId && (type === "payment" || action?.startsWith("payment."))) {
      const token = getApiBearerToken();
      if (!token) return;

      const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!mpRes.ok) return;

      const paymentData: any = await mpRes.json();
      const record = recentTransactions.get(paymentId);
      if (record) {
        record.status = paymentData.status;
      }

      if (paymentData.status === "approved") {
        const extRef = String(paymentData.external_reference || "");
        const [refOwner, refPlan] = extRef.includes("|") ? extRef.split("|") : ["", ""];
        const planIdRaw = String(paymentData.metadata?.plan_id || refPlan || "mensal").toLowerCase();
        const planCfg = resolveAuthoritativePlan(planIdRaw);
        const amount = Number(paymentData.transaction_amount || 0);

        if (planCfg && amount + 0.05 >= planCfg.price) {
          const uid =
            String(paymentData.metadata?.user_uid || "") ||
            (refOwner && refOwner !== "anon" ? refOwner : "");
          const email = String(paymentData.metadata?.user_email || paymentData.payer?.email || "").toLowerCase();

          if (uid || email) {
            recordActivatedSubscription({
              paymentId,
              uid: uid || `email:${email}`,
              email,
              planId: planCfg.id,
              provider: "mercadopago",
              amount,
            });
            logSecurityEvent({
              level: "info",
              event: "mp_payment_activated_webhook",
              actor: uid || maskEmail(email),
              ip: getClientIp(req),
              path: req.path,
              method: req.method,
              status: 200,
              detail: { paymentId, planId: planCfg.id, amount },
            });
          }
        }
      } else if (paymentData.status === "refunded" || paymentData.status === "charged_back") {
        handlePaymentRefundOrChargeback(paymentId);
        logSecurityEvent({
          level: "warn",
          event: "mp_payment_refunded_or_charged_back",
          ip: getClientIp(req),
          path: req.path,
          method: req.method,
          status: 200,
          detail: { paymentId, status: paymentData.status },
        });
      }
    }
  } catch (err) {
    console.error("[MercadoPago Webhook Erro]", err);
    if (!res.headersSent) {
      res.status(200).send("OK");
    }
  }
});
