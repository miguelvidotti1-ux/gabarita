import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  signInWithPopup,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, syncUserProfileToFirestore } from '../firebase';
import { TurnstileWidget } from './TurnstileWidget';
import { authFetch, getClientAuthToken, setInMemoryAuthToken } from '../utils/authFetch';
import { extractFirebaseUserEmail, mapGoogleAuthError } from '../utils/authErrors';
import {
  RESEND_COOLDOWN_SECONDS,
  evaluatePasswordPolicy,
  isValidEmailFormat,
  sendPasswordResetSafely,
  validatePasswordWithFirebase,
} from '../utils/passwordPolicy';
import { 
  ArrowLeft,
  ArrowRight, 
  Key, 
  Sparkles, 
  Check, 
  Eye, 
  EyeOff, 
  ShieldCheck, 
  Mail, 
  Lock, 
  AlertCircle,
  Zap,
  TrendingUp,
  Target,
  Award,
  CheckCircle2,
  BookOpen,
  RefreshCw,
} from 'lucide-react';
import { VestibularPro3DMark } from './VestibularProLogo';

interface LoginScreenProps {
  onLoginSuccess?: (userObj: any, isNewUser?: boolean) => void;
  onBackToLanding?: () => void;
  initialScreen?: ScreenType;
}

type ScreenType = 'login' | 'cadastro' | 'recuperar';

