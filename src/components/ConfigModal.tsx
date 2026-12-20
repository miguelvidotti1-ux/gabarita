import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Check, ShieldCheck, KeyRound, Eye, EyeOff } from 'lucide-react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { auth } from '../firebase';
import { authFetch } from '../utils/authFetch';
import { useTheme } from '../hooks/useTheme';
import { evaluatePasswordPolicy, validatePasswordWithFirebase } from '../utils/passwordPolicy';

interface ConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
  onOpenPrivacy?: () => void;
}

export const ConfigModal: React.FC<ConfigModalProps> = ({ isOpen, onClose, onToast, onOpenPrivacy }) => {
  const { theme, toggleTheme } = useTheme();
  const [notifications, setNotifications] = useState(true);
  const [completionSound, setCompletionSound] = useState(true);

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const currentUser = auth.currentUser;
  const hasPasswordProvider = Boolean(
    currentUser?.providerData?.some((p) => p.providerId === 'password')
  );

  useEffect(() => {
    const savedNotif = localStorage.getItem('vesthub_notif_pref');
    const savedSound = localStorage.getItem('vesthub_sound_pref');
    if (savedNotif !== null) setNotifications(savedNotif === 'true');
    if (savedSound !== null) setCompletionSound(savedSound === 'true');
  }, []);

  const handleSave = () => {
    localStorage.setItem('vesthub_notif_pref', String(notifications));
    localStorage.setItem('vesthub_sound_pref', String(completionSound));
    onClose();
    onToast('success', 'Configurações salvas!');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !currentUser.email) {
      onToast('error', 'Entre novamente com sua conta para alterar a senha.');
      return;
    }
    if (!currentPassword) {
      onToast('error', 'Informe sua senha atual para confirmação.');
      return;
    }
    const policy = evaluatePasswordPolicy(newPassword);
    if (!policy.valid) {
      onToast(
        'error',
        policy.errorMessage ||
          'A nova senha deve ter no mínimo 8 caracteres, com letra maiúscula, minúscula, número e caractere especial.'
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onToast('error', 'A confirmação da nova senha não coincide.');
      return;
    }

    setChangingPassword(true);
    try {
      const fbPolicy = await validatePasswordWithFirebase(auth, newPassword);
      if (!fbPolicy.valid) {
        onToast('error', fbPolicy.message || 'A senha não atende à política de segurança.');
        setChangingPassword(false);
        return;
      }
      const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
      await reauthenticateWithCredential(currentUser, credential);
      await updatePassword(currentUser, newPassword);
      await authFetch('/api/auth/logout-all', { method: 'POST' }).catch(() => {});
      await authFetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lembrar: true }),
      }).catch(() => {});
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowPasswordForm(false);
      onToast('success', 'Senha alterada com segurança! Sessões antigas foram invalidadas.');
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        onToast('error', 'A senha atual informada está incorreta.');
      } else if (code === 'auth/requires-recent-login') {
        onToast('error', 'Por segurança, faça login novamente antes de trocar a senha.');
      } else {
        onToast('error', 'Não foi possível atualizar a senha agora.');
      }
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--bg-overlay)] backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 15 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[600px] max-h-[90vh] bg-[var(--bg-modal)] rounded-2xl shadow-2xl border border-[var(--border-light)] overflow-hidden flex flex-col"
          >
            {/* Header */}
            <div className="px-7 py-5 border-b border-[var(--border-light)] flex items-center justify-between shrink-0">
              <h2 className="text-xl font-bold text-[var(--text-main)]">
                Configurações
              </h2>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--border-light)] flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-7 space-y-5 overflow-y-auto">
              {/* Notificações */}
              <div className="flex items-center justify-between py-3.5 border-b border-[var(--border-light)]">
                <div>
                  <div className="text-sm font-semibold text-[var(--text-main)]">
                    Notificações
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-0.5">
                    Receber lembretes de estudo
                  </div>
                </div>
                <div
                  onClick={() => setNotifications(!notifications)}
                  className={`w-11 h-6 rounded-full p-0.5 cursor-pointer transition-colors duration-200 ease-in-out relative shrink-0 ${
                    notifications ? 'bg-[var(--primary)]' : 'bg-[var(--border-color)]'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform duration-200 ease-in-out shadow-sm ${
                      notifications ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </div>
              </div>

              {/* Tema Claro / Escuro */}
              <div className="flex items-center justify-between py-3.5 border-b border-[var(--border-light)]">
                <div>
                  <div className="text-sm font-semibold text-[var(--text-main)]">
                    Tema da interface
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-0.5">
                    {theme === 'dark' ? 'Modo escuro ativado' : 'Modo claro ativado'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="px-3.5 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-main)] cursor-pointer hover:border-blue-500 transition-colors"
                >
                  {theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
                </button>
              </div>

              {/* Som ao concluir simulado */}
              <div className="flex items-center justify-between py-3.5 border-b border-[var(--border-light)]">
                <div>
                  <div className="text-sm font-semibold text-[var(--text-main)]">
                    Som ao concluir simulado
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-0.5">
                    Toca um som ao finalizar
                  </div>
                </div>
                <div
                  onClick={() => setCompletionSound(!completionSound)}
                  className={`w-11 h-6 rounded-full p-0.5 cursor-pointer transition-colors duration-200 ease-in-out relative shrink-0 ${
                    completionSound ? 'bg-[var(--primary)]' : 'bg-[var(--border-color)]'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white transition-transform duration-200 ease-in-out shadow-sm ${
                      completionSound ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </div>
              </div>

              {/* Alteração segura de senha */}
              <div className="py-3.5 border-b border-[var(--border-light)] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-main)]">
                      Segurança e Senha
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">
                      {hasPasswordProvider
                        ? 'Altere sua senha exigindo confirmação da senha atual'
                        : 'Sua conta utiliza acesso federado Google (gerenciada pelo provedor)'}
                    </div>
                  </div>
                  {hasPasswordProvider && (
                    <button
                      type="button"
                      onClick={() => setShowPasswordForm((prev) => !prev)}
                      className="px-3.5 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-main)] cursor-pointer hover:border-blue-500 transition-colors inline-flex items-center gap-1.5 shrink-0"
                    >
                      <KeyRound size={14} className="text-blue-400" />
                      <span>{showPasswordForm ? 'Fechar' : 'Alterar Senha'}</span>
                    </button>
                  )}
                </div>

                {hasPasswordProvider && showPasswordForm && (
                  <form onSubmit={handleChangePassword} className="p-4 rounded-xl bg-[var(--bg-hover)] border border-[var(--border-light)] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[var(--text-main)]">Atualizar senha da conta</span>
                      <button
                        type="button"
                        onClick={() => setShowPasswords((v) => !v)}
                        className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {showPasswords ? <EyeOff size={13} /> : <Eye size={13} />}
                        <span>{showPasswords ? 'Ocultar' : 'Mostrar'}</span>
                      </button>
                    </div>
                    <input
                      type={showPasswords ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Senha atual"
                      autoComplete="current-password"
                      className="w-full px-3.5 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-input,var(--bg-card))] text-xs text-[var(--text-main)] outline-none"
                    />
                    <input
                      type={showPasswords ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Nova senha (mín. 8 caracteres, maiúsc., minúsc., número e especial)"
                      autoComplete="new-password"
                      className="w-full px-3.5 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-input,var(--bg-card))] text-xs text-[var(--text-main)] outline-none"
                    />
                    <input
                      type={showPasswords ? 'text' : 'password'}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Confirme a nova senha"
                      autoComplete="new-password"
                      className="w-full px-3.5 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-input,var(--bg-card))] text-xs text-[var(--text-main)] outline-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={changingPassword}
                        className="px-4 py-2 rounded-lg bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {changingPassword ? 'Atualizando...' : 'Confirmar nova senha'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Privacidade e LGPD */}
              {onOpenPrivacy && (
                <div className="flex items-center justify-between py-3.5">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-main)]">
                      Privacidade, Dados e LGPD
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">
                      Exportar dados, encerrar sessões ou excluir conta
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPrivacy();
                    }}
                    className="px-3.5 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-main)] cursor-pointer hover:border-blue-500 transition-colors inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck size={14} className="text-blue-400" />
                    <span>Gerenciar</span>
                  </button>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-7 py-5 border-t border-[var(--border-light)] flex items-center justify-end gap-3 bg-[var(--bg-card)] shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl border border-[var(--border-light)] bg-[var(--bg-hover)] hover:bg-[var(--border-light)] text-[var(--text-main)] text-sm font-semibold transition-all cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="px-6 py-2.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-sm font-semibold transition-all shadow-md shadow-[var(--shadow-primary)] inline-flex items-center gap-2 cursor-pointer"
              >
                <span>Salvar</span>
                <Check size={16} />
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default ConfigModal;
