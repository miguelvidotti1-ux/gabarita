import * as React from 'react';
import {
  ShieldCheck,
  Users,
  CreditCard,
  KeyRound,
  Activity,
  Lock,
  Unlock,
  Mail,
  RefreshCw,
  Search,
  AlertTriangle,
  CheckCircle2,
  Database,
  Trash2,
  Plus,
  FileWarning,
  ShieldAlert,
  Clock,
} from 'lucide-react';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { authFetch } from '../utils/authFetch';

interface AdminPanelProps {
  currentUser: any;
  twoFactorConfigured?: boolean;
}

interface FirestoreUserItem {
  uid: string;
  nome: string;
  email: string;
  statusConta: 'ativo' | 'bloqueado' | 'suspenso';
  role: string;
  emailVerificado: boolean;
  dataCadastro: string;
  ultimoAcesso: string;
  objetivoVestibular?: string;
}

interface FirestoreSubscriptionItem {
  uid: string;
  plano: string;
  status: string;
  inicio?: string;
  vencimento?: string;
  pagamentoConfirmado?: boolean;
  provider?: string;
}

interface FirestoreAdminLogItem {
  id: string;
  adminUid: string;
  adminEmail?: string;
  acao: string;
  alvoUid?: string;
  detalhes?: string;
  criadoEm: string;
}

interface ConfirmModalState {
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'danger' | 'primary';
  onConfirm: () => Promise<void>;
}

