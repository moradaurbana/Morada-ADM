import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import {
  Ban,
  Check,
  Copy,
  Link2,
  MessageCircle,
  Plus,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { auth, db } from '../../lib/firebase';
import { useAuth } from '../../contexts/AuthContext';
import {
  ACTIVE_ONBOARDING_TYPES,
  ONBOARDING_ROUTE_REGISTRY,
  type CreatedTokenResponseItem,
  type OnboardingTokenView,
  type TipoFichaOnboarding,
} from '../../types/onboarding';
import { buildWhatsAppShareUrl, maskPhone } from '../../lib/onboardingMasks';
import {
  DataModal,
  EmptyState,
  ErrorState,
  FilterBar,
  SkeletonTable,
  useDebouncedValue,
} from '../ui';
import { cn } from '../../lib/utils';

interface RefOption {
  id: string;
  label: string;
}

const STATUS_LABELS: Record<OnboardingTokenView['status'], string> = {
  pendente: 'Pendente',
  preenchido: 'Preenchido',
  expirado: 'Expirado',
  revogado: 'Revogado',
};

const STATUS_TEXT_CLS: Record<OnboardingTokenView['status'], string> = {
  pendente: 'text-[#F47B20] font-semibold',
  preenchido: 'text-emerald-700 font-semibold',
  expirado: 'text-gray-500 font-medium',
  revogado: 'text-red-600 font-medium',
};

export function LinksConvitesTab({ onOpenPreCadastro }: { onOpenPreCadastro?: (id: string) => void }) {
  const { canOperate } = useAuth();
  const [tokens, setTokens] = useState<OnboardingTokenView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('todos');
  const debouncedSearch = useDebouncedValue(search, 200);

  const [negocios, setNegocios] = useState<RefOption[]>([]);
  const [imoveis, setImoveis] = useState<RefOption[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [modo, setModo] = useState<'individual' | 'par'>('individual');
  const [tipoFicha, setTipoFicha] = useState<TipoFichaOnboarding>('venda_comprador');
  const [ttlDays, setTtlDays] = useState(7);
  const [negocioId, setNegocioId] = useState('');
  const [imovelId, setImovelId] = useState('');
  const [destNome, setDestNome] = useState('');
  const [destTel, setDestTel] = useState('');
  const [compNome, setCompNome] = useState('');
  const [compTel, setCompTel] = useState('');
  const [vendNome, setVendNome] = useState('');
  const [vendTel, setVendTel] = useState('');
  const [observacao, setObservacao] = useState('');

  const [createdLinks, setCreatedLinks] = useState<CreatedTokenResponseItem[] | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const getAuthHeaders = async () => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Sessão expirada. Faça login novamente.');
    return { Authorization: `Bearer ${token}` };
  };

  const loadTokens = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch('/api/onboarding/tokens', { headers });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data?.error || 'Falha ao carregar convites.');
      setTokens(Array.isArray(data.tokens) ? data.tokens : []);
    } catch (err: any) {
      setError(err?.message || 'Erro ao carregar convites.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRefs = useCallback(async () => {
    try {
      const [transSnap, imovSnap] = await Promise.all([
        getDocs(collection(db, 'transacoes_intermediacao')),
        getDocs(collection(db, 'imoveis')),
      ]);
      setNegocios(
        transSnap.docs
          .filter((d) => d.data()?.tipo === 'venda')
          .map((d) => {
            const x = d.data() || {};
            const parts = [x.imovelEndereco || x.imovelCodigo || 'Venda', x.clienteNome || x.proprietarioNome]
              .filter(Boolean)
              .join(' — ');
            return { id: d.id, label: parts };
          })
      );
      setImoveis(
        imovSnap.docs.map((d) => {
          const x = d.data() || {};
          return {
            id: d.id,
            label: [x.codigo, x.endereco].filter(Boolean).join(' — ') || d.id,
          };
        })
      );
    } catch {
      // Silencioso: seleção de vínculo é opcional
    }
  }, []);

  useEffect(() => {
    void loadTokens();
    void loadRefs();
  }, [loadTokens, loadRefs]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return tokens.filter((t) => {
      if (statusFilter !== 'todos' && t.status !== statusFilter) return false;
      if (!q) return true;
      const route = ONBOARDING_ROUTE_REGISTRY[t.tipoFicha];
      const hay = [
        t.destinatarioNome,
        t.destinatarioTelefone,
        t.observacaoInterna,
        t.grupoVinculoId,
        route?.label,
        t.criadoPor,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [tokens, statusFilter, debouncedSearch]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const body =
        modo === 'par'
          ? {
              modo: 'par',
              ttlDays,
              negocioId: negocioId || null,
              imovelId: imovelId || null,
              compradorNome: compNome.trim() || null,
              compradorTelefone: compTel.trim() || null,
              vendedorNome: vendNome.trim() || null,
              vendedorTelefone: vendTel.trim() || null,
              observacaoInterna: observacao.trim() || null,
            }
          : {
              modo: 'individual',
              tipoFicha,
              ttlDays,
              negocioId: negocioId || null,
              imovelId: imovelId || null,
              destinatarioNome: destNome.trim() || null,
              destinatarioTelefone: destTel.trim() || null,
              observacaoInterna: observacao.trim() || null,
            };

      const resp = await fetch('/api/onboarding/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data?.error || 'Falha ao gerar link.');

      setCreateOpen(false);
      setCreatedLinks(Array.isArray(data.tokens) ? data.tokens : []);
      setDestNome('');
      setDestTel('');
      setCompNome('');
      setCompTel('');
      setVendNome('');
      setVendTel('');
      setObservacao('');
      void loadTokens();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao gerar link.' });
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (tokenId: string) => {
    setBusyId(tokenId);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/onboarding/tokens/${tokenId}/revoke`, {
        method: 'POST',
        headers,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data?.error || 'Não foi possível revogar o link.');
      setFeedback({ type: 'success', text: 'Convite revogado com sucesso.' });
      void loadTokens();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao revogar convite.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCopy = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setFeedback({ type: 'error', text: 'Não foi possível copiar automaticamente. Selecione o link manualmente.' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-gray-500">
          Por segurança, apenas o hash SHA-256 do token é armazenado. Copie ou envie o link no momento da criação.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTokens()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs font-medium text-[#1E2732] hover:bg-gray-50 cursor-pointer"
          >
            <RefreshCw size={14} />
            Atualizar
          </button>
          {canOperate && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F47B20] text-white text-xs font-semibold hover:bg-[#e06e19] transition-colors cursor-pointer"
            >
              <Plus size={15} />
              Novo convite
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={cn(
            'flex items-center gap-2 px-4 py-3 rounded-xl text-sm border',
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          )}
        >
          <AlertCircle size={16} className="shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Buscar por nome, telefone, tipo ou grupo..."
        filters={[
          { label: 'Todos', value: 'todos', count: tokens.length },
          { label: 'Pendentes', value: 'pendente', count: tokens.filter((t) => t.status === 'pendente').length },
          { label: 'Preenchidos', value: 'preenchido', count: tokens.filter((t) => t.status === 'preenchido').length },
          { label: 'Expirados', value: 'expirado', count: tokens.filter((t) => t.status === 'expirado').length },
        ]}
        activeFilter={statusFilter}
        onFilterChange={setStatusFilter}
        onClearFilters={() => {
          setSearch('');
          setStatusFilter('todos');
        }}
        resultCount={filtered.length}
        totalCount={tokens.length}
      />

      {loading ? (
        <SkeletonTable rows={5} cols={5} />
      ) : error ? (
        <ErrorState title="Erro ao carregar convites" message={error} onRetry={() => void loadTokens()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Link2 size={20} />}
          title="Nenhum convite encontrado"
          description="Gere um link individual ou um par vinculado (Comprador + Vendedor) para enviar via WhatsApp."
          actionLabel={canOperate ? 'Gerar primeiro convite' : undefined}
          onAction={canOperate ? () => setCreateOpen(true) : undefined}
        />
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50/70 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                  <th className="py-3 px-4">Tipo / Destinatário</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Validade</th>
                  <th className="py-3 px-4">Preenchimento</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {filtered.map((t) => {
                  const route = ONBOARDING_ROUTE_REGISTRY[t.tipoFicha];
                  return (
                    <tr key={t.id} className="hover:bg-gray-50/60">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#1E2732]">
                          {t.destinatarioNome || route?.shortLabel || t.tipoFicha}
                        </div>
                        <div className="text-xs text-gray-500">
                          {route?.label || t.tipoFicha}
                          {t.destinatarioTelefone ? ` · ${t.destinatarioTelefone}` : ''}
                          {t.grupoVinculoId ? ' · Par vinculado' : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className={cn('text-xs', STATUS_TEXT_CLS[t.status])}>
                          {STATUS_LABELS[t.status]}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-gray-600 tabular-nums">
                        {t.expiraEm ? new Date(t.expiraEm).toLocaleDateString('pt-BR') : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-gray-600 tabular-nums">
                        {t.preenchidoEm
                          ? new Date(t.preenchidoEm).toLocaleString('pt-BR')
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {t.preCadastroId && onOpenPreCadastro && (
                          <button
                            type="button"
                            onClick={() => onOpenPreCadastro(t.preCadastroId!)}
                            className="text-xs font-medium text-[#F47B20] hover:underline mr-3 cursor-pointer"
                          >
                            Ver ficha
                          </button>
                        )}
                        {canOperate && t.status === 'pendente' && (
                          <button
                            type="button"
                            disabled={busyId === t.id}
                            onClick={() => void handleRevoke(t.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            <Ban size={13} />
                            Revogar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Criar convite */}
      <DataModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Gerar link de Onboarding"
        subtitle="Crie um convite individual ou um par vinculado (Comprador + Vendedor)."
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-lg border border-gray-200 text-sm font-medium text-[#1E2732] hover:bg-gray-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="create-onboarding-token-form"
              disabled={creating}
              className="px-5 py-2 rounded-lg bg-[#1E2732] text-white text-sm font-semibold hover:bg-[#1E2732]/90 disabled:opacity-50 cursor-pointer"
            >
              {creating ? 'Gerando...' : 'Gerar link(s)'}
            </button>
          </div>
        }
      >
        <form id="create-onboarding-token-form" onSubmit={handleCreate} className="space-y-5">
          <div className="flex items-center gap-1 p-1 bg-gray-100 rounded-lg">
            <button
              type="button"
              onClick={() => setModo('individual')}
              className={cn(
                'flex-1 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer',
                modo === 'individual' ? 'bg-white text-[#1E2732] shadow-sm' : 'text-gray-600'
              )}
            >
              Link individual
            </button>
            <button
              type="button"
              onClick={() => setModo('par')}
              className={cn(
                'flex-1 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer',
                modo === 'par' ? 'bg-white text-[#1E2732] shadow-sm' : 'text-gray-600'
              )}
            >
              Par (Comprador + Vendedor)
            </button>
          </div>

          {modo === 'individual' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-gray-600 mb-1">Tipo de ficha</label>
                <select
                  value={tipoFicha}
                  onChange={(e) => setTipoFicha(e.target.value as TipoFichaOnboarding)}
                  className="w-full px-3 py-2.5 rounded-lg border border-gray-300 text-sm text-[#1E2732]"
                >
                  {ACTIVE_ONBOARDING_TYPES.map((t) => (
                    <option key={t.tipoFicha} value={t.tipoFicha}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Nome do destinatário (opcional)
                </label>
                <input
                  type="text"
                  value={destNome}
                  onChange={(e) => setDestNome(e.target.value)}
                  placeholder="Ex.: Maria Silva"
                  className="w-full px-3 py-2.5 rounded-lg border border-gray-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  WhatsApp (opcional)
                </label>
                <input
                  type="tel"
                  value={destTel}
                  onChange={(e) => setDestTel(maskPhone(e.target.value))}
                  placeholder="(11) 90000-0000"
                  className="w-full px-3 py-2.5 rounded-lg border border-gray-300 text-sm tabular-nums"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b border-gray-100">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Comprador (nome opcional)
                  </label>
                  <input
                    type="text"
                    value={compNome}
                    onChange={(e) => setCompNome(e.target.value)}
                    placeholder="Nome do comprador"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Comprador (WhatsApp)
                  </label>
                  <input
                    type="tel"
                    value={compTel}
                    onChange={(e) => setCompTel(maskPhone(e.target.value))}
                    placeholder="(11) 90000-0000"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Vendedor (nome opcional)
                  </label>
                  <input
                    type="text"
                    value={vendNome}
                    onChange={(e) => setVendNome(e.target.value)}
                    placeholder="Nome do vendedor"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Vendedor (WhatsApp)
                  </label>
                  <input
                    type="tel"
                    value={vendTel}
                    onChange={(e) => setVendTel(maskPhone(e.target.value))}
                    placeholder="(11) 90000-0000"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm tabular-nums"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-gray-100">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Validade</label>
              <select
                value={ttlDays}
                onChange={(e) => setTtlDays(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-lg border border-gray-300 text-sm tabular-nums"
              >
                <option value={3}>3 dias</option>
                <option value={7}>7 dias</option>
                <option value={14}>14 dias</option>
                <option value={30}>30 dias</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Negócio / Venda (opcional)
              </label>
              <select
                value={negocioId}
                onChange={(e) => setNegocioId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-gray-300 text-sm"
              >
                <option value="">Criar novo na aprovação</option>
                {negocios.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Imóvel (opcional)
              </label>
              <select
                value={imovelId}
                onChange={(e) => setImovelId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-gray-300 text-sm"
              >
                <option value="">Sem vínculo agora</option>
                {imoveis.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Observação interna (opcional)
            </label>
            <input
              type="text"
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              placeholder="Ex.: Proposta assinada em 21/12"
              className="w-full px-3 py-2.5 rounded-lg border border-gray-300 text-sm"
            />
          </div>
        </form>
      </DataModal>

      {/* Modal: Links recém-gerados (exibição única por segurança SHA-256) */}
      <DataModal
        isOpen={Boolean(createdLinks)}
        onClose={() => setCreatedLinks(null)}
        title="Link(s) pronto(s) para envio"
        subtitle="Copie ou envie agora via WhatsApp. Por segurança, o link completo não é exibido novamente após fechar."
        size="lg"
        footer={
          <button
            type="button"
            onClick={() => setCreatedLinks(null)}
            className="px-5 py-2 rounded-lg bg-[#1E2732] text-white text-sm font-semibold cursor-pointer"
          >
            Concluir
          </button>
        }
      >
        <div className="space-y-4">
          {(createdLinks || []).map((item) => {
            const route = ONBOARDING_ROUTE_REGISTRY[item.tipoFicha];
            const waUrl = buildWhatsAppShareUrl({
              telefone: item.destinatarioTelefone,
              destinatarioNome: item.destinatarioNome,
              tipoLabel: route?.label || item.tipoFicha,
              url: item.url,
              expiraEm: item.expiraEm,
            });

            return (
              <div
                key={item.id}
                className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#1E2732]">
                    {route?.label || item.tipoFicha}
                    {item.destinatarioNome ? ` · ${item.destinatarioNome}` : ''}
                  </span>
                  <span className="text-xs text-gray-500 tabular-nums">
                    Válido até {new Date(item.expiraEm).toLocaleDateString('pt-BR')}
                  </span>
                </div>

                <input
                  type="text"
                  readOnly
                  value={item.url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-xs font-mono text-[#1E2732]"
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(item.id, item.url)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1E2732] text-white text-xs font-semibold hover:bg-[#1E2732]/90 cursor-pointer"
                  >
                    {copiedId === item.id ? <Check size={14} /> : <Copy size={14} />}
                    {copiedId === item.id ? 'Copiado!' : 'Copiar link'}
                  </button>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                  >
                    <MessageCircle size={14} />
                    Enviar via WhatsApp
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </DataModal>
    </div>
  );
}
