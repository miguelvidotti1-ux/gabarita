import fs from "fs";
import path from "path";

export interface LegacyCredentialEntry {
  uid?: string;
  nome?: string;
  role?: string;
  salt?: string;
  hash?: string;
  criado_em?: string;
}

export interface LegacyUserRecord {
  uid?: string;
  email?: string;
  nome?: string;
  onboarding_completo?: boolean;
  resumo_plano?: string | null;
  atualizado_em?: string;
}

export interface MigrationConflict {
  type:
    | "duplicate_uid"
    | "reserved_admin_collision"
    | "invalid_email"
    | "missing_password_hash"
    | "role_downgraded";
  emailMasked: string;
  detail: string;
}

export interface PlannedAccountMigration {
  uid: string;
  emailMasked: string;
  nome: string;
  source: "local_credentials" | "usuarios_json" | "both";
  targetRole: "admin" | "user";
  hasActivePlan: boolean;
  planId: string | null;
  hasCronograma: boolean;
  hasOnboardingHistory: boolean;
  passwordStrategy: "firebase_existing_or_reset_email" | "node_scrypt_requires_reset_or_admin_import";
  action: "already_firebase_uid_sync_firestore" | "requires_firebase_auth_provision" | "blocked_conflict";
}

export interface MigrationSimulationReport {
  mode: "simulation_dry_run";
  executedAt: string;
  projectId: string;
  exclusiveAdminEmailMasked: string;
  backupCreated: boolean;
  backupDir: string | null;
  sourcesFound: {
    usuariosCredenciais: boolean;
    usuariosJson: boolean;
    subscriptionsJson: boolean;
    cronogramasJson: boolean;
  };
  totals: {
    legacyCredentialsCount: number;
    usuariosJsonCount: number;
    subscriptionsCount: number;
    cronogramasCount: number;
    accountsPlanned: number;
    alreadyFirebaseUidCount: number;
    requiresFirebaseAuthProvisionCount: number;
    conflictsCount: number;
  };
  conflicts: MigrationConflict[];
  plannedAccounts: PlannedAccountMigration[];
  notes: string[];
}

function maskEmailSafe(email?: string): string {
  if (!email) return "";
  const clean = email.trim().toLowerCase();
  const at = clean.indexOf("@");
  if (at <= 1) return "***" + (at >= 0 ? clean.slice(at) : "");
  return `${clean[0]}***${clean.slice(at)}`;
}

function safeReadJson<T>(filePath: string, fallback: T): { exists: boolean; data: T } {
  try {
    if (!fs.existsSync(filePath)) return { exists: false, data: fallback };
    const raw = fs.readFileSync(filePath, "utf-8");
    if (!raw.trim()) return { exists: true, data: fallback };
    return { exists: true, data: JSON.parse(raw) as T };
  } catch {
    return { exists: false, data: fallback };
  }
}

function isLikelyFirebaseUid(uid?: string): boolean {
  if (!uid) return false;
  if (uid.startsWith("user_")) return false;
  return /^[A-Za-z0-9_-]{20,64}$/.test(uid);
}