interface ToastState {
  show: boolean;
  type: 'success' | 'error';
  message: string;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLoginSuccess,
  onBackToLanding,
  initialScreen = 'login',
}) => {
  const [screen, setScreen] = useState<ScreenType>(initialScreen);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setScreen(initialScreen);
  }, [initialScreen]);

  useEffect(() => {
    try {
      localStorage.setItem('gabarita_visitou', '1');
    } catch (_) {}
  }, []);

  // Form states - Login
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem('vesthub_remember_email') || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return !!localStorage.getItem('vesthub_remember_email');
    } catch {
      return false;
    }
  });
  const popupInFlightRef = useRef(false);
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');

  // Keep Firebase persistence aligned with "Lembrar de mim" without blocking click gestures
  useEffect(() => {
    setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence
    ).catch(() => {
      // Ignore storage restriction errors until explicit sign-in reports them
    });
  }, [rememberMe]);


  // Form states - Cadastro
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);
  const [regMinor, setRegMinor] = useState(false);
  const regPolicy = evaluatePasswordPolicy(regPassword);
  const regPasswordsMatch = regConfirmPassword.length > 0 && regPassword === regConfirmPassword;
  const regPasswordsMismatch = regConfirmPassword.length > 0 && regPassword !== regConfirmPassword;
  const [regGuardianConsent, setRegGuardianConsent] = useState(false);
  const [regLgpdAccepted, setRegLgpdAccepted] = useState(false);
  const [regError, setRegError] = useState('');
  const [verificationNotice, setVerificationNotice] = useState('');

  // Form states - Recuperar
  const [recEmail, setRecEmail] = useState('');
  const [recError, setRecError] = useState('');
  const [recSent, setRecSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  // Turnstile anti-bot state (automatically inactive when not configured on server)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  // VIP Modal state
  const [showVipModal, setShowVipModal] = useState(false);
  const [vipKey, setVipKey] = useState('');
  const [vipError, setVipError] = useState('');
  const [vipLoading, setVipLoading] = useState(false);

  // Toast state
  const [toast, setToast] = useState<ToastState>({ show: false, type: 'success', message: '' });

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ show: true, type, message });
    setTimeout(() => {
      setToast(prev => ({ ...prev, show: false }));
    }, 3800);
  };

  // Close VIP modal on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowVipModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const validarEmail = (val: string) => {
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    return regex.test(val);
  };

  const syncServerSessionFromFirebase = async (
    lembrar: boolean,
    firebaseUser?: FirebaseUser | null
  ) => {
    const requestSession = async (forceRefresh: boolean) => {
      const targetUser = firebaseUser || auth.currentUser;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (targetUser) {
        try {
          const idToken = await targetUser.getIdToken(forceRefresh);
          if (idToken) {
            headers.Authorization = `Bearer ${idToken}`;
          }
        } catch {
          // Fall back to authFetch token resolution
        }
      }
      return authFetch('/api/auth/session', {
        method: 'POST',
        headers,
        body: JSON.stringify({ lembrar }),
      });
    };

    let resp = await requestSession(false);
    if (resp.status === 401 && (firebaseUser || auth.currentUser)) {
      resp = await requestSession(true);
    }
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      throw new Error(data?.error || 'Não foi possível validar a sessão segura.');
    }
    return resp.json().catch(() => ({}));
  };

  // Social login via Google (Firebase Authentication)
  // NOTE: Do NOT await anything before signInWithPopup so browsers keep transient user activation.
  const loginSocialGoogle = async () => {
    if (popupInFlightRef.current) return;
    popupInFlightRef.current = true;
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, provider);
      const resolvedEmail = extractFirebaseUserEmail(result.user);
      if (!result.user?.uid || !resolvedEmail) {
        throw new Error('Sua conta Google não forneceu um e-mail válido.');
      }

      const profileSync = await syncUserProfileToFirestore(result.user);
      if (profileSync.statusConta === 'bloqueado') {
        await signOut(auth).catch(() => {});
        showToast('error', 'Esta conta encontra-se suspensa. Entre em contato com o suporte.');
        return;
      }

      setInMemoryAuthToken(null);
      await syncServerSessionFromFirebase(rememberMe, result.user);

      const userObj = {
        uid: result.user.uid,
        email: resolvedEmail,
        displayName: result.user.displayName || resolvedEmail.split('@')[0],
        emailVerified: result.user.emailVerified,
      };
      showToast('success', 'Login com Google realizado com sucesso!');
      setTimeout(() => {
        if (onLoginSuccess) onLoginSuccess(userObj);
      }, 300);
    } catch (popupErr: unknown) {
      const mapped = mapGoogleAuthError(popupErr);
      if (!mapped.silent && mapped.message) {
        showToast('error', mapped.message);
      }
    } finally {
      popupInFlightRef.current = false;
      setLoading(false);
    }
  };

  // Submit Login (Firebase Auth centralizado + ponte somente leitura para contas JSON pré-existentes)
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError('');
    setPasswordError('');

    const cleanEmail = email.trim().toLowerCase();
    let hasError = false;
    if (!cleanEmail) {
      setEmailError('Digite seu e-mail.');
      hasError = true;
    } else if (!validarEmail(cleanEmail)) {
      setEmailError('Digite um e-mail válido.');
      hasError = true;
    }

    if (!password) {
      setPasswordError('Digite sua senha.');
      hasError = true;
    } else if (password.length < 6) {
      setPasswordError('A senha deve ter pelo menos 6 caracteres.');
      hasError = true;
    }

    if (hasError) return;

    setLoading(true);
    try {
      // Proteção anti-robô e bloqueio progressivo contra tentativas excessivas
      const guardResp = await fetch('/api/auth/login-guard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: cleanEmail, turnstileToken }),
      });
      if (!guardResp.ok) {
        const guardData = await guardResp.json().catch(() => ({}));
        setTurnstileReset((n) => n + 1);
        showToast('error', guardData?.error || 'Muitas tentativas. Aguarde alguns instantes.');
        setLoading(false);
        return;
      }

      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);

      let userObj: any = null;
      try {
        const res = await signInWithEmailAndPassword(auth, cleanEmail, password);
        const profileSync = await syncUserProfileToFirestore(res.user);
        if (profileSync.statusConta === 'bloqueado') {
          await signOut(auth).catch(() => {});
          showToast('error', 'Sua conta foi bloqueada pelo administrador.');
          setLoading(false);
          return;
        }
        setInMemoryAuthToken(null);
        await syncServerSessionFromFirebase(rememberMe);
        userObj = {
          uid: res.user.uid,
          email: res.user.email || cleanEmail,
          displayName: res.user.displayName || cleanEmail.split('@')[0],
          emailVerified: res.user.emailVerified,
        };
      } catch (fbErr: any) {
        const code = String(fbErr?.code || '');
        if (code === 'auth/user-disabled') {
          showToast('error', 'Esta conta foi desativada. Entre em contato com o suporte.');
          setLoading(false);
          return;
        }
        if (code === 'auth/too-many-requests') {
          setTurnstileReset((n) => n + 1);
          showToast('error', 'Muitas tentativas seguidas. Aguarde alguns minutos ou redefina sua senha.');
          setLoading(false);
          return;
        }

        // Ponte somente leitura exclusiva para contas legadas em usuarios_credenciais.json
        const resp = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            email: cleanEmail,
            senha: password,
            lembrar: rememberMe,
            turnstileToken,
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.success || !data?.user) {
          await fetch('/api/auth/login-failure', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ email: cleanEmail }),
          }).catch(() => {});
          setTurnstileReset((n) => n + 1);
          showToast('error', data?.error || 'E-mail ou senha incorretos.');
          setLoading(false);
          return;
        }
        setInMemoryAuthToken(data.token || null);
        userObj = data.user;
      }

      if (rememberMe) {
        localStorage.setItem('vesthub_remember_email', cleanEmail);
      } else {
        localStorage.removeItem('vesthub_remember_email');
      }

      showToast('success', 'Login realizado! Entrando na plataforma...');
      setTimeout(() => {
        if (onLoginSuccess) onLoginSuccess(userObj);
      }, 300);
    } catch (err: any) {
      await signOut(auth).catch(() => {});
      setTurnstileReset((n) => n + 1);
      showToast('error', err?.message || 'E-mail ou senha incorretos. Tente novamente.');
      setLoading(false);
    }
  };

  // Cadastro centralizado no Firebase Authentication com verificação de e-mail e consentimento LGPD
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    setVerificationNotice('');

    const cleanName = regName.trim();
    const cleanEmail = regEmail.trim().toLowerCase();

    if (cleanName.length < 2) {
      setRegError('Informe seu nome completo.');
      return;
    }
    if (!validarEmail(cleanEmail)) {
      setRegError('Informe um e-mail válido.');
      return;
    }
    const regPolicy = evaluatePasswordPolicy(regPassword);
    if (!regPolicy.valid) {
      setRegError(
        regPolicy.errorMessage ||
          'A senha deve ter no mínimo 8 caracteres, com letra maiúscula, minúscula, número e caractere especial.'
      );
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setRegError('As senhas não coincidem.');
      return;
    }
    if (!regLgpdAccepted) {
      setRegError('Confirme a leitura e concordância com a Política de Privacidade (LGPD).');
      return;
    }
    if (regMinor && !regGuardianConsent) {
      setRegError('Para menores de 18 anos, é necessário confirmar a ciência e autorização do responsável legal.');
      return;
    }

    setLoading(true);
    try {
      const precheckResp = await fetch('/api/auth/precheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: cleanEmail, turnstileToken }),
      });
      const precheckData = await precheckResp.json().catch(() => ({}));
      if (!precheckResp.ok || !precheckData?.ok) {
        setTurnstileReset((n) => n + 1);
        setRegError(precheckData?.error || 'Não foi possível concluir o cadastro com estes dados.');
        setLoading(false);
        return;
      }

      const fbPolicy = await validatePasswordWithFirebase(auth, regPassword);
      if (!fbPolicy.valid) {
        setRegError(fbPolicy.message || 'Escolha uma senha mais forte para proteger sua conta.');
        setLoading(false);
        return;
      }

      await setPersistence(auth, browserLocalPersistence);
      const fbCred = await createUserWithEmailAndPassword(auth, cleanEmail, regPassword);
      await updateProfile(fbCred.user, { displayName: cleanName }).catch(() => {});
      await sendEmailVerification(fbCred.user).catch(() => {});

      await syncUserProfileToFirestore(fbCred.user, {
        nome: cleanName,
        faixaEtaria: regMinor ? 'menor_18' : 'maior_18',
        consentimentoResponsavel: regMinor ? regGuardianConsent : true,
        lgpdConsentimentoEm: new Date().toISOString(),
      });

      setInMemoryAuthToken(null);
      await syncServerSessionFromFirebase(true);

      const finalUser = {
        uid: fbCred.user.uid,
        email: fbCred.user.email || cleanEmail,
        displayName: cleanName,
        emailVerified: fbCred.user.emailVerified,
      };
      setVerificationNotice('Enviamos um link de confirmação para o seu e-mail. Confirme sua caixa de entrada.');
      showToast('success', 'Conta criada com sucesso! Verifique seu e-mail.');
      setTimeout(() => {
        if (onLoginSuccess) onLoginSuccess(finalUser, true);
      }, 500);
    } catch (err: any) {
      setTurnstileReset((n) => n + 1);
      const code = String(err?.code || '');
      if (code === 'auth/email-already-in-use') {
        // Mensagem uniforme para evitar enumeração de contas
        setRegError('Não foi possível concluir o cadastro com estes dados. Caso já possua conta, tente entrar ou recuperar sua senha.');
      } else if (code === 'auth/weak-password') {
        setRegError('A senha deve ter no mínimo 8 caracteres, com letra maiúscula, minúscula, número e caractere especial.');
      } else if (code === 'auth/too-many-requests') {
        setRegError('Muitas tentativas em sequência. Aguarde alguns instantes.');
      } else {
        setRegError('Não foi possível criar a conta no momento. Tente novamente.');
      }
      setLoading(false);
    }
  };

  // Recuperar senha (sem enumeração de contas)
  const requestPasswordReset = async (rawEmail: string) => {
    setRecError('');

    const targetEmail = rawEmail.trim().toLowerCase();
    if (!targetEmail || !isValidEmailFormat(targetEmail)) {
      setRecError('Digite um e-mail válido para receber o link de recuperação.');
      return;
    }

    setLoading(true);
    try {
      const resp = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: targetEmail, turnstileToken }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        setTurnstileReset((n) => n + 1);
        setRecError(
          err?.error ||
            err?.erro ||
            'Não foi possível processar a solicitação agora. Aguarde alguns instantes e tente novamente.'
        );
        setLoading(false);
        return;
      }

      await sendPasswordResetSafely(auth, targetEmail);

      setRecEmail(targetEmail);
      setRecSent(true);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setTurnstileReset((n) => n + 1);
      showToast(
        'success',
        'Se houver uma conta elegível vinculada a esse e-mail, você receberá as instruções.'
      );
    } catch (err: unknown) {
      const code = String((err as { code?: string })?.code || '');
      setTurnstileReset((n) => n + 1);
      if (code === 'auth/too-many-requests') {
        setRecError('Muitas solicitações seguidas. Aguarde alguns minutos e tente novamente.');
      } else if (code === 'auth/network-request-failed') {
        setRecError('Sem conexão com a internet. Verifique sua rede e tente novamente.');
      } else if (code === 'auth/invalid-email') {
        setRecError('Digite um e-mail válido para receber o link de recuperação.');
      } else if (code === 'auth/operation-not-allowed') {
        setRecError('A recuperação por e-mail e senha não está habilitada no momento. Use o login com Google ou fale com o suporte.');
      } else {
        setRecError('Não foi possível solicitar a recuperação agora. Tente novamente em instantes.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRecuperar = async (e: React.FormEvent) => {
    e.preventDefault();
    await requestPasswordReset(recEmail);
  };

  // Resgatar VIP Key no backend autenticado
  const handleResgatarVip = async () => {
    const key = vipKey.trim().toUpperCase();
    if (!key) {
      setVipError('Informe o código da sua escola');
      return;
    }

    setVipLoading(true);
    setVipError('');

    try {
      const token = await getClientAuthToken();
      let isAuthed = Boolean(token);
      if (!isAuthed) {
        const meRes = await fetch('/api/auth/me', { credentials: 'include' });
        isAuthed = meRes.ok;
      }

      if (!isAuthed) {
        setVipLoading(false);
        setVipError('Entre na sua conta (Google ou e-mail) antes de ativar a Chave VIP.');
        showToast('error', 'Faça login primeiro para vincular sua Chave VIP à sua conta.');
        return;
      }

      const resp = await authFetch('/api/vip/resgatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chave: key }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        setVipError(data?.mensagem || 'Chave VIP inválida ou expirada.');
        setVipLoading(false);
        return;
      }

      setVipLoading(false);
      setShowVipModal(false);
      showToast('success', data.mensagem || 'Chave VIP ativada com sucesso!');

      const meResp = await authFetch('/api/auth/me');
      const meData = meResp.ok ? await meResp.json().catch(() => null) : null;
      if (meData?.uid && onLoginSuccess) {
        onLoginSuccess({
          uid: meData.uid,
          email: meData.email,
          displayName: meData.nome || 'Estudante VIP',
          role: meData.role || 'user',
        });
      }
    } catch {
      setVipError('Erro ao validar Chave VIP. Tente novamente.');
      setVipLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#07090E] text-[#FAFAFA] font-sans antialiased selection:bg-blue-600 selection:text-white overflow-hidden flex flex-col justify-center">
      
      {/* ATMOSPHERIC BACKGROUND ELEMENTS */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {/* Top-left Blue Aurora Radial Glow */}
        <div className="absolute -top-32 -left-32 w-[600px] h-[600px] bg-gradient-to-br from-blue-600/20 via-indigo-600/10 to-transparent rounded-full blur-[140px]" />
        
        {/* Center-right Sky Glow */}
        <div className="absolute top-1/3 -right-40 w-[550px] h-[550px] bg-sky-500/10 rounded-full blur-[150px]" />
        
        {/* Bottom Ambient Glow */}
        <div className="absolute -bottom-40 left-1/3 w-[500px] h-[500px] bg-indigo-950/30 rounded-full blur-[130px]" />
        
        {/* Geometric High-Tech Grid Texture */}
        <div 
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)',
            backgroundSize: '48px 48px'
          }}
        />
      </div>

      <div className="relative z-10 w-full min-h-screen grid grid-cols-1 lg:grid-cols-12">
        
        {/* ========================================================
            COLUNA FORMULÁRIO (ESQUERDA)
        ======================================================== */}
        <main className="lg:col-span-7 xl:col-span-6 flex flex-col justify-center px-6 sm:px-12 md:px-16 lg:px-12 xl:px-20 py-10 sm:py-16 max-w-2xl mx-auto w-full">
          
          {/* HEADER COM LOGO 3D & BRANDING */}
          <motion.div 
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="flex items-center justify-between mb-8"
          >
            <div className="flex items-center gap-3.5">
              {/* 3D Black Squircle Badge with Graduation Cap */}
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-b from-[#1E293B] to-[#0A0E17] border border-blue-500/30 shadow-[0_0_24px_rgba(59,130,246,0.3)] flex items-center justify-center p-2.5 relative group">
                <div className="absolute inset-0 rounded-2xl bg-blue-500/10 blur-sm group-hover:bg-blue-500/20 transition-all" />
                <VestibularPro3DMark className="w-full h-full relative z-10" />
              </div>

              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xl font-bold tracking-tight text-[#FAFAFA]">
                    Gabarita
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-400/30 text-[10px] font-bold text-blue-400 tracking-wider">
                    PRO 2026
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 font-medium">
                  Preparação Inteligente para Vestibulares
                </p>
              </div>
            </div>

            {/* Chave VIP rápida no topo */}
            <button
              type="button"
              onClick={() => setShowVipModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-300 hover:text-white transition-all cursor-pointer"
            >
              <Key size={13} className="text-amber-400" />
              <span className="hidden sm:inline">Chave VIP</span>
            </button>
          </motion.div>


          <AnimatePresence mode="wait">
            
            {/* ================= TELA DE LOGIN ================= */}
            {screen === 'login' && (
              <motion.div
                key="screen-login"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25 }}
              >
                <div className="login-panel mb-6">
                  <h1 id="login-h" className="text-2xl sm:text-3xl font-extrabold text-[#FAFAFA] tracking-tight mb-1.5">
                    Entrar no Gabarita
                  </h1>
                  <p id="login-sub" className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    Acesse seu cronograma, pratique com simulados e acompanhe seu desempenho.
                  </p>
                </div>

                {/* LOGIN COM GOOGLE (FIREBASE AUTH) */}
                <div className="mb-6">
                  <button 
                    type="button" 
                    className="w-full py-3 px-4 bg-[#131722] border border-white/10 hover:border-slate-400 hover:bg-[#1A1F2C] rounded-xl text-slate-100 hover:text-white cursor-pointer flex items-center justify-center gap-2.5 transition-all disabled:opacity-50 group shadow-sm" 
                    aria-label="Continuar com Google" 
                    onClick={loginSocialGoogle}
                    disabled={loading}
                  >
                    <svg className="w-4 h-4 group-hover:scale-110 transition-transform" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"/>
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                      <path fill="#FBBC05" d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18A10.96 10.96 0 0 0 1 12c0 1.77.43 3.45 1.18 4.94l3.66-2.84z"/>
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                    </svg>
                    <span className="text-xs sm:text-sm font-semibold">Continuar com Google</span>
                  </button>
                </div>

                <div className="flex items-center gap-3 text-slate-500 text-xs mb-6" role="separator">
                  <div className="flex-1 h-[1px] bg-white/10" />
                  <span>ou continue com e-mail</span>
                  <div className="flex-1 h-[1px] bg-white/10" />
                </div>

                {/* FORMULÁRIO DE LOGIN */}
                <form onSubmit={handleLogin} noValidate className="space-y-4">
                  <div>
                    <label htmlFor="email" className="block text-xs font-bold text-slate-300 mb-1.5 uppercase tracking-wider">
                      Seu E-mail
                    </label>
                    <div className="relative">
                      <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 w-4 h-4 pointer-events-none" />
                      <input 
                        type="email" 
                        id="email" 
                        name="email"
                        autoComplete="email" 
                        inputMode="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (emailError) setEmailError('');
                        }}
                        onBlur={() => {
                          if (email && !validarEmail(email)) {
                            setEmailError('Digite um e-mail válido.');
                          }
                        }}
                        placeholder="estudante@exemplo.com" 
                        required
                        className={`w-full py-3 pl-10 pr-4 bg-[#111520] border rounded-xl text-slate-100 text-sm outline-none transition-all placeholder:text-slate-600 ${
                          emailError 
                            ? 'border-red-500 shadow-[0_0_0_3px_rgba(239,68,68,0.15)]' 
                            : 'border-white/10 focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.25)]'
                        }`}
                      />
                    </div>
                    {emailError && (
                      <div className="text-xs text-red-400 mt-1.5 flex items-center gap-1 font-medium" role="alert">
                        <AlertCircle size={13} />
                        <span>{emailError}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="password" className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                        Sua Senha
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setRecEmail(email.trim());
                          setRecError('');
                          setRecSent(false);
                          setScreen('recuperar');
                        }}
                        className="text-xs text-blue-400 hover:text-blue-300 underline cursor-pointer transition-colors"
                      >
                        Esqueci minha senha?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 w-4 h-4 pointer-events-none" />
                      <input 
                        type={showPassword ? 'text' : 'password'} 
                        id="password" 
                        name="password"
                        autoComplete="current-password" 
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (passwordError) setPasswordError('');
                        }}
                        placeholder="••••••••"
                        required
                        className={`w-full py-3 pl-10 pr-11 bg-[#111520] border rounded-xl text-slate-100 text-sm outline-none transition-all placeholder:text-slate-600 ${
                          passwordError 
                            ? 'border-red-500 shadow-[0_0_0_3px_rgba(239,68,68,0.15)]' 
                            : 'border-white/10 focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.25)]'
                        }`}
                      />
                      <button 
                        type="button" 
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-300 rounded-lg hover:bg-white/5 transition-all cursor-pointer"
                        aria-label={showPassword ? 'Ocultar senha' : 'Exibir senha'}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    {passwordError && (
                      <div className="text-xs text-red-400 mt-1.5 flex items-center gap-1 font-medium" role="alert">
                        <AlertCircle size={13} />
                        <span>{passwordError}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between py-1">
                    <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
                      <input 
                        type="checkbox" 
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded border-white/10 bg-[#111520] text-blue-600 focus:ring-blue-500/30 accent-blue-600 cursor-pointer"
                      />
                      <span>Lembrar meus dados de acesso</span>
                    </label>
                  </div>

                  <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileReset} />

                  <button 
                    type="submit" 
                    disabled={loading}
                    className="w-full py-3.5 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 active:scale-[0.99] text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-lg shadow-blue-600/30 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {loading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>Entrar na Plataforma</span>
                        <ArrowRight size={16} />
                      </>
                    )}
                  </button>
                </form>

                {/* FOOTER DO FORMULÁRIO */}
                <div className="mt-6 pt-5 border-t border-white/5 text-center text-xs text-slate-400 flex flex-col items-center gap-3">
                  <div className="text-xs text-slate-400">
                    Ainda não tem conta?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setRegError('');
                        setScreen('cadastro');
                      }}
                      className="text-blue-400 hover:text-blue-300 font-semibold underline cursor-pointer"
                    >
                      Criar conta gratuita
                    </button>
                  </div>

                  <button 
                    type="button" 
                    className="vip-btn w-full py-2.5 px-4 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 font-semibold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                    onClick={() => setShowVipModal(true)}
                  >
                    🔑 Minha escola tem acesso VIP
                  </button>

                  {onBackToLanding && (
                    <button
                      type="button"
                      onClick={onBackToLanding}
                      className="text-slate-400 hover:text-white text-xs transition-colors cursor-pointer flex items-center gap-1.5 py-1"
                    >
                      <span>←</span> Voltar para a página inicial
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('abrir-reembolso'))}
                    className="text-slate-400 hover:text-white text-xs transition-colors underline cursor-pointer py-1"
                  >
                    Política de Reembolso (7 dias CDC)
                  </button>


                  <nav aria-label="Informações e privacidade" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
                    <button type="button" className="py-2 underline underline-offset-4" onClick={() => window.dispatchEvent(new CustomEvent('abrir-privacidade'))}>Termos de uso e privacidade</button>
                    <button type="button" className="py-2 underline underline-offset-4" onClick={() => window.dispatchEvent(new CustomEvent('gabarita:abrir-cookies'))}>Preferências de cookies</button>
                  </nav>
                </div>

              </motion.div>
            )}


            {/* ================= TELA DE CADASTRO ================= */}
            {screen === 'cadastro' && (
              <motion.div
                key="screen-cadastro"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25 }}
              >
                <div className="mb-6">
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-[#FAFAFA] tracking-tight mb-1.5">
                    Criar sua conta
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    Cadastre-se com segurança para salvar simulados, redações e evolução.
                  </p>
                </div>

                {verificationNotice && (
                  <div className="mb-4 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 size={15} className="shrink-0" />
                    <span>{verificationNotice}</span>
                  </div>
                )}

                <form onSubmit={handleRegister} noValidate className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5 uppercase tracking-wider">Nome completo</label>
                    <input
                      type="text"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Seu nome"
                      maxLength={80}
                      required
                      className="w-full py-3 px-4 bg-[#111520] border border-white/10 focus:border-blue-500 rounded-xl text-slate-100 text-sm outline-none transition-all placeholder:text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5 uppercase tracking-wider">E-mail</label>
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="estudante@exemplo.com"
                      required
                      className="w-full py-3 px-4 bg-[#111520] border border-white/10 focus:border-blue-500 rounded-xl text-slate-100 text-sm outline-none transition-all placeholder:text-slate-600"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="reg-password"
                      className="block text-xs font-bold text-slate-300 mb-1.5 uppercase tracking-wider"
                    >
                      Criar senha
                    </label>
                    <div className="relative">
                      <Lock
                        aria-hidden="true"
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 w-4 h-4 pointer-events-none"
                      />
                      <input
                        id="reg-password"
                        type={showRegPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Ex: Estudo@2026"
                        required
                        className="w-full py-3 pl-10 pr-11 bg-[#111520] border border-white/10 focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.2)] rounded-xl text-slate-100 text-sm outline-none transition-all placeholder:text-slate-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword((v) => !v)}
                        aria-label={showRegPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-white/5 transition-colors cursor-pointer"
                      >
                        {showRegPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    {regPassword.length > 0 && (
                      <div className="mt-2.5 p-3 rounded-xl bg-[#0D111A] border border-white/10 space-y-2" aria-live="polite">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400 font-medium">Força da senha</span>
                          <span className="font-bold" style={{ color: regPolicy.strengthColor }}>
                            {regPolicy.strengthLabel}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                          <motion.div
                            initial={false}
                            animate={{
                              width: `${(regPolicy.score / 5) * 100}%`,
                              backgroundColor: regPolicy.strengthColor,
                            }}
                            transition={{ duration: 0.25, ease: 'easeOut' }}
                            className="h-full rounded-full"
                          />
                        </div>
                        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1" aria-label="Requisitos da senha">
                          {regPolicy.rules.map((rule) => (
                            <li
                              key={rule.id}
                              className={`flex items-center gap-1.5 text-[11px] ${
                                rule.met ? 'text-emerald-400 font-medium' : 'text-slate-400'
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded-full flex items-center justify-center border shrink-0 ${
                                  rule.met
                                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                                    : 'border-white/20'
                                }`}
                              >
                                {rule.met && <Check size={9} strokeWidth={3} />}
                              </span>
                              <span>{rule.label}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  <div>
                    <label
                      htmlFor="reg-confirm-password"
                      className="block text-xs font-bold text-slate-300 mb-1.5 uppercase tracking-wider"
                    >
                      Repetir senha
                    </label>
                    <div className="relative">
                      <ShieldCheck
                        aria-hidden="true"
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 w-4 h-4 pointer-events-none"
                      />
                      <input
                        id="reg-confirm-password"
                        type={showRegConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        placeholder="Digite sua senha novamente"
                        required
                        className={`w-full py-3 pl-10 pr-11 bg-[#111520] border rounded-xl text-slate-100 text-sm outline-none transition-all placeholder:text-slate-600 ${
                          regPasswordsMismatch
                            ? 'border-red-500 focus:border-red-500 focus:shadow-[0_0_0_3px_rgba(239,68,68,0.18)]'
                            : regPasswordsMatch
                            ? 'border-emerald-500/70 focus:border-emerald-500 focus:shadow-[0_0_0_3px_rgba(16,185,129,0.18)]'
                            : 'border-white/10 focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.2)]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegConfirmPassword((v) => !v)}
                        aria-label={showRegConfirmPassword ? 'Ocultar confirmação de senha' : 'Mostrar confirmação de senha'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-white/5 transition-colors cursor-pointer"
                      >
                        {showRegConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    {regPasswordsMismatch && (
                      <p className="mt-1.5 text-xs text-red-400 font-medium" role="alert">
                        As senhas não coincidem.
                      </p>
                    )}
                    {regPasswordsMatch && (
                      <p className="mt-1.5 text-xs text-emerald-400 font-medium flex items-center gap-1">
                        <Check size={12} strokeWidth={3} />
                        <span>As senhas coincidem.</span>
                      </p>
                    )}
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={regLgpdAccepted}
                        onChange={(e) => setRegLgpdAccepted(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-white/15 bg-[#111520] accent-blue-600 cursor-pointer shrink-0"
                      />
                      <span>
                        Li e concordo com o tratamento dos meus dados pessoais para fins educacionais nos termos da{' '}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            window.dispatchEvent(new CustomEvent('abrir-privacidade'));
                          }}
                          className="text-blue-400 hover:text-blue-300 underline font-semibold cursor-pointer bg-transparent border-0 p-0 inline text-xs"
                        >
                          LGPD e Termos de Uso
                        </button>.
                      </span>
                    </label>

                    <label className="flex items-start gap-2 text-xs text-slate-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={regMinor}
                        onChange={(e) => {
                          setRegMinor(e.target.checked);
                          if (!e.target.checked) setRegGuardianConsent(false);
                        }}
                        className="mt-0.5 w-4 h-4 rounded border-white/15 bg-[#111520] accent-blue-600 cursor-pointer shrink-0"
                      />
                      <span>Sou menor de 18 anos</span>
                    </label>

                    {regMinor && (
                      <label className="flex items-start gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-xl p-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={regGuardianConsent}
                          onChange={(e) => setRegGuardianConsent(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-white/15 bg-[#111520] accent-amber-500 cursor-pointer shrink-0"
                        />
                        <span>
                          Confirmo que possuo ciência e consentimento do meu responsável legal para criar esta conta (Art. 14 da LGPD).
                        </span>
                      </label>
                    )}
                  </div>

                  {regError && (
                    <p className="text-xs text-red-400 flex items-center gap-1" role="alert">
                      <AlertCircle size={13} />
                      <span>{regError}</span>
                    </p>
                  )}

                  <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileReset} />

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-lg shadow-blue-600/30 cursor-pointer disabled:opacity-60"
                  >
                    {loading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>Criar Conta</span>
                        <ArrowRight size={16} />
                      </>
                    )}
                  </button>
                </form>

                <div className="mt-6 pt-5 border-t border-white/5 text-center text-xs text-slate-400">
                  Já possui conta?{' '}
                  <button
                    type="button"
                    onClick={() => setScreen('login')}
                    className="text-slate-300 font-semibold hover:text-white underline cursor-pointer"
                  >
                    Entrar na plataforma
                  </button>
                </div>
              </motion.div>
            )}

            {/* ================= TELA DE RECUPERAÇÃO ================= */}
            {screen === 'recuperar' && (
              <motion.div
                key="screen-recuperar"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              >
                {recSent ? (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.28 }}
                    className="p-6 bg-[#111520]/90 border border-blue-500/25 rounded-2xl text-center space-y-4 shadow-[0_12px_40px_-16px_rgba(37,99,235,0.35)]"
                    role="status"
                    aria-live="polite"
                  >
                    <motion.div
                      initial={{ scale: 0.7, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1, y: [0, -4, 0] }}
                      transition={{
                        scale: { type: 'spring', stiffness: 260, damping: 18 },
                        opacity: { duration: 0.25 },
                        y: { duration: 2.6, repeat: Infinity, ease: 'easeInOut' },
                      }}
                      className="w-16 h-16 bg-gradient-to-br from-blue-500/20 to-sky-500/15 border border-blue-400/35 text-sky-400 rounded-2xl flex items-center justify-center mx-auto shadow-[0_0_24px_rgba(56,189,248,0.2)]"
                    >
                      <Mail size={28} strokeWidth={2} />
                    </motion.div>

                    <div className="space-y-2">
                      <h1 className="text-2xl font-extrabold text-[#FAFAFA] tracking-tight">
                        Confira seu e-mail
                      </h1>
                      <p className="text-sm text-slate-300 leading-relaxed">
                        Se houver uma conta elegível vinculada a esse e-mail, você receberá as instruções para redefinir sua senha.
                      </p>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Não encontrou na caixa de entrada? Verifique também a pasta de spam ou lixo eletrônico.
                      </p>
                    </div>

                    <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-slate-400 leading-relaxed text-left">
                      Se você costuma acessar sua conta usando o Google, não precisa redefinir uma senha: volte para o login e use a opção <span className="text-slate-200 font-semibold">Continuar com Google</span>.
                    </div>

                    {recError && (
                      <p className="text-xs text-red-400 flex items-center justify-center gap-1.5" role="alert">
                        <AlertCircle size={13} className="shrink-0" />
                        <span>{recError}</span>
                      </p>
                    )}

                    <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileReset} />

                    <div className="space-y-2.5 pt-1">
                      <button
                        type="button"
                        disabled={loading || resendCooldown > 0}
                        onClick={() => requestPasswordReset(recEmail)}
                        className="w-full py-3 px-4 bg-[#1A2130] hover:bg-[#232C40] border border-white/10 text-slate-100 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {loading ? (
                          <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        ) : (
                          <>
                            <RefreshCw size={14} />
                            <span>
                              {resendCooldown > 0
                                ? `Reenviar e-mail (${resendCooldown}s)`
                                : 'Reenviar e-mail'}
                            </span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setRecSent(false);
                          setRecError('');
                        }}
                        className="w-full py-2.5 text-xs font-semibold text-blue-400 hover:text-blue-300 underline transition-colors cursor-pointer"
                      >
                        Digitou errado? Alterar e-mail
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setScreen('login');
                          setRecSent(false);
                          setRecError('');
                        }}
                        className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ArrowLeft size={14} />
                        <span>Voltar para o login</span>
                      </button>
                    </div>
                  </motion.div>
                ) : (
                  <>
                    <div className="mb-6">
                      <h1 className="text-2xl sm:text-3xl font-extrabold text-[#FAFAFA] tracking-tight mb-1.5">
                        Esqueceu sua senha?
                      </h1>
                      <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                        Digite seu e-mail e enviaremos um link para você criar uma nova senha.
                      </p>
                    </div>

                    <form onSubmit={handleRecuperar} noValidate className="space-y-4">
                      <div>
                        <label
                          htmlFor="rec-email"
                          className="block text-xs font-bold text-slate-300 mb-1.5 uppercase tracking-wider"
                        >
                          E-mail
                        </label>
                        <div className="relative">
                          <Mail
                            aria-hidden="true"
                            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 w-4 h-4 pointer-events-none"
                          />
                          <input
                            id="rec-email"
                            name="rec-email"
                            type="email"
                            autoComplete="email"
                            inputMode="email"
                            value={recEmail}
                            onChange={(e) => {
                              setRecEmail(e.target.value);
                              if (recError) setRecError('');
                            }}
                            placeholder="estudante@exemplo.com"
                            required
                            className={`w-full py-3 pl-10 pr-4 bg-[#111520] border rounded-xl text-slate-100 text-sm outline-none transition-all placeholder:text-slate-600 ${
                              recError
                                ? 'border-red-500 shadow-[0_0_0_3px_rgba(239,68,68,0.15)]'
                                : 'border-white/10 focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.25)]'
                            }`}
                          />
                        </div>
                        {recError && (
                          <p className="text-xs text-red-400 mt-1.5 flex items-center gap-1" role="alert">
                            <AlertCircle size={13} className="shrink-0" />
                            <span>{recError}</span>
                          </p>
                        )}
                      </div>

                      <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileReset} />

                      <motion.button
                        whileTap={{ scale: 0.985 }}
                        type="submit"
                        disabled={loading}
                        className="w-full py-3.5 px-4 bg-gradient-to-r from-[#1E3A8A] via-blue-600 to-sky-600 hover:from-blue-800 hover:via-blue-500 hover:to-sky-500 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-lg shadow-blue-600/30 cursor-pointer disabled:opacity-60"
                      >
                        {loading ? (
                          <>
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            <span>Enviando...</span>
                          </>
                        ) : (
                          <>
                            <span>Enviar link de recuperação</span>
                            <ArrowRight size={16} />
                          </>
                        )}
                      </motion.button>
                    </form>

                    <div className="mt-8 pt-6 border-t border-white/5 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setScreen('login');
                          setRecSent(false);
                          setRecError('');
                        }}
                        className="inline-flex items-center gap-1.5 text-xs text-slate-300 font-semibold hover:text-white transition-colors cursor-pointer"
                      >
                        <ArrowLeft size={14} />
                        <span>Voltar para o login</span>
                      </button>
                    </div>
                  </>
                )}
              </motion.div>
            )}

          </AnimatePresence>

        </main>

        {/* ========================================================
            COLUNA DE MARKETING & COCKPIT VISUAL (DIREITA)
        ======================================================== */}
        <aside className="hidden lg:flex lg:col-span-5 xl:col-span-6 flex-col justify-center px-10 xl:px-16 py-12 bg-gradient-to-b from-[#0D121F] via-[#090D18] to-[#07090E] border-l border-white/10 relative overflow-hidden">
          
          {/* Radial Light Sheen */}
          <div className="absolute -top-24 -right-24 w-96 h-96 bg-blue-600/15 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 max-w-lg mx-auto w-full space-y-6">
            
            {/* Top Pill */}
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-500/10 border border-blue-400/25 text-blue-300 text-xs font-semibold shadow-sm w-fit">
              <Sparkles size={13} className="text-blue-400" />
              <span>Análise Preditiva & Métricas TRI</span>
            </div>

            {/* Headline */}
            <div>
              <h2 className="text-2xl xl:text-3xl font-extrabold text-white tracking-tight leading-snug">
                Acompanhe sua evolução em tempo real
              </h2>
              <p className="text-sm text-slate-400 mt-2.5 leading-relaxed">
                Saiba exatamente onde está perdendo pontos. Dashboard inteligente com gráficos detalhados e recomendações personalizadas para sua preparação.
              </p>
            </div>

            {/* HIGH-TECH PREVIEW CARD */}
            <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-b from-white/[0.06] to-white/[0.02] border border-white/10 backdrop-blur-xl shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-white/5 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center">
                    <TrendingUp size={16} />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-white">Desempenho Estimado TRI</h4>
                    <p className="text-[10px] text-slate-400">Baseado no histórico de simulados</p>
                  </div>
                </div>
                <span className="text-xs font-extrabold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-md">
                  +38 pts hoje
                </span>
              </div>

              {/* Progress bars */}
              <div className="space-y-2.5">
                <div>
                  <div className="flex justify-between text-[11px] font-semibold text-slate-300 mb-1">
                    <span>Matemática & Tecnologias</span>
                    <span className="text-blue-400 font-bold">842.0 TRI</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-blue-500 to-sky-400 rounded-full w-[84%]" />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] font-semibold text-slate-300 mb-1">
                    <span>Redação Nota 1000</span>
                    <span className="text-indigo-400 font-bold">960 pts</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-indigo-500 to-purple-400 rounded-full w-[96%]" />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] font-semibold text-slate-300 mb-1">
                    <span>Ciências da Natureza</span>
                    <span className="text-cyan-400 font-bold">785.5 TRI</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-cyan-500 to-teal-400 rounded-full w-[78%]" />
                  </div>
                </div>
              </div>

              {/* Badge diagnostic */}
              <div className="pt-2 flex items-center gap-2 text-[11px] text-slate-300 bg-white/[0.03] p-2.5 rounded-xl border border-white/5">
                <Target size={14} className="text-amber-400 shrink-0" />
                <span>Lacuna mapeada: <strong>Funções Trigonométricas</strong> — 2 aulas recomendadas</span>
              </div>
            </div>

            {/* BENEFÍCIOS COMPLIANT & ATRATIVOS */}
            <ul className="space-y-3 pt-1">
              <li className="flex items-start gap-3 text-xs sm:text-sm text-slate-300">
                <div className="w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Check size={12} strokeWidth={3} />
                </div>
                <span>Veja sua evolução questão por questão, com gráficos de TRI</span>
              </li>
              <li className="flex items-start gap-3 text-xs sm:text-sm text-slate-300">
                <div className="w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Check size={12} strokeWidth={3} />
                </div>
                <span>Identifique suas lacunas em minutos, não semanas</span>
              </li>
              <li className="flex items-start gap-3 text-xs sm:text-sm text-slate-300">
                <div className="w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Check size={12} strokeWidth={3} />
                </div>
                <span>Feito para vestibulandos de ENEM, FUVEST e UNICAMP</span>
              </li>
            </ul>

            {/* DESTAQUES SEGUROS */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/5 hover:border-white/10 transition-colors">
                <div className="flex items-center gap-1.5 text-blue-400 text-xs font-bold mb-1">
                  <CheckCircle2 size={14} />
                  <span>Gabarito Oficial</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Correção automática e instantânea baseada nas bancas examinadoras.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/5 hover:border-white/10 transition-colors">
                <div className="flex items-center gap-1.5 text-indigo-400 text-xs font-bold mb-1">
                  <BookOpen size={14} />
                  <span>Provas Catalogadas</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Centenas de provas e gabaritos organizados por ano e disciplina.
                </p>
              </div>
            </div>

          </div>
        </aside>

      </div>

      {/* ========================================================
          MODAL DE RESGATE DE CHAVE VIP
      ======================================================== */}
      <AnimatePresence>
        {showVipModal && (
          <div 
            id="vip-modal"
            className="vip-modal fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
            onClick={() => setShowVipModal(false)}
            role="dialog"
            aria-modal="true"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 15 }}
              onClick={(e) => e.stopPropagation()}
              className="vip-card w-full max-w-md bg-[#0F1420] border border-blue-500/30 rounded-2xl p-6 shadow-2xl relative overflow-hidden"
            >
              <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center mb-4">
                <Key size={22} />
              </div>

              <h3 className="text-lg font-bold text-white mb-1.5">
                Acesso VIP de escola parceira
              </h3>
              <p className="text-xs text-slate-400 mb-5 leading-relaxed">
                Digite o código fornecido pela sua instituição (ou cupom VIP) para ativar acesso ilimitado:
              </p>

              <div className="space-y-3 mb-5">
                <input 
                  id="vip-codigo"
                  type="text" 
                  maxLength={16}
                  value={vipKey}
                  onChange={(e) => {
                    setVipKey(e.target.value.toUpperCase());
                    if (vipError) setVipError('');
                  }}
                  placeholder="Digite o código da sua instituição"
                  autoComplete="off"
                  className="w-full py-3 px-4 bg-[#090D15] border border-white/15 focus:border-amber-400 rounded-xl text-white text-sm uppercase tracking-wider outline-none font-mono transition-all placeholder:text-slate-600"
                />
                {vipError && (
                  <p className="text-xs text-red-400 flex items-center gap-1">
                    <AlertCircle size={13} />
                    <span>{vipError}</span>
                  </p>
                )}
                <p className="text-[11px] text-slate-500">
                  Solicite o código institucional diretamente à coordenação da sua escola ou cursinho parceiro.
                </p>
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowVipModal(false)}
                  className="btn btn-ghost flex-1 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-semibold transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleResgatarVip}
                  disabled={vipLoading}
                  className="btn flex-1 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 text-xs font-bold transition-all shadow-md shadow-amber-500/20 cursor-pointer disabled:opacity-50"
                >
                  {vipLoading ? 'Verificando...' : 'Ativar acesso'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================
          TOAST FLOATING NOTIFICATION
      ======================================================== */}
      <AnimatePresence>
        {toast.show && (
          <motion.div
            initial={{ opacity: 0, y: 20, x: 0 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl text-xs font-semibold shadow-2xl flex items-center gap-2.5 border backdrop-blur-md ${
              toast.type === 'success' 
                ? 'bg-[#0E1B15]/90 border-emerald-500/50 text-emerald-300 shadow-emerald-950/40' 
                : 'bg-[#1C1012]/90 border-red-500/50 text-red-300 shadow-red-950/40'
            }`}
            role="status"
          >
            {toast.type === 'success' ? (
              <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle size={16} className="text-red-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
};

export default LoginScreen;
