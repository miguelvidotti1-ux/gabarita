import React, { useState, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import Lenis from 'lenis';
import { SpotlightCursor } from './SpotlightCursor';
import heroStudentPhoto from '../assets/images/estudante_foco_editorial_1797395542853.jpg';
import '../styles/landingEditorial.css';
import { motion } from 'motion/react';
import { 
  ShieldCheck, 
  Sparkles, 
  BookOpen, 
  Key, 
  Check, 
  CheckCircle2, 
  Copy, 
  ExternalLink, 
  Loader2, 
  QrCode, 
  CreditCard, 
  FileText, 
  RefreshCw, 
  AlertCircle, 
  ArrowLeft, 
  X,
  BrainCircuit,
  GraduationCap,
  Flame,
  Star,
  ChevronDown,
  ChevronRight,
  Zap,
  Target,
  Lock,
  Award,
  ArrowRight,
  Clock,
  HelpCircle,
  Headphones,
  MessageSquare,
  Gift,
  Compass,
  CheckCheck
} from 'lucide-react';
import { MercadoPagoService } from '../services/mercadoPagoService';
import { PesquisaModal } from './PesquisaModal';
import { PLANOS_CONFIG, gerarPixEmvComValor } from '../../shared/planos';
import { auth } from '../firebase';
import { authFetch, getClientAuthToken } from '../utils/authFetch';

export interface PlanLandingDetail {
  id: 'mensal' | 'trimestral' | 'semestral' | 'anual';
  name: string;
  price: number;
  formattedPrice: string;
  periodLabel: string;
  cycleLabel: string;
  duracao_dias: number;
  descricao: string;
  subtext: string;
  beneficiary: string;
  city: string;
  txid: string;
  code: string;
}

export const PLAN_PIX_KEYS: Record<'mensal' | 'trimestral' | 'semestral' | 'anual', PlanLandingDetail> = {
  mensal: {
    id: 'mensal',
    name: PLANOS_CONFIG.mensal.nome,
    price: PLANOS_CONFIG.mensal.price,
    formattedPrice: PLANOS_CONFIG.mensal.formattedPrice,
    periodLabel: PLANOS_CONFIG.mensal.periodLabel,
    cycleLabel: PLANOS_CONFIG.mensal.cycleLabel,
    duracao_dias: PLANOS_CONFIG.mensal.duracao_dias,
    descricao: PLANOS_CONFIG.mensal.descricao,
    subtext: PLANOS_CONFIG.mensal.subtext,
    beneficiary: 'Luiz De Luca',
    city: 'São Paulo',
    txid: '1745077504960226',
    code: gerarPixEmvComValor(PLANOS_CONFIG.mensal.price, 'daqr1745077504960226')
  },
  trimestral: {
    id: 'trimestral',
    name: PLANOS_CONFIG.trimestral.nome,
    price: PLANOS_CONFIG.trimestral.price,
    formattedPrice: PLANOS_CONFIG.trimestral.formattedPrice,
    periodLabel: PLANOS_CONFIG.trimestral.periodLabel,
    cycleLabel: PLANOS_CONFIG.trimestral.cycleLabel,
    duracao_dias: PLANOS_CONFIG.trimestral.duracao_dias,
    descricao: PLANOS_CONFIG.trimestral.descricao,
    subtext: PLANOS_CONFIG.trimestral.subtext,
    beneficiary: 'Luiz De Luca',
    city: 'São Paulo',
    txid: '1745077506510046',
    code: gerarPixEmvComValor(PLANOS_CONFIG.trimestral.price, 'daqr1745077506510046')
  },
  semestral: {
    id: 'semestral',
    name: PLANOS_CONFIG.semestral.nome,
    price: PLANOS_CONFIG.semestral.price,
    formattedPrice: PLANOS_CONFIG.semestral.formattedPrice,
    periodLabel: PLANOS_CONFIG.semestral.periodLabel,
    cycleLabel: PLANOS_CONFIG.semestral.cycleLabel,
    duracao_dias: PLANOS_CONFIG.semestral.duracao_dias,
    descricao: PLANOS_CONFIG.semestral.descricao,
    subtext: PLANOS_CONFIG.semestral.subtext,
    beneficiary: 'Luiz De Luca',
    city: 'São Paulo',
    txid: '1745077507226366',
    code: gerarPixEmvComValor(PLANOS_CONFIG.semestral.price, 'daqr1745077507226366')
  },
  anual: {
    id: 'anual',
    name: PLANOS_CONFIG.anual.nome,
    price: PLANOS_CONFIG.anual.price,
    formattedPrice: PLANOS_CONFIG.anual.formattedPrice,
    periodLabel: PLANOS_CONFIG.anual.periodLabel,
    cycleLabel: PLANOS_CONFIG.anual.cycleLabel,
    duracao_dias: PLANOS_CONFIG.anual.duracao_dias,
    descricao: PLANOS_CONFIG.anual.descricao,
    subtext: PLANOS_CONFIG.anual.subtext,
    beneficiary: 'Luiz De Luca',
    city: 'São Paulo',
    txid: '1745077507570396',
    code: gerarPixEmvComValor(PLANOS_CONFIG.anual.price, 'daqr1745077507570396')
  }
};

interface LandingPublicaProps {
  onGoToLogin: (planId?: 'mensal' | 'trimestral' | 'semestral' | 'anual') => void;
  onPaymentSuccess?: (planId: 'mensal' | 'trimestral' | 'semestral' | 'anual', userObj: any) => void;
  onOpenVip?: () => void;
  onOpenPrivacy?: () => void;
}

export const LandingPublica: React.FC<LandingPublicaProps> = ({ 
  onGoToLogin, 
  onPaymentSuccess,
  onOpenVip,
  onOpenPrivacy,
}) => {
  const [showVipModal, setShowVipModal] = useState(false);
  const [showPesquisaModal, setShowPesquisaModal] = useState(false);
  const [vipCodigo, setVipCodigo] = useState('');
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [sessionUser, setSessionUser] = useState<{ uid: string; email?: string; displayName?: string; role?: string } | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);

  // Verifica sessão real (Firebase ou cookie HttpOnly) antes de exibir o diagnóstico inicial
  useEffect(() => {
    let active = true;
    const syncAuthAndPrompt = async () => {
      let authed = false;
      if (auth.currentUser) {
        authed = true;
        if (active) {
          setSessionUser({
            uid: auth.currentUser.uid,
            email: auth.currentUser.email || undefined,
            displayName: auth.currentUser.displayName || undefined,
          });
          setIsAuthenticated(true);
        }
      } else {
        try {
          const res = await fetch('/api/auth/me', { credentials: 'include' });
          if (res.ok) {
            const data = await res.json();
            if (data?.uid && active) {
              authed = true;
              setSessionUser({
                uid: data.uid,
                email: data.email || undefined,
                displayName: data.nome || undefined,
                role: data.role || 'user',
              });
              setIsAuthenticated(true);
            }
          }
        } catch {
          // Visitante não autenticado
        }
      }
      if (!authed && active) {
        setIsAuthenticated(false);
        setSessionUser(null);
      }
      try {
        const concluido = localStorage.getItem('gabarita_questionario_concluido') === 'true';
        if (!concluido && !authed && active) {
          setShowPesquisaModal(true);
        }
      } catch (_) {}
    };
    syncAuthAndPrompt();
    return () => {
      active = false;
    };
  }, []);

  // Interactive Hero Preview Tab
  const [activePreviewTab, setActivePreviewTab] = useState<'redacao' | 'chat' | 'tri' | 'spotify'>('redacao');

  // 1. Lenis Smooth Scroll with Inertia
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (isReduced) return;

    try {
      const lenis = new Lenis({
        duration: 1.15,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        orientation: 'vertical',
        gestureOrientation: 'vertical',
        smoothWheel: true,
        touchMultiplier: 1,
      });

      lenisRef.current = lenis;

      let rafId: number;
      const raf = (time: number) => {
        lenis.raf(time);
        rafId = requestAnimationFrame(raf);
      };
      rafId = requestAnimationFrame(raf);

      return () => {
        cancelAnimationFrame(rafId);
        lenis.destroy();
        lenisRef.current = null;
      };
    } catch (err) {
      console.warn('Lenis initialization skipped:', err);
    }
  }, []);

  // FAQ Accordion State
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Mercado Pago Checkout Modal States
  const [selectedCheckoutPlan, setSelectedCheckoutPlan] = useState<'mensal' | 'trimestral' | 'semestral' | 'anual' | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'pix' | 'cartao' | 'boleto'>('pix');
  const [copiedPix, setCopiedPix] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [loadingMpCheckout, setLoadingMpCheckout] = useState(false);
  const [mpCheckoutUrl, setMpCheckoutUrl] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'warning' | 'success'; message: string } | null>(null);
  const [successPayment, setSuccessPayment] = useState(false);
  const [redeemingVip, setRedeemingVip] = useState(false);

  // Lenis pause/resume when modals open/close
  useEffect(() => {
    const anyModalOpen = Boolean(showVipModal || showPesquisaModal || selectedCheckoutPlan);
    if (lenisRef.current) {
      if (anyModalOpen) {
        lenisRef.current.stop();
      } else {
        lenisRef.current.start();
      }
    }
  }, [showVipModal, showPesquisaModal, selectedCheckoutPlan]);

  // Smooth anchor navigation respecting Lenis
  const handleAnchorClick = (e: React.MouseEvent<HTMLAnchorElement>, targetId: string) => {
    e.preventDefault();
    const el = document.getElementById(targetId);
    if (!el) return;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(el, { offset: -70, duration: 1.2 });
    } else {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  // 2. Ecossistema Completo State: IntersectionObserver for natural DOM flow
  const [activeEcoStage, setActiveEcoStage] = useState(0);
  const [isWideAndTall, setIsWideAndTall] = useState(false);
  const ecoBlockRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const checkDimensions = () => {
      const wide = window.innerWidth >= 1100;
      const tall = window.innerHeight >= 800;
      setIsWideAndTall(wide && tall);
    };

    checkDimensions();
    window.addEventListener('resize', checkDimensions);
    return () => window.removeEventListener('resize', checkDimensions);
  }, []);

  useEffect(() => {
    const observers: IntersectionObserver[] = [];
    ecoBlockRefs.current.forEach((el, index) => {
      if (!el) return;
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              setActiveEcoStage(index);
            }
          });
        },
        {
          root: null,
          rootMargin: '-20% 0px -35% 0px',
          threshold: 0.15,
        }
      );
      observer.observe(el);
      observers.push(observer);
    });

    return () => {
      observers.forEach((obs) => obs.disconnect());
    };
  }, [isWideAndTall]);

  const scrollToEcoBlock = (idx: number) => {
    const el = ecoBlockRefs.current[idx];
    if (!el) return;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(el, { offset: -90, duration: 1.0 });
    } else {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  // 3. Parallax scroll for Hero Living Photography
  const [scrollY, setScrollY] = useState(0);
  useEffect(() => {
    const onScroll = () => setScrollY(window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // 4. Demo Tab Switching with document.startViewTransition + flushSync
  const handlePreviewTabChange = (newTab: 'redacao' | 'chat' | 'tri' | 'spotify') => {
    if (newTab === activePreviewTab) return;
    if (typeof document !== 'undefined' && 'startViewTransition' in document) {
      (document as any).startViewTransition(() => {
        flushSync(() => {
          setActivePreviewTab(newTab);
        });
      });
    } else {
      setActivePreviewTab(newTab);
    }
  };


  const triggerToast = (type: 'success' | 'error', text: string) => {
    setToastMsg({ type, text });
    setTimeout(() => setToastMsg(null), 3500);
  };

  const usarVip = async () => {
    const c = vipCodigo.trim();
    if (!c) {
      triggerToast('error', 'Informe o código institucional fornecido pela sua escola.');
      return;
    }

    const token = await getClientAuthToken();
    if (!isAuthenticated && !auth.currentUser && !token) {
      triggerToast('error', 'Entre ou crie sua conta para vincular o código escolar VIP.');
      setTimeout(() => {
        setShowVipModal(false);
        if (onOpenVip) {
          onOpenVip();
        } else {
          onGoToLogin();
        }
      }, 900);
      return;
    }

    setRedeemingVip(true);
    try {
      const res = await authFetch('/api/vip/resgatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chave: c, codigo: c }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        triggerToast('error', data?.erro || data?.mensagem || 'Não foi possível validar este código VIP.');
        return;
      }

      triggerToast('success', 'Código VIP validado! Acesso institucional liberado.');
      setShowVipModal(false);
      if (onPaymentSuccess && sessionUser) {
        onPaymentSuccess('anual', sessionUser);
      } else if (onOpenVip) {
        onOpenVip();
      } else {
        onGoToLogin();
      }
    } catch {
      triggerToast('error', 'Erro ao validar código VIP. Tente novamente.');
    } finally {
      setRedeemingVip(false);
    }
  };

  const handleOpenCheckout = (planId: 'mensal' | 'trimestral' | 'semestral' | 'anual') => {
    setSelectedCheckoutPlan(planId);
    setPaymentMethod('pix');
    setFeedback(null);
    setSuccessPayment(false);
  };

  const handleCopyPix = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedPix(true);
    triggerToast('success', 'Código PIX copiado para a área de transferência!');
    setTimeout(() => setCopiedPix(false), 2500);
  };

  const handleMercadoPagoCheckout = async (plan: PlanLandingDetail) => {
    const token = await getClientAuthToken();
    if (!isAuthenticated && !auth.currentUser && !token) {
      setFeedback({
        type: 'warning',
        message: 'Entre ou crie sua conta para vincular a assinatura ao seu usuário e concluir o pagamento no Mercado Pago.'
      });
      return;
    }

    setLoadingMpCheckout(true);
    setFeedback(null);
    try {
      const res = await MercadoPagoService.criarPreferencia({
        planId: plan.id,
        planName: `Gabarita Vestibulares - Plano ${plan.name}`,
        price: plan.price,
        userEmail: auth.currentUser?.email || sessionUser?.email || undefined,
        userName: auth.currentUser?.displayName || sessionUser?.displayName || undefined,
      });

      const url = res.init_point || res.sandbox_init_point;
      if (url) {
        setMpCheckoutUrl(url);
        window.open(url, '_blank', 'noopener,noreferrer');
        setFeedback({
          type: 'success',
          message: 'Página de pagamento aberta em nova guia! Conclua a operação no Mercado Pago.'
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Não foi possível iniciar o checkout no Mercado Pago.'
      });
    } finally {
      setLoadingMpCheckout(false);
    }
  };

  const handleConfirmApproval = async (planId: 'mensal' | 'trimestral' | 'semestral' | 'anual') => {
    let realUser: any = auth.currentUser || sessionUser;
    if (!realUser) {
      try {
        const res = await authFetch('/api/auth/me');
        if (res.ok) {
          const data = await res.json();
          if (data?.uid) {
            realUser = {
              uid: data.uid,
              email: data.email,
              displayName: data.nome || 'Estudante',
              role: data.role || 'user',
            };
          }
        }
      } catch {}
    }

    if (!realUser) {
      setFeedback({
        type: 'warning',
        message: 'Entre na sua conta para concluir a ativação do plano.'
      });
      onGoToLogin(planId);
      return;
    }

    setSuccessPayment(true);
    triggerToast('success', 'Pagamento aprovado! Bem-vindo ao Gabarita.');
    setTimeout(() => {
      if (onPaymentSuccess) {
        onPaymentSuccess(planId, realUser);
      } else {
        onGoToLogin(planId);
      }
    }, 1500);
  };

  const handleChecarStatusManual = async () => {
    if (!selectedCheckoutPlan) return;
    const token = await getClientAuthToken();
    if (!isAuthenticated && !auth.currentUser && !token) {
      setFeedback({
        type: 'warning',
        message: 'Entre na sua conta para validar seu pagamento PIX automaticamente.'
      });
      return;
    }

    setCheckingStatus(true);
    setFeedback(null);

    try {
      const plan = PLAN_PIX_KEYS[selectedCheckoutPlan];
      const res = await MercadoPagoService.verificarStatus({
        planId: plan.id,
        price: plan.price,
      });

      if (res.approved && res.status === 'approved') {
        handleConfirmApproval(plan.id);
      } else {
        setFeedback({
          type: 'warning',
          message: res.message || 'Transferência ainda não compensada pelo banco. Aguarde alguns instantes e tente novamente.'
        });
      }
    } catch (e: any) {
      setFeedback({
        type: 'error',
        message: 'Erro ao verificar no Mercado Pago. A compensação via PIX costuma levar poucos segundos.'
      });
    } finally {
      setCheckingStatus(false);
    }
  };

  // Auto polling em tempo real enquanto o modal estiver aberto (apenas quando autenticado)
  useEffect(() => {
    if (!selectedCheckoutPlan || successPayment || !isAuthenticated) return;
    let isMounted = true;

    const interval = setInterval(async () => {
      try {
        const plan = PLAN_PIX_KEYS[selectedCheckoutPlan];
        const res = await MercadoPagoService.verificarStatus({
          planId: plan.id,
          price: plan.price,
        });

        if (isMounted && res.approved && res.status === 'approved') {
          handleConfirmApproval(plan.id);
        }
      } catch (_) {}
    }, 3500);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [selectedCheckoutPlan, successPayment, isAuthenticated]);

  const activePlanObj = selectedCheckoutPlan ? PLAN_PIX_KEYS[selectedCheckoutPlan] : null;

  const faqs = [
    {
      q: 'Como funciona a liberação automática do pagamento via PIX?',
      a: 'Assim que você realiza o PIX no app do seu banco com o QR Code ou código copia-e-cola, nosso sistema recebe a confirmação via webhook do Mercado Pago em até 10 segundos e desbloqueia seu acesso imediatamente, sem necessidade de enviar comprovante.'
    },
    {
      q: 'A correção de redação realmente segue a régua oficial das bancas?',
      a: 'As correções são estimativas geradas por inteligência artificial com base nos critérios públicos divulgados pelo INEP e bancas de vestibulares (como as competências do ENEM, FUVEST, UNICAMP e UNESP). O sistema não possui vínculo institucional com as bancas oficiais e esta ferramenta não substitui a avaliação humana ou oficial.'
    },
    {
      q: 'Posso usar no smartphone, tablet e computador simultaneamente?',
      a: 'Com certeza! O Gabarita é totalmente responsivo e funciona como Progressive Web App (PWA). Seu progresso, simulados, histórico de redações e conversas com a IA sincronizam automaticamente entre todos os seus dispositivos.'
    },
    {
      q: 'O que é o Acesso Escolar VIP?',
      a: 'Colégios e cursinhos parceiros distribuem chaves institucionais que concedem acesso sem custo aos alunos matriculados. Se sua escola é parceira, basta clicar em "Acesso Escolar VIP" no topo e inserir seu código institucional.'
    },
    {
      q: 'Existe período de fidelidade ou taxa de cancelamento?',
      a: 'Nenhuma fidelidade. Você escolhe o plano que melhor acompanha o seu cronograma de estudos (mensal, trimestral, semestral ou anual) e paga apenas pelo período selecionado.'
    }
  ];

  return (
    <div className="min-h-screen bg-[#000000] text-[#FAFAFA] selection:bg-blue-600 selection:text-white relative overflow-x-hidden font-sans">
      {/* Real-time Dark Mode Cursor Spotlight (halo radial ~240px with gentle inertia lerp) */}
      <SpotlightCursor />

      {/* Toast Notification */}
      {toastMsg && (
        <div 
          className={`fixed top-5 right-5 z-[9999] px-4 py-3 rounded-xl text-xs font-semibold shadow-2xl border flex items-center gap-2.5 transition-all backdrop-blur-md animate-in fade-in slide-in-from-top-4 ${
            toastMsg.type === 'success' 
              ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200 shadow-emerald-950/50' 
              : 'bg-rose-950/90 border-rose-500/40 text-rose-200 shadow-rose-950/50'
          }`}
        >
          {toastMsg.type === 'success' ? <CheckCircle2 size={16} className="text-emerald-400 shrink-0" /> : <AlertCircle size={16} className="text-rose-400 shrink-0" />}
          <span>{toastMsg.text}</span>
        </div>
      )}

      {/* Atmospheric Background Glows */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-[620px] pointer-events-none opacity-40 z-0">
        <div className="w-full h-full bg-[radial-gradient(ellipse_75%_50%_at_50%_0%,rgba(37,99,235,0.25),transparent_75%)]" />
      </div>

      {/* Subtle Grid Accent */}
      <div 
        className="absolute inset-0 pointer-events-none opacity-[0.035] z-0" 
        style={{ backgroundImage: 'radial-gradient(#ffffff 1px, transparent 1px)', backgroundSize: '32px 32px' }}
      />

      {/* =========================================================================
          TOP NAVBAR
      ========================================================================= */}
      <header className="sticky top-0 z-50 backdrop-blur-xl bg-[#000000]/80 border-b border-[#1E2534]/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 flex items-center justify-between">
          {/* Logo */}
          <div 
            className="flex items-center gap-3 cursor-pointer group"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#1E3A8A] to-[#2563EB] text-white flex items-center justify-center font-black text-lg shadow-lg shadow-blue-900/30 group-hover:scale-105 transition-transform border border-blue-400/30">
              g
            </div>
            <div className="flex flex-col">
              <span className="text-xl font-black tracking-tight text-white flex items-center">
                gabarita<span className="text-blue-500">.</span>
              </span>
              <span className="text-[10px] text-slate-400 font-medium -mt-1 hidden sm:block">
                Treine como a banca corrige
              </span>
            </div>
          </div>

          {/* Center Navigation Links (with Lenis smooth scroll) */}
          <nav className="hidden md:flex items-center gap-7 text-xs font-semibold text-slate-400">
            <a 
              href="#recursos" 
              onClick={(e) => handleAnchorClick(e, 'recursos')} 
              className="hover:text-white transition-colors"
            >
              Recursos
            </a>
            <a 
              href="#como-funciona" 
              onClick={(e) => handleAnchorClick(e, 'como-funciona')} 
              className="hover:text-white transition-colors"
            >
              Como Funciona
            </a>
            <a 
              href="#bancas" 
              onClick={(e) => handleAnchorClick(e, 'bancas')} 
              className="hover:text-white transition-colors"
            >
              Bancas Oficiais
            </a>
            <a 
              href="#planos" 
              onClick={(e) => handleAnchorClick(e, 'planos')} 
              className="hover:text-white transition-colors"
            >
              Planos & Valores
            </a>
            <a 
              href="#faq" 
              onClick={(e) => handleAnchorClick(e, 'faq')} 
              className="hover:text-white transition-colors"
            >
              Dúvidas
            </a>
          </nav>

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 sm:gap-3">
            <button 
              type="button" 
              onClick={() => setShowPesquisaModal(true)}
              className="editorial-pressable px-3 sm:px-3.5 py-2 rounded-xl text-xs font-semibold text-blue-300 border border-blue-500/30 hover:bg-blue-500/10 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
              title="Diagnóstico de Estudos"
            >
              <Target size={13} className="text-blue-400 shrink-0" />
              <span className="hidden sm:inline">Diagnóstico de Estudos</span>
              <span className="sm:hidden">Diagnóstico</span>
            </button>

            <button 
              type="button" 
              onClick={() => setShowVipModal(true)}
              className="editorial-pressable px-3 sm:px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-300 border border-[#2A3348] hover:border-blue-500/60 hover:text-white hover:bg-blue-500/5 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Key size={13} className="text-amber-400 shrink-0" />
              <span className="hidden sm:inline">Acesso Escolar VIP</span>
              <span className="sm:hidden">VIP</span>
            </button>

            <button 
              type="button"
              onClick={() => onGoToLogin()}
              className="editorial-pressable px-4.5 py-2 rounded-xl text-xs font-bold text-white bg-[#1E3A8A] hover:bg-[#2563EB] border border-blue-400/30 shadow-md shadow-blue-900/30 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <span>Entrar</span>
              <ArrowRight size={13} />
            </button>
          </div>
        </div>
      </header>

      {/* =========================================================================
          HERO SECTION (High conversion, Living Photography & Diacritic Mask Reveals)
      ========================================================================= */}
      <section className="relative z-10 pt-10 sm:pt-16 pb-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto text-center">
        {/* Top Floating Badge */}
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-950/60 border border-blue-500/30 text-blue-300 text-[11px] sm:text-xs font-semibold mb-6 shadow-sm backdrop-blur-md animate-fade-in">
          <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
          <span>Preparação para vestibulares · ENEM, FUVEST, UNICAMP & UNESP 2026</span>
        </div>

        {/* Impactful Editorial Headline with Diacritic-Safe Mask Reveal */}
        <h1 className="text-4xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight text-white leading-[1.12] max-w-4xl mx-auto">
          <span className="mask-line-container">
            <span className="mask-line-reveal" style={{ animationDelay: '80ms' }}>
              Treine sua redação
            </span>
          </span>
          <span className="mask-line-container">
            <span className="mask-line-reveal bg-gradient-to-r from-blue-400 via-sky-300 to-indigo-300 bg-clip-text text-transparent" style={{ animationDelay: '220ms' }}>
              com os critérios de cada banca.
            </span>
          </span>
        </h1>

        {/* Clear Subtitle */}
        <p className="mt-5 text-base sm:text-lg text-slate-300 max-w-2xl mx-auto leading-relaxed font-normal">
          Redação corrigida competência por competência, IA de vestibular 24h, simulados com régua TRI calibrada e ambiente sonoro com letras sincronizadas.
        </p>

        {/* Hero Living Photography Editorial Showcase Frame */}
        <div className="relative mx-auto max-w-4xl mt-8 rounded-3xl overflow-hidden border border-[#1E2534] shadow-2xl bg-[#090D15]">
          <div className="relative h-[280px] sm:h-[380px] lg:h-[420px] overflow-hidden">
            <img
              src={heroStudentPhoto}
              alt="Estudante concentrado estudando com caderno e iluminação suave"
              className="hero-living-photo w-full h-full object-cover object-center filter brightness-[0.85] contrast-[1.04]"
              style={{
                transform: `translate3d(0, ${Math.min(scrollY * 0.06, 25)}px, 0)`,
              }}
              loading="eager" fetchPriority="high" decoding="async"
            />
            {/* Multi-layered dark vignette blending into the Gabarita dark palette */}
            <div className="absolute inset-0 bg-gradient-to-t from-[#000000] via-[#000000]/40 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-b from-[#000000]/60 via-transparent to-[#000000]" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#000000]/80 via-transparent to-[#000000]/80" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_30%,#000000_90%)]" />

            {/* Overlaid CTA Action Bar floating safely in foreground */}
            <div className="absolute inset-x-0 bottom-6 sm:bottom-8 flex flex-col sm:flex-row items-center justify-center gap-3.5 px-4 z-10">
              <button 
                type="button"
                onClick={() => handleOpenCheckout('semestral')}
                className="editorial-pressable w-full sm:w-auto px-7 py-3.5 rounded-xl bg-gradient-to-r from-[#1E3A8A] via-[#2563EB] to-[#1D4ED8] hover:from-[#2563EB] hover:to-[#1E40AF] text-white text-sm font-bold shadow-xl shadow-blue-600/30 border border-blue-400/40 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles size={16} className="text-sky-300" />
                <span>Começar Agora — Plano Semestral</span>
              </button>

              <a 
                href="#planos"
                onClick={(e) => handleAnchorClick(e, 'planos')}
                className="editorial-pressable w-full sm:w-auto px-5 py-3.5 rounded-xl bg-[#10141D]/90 backdrop-blur-md hover:bg-[#1A2130] text-slate-300 hover:text-white text-sm font-semibold border border-[#1E2534] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Ver todos os 4 planos</span>
                <ChevronDown size={14} />
              </a>
            </div>
          </div>
        </div>

        {/* Trust Badges Bar */}
        <div className="mt-7 flex flex-wrap items-center justify-center gap-4 sm:gap-7 text-[11px] sm:text-xs text-slate-400">
          <div className="flex items-center gap-1.5">
            <Lock size={13} className="text-emerald-400" />
            <span>Ambiente Seguro SSL 256-bit</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Zap size={13} className="text-blue-400" />
            <span>Liberação Imediata no PIX</span>
          </div>
          <div className="flex items-center gap-1.5">
            <ShieldCheck size={13} className="text-indigo-400" />
            <span>Conforme Diretrizes LGPD</span>
          </div>
        </div>

        {/* =========================================================================
            INTERACTIVE PREVIEW SHOWCASE with document.startViewTransition
        ========================================================================= */}
        <div className="mt-14 max-w-5xl mx-auto bg-[#10141D] border border-[#1E2534] rounded-2xl shadow-2xl p-4 sm:p-7 text-left">
          {/* Tab Switcher with View Transitions & Tactile Press */}
          <div className="flex items-center gap-1.5 sm:gap-2 pb-4 border-b border-[#1E2534] overflow-x-auto no-scrollbar relative">
            <button
              type="button"
              onClick={() => handlePreviewTabChange('redacao')}
              className={`editorial-pressable relative px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activePreviewTab === 'redacao'
                  ? 'text-white'
                  : 'text-slate-400 hover:text-white bg-[#151A24] hover:bg-[#1A2130]'
              }`}
            >
              {activePreviewTab === 'redacao' && (
                <motion.div
                  layoutId="activeDemoTabIndicator"
                  className="absolute inset-0 bg-blue-600 rounded-xl shadow-md shadow-blue-900/40 z-0"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <FileText size={14} />
                <span>CorrigeBot Redação</span>
                <span className="px-1.5 py-0.5 rounded text-[9px] bg-blue-950 text-blue-200 border border-blue-400/30">NOTA 1000</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => handlePreviewTabChange('chat')}
              className={`editorial-pressable relative px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activePreviewTab === 'chat'
                  ? 'text-white'
                  : 'text-slate-400 hover:text-white bg-[#151A24] hover:bg-[#1A2130]'
              }`}
            >
              {activePreviewTab === 'chat' && (
                <motion.div
                  layoutId="activeDemoTabIndicator"
                  className="absolute inset-0 bg-blue-600 rounded-xl shadow-md shadow-blue-900/40 z-0"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <BrainCircuit size={14} />
                <span>VestBot IA 24h</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => handlePreviewTabChange('tri')}
              className={`editorial-pressable relative px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activePreviewTab === 'tri'
                  ? 'text-white'
                  : 'text-slate-400 hover:text-white bg-[#151A24] hover:bg-[#1A2130]'
              }`}
            >
              {activePreviewTab === 'tri' && (
                <motion.div
                  layoutId="activeDemoTabIndicator"
                  className="absolute inset-0 bg-blue-600 rounded-xl shadow-md shadow-blue-900/40 z-0"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <Target size={14} />
                <span>Diagnóstico TRI</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => handlePreviewTabChange('spotify')}
              className={`editorial-pressable relative px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                activePreviewTab === 'spotify'
                  ? 'text-white'
                  : 'text-slate-400 hover:text-white bg-[#151A24] hover:bg-[#1A2130]'
              }`}
            >
              {activePreviewTab === 'spotify' && (
                <motion.div
                  layoutId="activeDemoTabIndicator"
                  className="absolute inset-0 bg-emerald-600 rounded-xl shadow-md shadow-emerald-900/40 z-0"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <Headphones size={14} />
                <span>Spotify & Letras</span>
              </span>
            </button>
          </div>

          {/* Dedicated View Transition Container Panel */}
          <div className="editorial-demo-panel">
            {/* Tab 1: CorrigeBot Redação */}
            {activePreviewTab === 'redacao' && (
              <div className="demo-content-enter pt-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0A0D14] p-3.5 rounded-xl border border-[#1E2534]">
                  <div>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-400">Simulado no estilo ENEM</span>
                    <h4 className="text-sm font-bold text-white">Tema: Desafios para a valorização de comunidades tradicionais</h4>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 font-black text-sm">
                      960 / 1000
                    </div>
                    <span className="text-[11px] text-slate-400">Nota Estimada</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="lg:col-span-2 p-4 bg-[#0A0D14] rounded-xl border border-[#1E2534] font-mono text-xs leading-relaxed text-slate-300 space-y-2">
                    <p>
                      <span className="bg-blue-950/70 text-blue-200 px-1 py-0.5 rounded border border-blue-500/30">Na perspectiva do sociólogo Zygmunt Bauman</span>, a fragilização das relações coletivas gera a invisibilidade dos povos originários...
                    </p>
                    <p>
                      Torna-se imperativo, portanto, que o Ministério dos Povos Indígenas, <span className="bg-emerald-950/70 text-emerald-200 px-1 py-0.5 rounded border border-emerald-500/30">em articulação com os Governos Estaduais</span>, promova a demarcação e a proteção contínua dos territórios...
                    </p>
                    <div className="text-[10px] text-slate-500 font-sans pt-2 border-t border-[#1E2534] flex items-center gap-2">
                      <CheckCircle2 size={12} className="text-emerald-400" />
                      <span>Todas as 5 competências do espelho Inep avaliadas com justificativa linha por linha.</span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="p-2.5 rounded-lg bg-[#151A24] border border-[#1E2534] flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">C1 - Gramática Formal</span>
                      <span className="font-bold text-emerald-400">200 / 200</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#151A24] border border-[#1E2534] flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">C2 - Tema e Repertório</span>
                      <span className="font-bold text-emerald-400">200 / 200</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#151A24] border border-[#1E2534] flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">C3 - Projeto de Texto</span>
                      <span className="font-bold text-amber-400">160 / 200</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#151A24] border border-[#1E2534] flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">C4 - Coesão e Conectivos</span>
                      <span className="font-bold text-emerald-400">200 / 200</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#151A24] border border-[#1E2534] flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">C5 - Proposta de Intervenção</span>
                      <span className="font-bold text-emerald-400">200 / 200</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: VestBot IA 24h */}
            {activePreviewTab === 'chat' && (
              <div className="demo-content-enter pt-5 space-y-3">
                <div className="p-3.5 bg-[#0A0D14] rounded-xl border border-[#1E2534] space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-md bg-blue-600 text-white flex items-center justify-center text-xs font-bold">V</div>
                    <span className="text-xs font-bold text-white">VestBot Especialista</span>
                    <span className="text-[10px] text-slate-500 ml-auto">FUVEST 1ª Fase · Física</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    "Para calcular a aceleração no plano inclinado com atrito cinético de 0,2 e inclinação de 30°, basta decompor o peso: <code className="bg-[#151A24] px-1 py-0.5 rounded text-blue-300">a = g · (sen 30° - μ · cos 30°)</code>. Substituindo: <strong className="text-white">a ≈ 3,27 m/s²</strong>."
                  </p>
                  <div className="text-[11px] text-blue-400 flex items-center gap-1 font-semibold pt-1">
                    <span>💡 Dica da Banca: Fique atento ao valor adotado para a gravidade na capa do exame!</span>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Diagnóstico TRI */}
            {activePreviewTab === 'tri' && (
              <div className="demo-content-enter pt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 bg-[#0A0D14] rounded-xl border border-[#1E2534] space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Matemática e Tecnologias</span>
                  <div className="text-xl font-black text-white">842,5 <small className="text-xs font-normal text-emerald-400">TRI</small></div>
                  <p className="text-[11px] text-slate-400">Consistência alta: acertou 39/45 sem chutes em questões difíceis.</p>
                </div>

                <div className="p-3.5 bg-[#0A0D14] rounded-xl border border-[#1E2534] space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Ciências da Natureza</span>
                  <div className="text-xl font-black text-white">765,8 <small className="text-xs font-normal text-amber-400">TRI</small></div>
                  <p className="text-[11px] text-slate-400">Ponto de melhoria detectado: Termodinâmica e Eletrodinâmica.</p>
                </div>

                <div className="p-3.5 bg-[#0A0D14] rounded-xl border border-[#1E2534] space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase font-bold">Linguagens & Códigos</span>
                  <div className="text-xl font-black text-white">712,4 <small className="text-xs font-normal text-blue-400">TRI</small></div>
                  <p className="text-[11px] text-slate-400">Desempenho excelente em Interpretação e Artes Modernistas.</p>
                </div>
              </div>
            )}

            {/* Tab 4: Spotify & Letras */}
            {activePreviewTab === 'spotify' && (
              <div className="demo-content-enter pt-5 p-4 bg-[#0A0D14] rounded-xl border border-[#1E2534] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-[#1DB954]/20 text-[#1DB954] flex items-center justify-center font-bold text-xl shrink-0">
                    <Headphones size={24} />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-2">
                      <span>Lo-Fi Beats & Concentração Profunda</span>
                      <span className="px-1.5 py-0.5 rounded text-[9px] bg-[#1DB954]/20 text-[#1DB954] font-bold">CONECTADO</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">Letras sincronizadas em tempo real para manter o ritmo sem distrações.</p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[#1DB954] text-xs font-bold">
                  <span className="w-2 h-2 rounded-full bg-[#1DB954] animate-pulse" />
                  <span>Timer Pomodoro Integrado</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* =========================================================================
          AUTHORITY & STATS COUNTERS
      ========================================================================= */}
      <section id="bancas" className="py-12 border-y border-[#1E2534] bg-[#0A0D14]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
            <div className="space-y-1">
              <div className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">+18 Anos</div>
              <p className="text-xs sm:text-sm text-slate-400">De provas oficiais catalogadas (2008 - 2026)</p>
            </div>
            <div className="space-y-1">
              <div className="text-3xl sm:text-4xl font-extrabold text-blue-400 tracking-tight">4 Bancas</div>
              <p className="text-xs sm:text-sm text-slate-400">ENEM, FUVEST, UNICAMP & UNESP</p>
            </div>
            <div className="space-y-1">
              <div className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">Redações corrigidas</div>
              <p className="text-xs sm:text-sm text-slate-400">Referência nos critérios do Inep</p>
            </div>
            <div className="space-y-1">
              <div className="text-3xl sm:text-4xl font-extrabold text-emerald-400 tracking-tight">24h / 7 dias</div>
              <p className="text-xs sm:text-sm text-slate-400">Tutor de vestibular disponível</p>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          ECOSSISTEMA COMPLETO: FLUXO NATURAL COM PIN SOMENTE NA ILUSTRAÇÃO LATERAL
      ========================================================================= */}
      <section id="recursos" className="py-16 sm:py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto mb-12 sm:mb-16">
          <span className="text-xs font-bold uppercase tracking-widest text-blue-400 mb-2 inline-block">
            Ecossistema Completo
          </span>
          <h3 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight">
            <span className="mask-line-container">
              <span className="mask-line-reveal">
                Tudo o que você precisa para a aprovação.
              </span>
            </span>
          </h3>
          <p className="text-sm sm:text-base text-slate-400 mt-3 leading-relaxed">
            Quatro ferramentas calibradas por professores especialistas para substituir o estudo genérico pelo método de alto rendimento.
          </p>
        </div>

        {/* 
          CONDITIONAL VIEW:
          1) Desktop largo e alto (>=1100px width && >=800px height):
             Coluna esquerda com 4 blocos completos em fluxo natural no DOM.
             Coluna direita com pin sticky self-start abaixo da navbar que muda com IntersectionObserver.
          2) Telas baixas ou estreitas (<1100px ou <800px):
             Grid 2x2 com cards completos, altura auto, sem sticky.
        */}
        {isWideAndTall ? (
          <div className="grid grid-cols-12 gap-8 lg:gap-12 items-start relative">
            {/* Left Column (7 cols): 4 Complete, Fully Legible Resource Blocks in Natural DOM Sequence */}
            <div className="col-span-7 space-y-10">
              {/* Resource 0: CorrigeBot Redação */}
              <div 
                ref={(el) => { ecoBlockRefs.current[0] = el; }}
                className={`p-7 sm:p-8 rounded-3xl bg-[#10141D] border transition-all duration-300 ${
                  activeEcoStage === 0 
                    ? 'border-blue-500/80 shadow-xl shadow-blue-900/20 ring-1 ring-blue-500/20' 
                    : 'border-[#1E2534] hover:border-slate-600/50'
                }`}
              >
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-950/60 border border-blue-500/30 text-blue-300 text-xs font-bold uppercase tracking-wider mb-4">
                  <FileText size={13} className="text-blue-400" />
                  <span>01 · Análise por competência</span>
                </div>
                <h4 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                  CorrigeBot Redação
                </h4>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed mt-2.5">
                  Envie o texto digitado ou faça transcrição por voz. Avaliação nota a nota com sugestões práticas de repertório e coesão fundamentadas nas 5 competências oficiais do ENEM, FUVEST, UNICAMP e UNESP.
                </p>
                <div className="space-y-2.5 pt-4 text-xs text-slate-300 font-medium border-t border-[#1E2534] mt-5">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                    <span>Critérios de referência do ENEM e principais bancas paulistas</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                    <span>Espelho pedagógico e apontamento gramatical linha a linha</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                    <span>Sugestões de conectivos e ampliação de repertório sociocultural</span>
                  </div>
                </div>
                <div className="pt-6">
                  <button
                    type="button"
                    onClick={() => handleOpenCheckout('semestral')}
                    className="editorial-pressable px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-bold shadow-md shadow-blue-900/30 flex items-center gap-2 cursor-pointer transition-all"
                  >
                    <Sparkles size={14} className="text-sky-300" />
                    <span>Experimentar CorrigeBot no Semestral</span>
                  </button>
                </div>
              </div>

              {/* Resource 1: VestBot Especialista */}
              <div 
                ref={(el) => { ecoBlockRefs.current[1] = el; }}
                className={`p-7 sm:p-8 rounded-3xl bg-[#10141D] border transition-all duration-300 ${
                  activeEcoStage === 1 
                    ? 'border-indigo-500/80 shadow-xl shadow-indigo-900/20 ring-1 ring-indigo-500/20' 
                    : 'border-[#1E2534] hover:border-slate-600/50'
                }`}
              >
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-950/60 border border-indigo-500/30 text-indigo-300 text-xs font-bold uppercase tracking-wider mb-4">
                  <BrainCircuit size={13} className="text-indigo-400" />
                  <span>02 · Tutor IA Especialista 24h</span>
                </div>
                <h4 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                  VestBot Especialista
                </h4>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed mt-2.5">
                  Tire dúvidas de exatas, biológicas e humanas a qualquer hora. Ele não entrega respostas genéricas prontas: ensina o passo a passo com raciocínio dedutivo e no padrão de exigência da sua banca.
                </p>
                <div className="space-y-2.5 pt-4 text-xs text-slate-300 font-medium border-t border-[#1E2534] mt-5">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-indigo-400 shrink-0" />
                    <span>Fórmulas explicadas passo a passo com resolução comentada</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-indigo-400 shrink-0" />
                    <span>Memória contextual contínua para tirar dúvidas encadeadas</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-indigo-400 shrink-0" />
                    <span>Dicas cirúrgicas de como a banca formula pegadinhas</span>
                  </div>
                </div>
                <div className="pt-6">
                  <button
                    type="button"
                    onClick={() => handleOpenCheckout('semestral')}
                    className="editorial-pressable px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-bold shadow-md shadow-blue-900/30 flex items-center gap-2 cursor-pointer transition-all"
                  >
                    <BrainCircuit size={14} className="text-sky-300" />
                    <span>Tirar Dúvidas com o VestBot</span>
                  </button>
                </div>
              </div>

              {/* Resource 2: Diagnóstico TRI Real */}
              <div 
                ref={(el) => { ecoBlockRefs.current[2] = el; }}
                className={`p-7 sm:p-8 rounded-3xl bg-[#10141D] border transition-all duration-300 ${
                  activeEcoStage === 2 
                    ? 'border-sky-500/80 shadow-xl shadow-sky-900/20 ring-1 ring-sky-500/20' 
                    : 'border-[#1E2534] hover:border-slate-600/50'
                }`}
              >
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-950/60 border border-sky-500/30 text-sky-300 text-xs font-bold uppercase tracking-wider mb-4">
                  <Target size={13} className="text-sky-400" />
                  <span>03 · Régua Calibrada Inep</span>
                </div>
                <h4 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                  Diagnóstico TRI Real
                </h4>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed mt-2.5">
                  Descubra sua nota real calculada pela Teoria de Resposta ao Item. Pare de perder pontos preciosos por inconsistência pedagógica e acertos aleatórios por chute.
                </p>
                <div className="space-y-2.5 pt-4 text-xs text-slate-300 font-medium border-t border-[#1E2534] mt-5">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-sky-400 shrink-0" />
                    <span>Cálculo real de consistência pedagógica e discriminação de itens</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-sky-400 shrink-0" />
                    <span>Mapeamento exato de temas com baixa retenção para revisão</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-sky-400 shrink-0" />
                    <span>Comparativo direto com notas de corte do Sisu e cotas</span>
                  </div>
                </div>
                <div className="pt-6">
                  <button
                    type="button"
                    onClick={() => handleOpenCheckout('semestral')}
                    className="editorial-pressable px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-bold shadow-md shadow-blue-900/30 flex items-center gap-2 cursor-pointer transition-all"
                  >
                    <Target size={14} className="text-sky-300" />
                    <span>Calibrar Minha Nota TRI</span>
                  </button>
                </div>
              </div>

              {/* Resource 3: Foco Musical & Letras */}
              <div 
                ref={(el) => { ecoBlockRefs.current[3] = el; }}
                className={`p-7 sm:p-8 rounded-3xl bg-[#10141D] border transition-all duration-300 ${
                  activeEcoStage === 3 
                    ? 'border-emerald-500/80 shadow-xl shadow-emerald-900/20 ring-1 ring-emerald-500/20' 
                    : 'border-[#1E2534] hover:border-slate-600/50'
                }`}
              >
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 text-xs font-bold uppercase tracking-wider mb-4">
                  <Headphones size={13} className="text-emerald-400" />
                  <span>04 · Spotify Connect & LRCLIB</span>
                </div>
                <h4 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                  Foco Musical & Letras
                </h4>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed mt-2.5">
                  Integração nativa Spotify com playlists curadas para foco profundo, bloqueio de distrações sonoras e letras sincronizadas em tempo real via LRCLIB sem abrir abas adicionais.
                </p>
                <div className="space-y-2.5 pt-4 text-xs text-slate-300 font-medium border-t border-[#1E2534] mt-5">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                    <span>Lo-Fi Beats, Ondas Alfa e Sons Binaurais para concentração profunda</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                    <span>Letras sincronizadas verso a verso com timer Pomodoro integrado</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                    <span>Controle de playback e volume direto no app sem distrações externas</span>
                  </div>
                </div>
                <div className="pt-6">
                  <button
                    type="button"
                    onClick={() => handleOpenCheckout('semestral')}
                    className="editorial-pressable px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-bold shadow-md shadow-blue-900/30 flex items-center gap-2 cursor-pointer transition-all"
                  >
                    <Headphones size={14} className="text-sky-300" />
                    <span>Estudar com Música & Foco</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Column (5 cols): Pin SOMENTE na ilustração lateral direita */}
            <div className="col-span-5 sticky top-28 self-start">
              {/* Quick stage selector pill nav */}
              <div className="flex items-center gap-1.5 p-1.5 rounded-2xl bg-[#10141D] border border-[#1E2534] mb-3">
                {[
                  { label: 'CorrigeBot', idx: 0, icon: FileText },
                  { label: 'VestBot', idx: 1, icon: BrainCircuit },
                  { label: 'TRI Real', idx: 2, icon: Target },
                  { label: 'Spotify', idx: 3, icon: Headphones },
                ].map((item) => {
                  const Icon = item.icon;
                  const isCurrent = activeEcoStage === item.idx;
                  return (
                    <button
                      key={item.idx}
                      type="button"
                      onClick={() => scrollToEcoBlock(item.idx)}
                      className={`editorial-pressable flex-1 py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                        isCurrent
                          ? 'bg-blue-600 text-white shadow-md'
                          : 'text-slate-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <Icon size={12} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Dynamic Contextual Illustration Card responding to activeEcoStage */}
              <div className="p-6 bg-[#10141D] rounded-3xl border border-[#1E2534] shadow-2xl relative overflow-hidden transition-all duration-300">
                <div className="absolute top-0 right-0 w-64 h-64 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

                {activeEcoStage === 0 && (
                  <div className="space-y-4 animate-in fade-in duration-300">
                    <div className="flex items-center justify-between border-b border-[#1E2534] pb-3">
                      <div className="flex items-center gap-2">
                        <FileText size={16} className="text-blue-400" />
                        <span className="text-xs font-bold text-white">Análise por competência ENEM · Redação</span>
                      </div>
                      <div className="px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 font-black text-xs">
                        960 / 1000 pts
                      </div>
                    </div>
                    <div className="space-y-2 text-xs text-slate-300 font-mono bg-[#090D15] p-3.5 rounded-xl border border-[#1A2232]">
                      <p className="leading-relaxed">
                        "Na concepção do filósofo <span className="text-blue-300 bg-blue-950/80 px-1 py-0.5 rounded border border-blue-500/40">Jürgen Habermas</span>, a ação comunicativa constitui o pilar da esfera pública democrática..."
                      </p>
                      <p className="leading-relaxed">
                        "Infere-se, portanto, a necessidade de intervenção do <span className="text-emerald-300 bg-emerald-950/80 px-1 py-0.5 rounded border border-emerald-500/40">Poder Executivo Federal</span> para assegurar a efetividade cidadã..."
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2.5 rounded-lg bg-[#151A24] border border-[#1E2534] flex justify-between">
                        <span className="text-slate-400">C1 · Gramática</span>
                        <span className="font-bold text-emerald-400">200/200</span>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#151A24] border border-[#1E2534] flex justify-between">
                        <span className="text-slate-400">C2 · Repertório</span>
                        <span className="font-bold text-emerald-400">200/200</span>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#151A24] border border-[#1E2534] flex justify-between">
                        <span className="text-slate-400">C3 · Projeto</span>
                        <span className="font-bold text-amber-400">160/200</span>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#151A24] border border-[#1E2534] flex justify-between">
                        <span className="text-slate-400">C5 · Proposta</span>
                        <span className="font-bold text-emerald-400">200/200</span>
                      </div>
                    </div>
                  </div>
                )}

                {activeEcoStage === 1 && (
                  <div className="space-y-4 animate-in fade-in duration-300">
                    <div className="flex items-center justify-between border-b border-[#1E2534] pb-3">
                      <div className="flex items-center gap-2">
                        <BrainCircuit size={16} className="text-indigo-400" />
                        <span className="text-xs font-bold text-white">VestBot · FUVEST 1ª Fase · Física</span>
                      </div>
                      <span className="text-[10px] text-indigo-300 bg-indigo-950/60 px-2 py-0.5 rounded border border-indigo-500/30 font-semibold">Tutor IA Ativo</span>
                    </div>
                    <div className="space-y-3">
                      <div className="p-3 rounded-xl bg-[#090D15] border border-[#1E2534] text-xs text-slate-300 space-y-1">
                        <span className="text-[10px] text-slate-400 font-bold uppercase">Estudante:</span>
                        <p>"Como decomponho as forças em um plano inclinado com atrito de 0,2 e ângulo de 30°?"</p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#0E1524] border border-blue-500/30 text-xs text-slate-200 space-y-2">
                        <div className="flex items-center gap-1.5 text-blue-400 font-bold text-[11px]">
                          <span>💡 Resolução Guiada VestBot:</span>
                        </div>
                        <p className="leading-relaxed">
                          Basta isolar a componente tangencial do peso e subtrair a força de atrito: <code className="bg-[#1A2338] px-1.5 py-0.5 rounded text-sky-300 font-mono">P_x - F_at = m · a</code>.
                        </p>
                        <p className="font-mono text-emerald-300 text-[11px] bg-[#0A101C] p-2 rounded border border-emerald-500/20">
                          a = g · (sen 30° - μ · cos 30°) ≈ 10 · (0,5 - 0,2 · 0,866) ≈ 3,27 m/s²
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {activeEcoStage === 2 && (
                  <div className="space-y-4 animate-in fade-in duration-300">
                    <div className="flex items-center justify-between border-b border-[#1E2534] pb-3">
                      <div className="flex items-center gap-2">
                        <Target size={16} className="text-sky-400" />
                        <span className="text-xs font-bold text-white">Relatório de Calibração TRI</span>
                      </div>
                      <span className="text-[10px] text-emerald-300 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-500/30 font-semibold">Alta Coerência</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <div className="p-3 bg-[#090D15] rounded-xl border border-[#1E2534]">
                        <span className="text-[10px] text-slate-400 uppercase font-bold">Matemática</span>
                        <div className="text-lg font-black text-white mt-1">842,5</div>
                        <span className="text-[9px] text-emerald-400 font-semibold">39/45 Acertos</span>
                      </div>
                      <div className="p-3 bg-[#090D15] rounded-xl border border-[#1E2534]">
                        <span className="text-[10px] text-slate-400 uppercase font-bold">Natureza</span>
                        <div className="text-lg font-black text-white mt-1">765,8</div>
                        <span className="text-[9px] text-amber-400 font-semibold">34/45 Acertos</span>
                      </div>
                      <div className="p-3 bg-[#090D15] rounded-xl border border-[#1E2534]">
                        <span className="text-[10px] text-slate-400 uppercase font-bold">Linguagens</span>
                        <div className="text-lg font-black text-white mt-1">712,4</div>
                        <span className="text-[9px] text-blue-400 font-semibold">37/45 Acertos</span>
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#0E1524] border border-[#1E2534] flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">Índice Anti-Chute Pedagógico</span>
                      <span className="text-emerald-400 font-bold">94,2% (Ótimo)</span>
                    </div>
                  </div>
                )}

                {activeEcoStage === 3 && (
                  <div className="space-y-4 animate-in fade-in duration-300">
                    <div className="flex items-center justify-between border-b border-[#1E2534] pb-3">
                      <div className="flex items-center gap-2">
                        <Headphones size={16} className="text-emerald-400" />
                        <span className="text-xs font-bold text-white">Spotify Study Hub · Lo-Fi Beats</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[#1DB954] text-[10px] font-bold">
                        <span className="w-2 h-2 rounded-full bg-[#1DB954] animate-pulse" />
                        <span>CONECTADO</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3.5 bg-[#090D15] p-3.5 rounded-xl border border-[#1E2534]">
                      <div className="w-12 h-12 rounded-xl bg-[#1DB954]/20 text-[#1DB954] flex items-center justify-center font-bold text-lg shrink-0">
                        <Headphones size={22} />
                      </div>
                      <div className="flex-1 overflow-hidden">
                        <div className="text-xs font-bold text-white truncate">Deep Work & Alfa Waves - 432Hz</div>
                        <div className="text-[10px] text-slate-400 truncate">Sessão Pomodoro: 25 min</div>
                      </div>
                      <div className="flex items-end gap-1 h-6 shrink-0">
                        <span className="w-1 bg-[#1DB954] rounded-full animate-pulse h-4" />
                        <span className="w-1 bg-[#1DB954] rounded-full animate-pulse h-6" style={{ animationDelay: '150ms' }} />
                        <span className="w-1 bg-[#1DB954] rounded-full animate-pulse h-3" style={{ animationDelay: '300ms' }} />
                        <span className="w-1 bg-[#1DB954] rounded-full animate-pulse h-5" style={{ animationDelay: '450ms' }} />
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#0E1524] border border-[#1E2534] text-xs text-slate-300 space-y-1">
                      <div className="text-[10px] font-bold text-emerald-400 flex items-center justify-between">
                        <span>LRCLIB Letras Sincronizadas:</span>
                        <span className="text-slate-500 font-normal">Foco Total</span>
                      </div>
                      <p className="italic text-slate-400 text-[11px]">"Mantendo a cadência perfeita no silêncio do estudo profundo..."</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* RESPONSIVE LAYOUT (Telas baixas < 800px ou estreitas < 1100px):
             Grid 2x2 com cards completos, altura auto, sem sticky, sem corte */
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
            {/* Card 1: CorrigeBot Redação */}
            <div className="p-6 sm:p-7 rounded-3xl bg-[#10141D] border border-[#1E2534] flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-950/60 border border-blue-500/30 text-blue-300 text-xs font-bold uppercase tracking-wider">
                  <FileText size={13} className="text-blue-400" />
                  <span>01 · Análise por competência</span>
                </div>
                <h4 className="text-xl sm:text-2xl font-black text-white">CorrigeBot Redação</h4>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Envie o texto digitado ou faça transcrição por voz. Avaliação nota a nota com sugestões práticas de repertório e coesão fundamentadas nas 5 competências oficiais do ENEM, FUVEST, UNICAMP e UNESP.
                </p>
                <div className="space-y-2 pt-2 text-xs text-slate-300 font-medium">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                    <span>Critérios de referência do ENEM, FUVEST, UNICAMP e UNESP</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                    <span>Apontamentos gramaticais linha a linha com nota estimada</span>
                  </div>
                </div>
              </div>
              <div className="pt-4 border-t border-[#1E2534] flex items-center justify-between">
                <div className="px-3 py-1.5 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 font-black text-xs">
                  960 / 1000 pts
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenCheckout('semestral')}
                  className="editorial-pressable px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all cursor-pointer shadow-md"
                >
                  Experimentar
                </button>
              </div>
            </div>

            {/* Card 2: VestBot Especialista */}
            <div className="p-6 sm:p-7 rounded-3xl bg-[#10141D] border border-[#1E2534] flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-950/60 border border-indigo-500/30 text-indigo-300 text-xs font-bold uppercase tracking-wider">
                  <BrainCircuit size={13} className="text-indigo-400" />
                  <span>02 · Tutor IA Especialista 24h</span>
                </div>
                <h4 className="text-xl sm:text-2xl font-black text-white">VestBot Especialista</h4>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Tire dúvidas de exatas, biológicas e humanas 24h. Ele não entrega respostas prontas genéricas: ensina o passo a passo com raciocínio dedutivo no padrão da sua banca.
                </p>
                <div className="space-y-2 pt-2 text-xs text-slate-300 font-medium">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-indigo-400 shrink-0" />
                    <span>Fórmulas e equações resolvidas passo a passo</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-indigo-400 shrink-0" />
                    <span>Memória contextual contínua sem limite de perguntas</span>
                  </div>
                </div>
              </div>
              <div className="pt-4 border-t border-[#1E2534] flex items-center justify-between">
                <span className="text-[11px] text-indigo-300 font-semibold">FUVEST · ENEM · UNICAMP</span>
                <button
                  type="button"
                  onClick={() => handleOpenCheckout('semestral')}
                  className="editorial-pressable px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all cursor-pointer shadow-md"
                >
                  Testar Tutor
                </button>
              </div>
            </div>

            {/* Card 3: Diagnóstico TRI Real */}
            <div className="p-6 sm:p-7 rounded-3xl bg-[#10141D] border border-[#1E2534] flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-950/60 border border-sky-500/30 text-sky-300 text-xs font-bold uppercase tracking-wider">
                  <Target size={13} className="text-sky-400" />
                  <span>03 · Régua Calibrada Inep</span>
                </div>
                <h4 className="text-xl sm:text-2xl font-black text-white">Diagnóstico TRI Real</h4>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Descubra sua nota real calculada pela Teoria de Resposta ao Item. Pare de perder pontos por inconsistência pedagógica e acertos aleatórios por chute.
                </p>
                <div className="space-y-2 pt-2 text-xs text-slate-300 font-medium">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-sky-400 shrink-0" />
                    <span>Cálculo real de consistência pedagógica</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-sky-400 shrink-0" />
                    <span>Mapeamento exato de lacunas de estudo</span>
                  </div>
                </div>
              </div>
              <div className="pt-4 border-t border-[#1E2534] flex items-center justify-between">
                <div className="text-xs font-black text-emerald-400">842,5 TRI Calibrada</div>
                <button
                  type="button"
                  onClick={() => handleOpenCheckout('semestral')}
                  className="editorial-pressable px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition-all cursor-pointer shadow-md"
                >
                  Calcular TRI
                </button>
              </div>
            </div>

            {/* Card 4: Foco Musical & Letras */}
            <div className="p-6 sm:p-7 rounded-3xl bg-[#10141D] border border-[#1E2534] flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 text-xs font-bold uppercase tracking-wider">
                  <Headphones size={13} className="text-emerald-400" />
                  <span>04 · Spotify Connect & LRCLIB</span>
                </div>
                <h4 className="text-xl sm:text-2xl font-black text-white">Foco Musical & Letras</h4>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Integração nativa Spotify com playlists para concentração profunda, timer Pomodoro integrado e letras sincronizadas em tempo real via LRCLIB sem abrir abas extras.
                </p>
                <div className="space-y-2 pt-2 text-xs text-slate-300 font-medium">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                    <span>Playlists de Lo-Fi Beats e Ondas Alfa</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                    <span>Letras sincronizadas com timer Pomodoro</span>
                  </div>
                </div>
              </div>
              <div className="pt-4 border-t border-[#1E2534] flex items-center justify-between">
                <span className="text-[11px] text-[#1DB954] font-bold">Spotify Connect Ativo</span>
                <button
                  type="button"
                  onClick={() => handleOpenCheckout('semestral')}
                  className="editorial-pressable px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all cursor-pointer shadow-md"
                >
                  Conectar Foco
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* =========================================================================
          PRICING PLANS SECTION (4 High-converting cards)
      ========================================================================= */}
      <section id="planos" className="py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto border-t border-[#1E2534]/60">
        <div className="text-center max-w-3xl mx-auto mb-14">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-950/40 border border-blue-500/30 text-blue-300 text-xs font-semibold mb-3">
            <Sparkles size={13} />
            <span>Investimento Sem Surpresas</span>
          </div>
          <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
            <span className="mask-line-container">
              <span className="mask-line-reveal">
                Escolha o plano ideal para a sua jornada.
              </span>
            </span>
          </h2>
          <p className="text-sm sm:text-base text-slate-400 mt-3">
            Acesso ilimitado a todas as ferramentas. Liberação instantânea no PIX ou parcelamento no Cartão via Mercado Pago.
          </p>
        </div>

        {/* 4 Plans Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 items-stretch">
          {/* Plano 1: Mensal */}
          <div className="relative p-6 sm:p-7 rounded-2xl bg-[#10141D] border border-[#1E2534] hover:border-slate-500/40 transition-all flex flex-col justify-between">
            <div className="space-y-4">
              <div>
                <h3 className="text-lg font-bold text-white">Mensal</h3>
                <p className="text-xs text-slate-400 mt-1">Acesso completo por 30 dias, sem fidelidade.</p>
              </div>

              <div className="pt-2">
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl sm:text-4xl font-extrabold text-white">{PLANOS_CONFIG.mensal.formattedPrice}</span>
                  <span className="text-xs text-slate-400">/mês</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">Cobrança única de {PLANOS_CONFIG.mensal.formattedPrice}</div>
              </div>

              <div className="pt-4 border-t border-[#1E2534] space-y-2.5 text-xs text-slate-300">
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Simulador Sisu + Análise IA</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>CorrigeBot de Redação Ilimitado</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Tutor IA de Vestibular 24h</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Simulados com Cálculo TRI</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Músicas para Estudo no Spotify</span>
                </div>
              </div>
            </div>

            <div className="pt-8">
              <button 
                type="button"
                onClick={() => handleOpenCheckout('mensal')}
                className="editorial-pressable w-full py-3 rounded-xl bg-[#1A2130] hover:bg-[#232B3C] text-white text-xs font-bold border border-[#2A3348] transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Assinar Plano Mensal</span>
              </button>
            </div>
          </div>

          {/* Plano 2: Trimestral */}
          <div className="relative p-6 sm:p-7 rounded-2xl bg-[#10141D] border border-[#1E2534] hover:border-slate-500/40 transition-all flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">Trimestral</h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-500/10 text-blue-300 border border-blue-500/20">
                  {PLANOS_CONFIG.trimestral.savings}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">Ideal para intensivos e reta final do exame.</p>

              <div className="pt-2">
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl sm:text-4xl font-extrabold text-white">{PLANOS_CONFIG.trimestral.formattedPrice}</span>
                  <span className="text-xs text-slate-400">/3 meses</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">Equivalente a {PLANOS_CONFIG.trimestral.equivalenteMensal}</div>
              </div>

              <div className="pt-4 border-t border-[#1E2534] space-y-2.5 text-xs text-slate-300">
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Tudo do Plano Mensal (inclui Simulador Sisu)</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Acesso por 90 dias ininterruptos</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Histórico de Evolução de Notas</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>FlashCards Liberados</span>
                </div>
              </div>
            </div>

            <div className="pt-8">
              <button 
                type="button"
                onClick={() => handleOpenCheckout('trimestral')}
                className="editorial-pressable w-full py-3 rounded-xl bg-[#1A2130] hover:bg-[#232B3C] text-white text-xs font-bold border border-[#2A3348] transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Assinar Trimestral</span>
              </button>
            </div>
          </div>

          {/* Plano 3: Semestral (DESTAQUE MÁXIMO) */}
          <div className="relative p-6 sm:p-7 rounded-2xl bg-gradient-to-b from-[#131B2A] to-[#10141D] border-2 border-blue-500 shadow-2xl shadow-blue-900/30 flex flex-col justify-between transform lg:-translate-y-2">
            {/* Tag flutuante */}
            <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-[10px] font-black uppercase tracking-wider shadow-md">
              Mais Escolhido
            </div>

            <div className="space-y-4 pt-1">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-black text-white">Semestral</h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  {PLANOS_CONFIG.semestral.savings}
                </span>
              </div>
              <p className="text-xs text-slate-300">Acompanha o ciclo completo de simulados até as provas.</p>

              <div className="pt-2">
                <div className="flex items-baseline gap-1">
                  <span className="text-4xl sm:text-5xl font-black text-white">{PLANOS_CONFIG.semestral.formattedPrice}</span>
                  <span className="text-xs text-slate-400">/6 meses</span>
                </div>
                <div className="text-[11px] text-emerald-400 font-semibold mt-1">Apenas {PLANOS_CONFIG.semestral.equivalenteMensal}</div>
              </div>

              <div className="pt-4 border-t border-blue-500/20 space-y-2.5 text-xs text-slate-200">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={15} className="text-blue-400 shrink-0" />
                  <span className="font-semibold text-white">Acesso Total por 180 dias</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={15} className="text-blue-400 shrink-0" />
                  <span>Simulador Sisu ilimitado + IA</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={15} className="text-blue-400 shrink-0" />
                  <span>Correções ilimitadas sem fila</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={15} className="text-blue-400 shrink-0" />
                  <span>Cronograma Dinâmico de Estudos</span>
                </div>
              </div>
            </div>

            <div className="pt-8">
              <button 
                type="button"
                onClick={() => handleOpenCheckout('semestral')}
                className="editorial-pressable w-full py-3.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-black shadow-lg shadow-blue-500/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles size={14} />
                <span>Garantir Plano Semestral</span>
              </button>
            </div>
          </div>

          {/* Plano 4: Anual */}
          <div className="relative p-6 sm:p-7 rounded-2xl bg-[#10141D] border border-[#1E2534] hover:border-slate-500/40 transition-all flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">Anual</h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-300 border border-amber-500/20">
                  Melhor Custo
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">Do primeiro dia de aula até a aprovação na lista final.</p>

              <div className="pt-2">
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl sm:text-4xl font-extrabold text-white">{PLANOS_CONFIG.anual.formattedPrice}</span>
                  <span className="text-xs text-slate-400">/ano</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">Equivalente a {PLANOS_CONFIG.anual.equivalenteMensal}</div>
              </div>

              <div className="pt-4 border-t border-[#1E2534] space-y-2.5 text-xs text-slate-300">
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Acesso por 365 dias completos</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Todas as atualizações do ano incluídas</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Bolsa de Estudos & Ranking</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-emerald-400 shrink-0" />
                  <span>Cartão parcelado em até 12x</span>
                </div>
              </div>
            </div>

            <div className="pt-8">
              <button 
                type="button"
                onClick={() => handleOpenCheckout('anual')}
                className="editorial-pressable w-full py-3 rounded-xl bg-[#1A2130] hover:bg-[#232B3C] text-white text-xs font-bold border border-[#2A3348] transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Assinar Plano Anual</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          ESCOLAS PARCEIRAS / VIP CALLOUT
      ========================================================================= */}
      <section className="py-14 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto">
        <div className="p-6 sm:p-8 rounded-2xl bg-gradient-to-r from-blue-950/30 via-[#10141D] to-indigo-950/30 border border-blue-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-6 shadow-xl">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/10 border border-amber-400/20 text-amber-300 text-[11px] font-bold">
              <Key size={12} />
              <span>Convênio Institucional</span>
            </div>
            <h4 className="text-lg font-bold text-white">Sua escola ou cursinho é parceiro do Gabarita?</h4>
            <p className="text-xs text-slate-400">
              Alunos de instituições conveniadas possuem acesso integral sem custo através da Chave VIP.
            </p>
          </div>

          <button 
            type="button"
            onClick={() => setShowVipModal(true)}
            className="px-5 py-3 rounded-xl bg-[#151A24] hover:bg-[#1E2534] text-white text-xs font-bold border border-[#2A3348] hover:border-blue-400/50 transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer shadow-md"
          >
            <Key size={14} className="text-amber-400" />
            <span>Ativar Código Escolar VIP</span>
          </button>
        </div>
      </section>

      {/* =========================================================================
          FAQ ACCORDION
      ========================================================================= */}
      <section id="faq" className="py-16 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto border-t border-[#1E2534]/60">
        <div className="text-center mb-10">
          <h3 className="text-2xl sm:text-3xl font-extrabold text-white">Perguntas Frequentes</h3>
          <p className="text-xs sm:text-sm text-slate-400 mt-2">Dúvidas comuns sobre planos, correções e liberação.</p>
        </div>

        <div className="space-y-3">
          {faqs.map((faq, idx) => {
            const isOpen = openFaqIndex === idx;
            return (
              <div 
                key={idx} 
                className="rounded-xl bg-[#10141D] border border-[#1E2534] overflow-hidden transition-all"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                  className="w-full p-4.5 sm:p-5 text-left flex items-center justify-between gap-4 cursor-pointer hover:bg-white/[0.02]"
                >
                  <span className="text-xs sm:text-sm font-bold text-white">{faq.q}</span>
                  <motion.div
                    animate={{ rotate: isOpen ? 180 : 0 }}
                    transition={{ duration: 0.25, ease: 'easeInOut' }}
                    className="shrink-0 text-slate-400"
                  >
                    <ChevronDown size={16} className={isOpen ? 'text-blue-400' : ''} />
                  </motion.div>
                </button>

                <motion.div
                  initial={false}
                  animate={{ height: isOpen ? 'auto' : 0, opacity: isOpen ? 1 : 0 }}
                  transition={{ duration: 0.3, ease: [0.04, 0.62, 0.23, 0.98] }}
                  style={{ overflow: 'hidden' }}
                >
                  <div className="px-4.5 sm:px-5 pb-5 text-xs text-slate-400 leading-relaxed border-t border-[#1E2534]/60 pt-3">
                    {faq.a}
                  </div>
                </motion.div>
              </div>
            );
          })}
        </div>
      </section>

      {/* =========================================================================
          FOOTER
      ========================================================================= */}
      <footer className="border-t border-[#1E2534] bg-[#07090E] py-10 px-4 sm:px-6 lg:px-8 text-center text-xs text-slate-400 space-y-4">
        <div className="flex items-center justify-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-xs">g</div>
          <span className="font-extrabold text-white tracking-tight">gabarita.</span>
        </div>
        <p className="max-w-md mx-auto text-[11px] text-slate-400">
          Plataforma independente de preparação para vestibulares e prática de redação. Suporte ao estudante via WhatsApp e e-mail: <strong className="text-slate-200">suporte@gabarita.app</strong>
        </p>
        <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-400">
          {onOpenPrivacy && (
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="text-blue-400 hover:text-blue-300 underline font-semibold cursor-pointer"
            >
              Termos de uso e privacidade
            </button>
          )}
          <button type="button" className="text-blue-400 hover:text-blue-300 underline font-semibold cursor-pointer" onClick={() => window.dispatchEvent(new CustomEvent('gabarita:abrir-cookies'))}>Preferências de cookies</button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('abrir-reembolso'))}
            className="text-blue-400 hover:text-blue-300 underline font-semibold cursor-pointer"
          >
            Reembolso (7 dias CDC)
          </button>
        </div>
        <div className="text-[10px] text-slate-400 pt-2 border-t border-[#1E2534]/40">
          © 2026 gabarita. Todos os direitos reservados. Ambiente seguro e criptografado.
        </div>
      </footer>

      {/* =========================================================================
          CHECKOUT MODAL MERCADO PAGO INTEGRADO DIRETAMENTE NA TELA INICIAL
      ========================================================================= */}
      {selectedCheckoutPlan && activePlanObj && (
        <div 
          id="checkout-modal"
          className="fixed inset-0 z-[2000] flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedCheckoutPlan(null);
          }}
        >
          <div className="relative w-full max-w-xl bg-[#10141D] border border-[#2A3348] rounded-2xl p-5 sm:p-7 shadow-2xl text-left my-8">
            {/* Fechar */}
            <button
              type="button"
              onClick={() => setSelectedCheckoutPlan(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5 transition-all cursor-pointer"
              title="Fechar"
            >
              <X size={18} />
            </button>

            {/* Cabeçalho do Modal */}
            <div className="flex items-center gap-2 mb-4">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                Pagamento Oficial Mercado Pago
              </span>
              <span className="text-[11px] text-slate-400 ml-auto flex items-center gap-1 pr-6">
                <ShieldCheck size={13} className="text-blue-400" />
                <span>SSL Seguro</span>
              </span>
            </div>

            {/* Ticket de Resumo do Plano */}
            <div className="p-4 bg-[#151A24] rounded-xl border border-[#1E2534] flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold text-sm shadow-md shrink-0">
                  <Sparkles size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    Plano {activePlanObj.name}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {activePlanObj.subtext}
                  </p>
                </div>
              </div>

              <div className="sm:text-right">
                <div className="text-2xl font-black text-white">
                  {activePlanObj.formattedPrice}
                </div>
                <div className="text-xs text-slate-400">
                  {activePlanObj.periodLabel} ({activePlanObj.duracao_dias} dias)
                </div>
              </div>
            </div>

            {/* Feedback / Alert */}
            {feedback && (
              <div className={`p-3.5 rounded-xl text-xs flex items-center gap-2 mb-4 ${
                feedback.type === 'error' ? 'bg-rose-500/15 border border-rose-500/30 text-rose-300' :
                feedback.type === 'warning' ? 'bg-amber-500/15 border border-amber-500/30 text-amber-300' :
                'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
              }`}>
                <AlertCircle size={15} className="shrink-0" />
                <span>{feedback.message}</span>
              </div>
            )}

            {/* TELA DE SUCESSO SE JÁ APROVADO */}
            {successPayment ? (
              <div className="p-6 text-center space-y-3 bg-emerald-950/20 border border-emerald-500/30 rounded-xl">
                <div className="w-14 h-14 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 size={32} />
                </div>
                <h4 className="text-lg font-bold text-white">Obrigado! Seu pagamento foi aprovado.</h4>
                <p className="text-xs text-slate-300">
                  Seu Plano {activePlanObj.name} foi liberado. Acessando a plataforma...
                </p>
              </div>
            ) : (
              <>
                {/* BANNER RÁPIDO MERCADO PAGO CHECKOUT PRO */}
                <div className="p-3.5 rounded-xl bg-gradient-to-r from-[#009EE3]/15 via-blue-500/10 to-indigo-500/10 border border-[#009EE3]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      <span>Mercado Pago Checkout Pro</span>
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-[#009EE3] text-white">RECOMENDADO</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Cartão em até 12x, Débito imediato ou Boleto Registrado.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={loadingMpCheckout}
                    onClick={() => handleMercadoPagoCheckout(activePlanObj)}
                    className="px-3.5 py-2 bg-[#009EE3] hover:bg-[#0089c7] text-white font-bold rounded-lg text-xs transition-all flex items-center justify-center gap-1.5 shadow-md shadow-[#009EE3]/25 active:scale-95 cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {loadingMpCheckout ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <>
                        <ExternalLink size={13} />
                        <span>Pagar no Mercado Pago</span>
                      </>
                    )}
                  </button>
                </div>

                {/* SELETOR DE FORMA DE PAGAMENTO */}
                <div className="grid grid-cols-3 gap-2 mb-4">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('pix')}
                    className={`py-2 px-3 rounded-xl border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                      paymentMethod === 'pix'
                        ? 'border-blue-500 bg-blue-950/30 text-blue-400 font-bold'
                        : 'border-[#1E2534] text-slate-400 hover:border-slate-500/40'
                    }`}
                  >
                    <QrCode size={18} />
                    <span className="text-[11px] leading-tight">PIX Instantâneo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cartao')}
                    className={`py-2 px-3 rounded-xl border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                      paymentMethod === 'cartao'
                        ? 'border-blue-500 bg-blue-950/30 text-blue-400 font-bold'
                        : 'border-[#1E2534] text-slate-400 hover:border-slate-500/40'
                    }`}
                  >
                    <CreditCard size={18} />
                    <span className="text-[11px] leading-tight">Crédito ou Débito</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMethod('boleto')}
                    className={`py-2 px-3 rounded-xl border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                      paymentMethod === 'boleto'
                        ? 'border-blue-500 bg-blue-950/30 text-blue-400 font-bold'
                        : 'border-[#1E2534] text-slate-400 hover:border-slate-500/40'
                    }`}
                  >
                    <FileText size={18} />
                    <span className="text-[11px] leading-tight">Boleto Bancário</span>
                  </button>
                </div>

                {/* CONTEÚDO PIX */}
                {paymentMethod === 'pix' && (
                  <div className="p-4 sm:p-5 bg-[#151A24] rounded-xl border border-[#1E2534] space-y-4">
                    <div className="flex flex-col sm:flex-row items-center gap-5">
                      {/* QR Code */}
                      <div className="w-40 h-40 bg-white p-2.5 rounded-xl border-2 border-emerald-500/40 shadow-lg flex items-center justify-center shrink-0">
                        <img
                          src={`https://api.qrserver.com/v1/create-qr-code/?size=250x250&margin=4&data=${encodeURIComponent(activePlanObj.code)}`}
                          alt="QR Code PIX Mercado Pago"
                          className="w-full h-full object-contain"
                        />
                      </div>

                      {/* Instruções */}
                      <div className="space-y-2 flex-1 text-center sm:text-left">
                        <div className="text-xs font-bold text-white flex items-center justify-center sm:justify-start gap-1">
                          <CheckCircle2 size={14} className="text-emerald-400" />
                          <span>Como pagar via PIX:</span>
                        </div>
                        <ol className="text-[11px] text-slate-400 space-y-1 list-decimal list-inside leading-relaxed">
                          <li>Abra o aplicativo do seu banco (qualquer banco com PIX)</li>
                          <li>Escolha <strong>Pagar com QR Code</strong> ou <strong>PIX Copia e Cola</strong></li>
                          <li>Confirme o valor de <strong className="text-white">{activePlanObj.formattedPrice}</strong> para <strong className="text-white">{activePlanObj.beneficiary}</strong></li>
                        </ol>
                        <div className="text-[10px] text-slate-500">
                          Beneficiário: <strong className="text-slate-300">{activePlanObj.beneficiary}</strong> ({activePlanObj.city})
                        </div>
                      </div>
                    </div>

                    {/* Copia e Cola */}
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-slate-400">
                        Código PIX Copia e Cola oficial:
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={activePlanObj.code}
                          className="w-full px-3 py-2 bg-[#090D15] border border-[#2A3348] rounded-lg text-[11px] font-mono text-slate-200 select-all outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleCopyPix(activePlanObj.code)}
                          className="px-3.5 py-2 bg-[#009EE3] hover:bg-[#0089c7] text-white text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95"
                        >
                          <Copy size={13} />
                          <span>{copiedPix ? 'Copiado!' : 'Copiar'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Checar Pagamento */}
                    <div className="pt-2 border-t border-[#1E2534] flex flex-col sm:flex-row items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping shrink-0" />
                        <span>Aguardando transferência de <strong className="text-white">{activePlanObj.formattedPrice}</strong></span>
                      </div>
                      <button
                        type="button"
                        disabled={checkingStatus}
                        onClick={handleChecarStatusManual}
                        className="w-full sm:w-auto px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw size={12} className={checkingStatus ? "animate-spin" : ""} />
                        <span>{checkingStatus ? 'Consultando...' : 'Checar pagamento agora'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* CONTEÚDO CARTÃO (Processado exclusivamente via Checkout Oficial Mercado Pago) */}
                {paymentMethod === 'cartao' && (
                  <div className="p-4 sm:p-5 bg-[#151A24] rounded-xl border border-[#1E2534] space-y-4 text-center">
                    <div className="w-12 h-12 rounded-2xl bg-[#009EE3]/15 text-[#38bdf8] flex items-center justify-center mx-auto">
                      <CreditCard size={24} />
                    </div>
                    <div className="space-y-1.5">
                      <h4 className="text-sm font-bold text-white">Pagamento com Cartão de Crédito ou Débito</h4>
                      <p className="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
                        Por segurança PCI-DSS, os dados do seu cartão são inseridos diretamente no ambiente criptografado do <strong>Mercado Pago</strong> (crédito em até 12x ou débito imediato).
                      </p>
                    </div>
                    {!isAuthenticated ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCheckoutPlan(null);
                          onGoToLogin(activePlanObj.id);
                        }}
                        className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-blue-500/20"
                      >
                        <Lock size={14} />
                        <span>Entrar ou criar conta para assinar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={loadingMpCheckout}
                        onClick={() => handleMercadoPagoCheckout(activePlanObj)}
                        className="w-full py-3 bg-[#009EE3] hover:bg-[#0089c7] text-white font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-[#009EE3]/25 disabled:opacity-50"
                      >
                        {loadingMpCheckout ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <>
                            <ExternalLink size={14} />
                            <span>Pagar {activePlanObj.formattedPrice} no Checkout Oficial do Mercado Pago</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {/* CONTEÚDO BOLETO */}
                {paymentMethod === 'boleto' && (
                  <div className="p-4 sm:p-5 bg-[#151A24] rounded-xl border border-[#1E2534] text-center space-y-3">
                    <FileText size={36} className="text-slate-400 mx-auto" />
                    <p className="text-xs text-slate-300 max-w-sm mx-auto">
                      Gere o boleto bancário oficial registrado com vencimento para 3 dias úteis através do Mercado Pago.
                    </p>
                    <button
                      type="button"
                      disabled={loadingMpCheckout}
                      onClick={() => handleMercadoPagoCheckout(activePlanObj)}
                      className="px-5 py-2.5 bg-[#009EE3] hover:bg-[#0089c7] text-white font-bold rounded-xl text-xs transition-all inline-flex items-center gap-2 cursor-pointer shadow-md"
                    >
                      {loadingMpCheckout ? <Loader2 size={14} className="animate-spin" /> : <ExternalLink size={14} />}
                      <span>Emitir Boleto no Mercado Pago</span>
                    </button>
                  </div>
                )}
              </>
            )}

            {/* Alternar / Link para Login existente */}
            <div className="mt-4 pt-3 border-t border-[#1E2534] flex items-center justify-between text-xs text-slate-400">
              <button
                type="button"
                onClick={() => setSelectedCheckoutPlan(null)}
                className="hover:text-white transition-colors cursor-pointer flex items-center gap-1"
              >
                <ArrowLeft size={13} />
                <span>Escolher outro plano</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedCheckoutPlan(null);
                  onGoToLogin(selectedCheckoutPlan);
                }}
                className="text-blue-400 hover:text-blue-300 underline cursor-pointer"
              >
                Já tem conta? Fazer login
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          VIP MODAL (Acesso Escolar)
      ========================================================================= */}
      {showVipModal && (
        <div 
          id="vip-modal" 
          className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md" 
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowVipModal(false);
          }}
        >
          <div className="relative w-full max-w-md bg-[#10141D] border border-[#2A3348] rounded-2xl p-6 sm:p-7 shadow-2xl text-left">
            <button
              type="button"
              onClick={() => setShowVipModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5 transition-all cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="w-11 h-11 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center font-bold mb-4">
              <Key size={22} />
            </div>

            <h3 className="text-lg font-bold text-white mb-1.5">Acesso Escolar VIP</h3>
            <p className="text-xs text-slate-300 leading-relaxed mb-4">
              A Chave VIP libera planos institucionais concedidos por escolas e cursinhos parceiros do Gabarita. Se você recebeu um código, insira-o abaixo:
            </p>

            <div className="space-y-3">
              <input 
                type="text" 
                id="vip-codigo" 
                value={vipCodigo}
                onChange={(e) => setVipCodigo(e.target.value)}
                placeholder="Ex: ESCOLA-VEST-2026" 
                autoFocus
                className="w-full px-3.5 py-3 bg-[#090D15] border border-[#2A3348] rounded-xl text-white text-xs font-mono outline-none focus:border-blue-500 transition-all placeholder:text-slate-600"
              />

              <div className="flex gap-2 pt-1">
                <button 
                  type="button"
                  disabled={redeemingVip}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-bold transition-all shadow-md cursor-pointer active:scale-95 disabled:opacity-50" 
                  onClick={usarVip}
                >
                  {redeemingVip ? 'Validando...' : 'Validar Código VIP'}
                </button>
                <button 
                  type="button"
                  className="px-4 py-2.5 rounded-xl bg-[#151A24] hover:bg-[#1E2534] text-slate-400 hover:text-white text-xs font-semibold border border-[#2A3348] transition-all cursor-pointer" 
                  onClick={() => setShowVipModal(false)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* QUESTIONÁRIO DIAGNÓSTICO OBRIGATÓRIO (Com botão 'Já tenho uma conta') */}
      <PesquisaModal 
        isOpen={showPesquisaModal} 
        obrigatorio={true}
        onClose={() => setShowPesquisaModal(false)}
        onJaTenhoConta={() => {
          setShowPesquisaModal(false);
          onGoToLogin();
        }}
        onSuccess={() => {
          triggerToast('success', 'Diagnóstico concluído! Seja bem-vindo ao Gabarita.');
        }}
      />
    </div>
  );
};

export default LandingPublica;