export function simulateLegacyMigration(options?: {
  dataDir?: string;
  projectId?: string;
  exclusiveAdminEmail?: string;
  createBackupSnapshot?: boolean;
}): MigrationSimulationReport {
  const dataDir = options?.dataDir || path.join(process.cwd(), "data");
  const projectId = options?.projectId || "gen-lang-client-0419353985";
  const exclusiveAdminEmail = (
    options?.exclusiveAdminEmail ||
    process.env.ADMIN_EMAIL ||
    "miguelvidotti1@gmail.com"
  )
    .trim()
    .toLowerCase();

  const credPath = path.join(dataDir, "usuarios_credenciais.json");
  const usersPath = path.join(dataDir, "usuarios.json");
  const subsPath = path.join(dataDir, "subscriptions.json");
  const cronPath = path.join(dataDir, "cronogramas.json");

  const credRead = safeReadJson<Record<string, LegacyCredentialEntry>>(credPath, {});
  const usersRead = safeReadJson<Record<string, LegacyUserRecord>>(usersPath, {});
  const subsRead = safeReadJson<Record<string, any>>(subsPath, {});
  const cronRead = safeReadJson<Record<string, any>>(cronPath, {});

  // Non-destructive backup snapshot of non-credential files + redacted credential index
  let backupCreated = false;
  let backupDir: string | null = null;
  if (options?.createBackupSnapshot) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    backupDir = path.join(dataDir, "backups", `migration-sim-${stamp}`);
    fs.mkdirSync(backupDir, { recursive: true });
    for (const [name, sourcePath] of [
      ["usuarios.json", usersPath],
      ["subscriptions.json", subsPath],
      ["cronogramas.json", cronPath],
    ] as const) {
      if (fs.existsSync(sourcePath)) {
        fs.copyFileSync(sourcePath, path.join(backupDir, name));
      }
    }
    if (credRead.exists) {
      // Never duplicate password hashes or salts into backup artifacts
      const redactedIndex = Object.entries(credRead.data || {}).map(([email, entry]) => ({
        emailMasked: maskEmailSafe(email),
        uid: entry?.uid || null,
        role: entry?.role || "user",
        criado_em: entry?.criado_em || null,
        hasScryptHash: Boolean(entry?.salt && entry?.hash),
      }));
      fs.writeFileSync(
        path.join(backupDir, "usuarios_credenciais.redacted.json"),
        JSON.stringify(redactedIndex, null, 2),
        "utf-8"
      );
    }
    backupCreated = true;
  }

  const conflicts: MigrationConflict[] = [];
  const plannedAccounts: PlannedAccountMigration[] = [];
  const seenUidToEmail = new Map<string, string>();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  const credEntries = Object.entries(credRead.data || {});
  const userEntries = Object.entries(usersRead.data || {});
  const usuariosByEmail = new Map<string, { key: string; rec: LegacyUserRecord }>();
  for (const [k, u] of userEntries) {
    if (u?.email) {
      usuariosByEmail.set(u.email.trim().toLowerCase(), { key: k, rec: u });
    }
  }

  const processedEmails = new Set<string>();

  for (const [rawEmail, cred] of credEntries) {
    const cleanEmail = rawEmail.trim().toLowerCase();
    processedEmails.add(cleanEmail);
    const uid = cred?.uid || usuariosByEmail.get(cleanEmail)?.rec?.uid || usuariosByEmail.get(cleanEmail)?.key || `legacy_${Buffer.from(cleanEmail).toString("hex").slice(0, 12)}`;
    const userMatch = usuariosByEmail.get(cleanEmail);

    const sub =
      (uid && subsRead.data?.[uid]) ||
      subsRead.data?.[`email:${cleanEmail}`] ||
      null;
    const hasCronograma = Boolean(uid && cronRead.data?.[uid]);
    const hasOnboardingHistory = Boolean(userMatch?.rec?.onboarding_completo);

    let blocked = false;
    if (!emailRegex.test(cleanEmail)) {
      blocked = true;
      conflicts.push({
        type: "invalid_email",
        emailMasked: maskEmailSafe(cleanEmail),
        detail: "E-mail inválido no registro legado; exige correção manual antes da criação no Firebase Auth.",
      });
    }

    if (cleanEmail === exclusiveAdminEmail) {
      blocked = true;
      conflicts.push({
        type: "reserved_admin_collision",
        emailMasked: maskEmailSafe(cleanEmail),
        detail:
          "E-mail reservado do administrador exclusivo encontrado em credenciais locais. Deve autenticar exclusivamente via Firebase Auth com e-mail verificado.",
      });
    }

    if (seenUidToEmail.has(uid)) {
      blocked = true;
      conflicts.push({
        type: "duplicate_uid",
        emailMasked: maskEmailSafe(cleanEmail),
        detail: `UID duplicado detectado (${uid}); requer reconciliação antes da migração.`,
      });
    } else {
      seenUidToEmail.set(uid, cleanEmail);
    }

    if (!cred?.salt || !cred?.hash) {
      conflicts.push({
        type: "missing_password_hash",
        emailMasked: maskEmailSafe(cleanEmail),
        detail: "Registro sem hash scrypt completo; usuário deverá usar 'Esqueci minha senha' no Firebase Auth.",
      });
    }

    if (cred?.role === "admin" && cleanEmail !== exclusiveAdminEmail) {
      conflicts.push({
        type: "role_downgraded",
        emailMasked: maskEmailSafe(cleanEmail),
        detail: "Papel 'admin' local rebaixado para 'user' conforme regra de administrador exclusivo.",
      });
    }

    const firebaseUid = isLikelyFirebaseUid(uid);
    plannedAccounts.push({
      uid,
      emailMasked: maskEmailSafe(cleanEmail),
      nome: cred?.nome || userMatch?.rec?.nome || cleanEmail.split("@")[0],
      source: userMatch ? "both" : "local_credentials",
      targetRole: cleanEmail === exclusiveAdminEmail ? "admin" : "user",
      hasActivePlan: Boolean(sub && (!sub.expiresAt || new Date(sub.expiresAt).getTime() > Date.now())),
      planId: sub?.planId || null,
      hasCronograma,
      hasOnboardingHistory,
      passwordStrategy:
        cred?.salt && cred?.hash
          ? "node_scrypt_requires_reset_or_admin_import"
          : "firebase_existing_or_reset_email",
      action: blocked
        ? "blocked_conflict"
        : firebaseUid
          ? "already_firebase_uid_sync_firestore"
          : "requires_firebase_auth_provision",
    });
  }

  for (const [key, u] of userEntries) {
    const cleanEmail = (u?.email || "").trim().toLowerCase();
    if (cleanEmail && processedEmails.has(cleanEmail)) continue;
    const uid = u?.uid || key;
    const sub =
      (uid && subsRead.data?.[uid]) ||
      (cleanEmail && subsRead.data?.[`email:${cleanEmail}`]) ||
      null;
    const hasCronograma = Boolean(uid && cronRead.data?.[uid]);
    const isAdmin = cleanEmail === exclusiveAdminEmail;
    plannedAccounts.push({
      uid,
      emailMasked: maskEmailSafe(cleanEmail || uid),
      nome: u?.nome || (cleanEmail ? cleanEmail.split("@")[0] : "Estudante"),
      source: "usuarios_json",
      targetRole: isAdmin ? "admin" : "user",
      hasActivePlan: Boolean(sub && (!sub.expiresAt || new Date(sub.expiresAt).getTime() > Date.now())),
      planId: sub?.planId || null,
      hasCronograma,
      hasOnboardingHistory: Boolean(u?.onboarding_completo),
      passwordStrategy: "firebase_existing_or_reset_email",
      action: isLikelyFirebaseUid(uid)
        ? "already_firebase_uid_sync_firestore"
        : "requires_firebase_auth_provision",
    });
  }

  return {
    mode: "simulation_dry_run",
    executedAt: new Date().toISOString(),
    projectId,
    exclusiveAdminEmailMasked: maskEmailSafe(exclusiveAdminEmail),
    backupCreated,
    backupDir,
    sourcesFound: {
      usuariosCredenciais: credRead.exists,
      usuariosJson: usersRead.exists,
      subscriptionsJson: subsRead.exists,
      cronogramasJson: cronRead.exists,
    },
    totals: {
      legacyCredentialsCount: credEntries.length,
      usuariosJsonCount: userEntries.length,
      subscriptionsCount: Object.keys(subsRead.data || {}).length,
      cronogramasCount: Object.keys(cronRead.data || {}).length,
      accountsPlanned: plannedAccounts.length,
      alreadyFirebaseUidCount: plannedAccounts.filter((p) => p.action === "already_firebase_uid_sync_firestore").length,
      requiresFirebaseAuthProvisionCount: plannedAccounts.filter((p) => p.action === "requires_firebase_auth_provision").length,
      conflictsCount: conflicts.length,
    },
    conflicts,
    plannedAccounts,
    notes: [
      "Modo exclusivo de simulação (dry-run): nenhum dado de produção ou conta foi criado, alterado ou removido.",
      "Senhas Node scrypt não são convertidas em texto puro; contas sem UID do Firebase devem ser provisionadas via Admin SDK (após confirmação de propriedade/IAM) ou fluxo seguro de redefinição de senha por e-mail.",
      "Papéis legados diferentes do administrador exclusivo são normalizados para 'user'.",
    ],
  };
}