export default function AdminPanel({ currentUser, twoFactorConfigured = false }: AdminPanelProps) {
  const [activeSection, setActiveSection] = React.useState<'visao' | 'usuarios' | 'assinaturas' | 'seguranca'>('visao');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Optional RFC 6238 TOTP gate
  const [needsTotp, setNeedsTotp] = React.useState(twoFactorConfigured);
  const [totpCode, setTotpCode] = React.useState('');
  const [totpVerified, setTotpVerified] = React.useState(!twoFactorConfigured);
  const [totpChecking, setTotpChecking] = React.useState(false);

  // Data stores
  const [overview, setOverview] = React.useState<any>(null);
  const [metrics, setMetrics] = React.useState<any>(null);
  const [auditLogs, setAuditLogs] = React.useState<any[]>([]);
  const [vipKeys, setVipKeys] = React.useState<{ fileKeys: string[]; envKeysCount: number; totalActive: number }>({
    fileKeys: [],
    envKeysCount: 0,
    totalActive: 0,
  });
  const [migrationSim, setMigrationSim] = React.useState<any>(null);

  const [firestoreUsers, setFirestoreUsers] = React.useState<FirestoreUserItem[]>([]);
  const [firestoreSubs, setFirestoreSubs] = React.useState<FirestoreSubscriptionItem[]>([]);
  const [firestoreLogs, setFirestoreLogs] = React.useState<FirestoreAdminLogItem[]>([]);

  // Filters & actions
  const [searchQuery, setSearchQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'todos' | 'ativo' | 'bloqueado' | 'assinante' | 'sem_plano'>('todos');
  const [newVipKey, setNewVipKey] = React.useState('');
  const [busyActionId, setBusyActionId] = React.useState<string | null>(null);
  const [confirmModal, setConfirmModal] = React.useState<ConfirmModalState | null>(null);

  const showToast = React.useCallback((type: 'success' | 'error', text: string) => {
    setToastMsg({ type, text });
    window.setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const adminFetch = React.useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers || {});
      if (totpCode.trim()) {
        headers.set('X-Admin-TOTP', totpCode.trim());
      }
      return authFetch(url, { ...init, headers });
    },
    [totpCode]
  );

  const recordAdminFirestoreLog = React.useCallback(
    async (acao: string, alvoUid?: string, detalhes?: string) => {
      const adminUid = auth.currentUser?.uid || currentUser?.uid;
      if (!adminUid) return;
      const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const payload: Record<string, string> = {
        adminUid,
        adminEmail: String(auth.currentUser?.email || currentUser?.email || '').slice(0, 256),
        acao: acao.slice(0, 128),
        criadoEm: new Date().toISOString(),
      };
      if (alvoUid) payload.alvoUid = alvoUid.slice(0, 128);
      if (detalhes) payload.detalhes = detalhes.slice(0, 1000);
      try {
        await setDoc(doc(db, 'adminLogs', logId), payload);
      } catch (err) {
        console.warn('Não foi possível gravar adminLogs no Firestore:', err);
      }
    },
    [currentUser]
  );

  const loadAllAdminData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      // 1. Load Firestore collections authorized for exclusive verified admin
      const [usersResult, subsResult, logsResult] = await Promise.allSettled([
        getDocs(query(collection(db, 'users'), limit(200))),
        getDocs(query(collection(db, 'subscriptions'), limit(200))),
        getDocs(query(collection(db, 'adminLogs'), orderBy('criadoEm', 'desc'), limit(80))),
      ]);

      if (usersResult.status === 'fulfilled') {
        const list: FirestoreUserItem[] = usersResult.value.docs.map((d) => {
          const data = d.data() as any;
          return {
            uid: data.uid || d.id,
            nome: data.nome || data.displayName || 'Estudante',
            email: data.email || '',
            statusConta: data.statusConta || 'ativo',
            role: data.role || 'user',
            emailVerificado: Boolean(data.emailVerificado),
            dataCadastro: data.dataCadastro || data.createdAt || '',
            ultimoAcesso: data.ultimoAcesso || data.updatedAt || '',
            objetivoVestibular: data.objetivoVestibular || '',
          };
        });
        setFirestoreUsers(list);
      }

      if (subsResult.status === 'fulfilled') {
        const sList: FirestoreSubscriptionItem[] = subsResult.value.docs.map((d) => {
          const data = d.data() as any;
          return {
            uid: data.uid || d.id,
            plano: data.plano || 'gratuito',
            status: data.status || 'pendente',
            inicio: data.inicio || '',
            vencimento: data.vencimento || '',
            pagamentoConfirmado: Boolean(data.pagamentoConfirmado),
            provider: data.provider || 'manual',
          };
        });
        setFirestoreSubs(sList);
      }

      if (logsResult.status === 'fulfilled') {
        const lList: FirestoreAdminLogItem[] = logsResult.value.docs.map((d) => {
          const data = d.data() as any;
          return {
            id: d.id,
            adminUid: data.adminUid || '',
            adminEmail: data.adminEmail || '',
            acao: data.acao || '',
            alvoUid: data.alvoUid || '',
            detalhes: data.detalhes || '',
            criadoEm: data.criadoEm || '',
          };
        });
        setFirestoreLogs(lList);
      }

      // 2. Load backend admin endpoints (guarded by requireAdmin + optional 2FA)
      const [ovRes, metRes, logRes, vipRes, simRes] = await Promise.all([
        adminFetch('/api/admin/overview'),
        adminFetch('/api/admin/metrics'),
        adminFetch('/api/admin/audit-logs?limit=100'),
        adminFetch('/api/admin/vip-keys'),
        adminFetch('/api/admin/migration-simulation'),
      ]);

      if (ovRes.status === 403) {
        const errBody = await ovRes.json().catch(() => ({}));
        if (errBody?.code === 'ADMIN_2FA_REQUIRED') {
          setNeedsTotp(true);
          setTotpVerified(false);
          setLoading(false);
          return;
        }
        setErrorMsg(errBody?.erro || 'Acesso administrativo recusado pelo servidor.');
        setLoading(false);
        return;
      }

      if (ovRes.ok) setOverview(await ovRes.json());
      if (metRes.ok) setMetrics(await metRes.json());
      if (logRes.ok) {
        const logJson = await logRes.json();
        setAuditLogs(Array.isArray(logJson?.logs) ? logJson.logs : []);
      }
      if (vipRes.ok) setVipKeys(await vipRes.json());
      if (simRes.ok) setMigrationSim(await simRes.json());
      setTotpVerified(true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao carregar o Painel Administrativo.');
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  React.useEffect(() => {
    if (!needsTotp || totpVerified) {
      loadAllAdminData();
    } else {
      setLoading(false);
    }
  }, [needsTotp, totpVerified, loadAllAdminData]);

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(totpCode.trim())) {
      showToast('error', 'Digite os 6 dígitos do código 2FA (TOTP).');
      return;
    }
    setTotpChecking(true);
    try {
      const res = await authFetch('/api/auth/admin/2fa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: totpCode.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.verified) {
        showToast('error', data?.erro || 'Código 2FA inválido.');
        return;
      }
      setTotpVerified(true);
      setNeedsTotp(false);
      await loadAllAdminData();
    } catch {
      showToast('error', 'Falha ao validar código 2FA.');
    } finally {
      setTotpChecking(false);
    }
  };

  // Merge Firestore subscriptions + server subscriptions by UID for user table
  const subByUid = React.useMemo(() => {
    const map = new Map<string, { plano: string; status: string; vencimento?: string }>();
    for (const s of overview?.subscriptions || []) {
      if (s?.uid) {
        map.set(s.uid, {
          plano: s.planId || 'pro',
          status: s.status === 'approved' ? 'ativo' : String(s.status || 'pendente'),
          vencimento: s.expiresAt,
        });
      }
    }
    for (const fsSub of firestoreSubs) {
      map.set(fsSub.uid, {
        plano: fsSub.plano,
        status: fsSub.status,
        vencimento: fsSub.vencimento,
      });
    }
    return map;
  }, [overview, firestoreSubs]);

  const filteredUsers = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return firestoreUsers.filter((u) => {
      const matchesSearch =
        !q ||
        u.nome.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q);
      if (!matchesSearch) return false;

      const sub = subByUid.get(u.uid);
      const isActiveSub =
        sub && sub.status === 'ativo' && (!sub.vencimento || new Date(sub.vencimento).getTime() > Date.now());

      if (statusFilter === 'ativo') return u.statusConta === 'ativo';
      if (statusFilter === 'bloqueado') return u.statusConta === 'bloqueado';
      if (statusFilter === 'assinante') return Boolean(isActiveSub);
      if (statusFilter === 'sem_plano') return !isActiveSub;
      return true;
    });
  }, [firestoreUsers, searchQuery, statusFilter, subByUid]);

  const handleToggleBlockUser = (target: FirestoreUserItem) => {
    if (target.uid === auth.currentUser?.uid || target.email.toLowerCase() === 'miguelvidotti1@gmail.com') {
      showToast('error', 'A conta do administrador exclusivo não pode ser bloqueada.');
      return;
    }

    const willBlock = target.statusConta !== 'bloqueado';
    setConfirmModal({
      title: willBlock ? 'Bloquear conta de usuário' : 'Desbloquear conta de usuário',
      description: willBlock
        ? `Tem certeza que deseja bloquear ${target.email || target.uid}? Todas as sessões ativas serão revogadas imediatamente e o acesso ao Firestore/API será impedido.`
        : `Deseja restaurar o acesso de ${target.email || target.uid}?`,
      confirmLabel: willBlock ? 'Confirmar Bloqueio' : 'Confirmar Desbloqueio',
      tone: willBlock ? 'danger' : 'primary',
      onConfirm: async () => {
        setBusyActionId(target.uid);
        try {
          const nextStatus = willBlock ? 'bloqueado' : 'ativo';
          await updateDoc(doc(db, 'users', target.uid), {
            statusConta: nextStatus,
            revokedBefore: willBlock ? Date.now() : 0,
            updatedAt: new Date().toISOString(),
          });

          await adminFetch('/api/admin/security/revoke-user', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              uid: target.uid,
              email: target.email,
              action: willBlock ? 'revoke_or_block' : 'unblock',
            }),
          });

          await recordAdminFirestoreLog(
            willBlock ? 'usuario_bloqueado' : 'usuario_desbloqueado',
            target.uid,
            `Status alterado para ${nextStatus}`
          );

          setFirestoreUsers((prev) =>
            prev.map((item) => (item.uid === target.uid ? { ...item, statusConta: nextStatus } : item))
          );
          showToast(
            'success',
            willBlock ? 'Conta bloqueada e sessões revogadas.' : 'Conta desbloqueada com sucesso.'
          );
        } catch (err: any) {
          showToast('error', err?.message || 'Erro ao atualizar status da conta.');
        } finally {
          setBusyActionId(null);
        }
      },
    });
  };

  const handleAdminPasswordReset = (target: FirestoreUserItem) => {
    if (!target.email) {
      showToast('error', 'Este usuário não possui e-mail cadastrado para redefinição.');
      return;
    }
    setConfirmModal({
      title: 'Enviar redefinição de senha',
      description: `Um e-mail oficial do Firebase Authentication será enviado para ${target.email} permitindo que o usuário defina uma nova senha.`,
      confirmLabel: 'Enviar e-mail de redefinição',
      tone: 'primary',
      onConfirm: async () => {
        setBusyActionId(target.uid);
        try {
          await sendPasswordResetEmail(auth, target.email);
          await recordAdminFirestoreLog(
            'redefinicao_senha_enviada',
            target.uid,
            'Solicitação oficial enviada via Firebase Authentication'
          );
          showToast('success', `E-mail de redefinição enviado para ${target.email}.`);
        } catch (err: any) {
          showToast('error', err?.message || 'Erro ao enviar e-mail de redefinição.');
        } finally {
          setBusyActionId(null);
        }
      },
    });
  };

  const handleAddVipKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newVipKey.trim().toUpperCase();
    if (!/^[A-Z0-9-]{6,32}$/.test(cleaned)) {
      showToast('error', 'Use de 6 a 32 caracteres (A-Z, 0-9 ou hífen).');
      return;
    }
    setBusyActionId('add_vip');
    try {
      const res = await adminFetch('/api/admin/vip-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chave: cleaned }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data?.erro || 'Não foi possível cadastrar a chave VIP.');
        return;
      }
      setNewVipKey('');
      setVipKeys((prev) => ({
        ...prev,
        fileKeys: data.fileKeys || prev.fileKeys,
        totalActive: (data.fileKeys?.length || 0) + prev.envKeysCount,
      }));
      await recordAdminFirestoreLog('chave_vip_adicionada', undefined, `Prefixo ${cleaned.slice(0, 4)}***`);
      showToast('success', 'Chave VIP cadastrada com segurança.');
    } catch {
      showToast('error', 'Erro de rede ao cadastrar chave VIP.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRemoveVipKey = (keyToRemove: string) => {
    setConfirmModal({
      title: 'Revogar chave VIP institucional',
      description: `A chave ${keyToRemove} deixará de aceitar novos resgates imediatamente.`,
      confirmLabel: 'Remover Chave',
      tone: 'danger',
      onConfirm: async () => {
        setBusyActionId(keyToRemove);
        try {
          const res = await adminFetch(`/api/admin/vip-keys/${encodeURIComponent(keyToRemove)}`, {
            method: 'DELETE',
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            showToast('error', data?.erro || 'Erro ao remover chave.');
            return;
          }
          setVipKeys((prev) => ({
            ...prev,
            fileKeys: data.fileKeys || prev.fileKeys.filter((k) => k !== keyToRemove),
            totalActive: (data.fileKeys?.length || 0) + prev.envKeysCount,
          }));
          await recordAdminFirestoreLog('chave_vip_removida', undefined, `Prefixo ${keyToRemove.slice(0, 4)}***`);
          showToast('success', 'Chave VIP removida.');
        } finally {
          setBusyActionId(null);
        }
      },
    });
  };

  if (needsTotp && !totpVerified) {
    return (
      <div className="max-w-md mx-auto my-12 p-7 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] shadow-xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-blue-600/15 text-blue-500 flex items-center justify-center">
            <ShieldCheck size={22} />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-[var(--text-main)]">Verificação 2FA do Administrador</h1>
            <p className="text-xs text-[var(--text-muted)]">Informe o código TOTP do seu aplicativo autenticador.</p>
          </div>
        </div>
        <form onSubmit={handleVerifyTotp} className="space-y-4">
          <div>
            <label htmlFor="admin-totp-input" className="block text-xs font-semibold text-[var(--text-muted)] mb-1.5">
              Código de 6 dígitos
            </label>
            <input
              id="admin-totp-input"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-full px-4 py-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] text-[var(--text-main)] text-center tracking-[0.35em] font-mono text-lg outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={totpChecking}
            className="w-full py-3 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white font-bold text-sm transition-colors disabled:opacity-60 cursor-pointer"
          >
            {totpChecking ? 'Validando...' : 'Desbloquear Painel Administrativo'}
          </button>
        </form>
      </div>
    );
  }

  const totalUsersCount = Math.max(firestoreUsers.length, overview?.serverUsersCount || 0);
  const activeSubsCount = overview?.activeSubscriptionsCount ?? metrics?.assinantes ?? 0;
  const expiredSubsCount = overview?.expiredSubscriptionsCount ?? 0;
  const blockedUsersCount = firestoreUsers.filter((u) => u.statusConta === 'bloqueado').length;

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)]">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-600/15 text-blue-500 flex items-center justify-center shrink-0">
            <ShieldCheck size={24} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-main)] tracking-tight">
                Painel Administrativo Gabarita
              </h1>
              <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/15 text-emerald-500">
                Admin Verificado
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">
              Gestão centralizada de contas Firebase, assinaturas, chaves VIP, auditoria de segurança e simulação de migração.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadAllAdminData}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--bg-hover)] hover:bg-[var(--border-light)] text-[var(--text-main)] text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          <span>Atualizar Dados</span>
        </button>
      </div>

      {toastMsg && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2.5 ${
            toastMsg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-500'
          }`}
        >
          {toastMsg.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span>{toastMsg.text}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-semibold flex items-center gap-2.5">
          <ShieldAlert size={18} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'visao', label: 'Visão Geral & KPIs', icon: Activity },
          { id: 'usuarios', label: `Usuários (${firestoreUsers.length})`, icon: Users },
          { id: 'assinaturas', label: 'Assinaturas & Chaves VIP', icon: CreditCard },
          { id: 'seguranca', label: 'Logs, Erros & Migração', icon: Database },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id as any)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--primary)] text-white shadow-sm'
                  : 'bg-[var(--bg-card)] border border-[var(--border-light)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              <Icon size={15} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Section: Visão Geral */}
      {activeSection === 'visao' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-1.5">
              <p className="text-xs font-semibold text-[var(--text-muted)]">Total de Usuários</p>
              <p className="text-2xl font-extrabold text-[var(--text-main)]">{totalUsersCount}</p>
              <p className="text-[11px] text-[var(--text-muted)]">{blockedUsersCount} bloqueado(s)</p>
            </div>
            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-1.5">
              <p className="text-xs font-semibold text-[var(--text-muted)]">Assinantes Ativos</p>
              <p className="text-2xl font-extrabold text-emerald-500">{activeSubsCount}</p>
              <p className="text-[11px] text-[var(--text-muted)]">{expiredSubsCount} vencida(s) / expirada(s)</p>
            </div>
            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-1.5">
              <p className="text-xs font-semibold text-[var(--text-muted)]">Receita Mensal Estimada</p>
              <p className="text-2xl font-extrabold text-[var(--text-main)]">
                R$ {(metrics?.receitaTotal ?? 0).toFixed(2).replace('.', ',')}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {overview?.paymentsCount ?? 0} pagamento(s) registrados
              </p>
            </div>
            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-1.5">
              <p className="text-xs font-semibold text-[var(--text-muted)]">Alertas de Segurança</p>
              <p className="text-2xl font-extrabold text-amber-500">{overview?.securityAlertsCount ?? 0}</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {metrics?.usuariosOnline ?? 0} online nos últimos 5 min
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-3">
              <h2 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                <Clock size={16} className="text-blue-500" />
                <span>Páginas Mais Acessadas</span>
              </h2>
              {metrics?.paginasMaisAcessadas?.length ? (
                <ul className="space-y-2 text-xs">
                  {metrics.paginasMaisAcessadas.slice(0, 6).map(([pagina, count]: [string, number]) => (
                    <li
                      key={pagina}
                      className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-[var(--bg-main)]"
                    >
                      <span className="font-semibold text-[var(--text-main)]">{pagina}</span>
                      <span className="text-[var(--text-muted)]">{count} acessos</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">Sem eventos de navegação registrados ainda.</p>
              )}
            </div>

            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-3">
              <h2 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                <FileWarning size={16} className="text-amber-500" />
                <span>Erros Recentes do Cliente</span>
              </h2>
              {overview?.clientErrors?.length ? (
                <ul className="space-y-2 text-xs max-h-60 overflow-y-auto">
                  {overview.clientErrors.slice(0, 8).map((errItem: any, idx: number) => (
                    <li key={idx} className="p-2.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-light)]">
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] mb-1">
                        <span>{errItem.source || 'client'}</span>
                        <span>{new Date(errItem.ts).toLocaleString('pt-BR')}</span>
                      </div>
                      <p className="text-[var(--text-main)] font-medium break-words">{errItem.message}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">Nenhum erro de execução capturado recentemente.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Section: Usuários */}
      {activeSection === 'usuarios' && (
        <div className="space-y-4 p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)]">
          <div className="flex flex-col md:flex-row gap-3 justify-between">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nome, e-mail ou UID..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] text-xs text-[var(--text-main)] outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['todos', 'Todos'],
                  ['ativo', 'Ativos'],
                  ['bloqueado', 'Bloqueados'],
                  ['assinante', 'Assinantes'],
                  ['sem_plano', 'Sem plano'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatusFilter(val)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                    statusFilter === val
                      ? 'bg-[var(--primary)] text-white'
                      : 'bg-[var(--bg-main)] border border-[var(--border-light)] text-[var(--text-muted)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-light)] text-[var(--text-muted)]">
                  <th className="py-3 pr-4 font-semibold">Usuário</th>
                  <th className="py-3 pr-4 font-semibold">Verificação</th>
                  <th className="py-3 pr-4 font-semibold">Assinatura</th>
                  <th className="py-3 pr-4 font-semibold">Status</th>
                  <th className="py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-light)]">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">
                      Nenhum usuário encontrado para os filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const sub = subByUid.get(u.uid);
                    const isSelfAdmin = u.email.toLowerCase() === 'miguelvidotti1@gmail.com';
                    return (
                      <tr key={u.uid} className="hover:bg-[var(--bg-hover)]/40">
                        <td className="py-3 pr-4">
                          <div className="font-bold text-[var(--text-main)]">{u.nome}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{u.email || u.uid}</div>
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              u.emailVerificado
                                ? 'bg-emerald-500/15 text-emerald-500'
                                : 'bg-amber-500/15 text-amber-500'
                            }`}
                          >
                            {u.emailVerificado ? 'Verificado' : 'Pendente'}
                          </span>
                        </td>
                        <td className="py-3 pr-4">
                          {sub ? (
                            <span className="font-semibold text-[var(--text-main)]">
                              {sub.plano} ({sub.status})
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">Gratuito / Sem plano</span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              u.statusConta === 'bloqueado'
                                ? 'bg-rose-500/15 text-rose-500'
                                : 'bg-blue-500/15 text-blue-500'
                            }`}
                          >
                            {u.statusConta}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyActionId === u.uid}
                              onClick={() => handleAdminPasswordReset(u)}
                              title="Enviar e-mail de redefinição de senha"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-light)] text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
                            >
                              <Mail size={13} />
                              <span>Redefinir senha</span>
                            </button>
                            {!isSelfAdmin && (
                              <button
                                type="button"
                                disabled={busyActionId === u.uid}
                                onClick={() => handleToggleBlockUser(u)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50 ${
                                  u.statusConta === 'bloqueado'
                                    ? 'bg-emerald-600/15 text-emerald-500 hover:bg-emerald-600/25'
                                    : 'bg-rose-600/15 text-rose-500 hover:bg-rose-600/25'
                                }`}
                              >
                                {u.statusConta === 'bloqueado' ? <Unlock size={13} /> : <Lock size={13} />}
                                <span>{u.statusConta === 'bloqueado' ? 'Desbloquear' : 'Bloquear'}</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Section: Assinaturas & Chaves VIP */}
      {activeSection === 'assinaturas' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                <KeyRound size={16} className="text-blue-500" />
                <span>Chaves VIP Institucionais</span>
              </h2>
              <span className="text-[11px] text-[var(--text-muted)]">
                {vipKeys.totalActive} ativa(s) ({vipKeys.envKeysCount} via ambiente)
              </span>
            </div>

            <form onSubmit={handleAddVipKey} className="flex gap-2">
              <input
                type="text"
                value={newVipKey}
                onChange={(e) => setNewVipKey(e.target.value.toUpperCase())}
                placeholder="EX: ESCOLA-PARCEIRA-2026"
                maxLength={32}
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] text-xs text-[var(--text-main)] font-mono outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={busyActionId === 'add_vip'}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <Plus size={14} />
                <span>Adicionar</span>
              </button>
            </form>

            {vipKeys.fileKeys.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Nenhuma chave cadastrada em arquivo local (`data/vip_keys.json`).
              </p>
            ) : (
              <ul className="space-y-2">
                {vipKeys.fileKeys.map((keyStr) => (
                  <li
                    key={keyStr}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] text-xs"
                  >
                    <span className="font-mono font-bold text-[var(--text-main)]">{keyStr}</span>
                    <button
                      type="button"
                      disabled={busyActionId === keyStr}
                      onClick={() => handleRemoveVipKey(keyStr)}
                      className="inline-flex items-center gap-1 text-rose-500 hover:text-rose-400 font-semibold cursor-pointer"
                    >
                      <Trash2 size={14} />
                      <span>Remover</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-4">
            <h2 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
              <CreditCard size={16} className="text-emerald-500" />
              <span>Assinaturas & Pagamentos Recentes</span>
            </h2>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {(overview?.subscriptions || []).length === 0 && firestoreSubs.length === 0 ? (
                <p className="text-[var(--text-muted)]">Nenhuma assinatura registrada até o momento.</p>
              ) : (
                <>
                  {(overview?.subscriptions || []).map((s: any, idx: number) => (
                    <div
                      key={`${s.uid}_${idx}`}
                      className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[var(--text-main)] truncate">{s.email || s.uid}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Plano: {s.planId} • Provedor: {s.provider}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-500 font-semibold shrink-0">
                        {s.status}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Section: Segurança, Logs & Simulação de Migração */}
      {activeSection === 'seguranca' && (
        <div className="space-y-6">
          {/* Migration Simulator Dry-Run Report */}
          <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                  <Database size={16} className="text-blue-500" />
                  <span>Simulação de Migração Legada (Modo Dry-Run)</span>
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Diagnóstico somente leitura sem alteração em contas ou dados reais.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-blue-500/15 text-blue-500 self-start">
                {migrationSim?.mode || 'simulation_dry_run'}
              </span>
            </div>

            {migrationSim ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)]">
                    <div className="text-[var(--text-muted)]">Credenciais JSON</div>
                    <div className="text-base font-extrabold text-[var(--text-main)]">
                      {migrationSim.totals?.legacyCredentialsCount ?? 0}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)]">
                    <div className="text-[var(--text-muted)]">Contas Planejadas</div>
                    <div className="text-base font-extrabold text-[var(--text-main)]">
                      {migrationSim.totals?.accountsPlanned ?? 0}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)]">
                    <div className="text-[var(--text-muted)]">Requerem Provisionamento</div>
                    <div className="text-base font-extrabold text-amber-500">
                      {migrationSim.totals?.requiresFirebaseAuthProvisionCount ?? 0}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-light)]">
                    <div className="text-[var(--text-muted)]">Conflitos Detectados</div>
                    <div className="text-base font-extrabold text-rose-500">
                      {migrationSim.totals?.conflictsCount ?? 0}
                    </div>
                  </div>
                </div>
                {Array.isArray(migrationSim.notes) && (
                  <ul className="list-disc pl-5 space-y-1 text-[var(--text-muted)]">
                    {migrationSim.notes.map((n: string, i: number) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">Relatório de simulação indisponível.</p>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-3">
              <h2 className="text-sm font-bold text-[var(--text-main)]">Auditoria do Servidor (Sanitizada)</h2>
              <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                {auditLogs.length === 0 ? (
                  <p className="text-[var(--text-muted)]">Nenhum evento de auditoria recente.</p>
                ) : (
                  auditLogs.slice(0, 40).map((log, i) => (
                    <div key={i} className="p-2.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-light)]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[var(--text-main)]">{log.event}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                            log.level === 'critical'
                              ? 'bg-rose-500/15 text-rose-500'
                              : log.level === 'warn'
                                ? 'bg-amber-500/15 text-amber-500'
                                : 'bg-blue-500/15 text-blue-500'
                          }`}
                        >
                          {log.level}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] mt-1">
                        Ator: {log.actor || 'anônimo'} • {log.method} {log.path} ({log.status ?? '-'})
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] space-y-3">
              <h2 className="text-sm font-bold text-[var(--text-main)]">Ações Administrativas Imutáveis (Firestore)</h2>
              <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                {firestoreLogs.length === 0 ? (
                  <p className="text-[var(--text-muted)]">Nenhuma ação administrativa registrada no Firestore.</p>
                ) : (
                  firestoreLogs.map((l) => (
                    <div key={l.id} className="p-2.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-light)]">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[var(--text-main)]">{l.acao}</span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {l.criadoEm ? new Date(l.criadoEm).toLocaleString('pt-BR') : ''}
                        </span>
                      </div>
                      {l.alvoUid && <p className="text-[11px] text-[var(--text-muted)]">Alvo: {l.alvoUid}</p>}
                      {l.detalhes && <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{l.detalhes}</p>}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-light)] shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-[var(--text-main)]">{confirmModal.title}</h3>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">{confirmModal.description}</p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-[var(--bg-hover)] text-[var(--text-main)] text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmModal.onConfirm;
                  setConfirmModal(null);
                  await fn();
                }}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  confirmModal.tone === 'danger' ? 'bg-rose-600 hover:bg-rose-500' : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
