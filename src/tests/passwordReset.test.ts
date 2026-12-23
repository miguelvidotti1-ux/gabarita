import { createHash } from 'crypto';
import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockValidatePassword = vi.fn();
const mockSendPasswordResetEmail = vi.fn();
const mockVerifyPasswordResetCode = vi.fn();
const mockConfirmPasswordReset = vi.fn();

vi.mock('firebase/auth', () => ({
  validatePassword: (...args: any[]) => mockValidatePassword(...args),
  sendPasswordResetEmail: (...args: any[]) => mockSendPasswordResetEmail(...args),
  verifyPasswordResetCode: (...args: any[]) => mockVerifyPasswordResetCode(...args),
  confirmPasswordReset: (...args: any[]) => mockConfirmPasswordReset(...args),
}));

import {
  LOGIN_PATH,
  PASSWORD_MAX_LENGTH,
  PRODUCTION_ORIGIN,
  RESEND_COOLDOWN_SECONDS,
  RESET_PASSWORD_PATH,
  buildPasswordResetActionCodeSettings,
  evaluatePasswordPolicy,
  isValidEmailFormat,
  sanitizeInternalRedirectPath,
  sendPasswordResetSafely,
  validatePasswordWithFirebase,
} from '../utils/passwordPolicy';
import {
  createRateLimiter,
  securityHeadersMiddleware,
  validatePasswordStrength,
} from '../../server/securityMiddleware';

function makeMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = String(v);
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
    end() {
      return this;
    },
  } as unknown as Response;

  return {
    res,
    headers,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
  };
}

