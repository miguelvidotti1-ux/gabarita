import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  ShieldCheck,
  Download,
  Trash2,
  LogOut,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
} from 'lucide-react';
import { deleteUser } from 'firebase/auth';
import { auth } from '../firebase';
import { authFetch } from '../utils/authFetch';

interface PrivacyPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAuthenticated?: boolean;
  onAccountDeleted?: () => void;
  onLoggedOutAll?: () => void;
}

export const PrivacyPolicyModal: React.FC<PrivacyPolicyModalProps> = ({
  isOpen,
  onClose,
  isAuthenticated = false,
  onAccountDeleted,
  onLoggedOutAll,
}) => {
  const [exporting, setExporting] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleExportData = async () => {
    setExporting(true);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/privacy/export');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.erro || 'Faça login para exportar seus dados.');
      }
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gabarita-meus-dados-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMsg({ type: 'success', text: 'Seus dados foram exportados em formato JSON.' });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Erro ao exportar seus dados.' });
    } finally {
      setExporting(false);
    }
  };

  const handleLogoutAll = async () => {
    setLoggingOutAll(true);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/auth/logout-all', { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.erro || 'Não foi possível encerrar as sessões.');
      }
      setStatusMsg({ type: 'success', text: 'Todas as sessões ativas foram revogadas.' });
      setTimeout(() => {
        onClose();
        onLoggedOutAll?.();
      }, 900);
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Erro ao encerrar sessões.' });
    } finally {
      setLoggingOutAll(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'EXCLUIR') {
      setStatusMsg({ type: 'error', text: 'Digite EXCLUIR para confirmar a remoção definitiva.' });
      return;
    }
    setDeleting(true);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/privacy/account', { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.erro || 'Erro ao excluir dados da conta.');
      }
      if (auth.currentUser) {
        try {
          await deleteUser(auth.currentUser);
        } catch {
          // Firebase pode exigir reautenticação recente; dados do servidor já foram removidos
        }
      }
      try {
        localStorage.removeItem('vestibularpro_authenticated');
        localStorage.removeItem('vestibularpro_session_user');
        localStorage.removeItem('vestibularpro_auth_token');
        localStorage.removeItem('vestibularpro_active_plan');
        localStorage.removeItem('spotify_access_token');
        localStorage.removeItem('spotify_refresh_token');
      } catch {}
      setStatusMsg({ type: 'success', text: 'Conta e dados pessoais removidos conforme a LGPD.' });
      setTimeout(() => {
        setConfirmDelete(false);
        onClose();
        onAccountDeleted?.();
      }, 1100);
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Não foi possível concluir a exclusão.' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[2600] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-modal-title"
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
                <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center">
                  <ShieldCheck size={18} />
                </div>
                <div>
                  <h2 id="privacy-modal-title" className="text-base sm:text-lg font-bold text-white">
                    Privacidade, Termos e LGPD
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Transparência no tratamento de dados e direitos do titular (Lei nº 13.709/2018)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar política de privacidade"
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs text-slate-300 leading-relaxed">
              {statusMsg && (
                <div
                  className={`p-3 rounded-xl border flex items-center gap-2 text-xs font-medium ${
                    statusMsg.type === 'success'
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {statusMsg.type === 'success' ? (
                    <CheckCircle2 size={15} className="shrink-0" />
                  ) : (
                    <AlertTriangle size={15} className="shrink-0" />
                  )}
                  <span>{statusMsg.text}</span>
                </div>
              )}

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-white">1. Dados Coletados e Finalidade</h3>
                <p>
                  O <strong>Gabarita Vestibulares</strong> trata nome, e-mail, preferências de estudo, notas escolares/simulados, redações e histórico de conversas com o Tutor IA exclusivamente para executar os serviços educacionais contratados, personalizar seu cronograma e validar assinaturas via Mercado Pago.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-white">2. Bases Legais, Retenção e Segurança</h3>
                <p>
                  Os dados são armazenados com criptografia em trânsito (HTTPS/TLS), tokens de sessão assinados e controle estrito de acesso por usuário. Cookies analíticos opcionais (Google Analytics) só são ativados mediante consentimento explícito no banner de cookies. Dados fiscais/de pagamento são mantidos apenas pelo prazo legal aplicável.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-white">3. Seus Direitos (Art. 18 da LGPD)</h3>
                <p>
                  Você pode confirmar, acessar, corrigir, exportar em formato legível (JSON), revogar sessões ativas em todos os dispositivos ou solicitar a exclusão definitiva dos seus dados a qualquer momento.
                </p>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-white">4. Termos de uso do Gabarita</h3>
                <p>Use o Gabarita para estudar e acompanhar seu progresso. Proteja sua senha, use sua própria conta e envie apenas materiais que você tenha autorização para compartilhar. Evite incluir dados pessoais de terceiros nas redações.</p>
                <p>Correções por IA, notas e simulações são estimativas de estudo. Confira as regras e os resultados oficiais nos canais de cada banca. Para conhecer preços e períodos de acesso, consulte o plano antes de confirmar a assinatura.</p>
                <p>Para tirar dúvidas sobre sua conta ou seus dados, feche esta janela e use o botão de suporte pelo WhatsApp.</p>
              </section>

              {isAuthenticated ? (
                <div className="p-4 rounded-2xl bg-[#090D15] border border-[#1E2534] space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <Lock size={14} className="text-blue-400" />
                    <span>Controles da Sua Conta</span>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={handleExportData}
                      disabled={exporting}
                      className="px-3.5 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-200 font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                      <span>Exportar Meus Dados (JSON)</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleLogoutAll}
                      disabled={loggingOutAll}
                      className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {loggingOutAll ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />}
                      <span>Encerrar Todas as Sessões</span>
                    </button>

                    {!confirmDelete && (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 size={14} />
                        <span>Excluir Minha Conta</span>
                      </button>
                    )}
                  </div>

                  {confirmDelete && (
                    <div className="mt-3 p-3.5 rounded-xl bg-rose-950/30 border border-rose-500/40 space-y-2.5">
                      <p className="text-[11px] text-rose-200 font-semibold">
                        Esta ação remove permanentemente seus dados salvos no servidor e encerra seu acesso. Digite <code className="px-1 py-0.5 bg-black/40 rounded">EXCLUIR</code> para confirmar:
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={deleteConfirmText}
                          onChange={(e) => setDeleteConfirmText(e.target.value)}
                          placeholder="Digite EXCLUIR"
                          className="flex-1 px-3 py-2 rounded-lg bg-[#090D15] border border-rose-500/40 text-white text-xs outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleDeleteAccount}
                          disabled={deleting}
                          className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                        >
                          {deleting ? 'Excluindo...' : 'Confirmar Exclusão'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDelete(false);
                            setDeleteConfirmText('');
                          }}
                          className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-semibold cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 text-[11px] text-slate-400">
                  Faça login na plataforma para exportar seus dados pessoais em JSON, encerrar sessões em outros dispositivos ou solicitar exclusão automática da conta.
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default PrivacyPolicyModal;
