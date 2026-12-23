import {
  sendPasswordResetEmail,
  validatePassword,
  type Auth,
  type ActionCodeSettings,
} from 'firebase/auth';

export const RESET_PASSWORD_PATH = '/redefinir-senha';
export const LOGIN_PATH = '/login';
export const PRODUCTION_ORIGIN = 'https://gabarita.ai.studio';
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const RESEND_COOLDOWN_SECONDS = 60;

export interface PasswordRuleStatus {
  id: 'minLength' | 'hasUppercase' | 'hasLowercase' | 'hasNumber' | 'hasSpecial';
  label: string;
  met: boolean;
}

export interface PasswordPolicyEvaluation {
  valid: boolean;
  score: number; // 0..5
  strengthLabel: 'Muito fraca' | 'Fraca' | 'Razoável' | 'Boa' | 'Forte';
  strengthColor: string;
  rules: PasswordRuleStatus[];
  errorMessage?: string;
}

const UPPERCASE_REGEX = /[A-Z]/;
const LOWERCASE_REGEX = /[a-z]/;
const NUMBER_REGEX = /[0-9]/;
const SPECIAL_REGEX = /[^A-Za-z0-9\s]/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmailFormat(email: string): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || clean.length > 160) return false;
  return EMAIL_REGEX.test(clean);
}

export function evaluatePasswordPolicy(password: string): PasswordPolicyEvaluation {
  const value = typeof password === 'string' ? password : '';
  const minLength = value.length >= PASSWORD_MIN_LENGTH && value.length <= PASSWORD_MAX_LENGTH;
  const hasUppercase = UPPERCASE_REGEX.test(value);
  const hasLowercase = LOWERCASE_REGEX.test(value);
  const hasNumber = NUMBER_REGEX.test(value);
  const hasSpecial = SPECIAL_REGEX.test(value);

  const rules: PasswordRuleStatus[] = [
    { id: 'minLength', label: 'Pelo menos 8 caracteres', met: value.length >= PASSWORD_MIN_LENGTH },
    { id: 'hasUppercase', label: 'Pelo menos uma letra maiúscula', met: hasUppercase },
    { id: 'hasLowercase', label: 'Pelo menos uma letra minúscula', met: hasLowercase },
    { id: 'hasNumber', label: 'Pelo menos um número', met: hasNumber },
    { id: 'hasSpecial', label: 'Pelo menos um caractere especial', met: hasSpecial },
  ];

  const score = rules.filter((r) => r.met).length;
  const tooLong = value.length > PASSWORD_MAX_LENGTH;
  const valid = minLength && hasUppercase && hasLowercase && hasNumber && hasSpecial && !tooLong;

  let strengthLabel: PasswordPolicyEvaluation['strengthLabel'] = 'Muito fraca';
  let strengthColor = '#EF4444';
  if (score === 2) {
    strengthLabel = 'Fraca';
    strengthColor = '#F97316';
  } else if (score === 3) {
    strengthLabel = 'Razoável';
    strengthColor = '#EAB308';
  } else if (score === 4) {
    strengthLabel = 'Boa';
    strengthColor = '#38BDF8';
  } else if (score === 5 && !tooLong) {
    strengthLabel = 'Forte';
    strengthColor = '#10B981';
  }

  let errorMessage: string | undefined;
  if (tooLong) {
    errorMessage = `A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`;
  } else if (!valid) {
    errorMessage = 'A senha deve ter no mínimo 8 caracteres, com letra maiúscula, minúscula, número e caractere especial.';
  }

  return {
    valid,
    score: tooLong ? Math.min(score, 4) : score,
    strengthLabel,
    strengthColor,
    rules,
    errorMessage,
  };
}

/**
 * Combina a política local do Gabarita com a validação oficial do Firebase Auth
 * (validatePassword), preservando fallback seguro quando a política remota do
 * console ainda não estiver habilitada ou em modo offline.
 */