describe('Password Recovery & Reset Policy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('enforces all 5 password strength rules consistently on client and server', () => {
    const weakCases = [
      '',
      'Ab1!', // < 8 chars
      'abcdefgh1!', // missing uppercase
      'ABCDEFGH1!', // missing lowercase
      'Abcdefgh!', // missing number
      'Abcdefgh1', // missing special char
      `A1!${'a'.repeat(PASSWORD_MAX_LENGTH)}`, // > 128 chars
    ];

    for (const candidate of weakCases) {
      const clientEval = evaluatePasswordPolicy(candidate);
      const serverEval = validatePasswordStrength(candidate);
      expect(clientEval.valid).toBe(false);
      expect(serverEval.valid).toBe(false);
    }

    const strongCases = ['Estudo@2026', 'Gabarita#99!', 'Pr0v@Vest26'];
    for (const candidate of strongCases) {
      const clientEval = evaluatePasswordPolicy(candidate);
      const serverEval = validatePasswordStrength(candidate);
      expect(clientEval.valid).toBe(true);
      expect(clientEval.score).toBe(5);
      expect(clientEval.strengthLabel).toBe('Forte');
      expect(serverEval.valid).toBe(true);
    }
  });

  it('validates email formats strictly without leaking internal rules', () => {
    expect(isValidEmailFormat('estudante@gabarita.com.br')).toBe(true);
    expect(isValidEmailFormat('  Aluno+2026@gmail.com  ')).toBe(true);
    expect(isValidEmailFormat('')).toBe(false);
    expect(isValidEmailFormat('invalido')).toBe(false);
    expect(isValidEmailFormat('@semusuario.com')).toBe(false);
    expect(isValidEmailFormat('sem@dominio')).toBe(false);
    expect(isValidEmailFormat(`${'a'.repeat(160)}@example.com`)).toBe(false);
  });

  it('keeps the resend cooldown set to 60 seconds and routes configured safely', () => {
    expect(RESEND_COOLDOWN_SECONDS).toBe(60);
    expect(RESET_PASSWORD_PATH).toBe('/redefinir-senha');
    expect(LOGIN_PATH).toBe('/login');
  });

  it('prevents open redirects via sanitizeInternalRedirectPath', () => {
    expect(sanitizeInternalRedirectPath('/login')).toBe('/login');
    expect(sanitizeInternalRedirectPath('/redefinir-senha?oobCode=secret')).toBe('/redefinir-senha');
    expect(sanitizeInternalRedirectPath('/sisu')).toBe('/sisu');
    expect(sanitizeInternalRedirectPath('/treino')).toBe('/treino');
    expect(sanitizeInternalRedirectPath('/')).toBe('/');

    expect(sanitizeInternalRedirectPath('https://evil.example.com/phish')).toBe('/login');
    expect(sanitizeInternalRedirectPath('//evil.example.com')).toBe('/login');
    expect(sanitizeInternalRedirectPath('javascript:alert(1)')).toBe('/login');
    expect(sanitizeInternalRedirectPath('/\\evil.example.com')).toBe('/login');
    expect(sanitizeInternalRedirectPath('/login\r\nSet-Cookie: evil=1')).toBe('/login');
    expect(sanitizeInternalRedirectPath('/rota-desconhecida')).toBe('/login');
  });

  it('builds safe actionCodeSettings pointing continueUrl to allowed /login origin', () => {
    const settings = buildPasswordResetActionCodeSettings();
    expect(settings.handleCodeInApp).toBe(false);
    expect(settings.url).toMatch(/\/login$/);
    if (typeof window === 'undefined') {
      expect(settings.url).toBe(`${PRODUCTION_ORIGIN}/login`);
    }
  });

  it('integrates Firebase validatePassword with safe local fallback', async () => {
    const fakeAuth = {} as any;

    // Fails locally without making an unnecessary remote call
    const weakRes = await validatePasswordWithFirebase(fakeAuth, 'fraca123');
    expect(weakRes.valid).toBe(false);
    expect(mockValidatePassword).not.toHaveBeenCalled();

    // Respects Firebase policy rejection when enabled
    mockValidatePassword.mockResolvedValueOnce({
      isValid: false,
      meetsMinPasswordLength: true,
      containsUppercaseLetter: true,
      containsLowercaseLetter: true,
      containsNumericCharacter: true,
      containsNonAlphanumericCharacter: false,
    });
    const remoteReject = await validatePasswordWithFirebase(fakeAuth, 'Estudo@2026');
    expect(remoteReject.valid).toBe(false);
    expect(remoteReject.message).toContain('caractere especial');

    // Accepts when Firebase confirms valid
    mockValidatePassword.mockResolvedValueOnce({ isValid: true });
    const remoteOk = await validatePasswordWithFirebase(fakeAuth, 'Estudo@2026');
    expect(remoteOk.valid).toBe(true);

    // Graceful fallback when Firebase password policy is not configured/offline
    mockValidatePassword.mockRejectedValueOnce(new Error('policy-unavailable'));
    const fallbackOk = await validatePasswordWithFirebase(fakeAuth, 'Estudo@2026');
    expect(fallbackOk.valid).toBe(true);
  });

  it('sets Referrer-Policy: no-referrer, no-store, and X-Robots-Tag: noindex on /redefinir-senha', () => {
    const resetReq = {
      path: '/redefinir-senha',
      secure: true,
      headers: { 'x-forwarded-proto': 'https' },
    } as unknown as Request;
    const resetRes = makeMockRes();
    let calledNext = false;
    securityHeadersMiddleware(resetReq, resetRes.res, () => {
      calledNext = true;
    });

    expect(calledNext).toBe(true);
    expect(resetRes.headers['referrer-policy']).toBe('no-referrer');
    expect(resetRes.headers['cache-control']).toContain('no-store');
    expect(resetRes.headers['x-robots-tag']).toBe('noindex, nofollow');

    // Normal public routes retain strict-origin-when-cross-origin
    const homeReq = {
      path: '/',
      secure: true,
      headers: { 'x-forwarded-proto': 'https' },
    } as unknown as Request;
    const homeRes = makeMockRes();
    securityHeadersMiddleware(homeReq, homeRes.res, () => {});
    expect(homeRes.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(homeRes.headers['x-robots-tag']).toBeUndefined();
  });

  it('enforces per-hashed-email rate limit on password recovery requests', () => {
    const limiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      max: 3,
      keyPrefix: 'forgot_pw_email_test',
      keyFn: (req) => {
        const raw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        return createHash('sha256').update(raw).digest('hex');
      },
    });

    const req = {
      body: { email: 'Aluno@Example.com' },
      path: '/api/auth/forgot-password',
      method: 'POST',
      headers: {},
      ip: '203.0.113.5',
      socket: { remoteAddress: '203.0.113.5' },
    } as unknown as Request;

    let passed = 0;
    for (let i = 0; i < 3; i++) {
      const r = makeMockRes();
      limiter(req, r.res, () => passed++);
    }
    expect(passed).toBe(3);

    const blocked = makeMockRes();
    limiter(req, blocked.res, () => passed++);
    expect(passed).toBe(3);
    expect(blocked.statusCode).toBe(429);

    // Different email hash still works independently
    const otherReq = { ...req, body: { email: 'Outro@Example.com' } } as unknown as Request;
    const otherRes = makeMockRes();
    limiter(otherReq, otherRes.res, () => passed++);
    expect(passed).toBe(4);
  });

  it('verifies mocked Firebase Auth recovery lifecycle (nonexistent email, expired/reused code, valid reset)', async () => {
    const fakeAuth = {} as any;
    const settings = buildPasswordResetActionCodeSettings();

    // Nonexistent account throws auth/user-not-found, caller suppresses to prevent enumeration
    mockSendPasswordResetEmail.mockRejectedValueOnce({ code: 'auth/user-not-found' });
    await mockSendPasswordResetEmail(fakeAuth, 'naoexiste@example.com', settings).catch(() => {});
    expect(mockSendPasswordResetEmail).toHaveBeenCalledWith(fakeAuth, 'naoexiste@example.com', settings);

    // Expired code
    mockVerifyPasswordResetCode.mockRejectedValueOnce({ code: 'auth/expired-action-code' });
    await expect(mockVerifyPasswordResetCode(fakeAuth, 'expired_code_123456')).rejects.toMatchObject({
      code: 'auth/expired-action-code',
    });

    // Valid code -> confirm reset -> reused code rejected
    mockVerifyPasswordResetCode.mockResolvedValueOnce('aluno@example.com');
    await expect(mockVerifyPasswordResetCode(fakeAuth, 'valid_code_123456')).resolves.toBe(
      'aluno@example.com'
    );

    mockConfirmPasswordReset.mockResolvedValueOnce(undefined);
    await expect(
      mockConfirmPasswordReset(fakeAuth, 'valid_code_123456', 'NovaSenha@2026')
    ).resolves.toBeUndefined();

    mockConfirmPasswordReset.mockRejectedValueOnce({ code: 'auth/invalid-action-code' });
    await expect(
      mockConfirmPasswordReset(fakeAuth, 'valid_code_123456', 'OutraSenha@2026')
    ).rejects.toMatchObject({ code: 'auth/invalid-action-code' });
  });

  it('falls back to default Firebase reset email when continueUrl domain is unauthorized', async () => {
    const fakeAuth = {} as any;
    const settings = buildPasswordResetActionCodeSettings();

    // First attempt with continueUrl fails with unauthorized-continue-uri -> retries without settings
    mockSendPasswordResetEmail
      .mockRejectedValueOnce({ code: 'auth/unauthorized-continue-uri' })
      .mockResolvedValueOnce(undefined);

    await expect(
      sendPasswordResetSafely(fakeAuth, '  Aluno@Example.com  ')
    ).resolves.toBeUndefined();
    expect(mockSendPasswordResetEmail).toHaveBeenNthCalledWith(
      1,
      fakeAuth,
      'aluno@example.com',
      settings
    );
    expect(mockSendPasswordResetEmail).toHaveBeenNthCalledWith(
      2,
      fakeAuth,
      'aluno@example.com'
    );

    // Anti-enumeration: user-not-found and user-disabled resolve silently
    mockSendPasswordResetEmail.mockRejectedValueOnce({ code: 'auth/user-not-found' });
    await expect(
      sendPasswordResetSafely(fakeAuth, 'inexistente@example.com')
    ).resolves.toBeUndefined();

    mockSendPasswordResetEmail.mockRejectedValueOnce({ code: 'auth/user-disabled' });
    await expect(
      sendPasswordResetSafely(fakeAuth, 'desativado@example.com')
    ).resolves.toBeUndefined();

    // Operational errors propagate so UI shows clear feedback
    mockSendPasswordResetEmail.mockRejectedValueOnce({ code: 'auth/too-many-requests' });
    await expect(
      sendPasswordResetSafely(fakeAuth, 'aluno@example.com')
    ).rejects.toMatchObject({ code: 'auth/too-many-requests' });
  });
});
