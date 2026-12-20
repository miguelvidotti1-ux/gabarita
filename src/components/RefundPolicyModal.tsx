import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, RefreshCw, ShieldCheck, HelpCircle } from 'lucide-react';

interface RefundPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RefundPolicyModal: React.FC<RefundPolicyModalProps> = ({ isOpen, onClose }) => {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        closeBtnRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[2700] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88vh] bg-[var(--bg-modal,#10141D)] border border-[var(--border-light,#1E2534)] rounded-2xl shadow-2xl overflow-hidden flex flex-col text-left"
          >
            <div className="px-6 py-4 border-b border-[var(--border-light,#1E2534)] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
                  <RefreshCw size={18} />
                </div>
                <div>
                  <h2 id="refund-modal-title" className="text-base sm:text-lg font-bold text-white">
                    Política de Reembolso e Arrependimento
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Direito de arrependimento (Art. 49 do CDC)
                  </p>
                </div>
              </div>
              <button
                type="button"
                ref={closeBtnRef}
                onClick={onClose}
                aria-label="Fechar política de reembolso"
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs text-slate-300 leading-relaxed">
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-white">Direito de Arrependimento (Art. 49 do CDC)</h3>
                <p className="text-slate-200 leading-relaxed">
                  Nas contratações online em que se aplica o art. 49 do Código de Defesa do Consumidor, você pode desistir em 7 dias a contar da assinatura ou do recebimento do produto ou serviço, conforme o caso, com devolução integral dos valores pagos. Isso não limita outros direitos previstos em lei.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-white">Como solicitar</h3>
                <p className="text-slate-300">
                  Para solicitar o reembolso, utilize o botão existente <strong>"Falar com o suporte"</strong> na tela de login. Solicitamos apenas as informações necessárias para localizar a compra. <strong>Nunca solicitamos dados do cartão de crédito ou senhas.</strong>
                </p>
              </section>
            </div>

            <div className="px-6 py-3 border-t border-[var(--border-light,#1E2534)] bg-black/20 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default RefundPolicyModal;
