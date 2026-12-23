import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { confirmPasswordReset, signOut, verifyPasswordResetCode } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { auth } from '../firebase';
import { useTheme } from '../hooks/useTheme';
import { setInMemoryAuthToken } from '../utils/authFetch';
import {
  RESET_PASSWORD_PATH,
  evaluatePasswordPolicy,
  validatePasswordWithFirebase,
} from '../utils/passwordPolicy';
import { SpotlightCursor } from './SpotlightCursor';
import { VestibularPro3DMark } from './VestibularProLogo';

interface ResetPasswordPageProps {
  onGoToLogin: (openRecovery?: boolean) => void;
}

type ResetStep = 'verifying' | 'form' | 'success' | 'invalid';

function setMetaTag(name: string, content: string): void {
  let tag = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.name = name;
    document.head.appendChild(tag);
  }
  tag.content = content;
}

export const ResetPasswordPage: React.FC<ResetPasswordPageProps> = ({ onGoToLogin }) => {
  const { theme, toggleTheme } = useTheme();
  const [step, setStep] = useState<ResetStep>('verifying');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [invalidReason, setInvalidReason] = useState<'missing' | 'expired' | 'used'>('expired');

  // Armazena o código exclusivamente em memória (nunca em storage, Firestore, URL ou logs).
  const oobCodeRef = useRef<string>('');
  const verification = useRef<Promise<string> | null>(null);
  const newPasswordInputRef = useRef<HTMLInputElement>(null);

  const policy = useMemo(() => evaluatePasswordPolicy(newPassword), [newPassword]);
  const passwordsMatch = confirmPassword.length > 0 && newPassword === confirmPassword;
  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  useEffect(() => {
    // Blindagem imediata da rota: sem analytics, sem indexação e sem envio de Referer.
    try {
      (window as any)['ga-disable-G-MD9V98HE12'] = true;
      document.title = 'Redefinir senha | Gabarita';
      setMetaTag('referrer', 'no-referrer');
      setMetaTag('robots', 'noindex, nofollow');
      setMetaTag(
        'description',
        'Crie uma nova senha segura para acessar sua conta no Gabarita.'
      );
    } catch {
      // Ignora indisponibilidade de DOM em ambientes restritos
    }

    // React StrictMode can replay this effect after the URL was sanitized.
    if (!verification.current) {
      const params = new URLSearchParams(window.location.search);
      const mode = params.get('mode') || '';
      const code = (params.get('oobCode') || '').trim();
      window.history.replaceState({}, document.title, RESET_PASSWORD_PATH);
      if (!code || params.getAll('mode').length !== 1 || params.getAll('oobCode').length !== 1) {
        setInvalidReason('missing');
        setStep('invalid');
        return;
      }
      // Firebase may share the action handler across email templates.
      if (['verifyEmail', 'recoverEmail', 'verifyAndChangeEmail', 'revertSecondFactorAddition'].includes(mode)) {
        const hosted = new URL('/__/auth/action', 'https://' + auth.app.options.authDomain);
        hosted.search = new URLSearchParams({
          mode, oobCode: code, apiKey: auth.app.options.apiKey || '', lang: 'pt-BR',
        }).toString();
        window.location.replace(hosted.href);
        return;
      }
      if (mode !== 'resetPassword' || code.length < 10) {
        setInvalidReason('missing');
        setStep('invalid');
        return;
      }
      oobCodeRef.current = code;
      verification.current = verifyPasswordResetCode(auth, code);
    }
    let cancelled = false;
    verification.current
      .then(() => {
        if (cancelled) return;
        setStep('form');
        setTimeout(() => {
          newPasswordInputRef.current?.focus();
        }, 120);
      })
      .catch((err: any) => {
        if (cancelled) return;
        oobCodeRef.current = '';
        const code = String(err?.code || '');
        if (code === 'auth/expired-action-code') {
          setInvalidReason('expired');
        } else {
          setInvalidReason('used');
        }
        setStep('invalid');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const clearLocalAndServerSession = async () => {
    setInMemoryAuthToken(null);
    try {
      localStorage.removeItem('vestibularpro_authenticated');
      localStorage.removeItem('vestibularpro_session_user');
      localStorage.removeItem('vestibularpro_active_plan');
      localStorage.removeItem('vestibularpro_auth_token');
    } catch {
      // Ignora erro de acesso ao storage
    }
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    }).catch(() => {});
    await signOut(auth).catch(() => {});
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const activeCode = oobCodeRef.current;
    if (!activeCode) {
      setInvalidReason('used');
      setStep('invalid');
      return;
    }

    if (!policy.valid) {
      setErrorMessage(
        policy.errorMessage ||
          'Escolha uma senha forte atendendo a todos os requisitos abaixo.'
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('As senhas digitadas não coincidem.');
      return;
    }

    setSubmitting(true);
    try {
      const firebasePolicyCheck = await validatePasswordWithFirebase(auth, newPassword);
      if (!firebasePolicyCheck.valid) {
        setErrorMessage(
          firebasePolicyCheck.message ||
            'A senha não atende aos requisitos de segurança.'
        );
        setSubmitting(false);
        return;
      }

      await confirmPasswordReset(auth, activeCode, newPassword);

      // Descarta imediatamente código e campos sensíveis da memória.
      oobCodeRef.current = '';
      setNewPassword('');
      setConfirmPassword('');
      setShowNewPassword(false);
      setShowConfirmPassword(false);

      // Encerra sessão anterior sem realizar login automático.
      await clearLocalAndServerSession();

      setStep('success');
    } catch (err: any) {
      const code = String(err?.code || '');
      if (
        code === 'auth/expired-action-code' ||
        code === 'auth/invalid-action-code' ||
        code === 'auth/user-disabled' ||
        code === 'auth/user-not-found'
      ) {
        oobCodeRef.current = '';
        setNewPassword('');
        setConfirmPassword('');
        setInvalidReason(code === 'auth/expired-action-code' ? 'expired' : 'used');
        setStep('invalid');
      } else if (code === 'auth/weak-password') {
        setErrorMessage(
          'A senha escolhida não atende aos requisitos de segurança. Tente uma combinação mais forte.'
        );
      } else if (code === 'auth/network-request-failed') {
        setErrorMessage(
          'Falha de conexão. Verifique sua internet e tente novamente.'
        );
      } else {
        setErrorMessage(
          'Não foi possível alterar sua senha no momento. Tente novamente ou solicite um novo link.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const invalidCopy =
    invalidReason === 'missing'
      ? 'O link de redefinição está incompleto ou foi aberto fora do endereço enviado por e-mail.'
      : invalidReason === 'expired'
      ? 'Por segurança, os links de redefinição têm prazo limitado e este já expirou.'
      : 'Este link já foi utilizado ou não é mais válido. Solicite um novo link para criar sua nova senha.';

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[var(--bg-main)] text-[var(--text-main)] relative flex flex-col justify-center items-center px-4 py-8 sm:px-6 sm:py-12 transition-colors duration-300">
        {/* Glow radial discreto fiel à identidade Gabarita */}
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none overflow-hidden"
        >
          <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[560px] h-[560px] rounded-full bg-blue-600/12 dark:bg-blue-600/18 blur-3xl" />
          <div className="absolute -bottom-32 right-1/4 w-[420px] h-[420px] rounded-full bg-sky-500/8 dark:bg-sky-500/12 blur-3xl" />
        </div>

        {/* Cursor spotlight discreto (desktop dark mode apenas) */}
        <SpotlightCursor />

        {/* Alternador discreto de tema claro/escuro */}
        <div className="fixed top-4 right-4 z-30">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
            className="w-10 h-10 rounded-xl bg-[var(--bg-card)]/90 border border-[var(--border-light)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--border-color)] flex items-center justify-center shadow-sm transition-colors cursor-pointer backdrop-blur-md"
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>

        <motion.main
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-20 w-full max-w-[468px] rounded-2xl bg-[var(--bg-card)]/95 border border-[var(--border-light)] shadow-[0_24px_70px_-20px_rgba(15,23,42,0.24)] dark:shadow-[0_28px_80px_-20px_rgba(0,0,0,0.85)] backdrop-blur-xl overflow-hidden"
        >
          {/* Faixa superior de destaque fiel à identidade Gabarita */}
          <div
            aria-hidden="true"
            className="h-1 w-full bg-gradient-to-r from-[#1E3A8A] via-blue-500 to-sky-400"
          />

          <div className="p-6 sm:p-8">
          {/* Logotipo oficial Gabarita */}
          <div className="flex items-center justify-center gap-3 mb-7">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-b from-[#1E293B] to-[#0A0E17] border border-blue-500/35 shadow-[0_0_24px_rgba(59,130,246,0.32)] flex items-center justify-center p-2.5 shrink-0">
              <VestibularPro3DMark className="w-full h-full" />
            </div>
            <div className="text-left">
              <div className="flex items-center gap-2">
                <span className="font-display text-xl font-bold tracking-tight text-[var(--text-main)]">
                  Gabarita
                </span>
              </div>
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                Segurança da conta
              </p>
            </div>
          </div>

          <AnimatePresence mode="wait">
            {/* ================= VERIFICANDO LINK ================= */}
            {step === 'verifying' && (
              <motion.section
                key="reset-verifying"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="py-10 text-center space-y-4"
                role="status"
                aria-live="polite"
              >
                <div className="w-12 h-12 mx-auto rounded-2xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center">
                  <div className="w-5 h-5 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="font-display text-xl font-bold text-[var(--text-main)]">
                    Validando link de segurança
                  </h1>
                  <p className="text-sm text-[var(--text-muted)]">
                    Aguarde um instante enquanto verificamos sua solicitação.
                  </p>
                </div>
              </motion.section>
            )}

            {/* ================= FORMULÁRIO NOVA SENHA ================= */}
            {step === 'form' && (
              <motion.section
                key="reset-form"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="text-center mb-6 overflow-hidden">
                  <motion.h1
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                    className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-[var(--text-main)]"
                  >
                    Crie sua nova senha
                  </motion.h1>
                  <p className="mt-2 text-sm text-[var(--text-muted)] leading-relaxed">
                    Escolha uma senha segura para proteger sua conta.
                  </p>
                </div>

                <form onSubmit={handleSubmit} noValidate className="space-y-4">
                  {/* Nova senha */}
                  <div>
                    <label
                      htmlFor="new-password"
                      className="block text-xs font-bold text-[var(--text-main)] mb-1.5 uppercase tracking-wider"
                    >
                      Nova senha
                    </label>
                    <div className="relative">
                      <Lock
                        aria-hidden="true"
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-label)] w-4 h-4 pointer-events-none"
                      />
                      <input
                        ref={newPasswordInputRef}
                        id="new-password"
                        name="new-password"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          if (errorMessage) setErrorMessage('');
                        }}
                        placeholder="Digite sua nova senha"
                        required
                        className="w-full py-3 pl-10 pr-11 rounded-xl bg-[var(--bg-input)] border border-[var(--border-color)] focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.22)] text-sm text-[var(--text-main)] placeholder:text-[var(--text-label)] outline-none transition-all"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((prev) => !prev)}
                        aria-label={showNewPassword ? 'Ocultar nova senha' : 'Mostrar nova senha'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--text-label)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                      >
                        {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>

                    {/* Medidor animado de força */}
                    <div className="mt-3 p-3.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] space-y-2.5" aria-live="polite">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-muted)]">
                          Força da senha
                        </span>
                        <span
                          className="font-bold transition-colors"
                          style={{
                            color: newPassword.length > 0 ? policy.strengthColor : 'var(--text-label)',
                          }}
                        >
                          {newPassword.length > 0 ? policy.strengthLabel : 'Aguardando'}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[var(--bg-hover)] border border-[var(--border-light)] overflow-hidden">
                        <motion.div
                          initial={false}
                          animate={{
                            width: `${newPassword.length > 0 ? (policy.score / 5) * 100 : 0}%`,
                            backgroundColor: policy.strengthColor,
                          }}
                          transition={{ duration: 0.25, ease: 'easeOut' }}
                          className="h-full rounded-full"
                        />
                      </div>

                      {/* Checklist dinâmico dos requisitos */}
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5" aria-label="Requisitos da senha">
                        {policy.rules.map((rule) => (
                          <li
                            key={rule.id}
                            className={`flex items-center gap-1.5 text-[11px] transition-colors ${
                              rule.met
                                ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded-full flex items-center justify-center border shrink-0 transition-colors ${
                                rule.met
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-transparent border-[var(--border-color)]'
                              }`}
                            >
                              {rule.met && <Check size={9} strokeWidth={3} />}
                            </span>
                            <span>{rule.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Repetir nova senha */}
                  <div>
                    <label
                      htmlFor="confirm-password"
                      className="block text-xs font-bold text-[var(--text-main)] mb-1.5 uppercase tracking-wider"
                    >
                      Repetir nova senha
                    </label>
                    <div className="relative">
                      <ShieldCheck
                        aria-hidden="true"
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-label)] w-4 h-4 pointer-events-none"
                      />
                      <input
                        id="confirm-password"
                        name="confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          if (errorMessage) setErrorMessage('');
                        }}
                        placeholder="Repita sua nova senha"
                        required
                        className={`w-full py-3 pl-10 pr-11 rounded-xl bg-[var(--bg-input)] border text-sm text-[var(--text-main)] placeholder:text-[var(--text-label)] outline-none transition-all ${
                          passwordsMismatch
                            ? 'border-red-500 focus:border-red-500 focus:shadow-[0_0_0_3px_rgba(239,68,68,0.18)]'
                            : passwordsMatch
                            ? 'border-emerald-500/70 focus:border-emerald-500 focus:shadow-[0_0_0_3px_rgba(16,185,129,0.18)]'
                            : 'border-[var(--border-color)] focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.22)]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={
                          showConfirmPassword
                            ? 'Ocultar confirmação de senha'
                            : 'Mostrar confirmação de senha'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--text-label)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                      >
                        {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    {passwordsMismatch && (
                      <p className="mt-1.5 text-xs text-red-600 dark:text-red-400 font-medium" role="alert">
                        As senhas não coincidem.
                      </p>
                    )}
                    {passwordsMatch && (
                      <p className="mt-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                        <Check size={12} strokeWidth={3} />
                        <span>As senhas coincidem.</span>
                      </p>
                    )}
                  </div>

                  {errorMessage && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2 leading-relaxed"
                    >
                      <AlertTriangle size={15} className="shrink-0 mt-0.5 text-red-500" />
                      <span>{errorMessage}</span>
                    </div>
                  )}

                  <motion.button
                    whileTap={{ scale: 0.985 }}
                    whileHover={{ scale: submitting ? 1 : 1.005 }}
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#1E3A8A] via-blue-600 to-sky-600 hover:from-blue-800 hover:via-blue-500 hover:to-sky-500 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {submitting ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Alterando senha...</span>
                      </>
                    ) : (
                      <>
                        <span>Alterar minha senha</span>
                        <ArrowRight size={16} />
                      </>
                    )}
                  </motion.button>
                </form>

                <div className="mt-6 pt-5 border-t border-[var(--border-light)] text-center">
                  <button
                    type="button"
                    onClick={() => onGoToLogin(false)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={14} />
                    <span>Voltar para o login</span>
                  </button>
                </div>
              </motion.section>
            )}

            {/* ================= SUCESSO ================= */}
            {step === 'success' && (
              <motion.section
                key="reset-success"
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                className="text-center space-y-5 py-2"
                role="status"
                aria-live="polite"
              >
                <motion.div
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.05 }}
                  className="w-16 h-16 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-500 shadow-[0_0_28px_rgba(16,185,129,0.22)]"
                >
                  <CheckCircle2 size={32} strokeWidth={2.2} />
                </motion.div>

                <div className="space-y-2">
                  <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--text-main)]">
                    Senha alterada com sucesso!
                  </h1>
                  <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                    Sua conta está protegida. Entre novamente com sua nova senha.
                  </p>
                </div>

                <motion.button
                  whileTap={{ scale: 0.985 }}
                  type="button"
                  onClick={() => onGoToLogin(false)}
                  className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#1E3A8A] via-blue-600 to-sky-600 hover:from-blue-800 hover:via-blue-500 hover:to-sky-500 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition-all cursor-pointer"
                >
                  <span>Ir para o login</span>
                  <ArrowRight size={16} />
                </motion.button>
              </motion.section>
            )}

            {/* ================= LINK INVÁLIDO OU EXPIRADO ================= */}
            {step === 'invalid' && (
              <motion.section
                key="reset-invalid"
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25 }}
                className="text-center space-y-5 py-2"
                role="alert"
              >
                <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-500">
                  <AlertTriangle size={30} strokeWidth={2.2} />
                </div>

                <div className="space-y-2">
                  <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--text-main)]">
                    Este link não é mais válido
                  </h1>
                  <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                    {invalidCopy}
                  </p>
                </div>

                <div className="space-y-2.5 pt-1">
                  <motion.button
                    whileTap={{ scale: 0.985 }}
                    type="button"
                    onClick={() => onGoToLogin(true)}
                    className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#1E3A8A] via-blue-600 to-sky-600 hover:from-blue-800 hover:via-blue-500 hover:to-sky-500 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition-all cursor-pointer"
                  >
                    <RefreshCw size={15} />
                    <span>Solicitar novo link</span>
                  </motion.button>

                  <button
                    type="button"
                    onClick={() => onGoToLogin(false)}
                    className="w-full py-3 px-4 rounded-xl bg-[var(--bg-hover)] hover:bg-[var(--border-light)] border border-[var(--border-light)] text-sm font-semibold text-[var(--text-main)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={14} />
                    <span>Voltar para o login</span>
                  </button>
                </div>
              </motion.section>
            )}
          </AnimatePresence>
          </div>
        </motion.main>
      </div>
    </MotionConfig>
  );
};

export default ResetPasswordPage;
