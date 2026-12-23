/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as React from 'react';
import { onAuthStateChanged, sendEmailVerification, signOut, User } from 'firebase/auth';
import { auth, checkFirestoreRestReachable, db, syncUserProfileToFirestore } from './firebase';
import { doc, enableNetwork, getDocFromServer } from 'firebase/firestore';
import { Vestibular } from './types';
import Layout from './components/Layout';
import Dashboard from './components/Dashboard';
import Vestibulares from './components/Vestibulares';
import Redacao from './components/Redacao';
import Conteudos from './components/Conteudos';
import Videos from './components/Videos';
import Quiz from './components/Quiz';
import ChatWithAI from './components/ChatWithAI';
import Biblioteca from './components/Biblioteca';
import Sobre from './components/Sobre';
import DailyMissions from './components/DailyMissions';
import ErrorBoundary from './components/ErrorBoundary';
import CronogramaVestibulares from './components/CronogramaVestibulares';
import SistemasConquistasMetas from './components/SistemasConquistasMetas';
import GabaritosOficiais from './components/GabaritosOficiais';
import SkillSwipe from './components/SkillSwipe';
import HomeView from './components/HomeView';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { Question } from './services/geminiService';
import { GraduationCap, LogIn, Sparkles, BookOpen, Target, Award, Trophy, Zap, Clock } from 'lucide-react';
import { motion } from 'motion/react';

import LoginScreen from './components/LoginScreen';
import { LandingPublica } from './components/LandingPublica';
import PlanSelection from './components/PlanSelection';
import SpotifyStudyHub from './components/SpotifyStudyHub';
import PomodoroTimer from './components/PomodoroTimer';
import AudioTranscriberView from './components/AudioTranscriberView';
import FloatingSupport from './components/FloatingSupport';
import DynamicOnboardingModal from './components/DynamicOnboardingModal';
import PesquisaModal from './components/PesquisaModal';
import CookieConsentBanner from './components/CookieConsentBanner';
import PrivacyPolicyModal from './components/PrivacyPolicyModal';
import RefundPolicyModal from './components/RefundPolicyModal';
import AdminPanel from './components/AdminPanel';
import ResetPasswordPage from './components/ResetPasswordPage';
import { authFetch, setInMemoryAuthToken } from './utils/authFetch';
import { LOGIN_PATH, RESET_PASSWORD_PATH } from './utils/passwordPolicy';

const SimuladorSisuView = React.lazy(() => import('./features/sisu/SimuladorSisuView'));
const TreinoRapidoView = React.lazy(() => import('./features/treino/TreinoRapidoView'));

