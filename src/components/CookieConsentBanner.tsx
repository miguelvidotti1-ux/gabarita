import React, { useEffect, useState } from 'react';
import { Cookie, ShieldCheck, X } from 'lucide-react';

const CONSENT_KEY = 'gabarita_cookie_consent';

interface CookieConsentBannerProps {
  onOpenPrivacy?: () => void;
}

export const CookieConsentBanner: React.FC<CookieConsentBannerProps> = ({ onOpenPrivacy }) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(CONSENT_KEY);
      if (saved !== 'all' && saved !== 'essential') {
        setVisible(true);
      }
    } catch {
      setVisible(true);
    }

    const handleOpenCookies = () => setVisible(true);
    window.addEventListener('gabarita:abrir-cookies', handleOpenCookies);
    return () => window.removeEventListener('gabarita:abrir-cookies', handleOpenCookies);
  }, []);

  const handleChoice = (choice: 'all' | 'essential') => {
    try {
      localStorage.setItem(CONSENT_KEY, choice);
      localStorage.setItem('gabarita_cookie_consent_at', new Date().toISOString());
    } catch {
      // Ignore storage write errors
    }
    window.dispatchEvent(new CustomEvent('gabarita:cookie-consent', { detail: { choice } }));
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Preferências de cookies e privacidade"
      className="fixed bottom-4 left-4 right-4 sm:left-6 sm:right-auto sm:max-w-md z-[2200] bg-[#10141D]/95 border border-[#2A3348] rounded-2xl p-4 shadow-2xl backdrop-blur-xl text-left"
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <Cookie size={15} className="text-blue-400 shrink-0" />
          <span>Privacidade e Cookies (LGPD)</span>
        </div>
        <button
          type="button"
          onClick={() => handleChoice('essential')}
          aria-label="Manter apenas cookies essenciais"
          className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/5 cursor-pointer"
        >
          <X size={14} />
        </button>
      </div>

      <p className="text-[11px] text-slate-300 leading-relaxed mb-3">
        Utilizamos cookies essenciais para manter sua sessão protegida e, com sua permissão, métricas anônimas de navegação (Google Analytics).{' '}
        {onOpenPrivacy && (
          <button
            type="button"
            onClick={onOpenPrivacy}
            className="text-blue-400 hover:text-blue-300 underline font-semibold cursor-pointer"
          >
            Política de Privacidade
          </button>
        )}
      </p>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => handleChoice('essential')}
          className="flex-1 py-2 px-3 rounded-xl bg-[#1A2130] hover:bg-[#232B3C] text-slate-200 text-[11px] font-semibold border border-[#2A3348] transition-all cursor-pointer"
        >
          Apenas essenciais
        </button>
        <button
          type="button"
          onClick={() => handleChoice('all')}
          className="flex-1 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-md shadow-blue-600/20"
        >
          <ShieldCheck size={13} />
          <span>Aceitar todos</span>
        </button>
      </div>
    </div>
  );
};

export default CookieConsentBanner;
