import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Check,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  Lock,
  Bell,
  Volume2,
  Sun,
  Moon,
  AlertTriangle,
  SlidersHorizontal,
  ArrowRight,
} from 'lucide-react';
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

type ConfigTab = 'geral' | 'senha';

export const ConfigModal: React.FC<ConfigModalProps> = ({
  isOpen,
  onClose,
  onToast,
  onOpenPrivacy,
}) => {
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<ConfigTab>('geral');
  const [notifications, setNotifications] = useState(true);
  const [completionSound, setCompletionSound] = useState(true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const currentUser = auth.currentUser;
  const hasPasswordProvider = Boolean(
    currentUser?.providerData?.some((p) => p.providerId === 'password')
  );

  const policy = useMemo(() => evaluatePasswordPolicy(newPassword), [newPassword]);
  const passwordsMatch = confirmNewPassword.length > 0 && newPassword === confirmNewPassword;
  const passwordsMismatch = confirmNewPassword.length > 0 && newPassword !== confirmNewPassword;

  useEffect(() => {
    const savedNotif = localStorage.getItem('vesthub_notif_pref');
    const savedSound = localStorage.getItem('vesthub_sound_pref');
    if (savedNotif !== null) setNotifications(savedNotif === 'true');
    if (savedSound !== null) setCompletionSound(savedSound === 'true');
  }, []);

  const resetPasswordFields = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setPasswordError('');
  };

  useEffect(() => {
    if (!isOpen) {
      resetPasswordFields();
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleSave = () => {
    localStorage.setItem('vesthub_notif_pref', String(notifications));
    localStorage.setItem('vesthub_sound_pref', String(completionSound));
    onClose();
    onToast('success', 'Configurações salvas!');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');

    if (!currentUser || !currentUser.email) {
      const msg = 'Entre novamente com sua conta para alterar a senha.';
      setPasswordError(msg);
      onToast('error', msg);
      return;
    }
    if (!currentPassword) {
      setPasswordError('Informe sua senha atual para confirmação.');
      return;
    }
    if (!policy.valid) {
      setPasswordError(
        policy.errorMessage ||
          'A nova senha deve ter no mínimo 8 caracteres, com letra maiúscula, minúscula, número e caractere especial.'
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('As senhas digitadas não coincidem.');
      return;
    }

    setChangingPassword(true);
    try {
      const fbPolicy = await validatePasswordWithFirebase(auth, newPassword);
      if (!fbPolicy.valid) {
        setPasswordError(fbPolicy.message || 'A senha não atende à política de segurança.');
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
      resetPasswordFields();
      onToast('success', 'Senha alterada com segurança! Sessões antigas foram invalidadas.');
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setPasswordError('A senha atual informada está incorreta.');
      } else if (code === 'auth/requires-recent-login') {
        setPasswordError('Por segurança, faça login novamente antes de trocar a senha.');
      } else if (code === 'auth/weak-password') {
        setPasswordError('Escolha uma senha mais forte atendendo a todos os requisitos.');
      } else if (code === 'auth/network-request-failed') {
        setPasswordError('Sem conexão com a internet. Verifique sua rede e tente novamente.');
      } else {
        setPasswordError('Não foi possível atualizar a senha agora. Tente novamente.');
      }
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="config-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[580px] max-h-[92dvh] bg-[var(--bg-modal)] rounded-2xl shadow-[0_24px_80px_-20px_rgba(0,0,0,0.85)] border border-[var(--border-light)] overflow-hidden flex flex-col"
          >
            {/* Faixa superior de destaque da identidade Gabarita */}
            <div
              aria-hidden="true"
              className="h-1 w-full bg-gradient-to-r from-[#1E3A8A] via-blue-500 to-sky-400 shrink-0"
            />

            {/* Header */}
            <div className="relative px-6 sm:px-7 pt-5 pb-4 border-b border-[var(--border-light)] shrink-0 overflow-hidden">
              <div
                aria-hidden="true"
                className="absolute -top-16 -right-12 w-44 h-44 rounded-full bg-blue-600/12 blur-3xl pointer-events-none"
              />
              <div className="relative flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-[#1E293B] to-[#0A0E17] border border-blue-500/35 shadow-[0_0_20px_rgba(59,130,246,0.25)] flex items-center justify-center shrink-0">
                    {activeTab === 'senha' ? (
                      <KeyRound size={18} className="text-sky-400" />
                    ) : (
                      <SlidersHorizontal size={18} className="text-sky-400" />
                    )}
                  </div>
                  <div>
                    <h2
                      id="config-modal-title"
                      className="font-display text-lg sm:text-xl font-bold text-[var(--text-main)] leading-tight"
                    >
                      Configurações
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      {activeTab === 'senha'
                        ? 'Proteja sua conta com uma senha forte'
                        : 'Personalize sua experiência no Gabarita'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar configurações"
                  className="w-9 h-9 rounded-xl bg-[var(--bg-hover)] border border-[var(--border-light)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-blue-500/40 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X size={17} />
                </button>
              </div>

              {/* Abas */}
              <div
                role="tablist"
                aria-label="Seções de configuração"
                className="relative mt-4 grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'geral'}
                  onClick={() => setActiveTab('geral')}
                  className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'geral'
                      ? 'bg-gradient-to-r from-[#1E3A8A] to-blue-600 text-white shadow-md shadow-blue-900/35'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <SlidersHorizontal size={13} />
                  <span>Geral</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'senha'}
                  onClick={() => setActiveTab('senha')}
                  className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'senha'
                      ? 'bg-gradient-to-r from-[#1E3A8A] to-blue-600 text-white shadow-md shadow-blue-900/35'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <KeyRound size={13} />
                  <span>Alterar senha</span>
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-6 sm:p-7 overflow-y-auto flex-1">
              <AnimatePresence mode="wait">
                {activeTab === 'geral' ? (
                  <motion.div
                    key="tab-geral"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.18 }}
                    className="space-y-3"
                  >
                    {/* Notificações */}
                    <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] hover:border-blue-500/30 transition-colors">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-500 dark:text-sky-400 shrink-0">
                          <Bell size={16} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--text-main)]">
                            Notificações
                          </div>
                          <div className="text-xs text-[var(--text-muted)] mt-0.5">
                            Receber lembretes de estudo
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={notifications}
                        aria-label="Ativar notificações"
                        onClick={() => setNotifications(!notifications)}
                        className={`w-11 h-6 rounded-full p-0.5 cursor-pointer transition-colors duration-200 ease-in-out relative shrink-0 ${
                          notifications
                            ? 'bg-gradient-to-r from-[#1E3A8A] to-blue-500'
                            : 'bg-[var(--border-color)]'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-white transition-transform duration-200 ease-in-out shadow-sm ${
                            notifications ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Tema Claro / Escuro */}
                    <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] hover:border-blue-500/30 transition-colors">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-500 dark:text-sky-400 shrink-0">
                          {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--text-main)]">
                            Tema da interface
                          </div>
                          <div className="text-xs text-[var(--text-muted)] mt-0.5">
                            {theme === 'dark' ? 'Modo escuro ativado' : 'Modo claro ativado'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={toggleTheme}
                        className="px-3.5 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] cursor-pointer hover:border-blue-500/60 transition-colors shrink-0"
                      >
                        {theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
                      </button>
                    </div>

                    {/* Som ao concluir simulado */}
                    <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] hover:border-blue-500/30 transition-colors">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-blue-500/12 border border-blue-500/25 flex items-center justify-center text-blue-500 dark:text-sky-400 shrink-0">
                          <Volume2 size={16} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--text-main)]">
                            Som ao concluir simulado
                          </div>
                          <div className="text-xs text-[var(--text-muted)] mt-0.5">
                            Toca um aviso sonoro ao finalizar
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={completionSound}
                        aria-label="Ativar som ao concluir simulado"
                        onClick={() => setCompletionSound(!completionSound)}
                        className={`w-11 h-6 rounded-full p-0.5 cursor-pointer transition-colors duration-200 ease-in-out relative shrink-0 ${
                          completionSound
                            ? 'bg-gradient-to-r from-[#1E3A8A] to-blue-500'
                            : 'bg-[var(--border-color)]'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-white transition-transform duration-200 ease-in-out shadow-sm ${
                            completionSound ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Atalho rápido para segurança */}
                    <button
                      type="button"
                      onClick={() => setActiveTab('senha')}
                      className="w-full flex items-center justify-between gap-4 p-4 rounded-xl bg-gradient-to-r from-blue-600/10 via-blue-500/5 to-transparent border border-blue-500/25 hover:border-blue-400/50 transition-all cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-blue-500/15 border border-blue-400/30 flex items-center justify-center text-blue-500 dark:text-sky-400 shrink-0">
                          <KeyRound size={16} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--text-main)]">
                            Segurança e senha
                          </div>
                          <div className="text-xs text-[var(--text-muted)] mt-0.5">
                            {hasPasswordProvider
                              ? 'Atualize sua senha e invalide sessões antigas'
                              : 'Conta vinculada ao login Google'}
                          </div>
                        </div>
                      </div>
                      <ArrowRight size={16} className="text-blue-400 shrink-0" />
                    </button>

                    {/* Privacidade e LGPD */}
                    {onOpenPrivacy && (
                      <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] hover:border-blue-500/30 transition-colors">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-500 shrink-0">
                            <ShieldCheck size={16} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[var(--text-main)]">
                              Privacidade, dados e LGPD
                            </div>
                            <div className="text-xs text-[var(--text-muted)] mt-0.5">
                              Exportar dados, encerrar sessões ou excluir conta
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenPrivacy();
                          }}
                          className="px-3.5 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] cursor-pointer hover:border-emerald-500/50 transition-colors shrink-0"
                        >
                          Gerenciar
                        </button>
                      </div>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="tab-senha"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.18 }}
                  >
                    {!hasPasswordProvider ? (
                      <div className="p-6 rounded-2xl bg-[var(--bg-main)] border border-blue-500/25 text-center space-y-3">
                        <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-blue-500/20 to-sky-500/10 border border-blue-400/30 flex items-center justify-center text-blue-500 dark:text-sky-400 shadow-[0_0_24px_rgba(59,130,246,0.2)]">
                          <ShieldCheck size={26} />
                        </div>
                        <h3 className="font-display text-lg font-bold text-[var(--text-main)]">
                          Acesso protegido pelo Google
                        </h3>
                        <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed max-w-sm mx-auto">
                          Sua conta entra usando login federado Google. Por isso, sua senha e a verificação em duas etapas são gerenciadas diretamente na sua conta Google.
                        </p>
                      </div>
                    ) : (
                      <form onSubmit={handleChangePassword} noValidate className="space-y-4">
                        <div className="p-3.5 rounded-xl bg-gradient-to-r from-[#1E3A8A]/20 via-blue-500/10 to-transparent border border-blue-500/25 flex items-start gap-3">
                          <div className="w-8 h-8 rounded-lg bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-500 dark:text-sky-400 shrink-0 mt-0.5">
                            <ShieldCheck size={15} />
                          </div>
                          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                            Para sua segurança, confirme sua senha atual. Ao atualizar, sessões abertas em outros dispositivos serão encerradas automaticamente.
                          </p>
                        </div>

                        {/* Senha atual */}
                        <div>
                          <label
                            htmlFor="cfg-current-password"
                            className="block text-xs font-bold text-[var(--text-main)] mb-1.5 uppercase tracking-wider"
                          >
                            Senha atual
                          </label>
                          <div className="relative">
                            <Lock
                              aria-hidden="true"
                              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-label)] w-4 h-4 pointer-events-none"
                            />
                            <input
                              id="cfg-current-password"
                              type={showCurrentPassword ? 'text' : 'password'}
                              value={currentPassword}
                              onChange={(e) => {
                                setCurrentPassword(e.target.value);
                                if (passwordError) setPasswordError('');
                              }}
                              placeholder="Digite sua senha atual"
                              autoComplete="current-password"
                              className="w-full py-3 pl-10 pr-11 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.2)] text-sm text-[var(--text-main)] placeholder:text-[var(--text-label)] outline-none transition-all"
                            />
                            <button
                              type="button"
                              onClick={() => setShowCurrentPassword((v) => !v)}
                              aria-label={showCurrentPassword ? 'Ocultar senha atual' : 'Mostrar senha atual'}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--text-label)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                            >
                              {showCurrentPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>

                        {/* Nova senha */}
                        <div>
                          <label
                            htmlFor="cfg-new-password"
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
                              id="cfg-new-password"
                              type={showNewPassword ? 'text' : 'password'}
                              value={newPassword}
                              onChange={(e) => {
                                setNewPassword(e.target.value);
                                if (passwordError) setPasswordError('');
                              }}
                              placeholder="Crie uma nova senha forte"
                              autoComplete="new-password"
                              className="w-full py-3 pl-10 pr-11 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.2)] text-sm text-[var(--text-main)] placeholder:text-[var(--text-label)] outline-none transition-all"
                            />
                            <button
                              type="button"
                              onClick={() => setShowNewPassword((v) => !v)}
                              aria-label={showNewPassword ? 'Ocultar nova senha' : 'Mostrar nova senha'}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[var(--text-label)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                            >
                              {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>

                          {/* Barra de força e checklist */}
                          <div className="mt-2.5 p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] space-y-2.5" aria-live="polite">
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
                            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5" aria-label="Requisitos da senha">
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
                                        : 'border-[var(--border-color)]'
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
                            htmlFor="cfg-confirm-password"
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
                              id="cfg-confirm-password"
                              type={showConfirmPassword ? 'text' : 'password'}
                              value={confirmNewPassword}
                              onChange={(e) => {
                                setConfirmNewPassword(e.target.value);
                                if (passwordError) setPasswordError('');
                              }}
                              placeholder="Digite a nova senha novamente"
                              autoComplete="new-password"
                              className={`w-full py-3 pl-10 pr-11 rounded-xl border bg-[var(--bg-main)] text-sm text-[var(--text-main)] placeholder:text-[var(--text-label)] outline-none transition-all ${
                                passwordsMismatch
                                  ? 'border-red-500 focus:border-red-500 focus:shadow-[0_0_0_3px_rgba(239,68,68,0.18)]'
                                  : passwordsMatch
                                  ? 'border-emerald-500/70 focus:border-emerald-500 focus:shadow-[0_0_0_3px_rgba(16,185,129,0.18)]'
                                  : 'border-[var(--border-color)] focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(59,130,246,0.2)]'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => setShowConfirmPassword((v) => !v)}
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

                        {passwordError && (
                          <div
                            role="alert"
                            className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300 flex items-start gap-2 leading-relaxed"
                          >
                            <AlertTriangle size={15} className="shrink-0 mt-0.5 text-red-500" />
                            <span>{passwordError}</span>
                          </div>
                        )}

                        <motion.button
                          whileTap={{ scale: 0.985 }}
                          type="submit"
                          disabled={changingPassword}
                          className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#1E3A8A] via-blue-600 to-sky-600 hover:from-blue-800 hover:via-blue-500 hover:to-sky-500 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          {changingPassword ? (
                            <>
                              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                              <span>Atualizando senha...</span>
                            </>
                          ) : (
                            <>
                              <KeyRound size={15} />
                              <span>Alterar minha senha</span>
                            </>
                          )}
                        </motion.button>
                      </form>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Footer */}
            <div className="px-6 sm:px-7 py-4 border-t border-[var(--border-light)] flex items-center justify-end gap-3 bg-[var(--bg-card)] shrink-0">
              {activeTab === 'geral' ? (
                <>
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
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#1E3A8A] to-blue-600 hover:from-blue-800 hover:to-blue-500 text-white text-sm font-bold transition-all shadow-md shadow-blue-900/35 inline-flex items-center gap-2 cursor-pointer"
                  >
                    <span>Salvar</span>
                    <Check size={16} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl border border-[var(--border-light)] bg-[var(--bg-hover)] hover:bg-[var(--border-light)] text-[var(--text-main)] text-sm font-semibold transition-all cursor-pointer"
                >
                  Fechar
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default ConfigModal;