export default function App() {
  const isOnline = useOnlineStatus();
  const [user, setUser] = React.useState<User | any | null>(null);
  const [activeTab, setActiveTab] = React.useState(() => {
    try {
      if (typeof window !== 'undefined') {
        if (window.location.pathname === '/sisu') return 'sisu';
        if (window.location.pathname === '/treino') return 'treino';
      }
    } catch {}
    return 'home';
  });
  const [selectedVestibular, setSelectedVestibular] = React.useState<Vestibular>(Vestibular.ENEM);
  const [loading, setLoading] = React.useState(true);
  const [quizQuestions, setQuizQuestions] = React.useState<Question[]>([]);
  const [isFullExam, setIsFullExam] = React.useState(false);
  const [quizTimeLimit, setQuizTimeLimit] = React.useState<number | undefined>(undefined);
  const [showOnboarding, setShowOnboarding] = React.useState(false);
  const [showPesquisa, setShowPesquisa] = React.useState(false);
  const [showPrivacy, setShowPrivacy] = React.useState(false);
  const [showRefund, setShowRefund] = React.useState(false);
  const [isResetPasswordRoute, setIsResetPasswordRoute] = React.useState(() => {
    try {
      return typeof window !== 'undefined' && window.location.pathname === RESET_PASSWORD_PATH;
    } catch {
      return false;
    }
  });
  const [initialLoginScreen, setInitialLoginScreen] = React.useState<'login' | 'recuperar'>('login');
  // Decide apenas na entrada e ao sair, sem interromper formulários ao girar a tela.
  const preferMobileLogin = () =>
    typeof window !== 'undefined' &&
    window.matchMedia('(max-width: 767px), (pointer: coarse) and (orientation: landscape) and (max-height: 500px)').matches;
  const [showLogin, setShowLogin] = React.useState(() => {
    if (typeof window === 'undefined') return false;
    if (window.location.pathname === LOGIN_PATH) return true;
    return preferMobileLogin() && (!window.location.hash || window.location.hash === '#root');
  });
  React.useEffect(() => {
    if (isResetPasswordRoute) {
      document.title = 'Redefinir senha | Gabarita';
      let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
      if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.appendChild(robots); }
      robots.content = 'noindex, nofollow';
      return;
    }
    const labels: Record<string,string> = {home:'Início',vestibulares:'Vestibulares',agenda:'Cronograma',sisu:'Simulador Sisu',treino:'Treino rápido',conquistas:'Conquistas',skillswipe:'Flashcards',spotify:'Música para estudar',gabaritos:'Gabaritos',redacao:'Correção de redação',conteudos:'Matérias',videos:'Videoaulas',chat:'VestBot',transcricao:'Transcrição de áudio',biblioteca:'Biblioteca',sobre:'Sobre',dashboard:'Meu painel',planos:'Planos',quiz:'Simulado',login:'Entrar',admin:'Administração'};
    const screen = user ? (labels[activeTab] || 'Área do aluno') : showLogin ? 'Entrar' : '';
    document.title = screen ? screen + ' | Gabarita' : 'Gabarita — Redação e simulados para o ENEM e vestibulares';
    const desc = document.querySelector('meta[name="description"]');
    desc?.setAttribute('content', user ? screen + ' no Gabarita. Acompanhe sua preparação para o vestibular.' : showLogin ? 'Entre no Gabarita para acessar seu cronograma, simulados e correções de redação.' : 'Treine redação para ENEM, Fuvest, Unicamp e Unesp, resolva simulados e acompanhe sua evolução no Gabarita.');
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.appendChild(robots); }
    robots.content = window.location.pathname === '/' && !user ? 'index,follow' : 'noindex,follow';
  }, [activeTab, user, showLogin, isResetPasswordRoute]);
  const [selectedPlanForCheckout, setSelectedPlanForCheckout] = React.useState<'mensal' | 'trimestral' | 'semestral' | 'anual'>('semestral');
  const [vestbotPrompt, setVestbotPrompt] = React.useState<string | null>(null);
  const [planInactiveNotice, setPlanInactiveNotice] = React.useState(false);
  const [isExclusiveAdmin, setIsExclusiveAdmin] = React.useState(false);
  const [twoFactorConfigured, setTwoFactorConfigured] = React.useState(false);
  const [blockedAccountNotice, setBlockedAccountNotice] = React.useState(false);
  const [emailNoticeDismissed, setEmailNoticeDismissed] = React.useState(false);
  const [resendingVerification, setResendingVerification] = React.useState(false);
  const [verificationFeedback, setVerificationFeedback] = React.useState<string | null>(null);

  // Monitoramento básico de erros no cliente (sanitizado, sem vazar dados sensíveis)
  React.useEffect(() => {
    if (isResetPasswordRoute) return;
    let lastSentAt = 0;
    const sendClientError = (message: string, source: string) => {
      if (window.location.pathname === RESET_PASSWORD_PATH) return;
      const now = Date.now();
      if (now - lastSentAt < 4000) return;
      lastSentAt = now;
      fetch('/api/telemetry/client-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          message: String(message || 'Erro de execução').slice(0, 220),
          source: String(source || 'window').slice(0, 80),
        }),
      }).catch(() => {});
    };

    const onWinError = (ev: ErrorEvent) => {
      sendClientError(ev.message || 'Erro não tratado', ev.filename ? 'window.onerror' : 'runtime');
    };
    const onUnhandled = (ev: PromiseRejectionEvent) => {
      const msg = ev.reason instanceof Error ? ev.reason.message : String(ev.reason || 'Promise rejeitada');
      sendClientError(msg, 'unhandledrejection');
    };

    window.addEventListener('error', onWinError);
    window.addEventListener('unhandledrejection', onUnhandled);
    return () => {
      window.removeEventListener('error', onWinError);
      window.removeEventListener('unhandledrejection', onUnhandled);
    };
  }, [isResetPasswordRoute]);

  React.useEffect(() => {
    const handleAbrirPesquisa = () => setShowPesquisa(true);
    const handleAbrirPrivacidade = () => setShowPrivacy(true);
    const handleAbrirReembolso = () => setShowRefund(true);
    window.addEventListener('abrir-pesquisa', handleAbrirPesquisa);
    window.addEventListener('abrir-privacidade', handleAbrirPrivacidade);
    window.addEventListener('abrir-reembolso', handleAbrirReembolso);
    return () => {
      window.removeEventListener('abrir-pesquisa', handleAbrirPesquisa);
      window.removeEventListener('abrir-privacidade', handleAbrirPrivacidade);
      window.removeEventListener('abrir-reembolso', handleAbrirReembolso);
    };
  }, []);

  React.useEffect(() => {
    const handlePopState = () => {
      const p = window.location.pathname;
      setIsResetPasswordRoute(p === RESET_PASSWORD_PATH);
      if (p === LOGIN_PATH) {
        setShowLogin(true);
      } else if (p === '/sisu') {
        setActiveTab('sisu');
      } else if (p === '/treino') {
        setActiveTab('treino');
      } else if (activeTab === 'sisu' || activeTab === 'treino') {
        setActiveTab('home');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeTab]);

  React.useEffect(() => {
    if (isResetPasswordRoute) return;
    try {
      if (activeTab === 'sisu' && window.location.pathname !== '/sisu') {
        window.history.pushState({ tab: 'sisu' }, '', '/sisu');
      } else if (activeTab === 'treino' && window.location.pathname !== '/treino') {
        window.history.pushState({ tab: 'treino' }, '', '/treino');
      } else if (
        activeTab !== 'sisu' &&
        activeTab !== 'treino' &&
        (window.location.pathname === '/sisu' || window.location.pathname === '/treino')
      ) {
        window.history.pushState({ tab: activeTab }, '', '/');
      }
    } catch {}
  }, [activeTab, isResetPasswordRoute]);

  React.useEffect(() => {
    if (isResetPasswordRoute) {
      setLoading(false);
      return;
    }
    async function testConnection() {
      const win = window as Window & { __gabaritaFsCheckStarted?: boolean };
      if (win.__gabaritaFsCheckStarted) return;
      win.__gabaritaFsCheckStarted = true;

      const isTransientOffline = (err: unknown) => {
        if (!(err instanceof Error)) return false;
        const msg = err.message.toLowerCase();
        const code = String((err as { code?: unknown }).code || '').toLowerCase();
        return msg.includes('the client is offline') || code === 'unavailable';
      };

      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if (!isTransientOffline(error)) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

        // Re-enable network and wait briefly before retrying once
        await enableNetwork(db).catch(() => {});
        await new Promise((resolve) => window.setTimeout(resolve, 3500));
        try {
          await getDocFromServer(doc(db, 'test', 'connection'));
        } catch (retryError) {
          if (
            isTransientOffline(retryError) &&
            (typeof navigator === 'undefined' || navigator.onLine !== false)
          ) {
            const restReachable = await checkFirestoreRestReachable();
            if (restReachable) {
              console.warn('Conexão em tempo real do Firestore oscilou; banco acessível normalmente.');
            } else {
              console.error('Please check your Firebase configuration. Client is offline.');
            }
          }
        }
      }
    }
    testConnection();

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      try {
        if (currentUser) {
          setBlockedAccountNotice(false);
          const syncResult = await syncUserProfileToFirestore(currentUser);
          if (syncResult.statusConta === 'bloqueado') {
            await signOut(auth).catch(() => {});
            setInMemoryAuthToken(null);
            setIsExclusiveAdmin(false);
            setTwoFactorConfigured(false);
            setUser(null);
            setBlockedAccountNotice(true);
            return;
          }

          let adminAllowed = false;
          let twoFaEnabled = false;
          try {
            let meRes = await authFetch('/api/auth/me');
            if (meRes.status === 401) {
              try {
                const freshToken = await currentUser.getIdToken(true);
                if (freshToken) {
                  meRes = await fetch('/api/auth/me', {
                    headers: { Authorization: `Bearer ${freshToken}` },
                    credentials: 'include',
                  });
                }
              } catch {
                // Keep original 401 status
              }
            }
            if (meRes.status === 401) {
              // Token revogado globalmente ou bloqueado no servidor
              await signOut(auth).catch(() => {});
              setInMemoryAuthToken(null);
              setIsExclusiveAdmin(false);
              setTwoFactorConfigured(false);
              setUser(null);
              return;
            }
            if (meRes.ok) {
              const meData = await meRes.json();
              if (meData?.statusConta === 'bloqueado') {
                await signOut(auth).catch(() => {});
                setInMemoryAuthToken(null);
                setIsExclusiveAdmin(false);
                setUser(null);
                setBlockedAccountNotice(true);
                return;
              }
              adminAllowed = Boolean(meData?.isExclusiveAdmin);
              twoFaEnabled = Boolean(meData?.twoFactorConfigured);
            }
          } catch {
            // Fallback offline: mantém painel admin desativado até validação do servidor
          }

          setInMemoryAuthToken(null);
          setIsExclusiveAdmin(adminAllowed);
          setTwoFactorConfigured(twoFaEnabled);
          setUser(currentUser);
        } else {
          let cookieRestored = false;
          try {
            const res = await fetch('/api/auth/me', { credentials: 'include' });
            if (res.ok) {
              const data = await res.json();
              if (data?.uid && data?.statusConta !== 'bloqueado') {
                setUser({
                  uid: data.uid,
                  email: data.email || '',
                  displayName: data.nome || 'Estudante',
                  role: data.isExclusiveAdmin ? 'admin' : 'user',
                  emailVerified: Boolean(data.emailVerified),
                });
                setIsExclusiveAdmin(Boolean(data.isExclusiveAdmin));
                setTwoFactorConfigured(Boolean(data.twoFactorConfigured));
                cookieRestored = true;
              }
            }
          } catch {
            // Sem sessão cookie ativa
          }

          if (!cookieRestored) {
            try {
              localStorage.removeItem('vestibularpro_authenticated');
              localStorage.removeItem('vestibularpro_session_user');
              localStorage.removeItem('vestibularpro_active_plan');
              localStorage.removeItem('vestibularpro_auth_token');
            } catch {}
            setIsExclusiveAdmin(false);
            setTwoFactorConfigured(false);
            setUser(null);
          }
        }
      } catch (err) {
        console.error("Auth listener error:", err);
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [isResetPasswordRoute]);

  // Verificar status do Onboarding e ouvir evento de abertura
  React.useEffect(() => {
    const handleAbrirOnboarding = () => setShowOnboarding(true);
    window.addEventListener('abrir-onboarding', handleAbrirOnboarding);

    if (user) {
      const localCompleted = localStorage.getItem('vestibularpro_onboarding_completo') === 'true';
      if (!localCompleted) {
        authFetch('/api/auth/me')
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (data && !data.onboarding_completo) {
              setShowOnboarding(true);
            } else if (data?.onboarding_completo) {
              localStorage.setItem('vestibularpro_onboarding_completo', 'true');
            } else {
              setShowOnboarding(true);
            }
          })
          .catch(() => {
            if (!localCompleted) {
              setShowOnboarding(true);
            }
          });
      }
    }

    return () => {
      window.removeEventListener('abrir-onboarding', handleAbrirOnboarding);
    };
  }, [user]);

  const handleLogout = async () => {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      setInMemoryAuthToken(null);
      await signOut(auth);
    } catch (error) {
      console.error('Logout error:', error);
    }
    try {
      localStorage.removeItem('vestibularpro_authenticated');
      localStorage.removeItem('vestibularpro_session_user');
      localStorage.removeItem('vestibularpro_auth_token');
      localStorage.removeItem('vestibularpro_active_plan');
      sessionStorage.removeItem('auth_token');
    } catch (e) {}
    setUser(null);
    setIsExclusiveAdmin(false);
    setTwoFactorConfigured(false);
    setShowLogin(preferMobileLogin());
    setActiveTab('home');
  };

  const startQuiz = (questions: Question[], isFull: boolean = false, timeLimit?: number) => {
    setQuizQuestions(questions);
    setIsFullExam(isFull);
    setQuizTimeLimit(timeLimit);
    setActiveTab('quiz');
  };

  const renderContent = () => {
    switch (activeTab) {
      case 'home':
        return (
          <HomeView
            setActiveTab={setActiveTab}
            selectedVestibular={selectedVestibular}
            setSelectedVestibular={setSelectedVestibular}
          />
        );
      case 'vestibulares':
        return (
          <Vestibulares 
            onSelect={(v) => { 
              setSelectedVestibular(v);
            }} 
            onStartQuiz={(questions, isFull, timeLimit) => startQuiz(questions, isFull, timeLimit)}
          />
        );
      case 'agenda':
        return <CronogramaVestibulares onNavegarParaAba={setActiveTab} />;
      case 'sisu':
        return (
          <React.Suspense
            fallback={
              <div className="min-h-[320px] flex flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
                <GraduationCap className="w-10 h-10 text-blue-400 animate-pulse" />
                <p className="text-sm font-semibold">Carregando Simulador Sisu...</p>
              </div>
            }
          >
            <SimuladorSisuView
              user={user}
              onNavigatePlanos={() => {
                setPlanInactiveNotice(true);
                setActiveTab('planos');
              }}
              onNavigateLogin={() => setShowLogin(true)}
            />
          </React.Suspense>
        );
      case 'treino':
        return (
          <React.Suspense
            fallback={
              <div className="min-h-[320px] flex flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
                <Zap className="w-10 h-10 text-blue-400 animate-pulse" />
                <p className="text-sm font-semibold">Carregando Treino Rápido...</p>
              </div>
            }
          >
            <TreinoRapidoView
              user={user}
              onNavigatePlanos={() => {
                setPlanInactiveNotice(true);
                setActiveTab('planos');
              }}
              onNavigateLogin={() => setShowLogin(true)}
              onAskVestBot={(prompt) => {
                setVestbotPrompt(prompt);
                setActiveTab('chat');
              }}
            />
          </React.Suspense>
        );
      case 'conquistas':
        return <SistemasConquistasMetas />;
      case 'skillswipe':
        return <SkillSwipe />;
      case 'spotify':
        return (
          <div className="space-y-6 max-w-5xl mx-auto pb-12">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--text-main)] tracking-tight">
                  Músicas para Estudo & Concentração
                </h1>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">
                  Ambiente sonoro curado com integração Spotify Connect para foco profundo, resolução de exercícios e memorização.
                </p>
              </div>
            </div>

            <SpotifyStudyHub standalone={true} />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              <PomodoroTimer />
              <div className="p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] shadow-sm space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#1DB954]/15 text-[#1DB954] flex items-center justify-center">
                    <Sparkles size={18} />
                  </div>
                  <h3 className="text-base font-bold text-[var(--text-main)]">
                    Dicas para Sessão de Foco Total
                  </h3>
                </div>
                <ul className="space-y-3 text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954] mt-2 shrink-0" />
                    <span><strong>Lo-Fi & Instrumental:</strong> Ideais para resolução de questões matemáticas e exercícios de exatas sem distrações líricas.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954] mt-2 shrink-0" />
                    <span><strong>Música Clássica & Piano:</strong> Estimulam a atividade alfa cerebral, perfeitas para leitura densa, filosofia e redação.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954] mt-2 shrink-0" />
                    <span><strong>Técnica Pomodoro:</strong> Mantenha o som ativado durante os 25 minutos de foco contínuo e pause durante os 5 minutos de descanso.</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        );
      case 'gabaritos':
        return <GabaritosOficiais />;
      case 'redacao':
        return <Redacao vestibular={selectedVestibular} setVestibular={setSelectedVestibular} />;
      case 'conteudos':
        return <Conteudos vestibular={selectedVestibular} onStartQuiz={(questions, isFull, timeLimit) => startQuiz(questions, isFull, timeLimit)} />;
      case 'videos':
        return <Videos vestibular={selectedVestibular} />;
      case 'chat':
        return (
          <ChatWithAI
            initialPrompt={vestbotPrompt}
            onPromptConsumed={() => setVestbotPrompt(null)}
          />
        );
      case 'transcricao':
        return (
          <AudioTranscriberView
            onSendToChat={(text) => {
              setActiveTab('chat');
            }}
            onSendToRedacao={(text) => {
              setActiveTab('redacao');
            }}
          />
        );
      case 'biblioteca':
        return <Biblioteca />;
      case 'sobre':
        return <Sobre />;
      case 'dashboard':
        return (
          <Dashboard
            selectedVestibular={selectedVestibular}
            onOpenSisu={() => setActiveTab('sisu')}
            onOpenTreino={() => setActiveTab('treino')}
          />
        );
      case 'planos':
        return (
          <PlanSelection
            onComplete={() => {
              setPlanInactiveNotice(false);
              setActiveTab('home');
            }}
            currentPlanId={selectedPlanForCheckout}
            userEmail={user?.email}
            userName={user?.displayName}
            inactiveNotice={planInactiveNotice}
          />
        );
      case 'quiz':
        return <Quiz questions={quizQuestions} isFullExam={isFullExam} onComplete={() => setActiveTab('home')} vestibular={selectedVestibular} timeLimit={quizTimeLimit} />;
      case 'login':
        return (
          <LoginScreen
            onLoginSuccess={(u, isNewUser) => {
              setUser(u);
              if (isNewUser) {
                setActiveTab('planos');
              } else {
                setActiveTab('home');
              }
            }}
          />
        );
      case 'admin':
        return isExclusiveAdmin ? (
          <AdminPanel currentUser={user} twoFactorConfigured={twoFactorConfigured} />
        ) : (
          <div className="p-8 text-center text-sm text-[var(--text-muted)]">
            Acesso restrito exclusivamente ao administrador verificado.
          </div>
        );
      default:
        return <div>Página não encontrada</div>;
    }
  };

  if (isResetPasswordRoute) {
    return (
      <ErrorBoundary>
        <ResetPasswordPage
          onGoToLogin={(openRecovery = false) => {
            setInitialLoginScreen(openRecovery ? 'recuperar' : 'login');
            setIsResetPasswordRoute(false);
            setShowLogin(true);
            setUser(null);
            try {
              window.history.replaceState({}, '', LOGIN_PATH);
            } catch {}
          }}
        />
      </ErrorBoundary>
    );
  }

  return (
    <>
      {!isOnline && (
        <div className="fixed top-0 inset-x-0 bg-amber-500 text-white text-center py-2 z-[100] text-sm font-semibold shadow-md flex items-center justify-center gap-2">
          <span>📶 Você está offline — usando dados salvos no dispositivo</span>
        </div>
      )}
      {blockedAccountNotice && !user && (
        <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-[110] p-4 rounded-2xl bg-rose-950/95 border border-rose-500/40 text-rose-100 shadow-2xl flex items-start justify-between gap-3 text-xs">
          <div>
            <p className="font-bold text-rose-200">Conta temporariamente suspensa ou bloqueada</p>
            <p className="mt-1 text-rose-200/80">
              Entre em contato com suporte@gabaritapro.com.br caso acredite que houve um engano.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setBlockedAccountNotice(false)}
            className="text-rose-300 hover:text-white font-bold px-2 py-1 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}
      {loading ? (
        <div className="min-h-screen flex items-center justify-center bg-[#07090e] transition-colors duration-300">
          <div className="flex flex-col items-center gap-4">
            <GraduationCap className="text-blue-400 w-12 h-12 animate-pulse" />
            <p className="text-slate-400 text-xs font-semibold animate-pulse">Iniciando Gabarita...</p>
          </div>
        </div>
      ) : !user ? (
        <ErrorBoundary>
          {!showLogin ? (
            <LandingPublica 
              onGoToLogin={(planId) => {
                if (planId) {
                  setSelectedPlanForCheckout(planId);
                }
                setShowLogin(true);
              }}
              onPaymentSuccess={(planId, userObj) => {
                if (userObj) {
                  setUser(userObj);
                  setSelectedPlanForCheckout(planId);
                  setActiveTab('home');
                }
              }}
              onOpenPrivacy={() => setShowPrivacy(true)}
            />
          ) : (
            <LoginScreen
              initialScreen={initialLoginScreen}
              onBackToLanding={() => {
                setInitialLoginScreen('login');
                setShowLogin(false);
                if (window.location.pathname === LOGIN_PATH) {
                  window.history.replaceState({}, '', '/');
                }
              }}
              onLoginSuccess={(userObj, isNewUser) => {
                setInitialLoginScreen('login');
                setUser(userObj);
                if (window.location.pathname === LOGIN_PATH) {
                  window.history.replaceState({}, '', '/');
                }
                if (userObj?.isExclusiveAdmin) {
                  setIsExclusiveAdmin(true);
                  setTwoFactorConfigured(Boolean(userObj?.twoFactorConfigured));
                }
                if (isNewUser || selectedPlanForCheckout) {
                  setActiveTab('planos');
                } else {
                  setActiveTab('home');
                }
              }}
            />
          )}
        </ErrorBoundary>
      ) : (
        <ErrorBoundary>
          <Layout
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            user={user}
            isExclusiveAdmin={isExclusiveAdmin}
            topBanner={
              auth.currentUser && !auth.currentUser.emailVerified && !emailNoticeDismissed ? (
                <div className="mb-6 p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="text-[var(--text-main)]">
                    <span className="font-bold">Confirme seu e-mail para proteger sua conta.</span>{' '}
                    <span className="text-[var(--text-muted)]">
                      {verificationFeedback || `Enviamos um link de verificação para ${auth.currentUser.email}.`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={resendingVerification}
                      onClick={async () => {
                        if (!auth.currentUser) return;
                        setResendingVerification(true);
                        try {
                          await sendEmailVerification(auth.currentUser);
                          setVerificationFeedback('Novo e-mail de verificação enviado! Verifique sua caixa de entrada e spam.');
                        } catch {
                          setVerificationFeedback('Aguarde alguns instantes antes de solicitar um novo reenvio.');
                        } finally {
                          setResendingVerification(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 cursor-pointer disabled:opacity-60"
                    >
                      {resendingVerification ? 'Enviando...' : 'Reenviar verificação'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!auth.currentUser) return;
                        await auth.currentUser.reload();
                        if (auth.currentUser.emailVerified) {
                          const freshToken = await auth.currentUser.getIdToken(true);
                          await fetch('/api/auth/session', {
                            method: 'POST',
                            headers: {
                              'Content-Type': 'application/json',
                              Authorization: `Bearer ${freshToken}`,
                            },
                            credentials: 'include',
                            body: JSON.stringify({ lembrar: true }),
                          }).then(async (r) => {
                            if (r.ok) {
                              const d = await r.json();
                              setIsExclusiveAdmin(Boolean(d?.user?.isExclusiveAdmin));
                            }
                          }).catch(() => {});
                          await syncUserProfileToFirestore(auth.currentUser);
                          setEmailNoticeDismissed(true);
                        } else {
                          setVerificationFeedback('Seu e-mail ainda consta como não verificado.');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-light)] text-[var(--text-main)] font-semibold hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      Já verifiquei
                    </button>
                    <button
                      type="button"
                      onClick={() => setEmailNoticeDismissed(true)}
                      className="px-2 py-1.5 text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                    >
                      Dispensar
                    </button>
                  </div>
                </div>
              ) : null
            }
            onLogout={handleLogout}
            onOpenPrivacy={() => setShowPrivacy(true)}
          >
            {renderContent()}
          </Layout>
        </ErrorBoundary>
      )}
      <DynamicOnboardingModal
        isOpen={showOnboarding}
        currentUser={user}
        onClose={(resumo) => {
          setShowOnboarding(false);
          try {
            localStorage.setItem('vestibularpro_onboarding_completo', 'true');
            localStorage.setItem('vestibularpro_abrir_rotina', 'true');
          } catch (e) {}
          setActiveTab('agenda');
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('abrir-rotina-semanal'));
          }, 150);
        }}
      />
      <PesquisaModal 
        isOpen={showPesquisa} 
        onClose={() => setShowPesquisa(false)} 
        onJaTenhoConta={!user ? () => {
          setShowPesquisa(false);
          setShowLogin(true);
        } : undefined}
      />
      <CookieConsentBanner onOpenPrivacy={() => setShowPrivacy(true)} />
      <PrivacyPolicyModal
        isOpen={showPrivacy}
        onClose={() => setShowPrivacy(false)}
        isAuthenticated={Boolean(user)}
        onAccountDeleted={handleLogout}
        onLoggedOutAll={handleLogout}
      />
      <RefundPolicyModal
        isOpen={showRefund}
        onClose={() => setShowRefund(false)}
      />
      <FloatingSupport />
    </>
  );
}