export async function validatePasswordWithFirebase(
  authInstance: Auth,
  password: string
): Promise<{ valid: boolean; message?: string }> {
  const local = evaluatePasswordPolicy(password);
  if (!local.valid) {
    return { valid: false, message: local.errorMessage };
  }

  try {
    const status = await validatePassword(authInstance, password);
    if (!status.isValid) {
      const missing: string[] = [];
      if (status.meetsMinPasswordLength === false) missing.push('tamanho mínimo');
      if (status.containsUppercaseLetter === false) missing.push('letra maiúscula');
      if (status.containsLowercaseLetter === false) missing.push('letra minúscula');
      if (status.containsNumericCharacter === false) missing.push('número');
      if (status.containsNonAlphanumericCharacter === false) missing.push('caractere especial');

      return {
        valid: false,
        message: missing.length
          ? `A senha precisa atender aos requisitos de segurança (${missing.join(', ')}).`
          : 'A senha não atende à política de segurança configurada. Escolha outra senha.',
      };
    }
  } catch {
    // Política remota não configurada ou indisponível: validação local já foi aplicada.
  }

  return { valid: true };
}

/**
 * Retorna a origem permitida para URLs de retorno (evita redirecionamento aberto).
 * Importante: `url` em ActionCodeSettings é o `continueUrl` pós-ação do Firebase,
 * NÃO substitui a configuração da "Action URL" personalizada (/redefinir-senha) no Console do Firebase.
 */
export function buildPasswordResetActionCodeSettings(): ActionCodeSettings {
  let safeOrigin = PRODUCTION_ORIGIN;
  if (typeof window !== 'undefined' && window.location?.origin) {
    try {
      const parsed = new URL(window.location.origin);
      const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      const isOfficial = parsed.origin === PRODUCTION_ORIGIN;
      const isRunApp = parsed.protocol === 'https:' && parsed.hostname.endsWith('.run.app');
      if (isOfficial || isLocal || isRunApp) {
        safeOrigin = parsed.origin;
      }
    } catch {
      safeOrigin = PRODUCTION_ORIGIN;
    }
  }

  return {
    url: `${safeOrigin}${LOGIN_PATH}`,
    handleCodeInApp: false,
  };
}

const CONTINUE_URI_ERROR_CODES = new Set([
  'auth/unauthorized-continue-uri',
  'auth/invalid-continue-uri',
  'auth/missing-continue-uri',
  'auth/unauthorized-domain',
]);

const SILENT_ENUMERATION_ERROR_CODES = new Set([
  'auth/user-not-found',
  'auth/user-disabled',
]);

/**
 * Envia o link real de redefinição via Firebase Auth em PT-BR com fallback automático
 * caso o domínio de retorno (continueUrl) não esteja autorizado (ex.: localhost/novo preview),
 * e oculta erros que poderiam revelar se uma conta existe ou está desativada.
 */
export async function sendPasswordResetSafely(
  authInstance: Auth,
  rawEmail: string
): Promise<void> {
  const cleanEmail = String(rawEmail || '').trim().toLowerCase();
  try {
    await sendPasswordResetEmail(
      authInstance,
      cleanEmail,
      buildPasswordResetActionCodeSettings()
    );
  } catch (err: unknown) {
    const code = String((err as { code?: string })?.code || '');
    if (SILENT_ENUMERATION_ERROR_CODES.has(code)) {
      return;
    }
    if (CONTINUE_URI_ERROR_CODES.has(code)) {
      try {
        await sendPasswordResetEmail(authInstance, cleanEmail);
        return;
      } catch (fallbackErr: unknown) {
        const fallbackCode = String((fallbackErr as { code?: string })?.code || '');
        if (SILENT_ENUMERATION_ERROR_CODES.has(fallbackCode)) {
          return;
        }
        throw fallbackErr;
      }
    }
    throw err;
  }
}

/**
 * Bloqueia redirecionamentos abertos permitindo apenas rotas internas seguras.
 */
export function sanitizeInternalRedirectPath(rawPath?: string | null): string {
  if (!rawPath || typeof rawPath !== 'string') return LOGIN_PATH;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return LOGIN_PATH;
  }
  if (/[\r\n\0]/.test(trimmed)) return LOGIN_PATH;

  const allowedPrefixes = ['/', '/login', '/redefinir-senha', '/sisu', '/treino'];
  const pathOnly = trimmed.split('?')[0].split('#')[0];
  if (allowedPrefixes.includes(pathOnly)) {
    return pathOnly;
  }
  return LOGIN_PATH;
}
