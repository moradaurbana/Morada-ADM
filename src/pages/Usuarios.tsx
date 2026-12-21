import React, { useEffect, useState, useCallback } from 'react';
import {
  UserPlus,
  KeyRound,
  ShieldCheck,
  Power,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Copy,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { useAuth, type UserRole } from '../contexts/AuthContext';
import { PageHeader, DataModal, EmptyState, SkeletonTable } from '../components/ui';

interface AdminUserRecord {
  uid: string;
  email: string;
  nome: string;
  role: UserRole;
  ativo: boolean;
  disabledInAuth: boolean;
  emailVerified: boolean;
  createdAt: string;
  lastSignInTime: string | null;
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  operador: 'Operador',
  leitor: 'Leitor',
};

export default function Usuarios() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [resetModal, setResetModal] = useState<{ email: string; resetLink: string; emailSent: boolean } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formNome, setFormNome] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('operador');
  const [formAtivo, setFormAtivo] = useState(true);

  const getAuthHeader = async () => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Sessão expirada. Faça login novamente.');
    return { Authorization: `Bearer ${token}` };
  };

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAuthHeader();
      const resp = await fetch('/api/admin/users', { headers });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || 'Falha ao carregar usuários.');
      }
      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao carregar usuários.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setCreating(true);
    try {
      const headers = await getAuthHeader();
      const resp = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          nome: formNome.trim(),
          email: formEmail.trim().toLowerCase(),
          password: formPassword,
          role: formRole,
          ativo: formAtivo,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || 'Falha ao criar usuário.');
      }
      setCreateOpen(false);
      setFormNome('');
      setFormEmail('');
      setFormPassword('');
      setFormRole('operador');
      setFormAtivo(true);
      setFeedback({ type: 'success', text: `Usuário ${data?.user?.email || ''} criado com sucesso.` });
      await loadUsers();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao criar usuário.' });
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateUser = async (uid: string, patch: { role?: UserRole; ativo?: boolean }) => {
    setFeedback(null);
    setBusyUid(uid);
    try {
      const headers = await getAuthHeader();
      const resp = await fetch(`/api/admin/users/${encodeURIComponent(uid)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(patch),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || 'Falha ao atualizar usuário.');
      }
      setUsers((prev) => prev.map((u) => (u.uid === uid ? data.user : u)));
      setFeedback({ type: 'success', text: 'Permissões do usuário atualizadas.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao atualizar usuário.' });
    } finally {
      setBusyUid(null);
    }
  };

  const handleResetPassword = async (record: AdminUserRecord) => {
    setFeedback(null);
    setBusyUid(record.uid);
    try {
      const headers = await getAuthHeader();
      const resp = await fetch(`/api/admin/users/${encodeURIComponent(record.uid)}/reset-password`, {
        method: 'POST',
        headers,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || 'Falha ao gerar redefinição de senha.');
      }
      setResetModal({
        email: data.email || record.email,
        resetLink: data.resetLink || '',
        emailSent: Boolean(data.emailSent),
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao solicitar redefinição de senha.' });
    } finally {
      setBusyUid(null);
    }
  };

  const handleCopyLink = async () => {
    if (!resetModal?.resetLink) return;
    try {
      await navigator.clipboard.writeText(resetModal.resetLink);
      setFeedback({ type: 'success', text: 'Link de redefinição copiado para a área de transferência.' });
    } catch {
      setFeedback({ type: 'error', text: 'Não foi possível copiar automaticamente.' });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Usuários e Acessos"
        subtitle="Provisionamento restrito ao administrador (e-mail/senha)"
        count={users.length}
        countLabel="usuários"
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadUsers()}
              className="h-9 px-3 rounded-lg border border-gray-200 bg-white text-sm font-medium text-[#1E2732] hover:bg-gray-50 inline-flex items-center gap-2 transition-colors"
            >
              <RefreshCw size={15} />
              Atualizar
            </button>
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setCreateOpen(true);
              }}
              className="h-9 px-3.5 rounded-lg bg-[#F47B20] text-sm font-medium text-white hover:bg-[#e06a14] inline-flex items-center gap-2 transition-colors"
            >
              <UserPlus size={15} />
              Novo usuário
            </button>
          </>
        }
      />

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
          ) : (
            <AlertCircle size={17} className="mt-0.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {loading ? (
        <SkeletonTable rows={4} cols={5} />
      ) : users.length === 0 ? (
        <EmptyState
          title="Nenhum usuário encontrado"
          description="Crie uma conta com senha inicial para liberar o acesso ao sistema."
          icon={<ShieldCheck size={28} />}
        />
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Usuário</th>
                  <th className="px-4 py-3 font-semibold">Permissão</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Último acesso</th>
                  <th className="px-4 py-3 font-semibold text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {users.map((record) => {
                  const isSelf = record.uid === currentUser?.uid;
                  const isBusy = busyUid === record.uid;
                  return (
                    <tr key={record.uid} className="hover:bg-gray-50/70">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#1E2732]">{record.nome || 'Sem nome'}</div>
                        <div className="text-xs text-gray-500">{record.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`Permissão de ${record.email}`}
                          value={record.role}
                          disabled={isBusy || isSelf}
                          onChange={(e) =>
                            void handleUpdateUser(record.uid, { role: e.target.value as UserRole })
                          }
                          className="h-8 px-2.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-[#1E2732] disabled:opacity-60"
                        >
                          {(['admin', 'operador', 'leitor'] as UserRole[]).map((roleOption) => (
                            <option key={roleOption} value={roleOption}>
                              {ROLE_LABELS[roleOption]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                            record.ativo
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {record.ativo ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-500 tabular-nums">
                        {record.lastSignInTime
                          ? new Date(record.lastSignInTime).toLocaleString('pt-BR')
                          : 'Nunca acessou'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleResetPassword(record)}
                            className="h-8 px-2.5 rounded-lg border border-gray-200 text-xs font-medium text-[#1E2732] hover:bg-gray-100 disabled:opacity-50 inline-flex items-center gap-1.5"
                          >
                            <KeyRound size={13} />
                            Redefinir senha
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || isSelf}
                            onClick={() =>
                              void handleUpdateUser(record.uid, { ativo: !record.ativo })
                            }
                            className={`h-8 px-2.5 rounded-lg border text-xs font-medium disabled:opacity-50 inline-flex items-center gap-1.5 ${
                              record.ativo
                                ? 'border-red-200 text-red-700 hover:bg-red-50'
                                : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                            }`}
                          >
                            <Power size={13} />
                            {record.ativo ? 'Desativar' : 'Ativar'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <DataModal
        isOpen={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title="Novo usuário"
        subtitle="A conta será criada com senha inicial e acesso imediato."
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
              className="h-9 px-3.5 rounded-lg border border-gray-200 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="form-create-user"
              disabled={creating}
              className="h-9 px-4 rounded-lg bg-[#F47B20] text-sm font-medium text-white hover:bg-[#e06a14] disabled:opacity-60"
            >
              {creating ? 'Criando...' : 'Criar conta'}
            </button>
          </div>
        }
      >
        <form id="form-create-user" onSubmit={handleCreateUser} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Nome completo</label>
            <input
              type="text"
              required
              minLength={2}
              value={formNome}
              onChange={(e) => setFormNome(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-gray-200 text-sm outline-none focus:border-[#F47B20]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">E-mail</label>
            <input
              type="email"
              required
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-gray-200 text-sm outline-none focus:border-[#F47B20]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Senha inicial (mín. 8 caracteres)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={formPassword}
              onChange={(e) => setFormPassword(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-gray-200 text-sm outline-none focus:border-[#F47B20]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Permissão</label>
              <select
                value={formRole}
                onChange={(e) => setFormRole(e.target.value as UserRole)}
                className="w-full h-10 px-3 rounded-lg border border-gray-200 bg-white text-sm outline-none focus:border-[#F47B20]"
              >
                <option value="admin">Admin</option>
                <option value="operador">Operador</option>
                <option value="leitor">Leitor</option>
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formAtivo}
                  onChange={(e) => setFormAtivo(e.target.checked)}
                  className="rounded border-gray-300 text-[#F47B20] focus:ring-[#F47B20]"
                />
                Conta ativa
              </label>
            </div>
          </div>
        </form>
      </DataModal>

      <DataModal
        isOpen={Boolean(resetModal)}
        onClose={() => setResetModal(null)}
        title="Redefinição de senha"
        subtitle={resetModal?.email}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="h-9 px-3.5 rounded-lg border border-gray-200 text-sm font-medium text-[#1E2732] hover:bg-gray-50 inline-flex items-center gap-1.5"
            >
              <Copy size={14} />
              Copiar link
            </button>
            <button
              type="button"
              onClick={() => setResetModal(null)}
              className="h-9 px-4 rounded-lg bg-[#1E2732] text-sm font-medium text-white hover:bg-gray-800"
            >
              Fechar
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-sm text-gray-600">
          <p>
            {resetModal?.emailSent
              ? 'O link de redefinição foi enviado por e-mail via SMTP. Você também pode copiá-lo abaixo:'
              : 'SMTP não configurado ou indisponível no momento. Copie e envie o link seguro abaixo ao usuário:'}
          </p>
          <input
            type="text"
            readOnly
            value={resetModal?.resetLink || ''}
            className="w-full h-10 px-3 rounded-lg border border-gray-200 bg-gray-50 text-xs text-gray-700"
          />
        </div>
      </DataModal>
    </div>
  );
}
