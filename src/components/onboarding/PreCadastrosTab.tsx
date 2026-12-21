import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Inbox,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { auth, db } from '../../lib/firebase';
import { useAuth } from '../../contexts/AuthContext';
import {
  ONBOARDING_ROUTE_REGISTRY,
  type ArquivoAnexado,
  type PreCadastroDoc,
} from '../../types/onboarding';
import { formatBytes, formatEnderecoResumo } from '../../lib/onboardingMasks';
import {
  DataModal,
  EmptyState,
  ErrorState,
  FilterBar,
  SkeletonTable,
  useDebouncedValue,
} from '../ui';
import { cn } from '../../lib/utils';

const STATUS_LABELS: Record<PreCadastroDoc['status'], string> = {
  novo: 'Novo',
  em_analise: 'Em análise',
  aprovado: 'Aprovado',
  rejeitado: 'Rejeitado',
};

const STATUS_CLS: Record<PreCadastroDoc['status'], string> = {
  novo: 'text-[#F47B20] font-semibold',
  em_analise: 'text-blue-700 font-semibold',
  aprovado: 'text-emerald-700 font-semibold',
  rejeitado: 'text-red-600 font-medium',
};

export function PreCadastrosTab({ focusId, onClearFocus }: { focusId?: string | null; onClearFocus?: () => void }) {
  const { canOperate } = useAuth();
  const [items, setItems] = useState<PreCadastroDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('todos');
  const debouncedSearch = useDebouncedValue(search, 200);

  const [selected, setSelected] = useState<PreCadastroDoc | null>(null);
  const [negocios, setNegocios] = useState<Array<{ id: string; label: string }>>([]);
  const [approveNegocioId, setApproveNegocioId] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const getAuthHeaders = async () => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Sessão expirada.');
    return { Authorization: `Bearer ${token}` };
  };

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch('/api/onboarding/pre-cadastros', { headers });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data?.error || 'Falha ao carregar pré-cadastros.');
      const list = Array.isArray(data.preCadastros) ? data.preCadastros : [];
      setItems(list);
      if (focusId) {
        const found = list.find((i: PreCadastroDoc) => i.id === focusId);
        if (found) {
          setSelected(found);
          setApproveNegocioId(found.negocioId || '');
        }
        onClearFocus?.();
      }
    } catch (err: any) {
      setError(err?.message || 'Erro ao carregar pré-cadastros.');
    } finally {
      setLoading(false);
    }
  }, [focusId, onClearFocus]);

  useEffect(() => {
    void loadList();
    void (async () => {
      try {
        const snap = await getDocs(collection(db, 'transacoes_intermediacao'));
        setNegocios(
          snap.docs
            .filter((d) => d.data()?.tipo === 'venda')
            .map((d) => {
              const x = d.data() || {};
              return {
                id: d.id,
                label: [x.imovelEndereco || 'Venda', x.clienteNome || x.proprietarioNome]
                  .filter(Boolean)
                  .join(' — '),
              };
            })
        );
      } catch {
        // ignore
      }
    })();
  }, [loadList]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return items.filter((i) => {
      if (statusFilter !== 'todos' && i.status !== statusFilter) return false;
      if (!q) return true;
      const hay = [
        i.protocolo,
        i.titular?.nomeCompleto,
        i.titular?.cpf,
        i.titular?.email,
        ONBOARDING_ROUTE_REGISTRY[i.tipoFicha]?.label,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [items, statusFilter, debouncedSearch]);

  const handleDownload = async (preCadastroId: string, file: ArquivoAnexado) => {
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/onboarding/files/${preCadastroId}/${file.fileId}`, {
        headers,
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data?.error || 'Falha ao baixar arquivo.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.originalName || file.storageKey;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao baixar anexo.' });
    }
  };

  const handleApprove = async () => {
    if (!selected) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/onboarding/pre-cadastros/${selected.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          negocioId: approveNegocioId || null,
          imovelId: selected.imovelId || null,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data?.error || 'Falha ao aprovar e importar.');
      setFeedback({
        type: 'success',
        text:
          selected.tipoFicha === 'venda_comprador'
            ? `Protocolo ${selected.protocolo} importado para Intermediações (Vendas).`
            : `Protocolo ${selected.protocolo} importado para Proprietários e Intermediações.`,
      });
      setSelected(null);
      void loadList();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao aprovar pré-cadastro.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async () => {
    if (!selected) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/onboarding/pre-cadastros/${selected.id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ motivo: rejectReason.trim() }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data?.error || 'Falha ao rejeitar.');
      setFeedback({ type: 'success', text: `Protocolo ${selected.protocolo} marcado como rejeitado.` });
      setRejectReason('');
      setSelected(null);
      void loadList();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao rejeitar pré-cadastro.' });
    } finally {
      setActionBusy(false);
    }
  };

  const renderFileRow = (preId: string, file: ArquivoAnexado) => (
    <div
      key={file.fileId}
      className="flex items-center justify-between gap-3 py-2 border-b border-gray-100 last:border-b-0"
    >
      <div className="flex items-center gap-2 min-w-0">
        <FileText size={15} className="text-[#F47B20] shrink-0" />
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#1E2732] truncate">{file.originalName}</p>
          <p className="text-[11px] text-gray-500 tabular-nums">{formatBytes(file.sizeBytes)}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => void handleDownload(preId, file)}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-[#1E2732] hover:bg-gray-50 shrink-0 cursor-pointer"
      >
        <Download size={13} />
        Baixar
      </button>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-gray-500">
          Fichas recebidas passam por revisão antes de entrar nos cadastros definitivos.
        </p>
        <button
          type="button"
          onClick={() => void loadList()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs font-medium text-[#1E2732] hover:bg-gray-50 cursor-pointer"
        >
          <RefreshCw size={14} />
          Atualizar
        </button>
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
        searchPlaceholder="Buscar por protocolo, nome, CPF ou e-mail..."
        filters={[
          { label: 'Todos', value: 'todos', count: items.length },
          { label: 'Novos', value: 'novo', count: items.filter((i) => i.status === 'novo').length },
          { label: 'Aprovados', value: 'aprovado', count: items.filter((i) => i.status === 'aprovado').length },
          { label: 'Rejeitados', value: 'rejeitado', count: items.filter((i) => i.status === 'rejeitado').length },
        ]}
        activeFilter={statusFilter}
        onFilterChange={setStatusFilter}
        onClearFilters={() => {
          setSearch('');
          setStatusFilter('todos');
        }}
        resultCount={filtered.length}
        totalCount={items.length}
      />

      {loading ? (
        <SkeletonTable rows={5} cols={5} />
      ) : error ? (
        <ErrorState title="Erro ao carregar pré-cadastros" message={error} onRetry={() => void loadList()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Inbox size={20} />}
          title="Nenhum pré-cadastro recebido"
          description="Quando um cliente preencher o link de Onboarding, a ficha aparecerá aqui para revisão e importação."
        />
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50/70 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                  <th className="py-3 px-4">Protocolo / Tipo</th>
                  <th className="py-3 px-4">Titular</th>
                  <th className="py-3 px-4">Recebido em</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {filtered.map((item) => {
                  const route = ONBOARDING_ROUTE_REGISTRY[item.tipoFicha];
                  return (
                    <tr key={item.id} className="hover:bg-gray-50/60">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#1E2732] tabular-nums">{item.protocolo}</div>
                        <div className="text-xs text-gray-500">{route?.label || item.tipoFicha}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#1E2732]">{item.titular?.nomeCompleto}</div>
                        <div className="text-xs text-gray-500 tabular-nums">
                          {item.titular?.cpf} · {item.titular?.celularWhatsapp}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-gray-600 tabular-nums">
                        {new Date(item.recebidoEm).toLocaleString('pt-BR')}
                      </td>
                      <td className="py-3 px-4">
                        <span className={cn('text-xs', STATUS_CLS[item.status])}>
                          {STATUS_LABELS[item.status]}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(item);
                            setApproveNegocioId(item.negocioId || '');
                            setRejectReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-[#1E2732] hover:bg-gray-50 cursor-pointer"
                        >
                          <Eye size={14} />
                          Revisar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Drawer de Revisão */}
      <DataModal
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        variant="drawer"
        size="3xl"
        title={selected ? `${selected.protocolo} — ${selected.titular?.nomeCompleto}` : ''}
        subtitle={
          selected
            ? `${ONBOARDING_ROUTE_REGISTRY[selected.tipoFicha]?.label || selected.tipoFicha} · Recebido em ${new Date(
                selected.recebidoEm
              ).toLocaleString('pt-BR')}`
            : ''
        }
        footer={
          selected && canOperate && selected.status !== 'aprovado' ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleReject()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-200 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
              >
                <XCircle size={15} />
                Rejeitar
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleApprove()}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#F47B20] text-white text-sm font-semibold hover:bg-[#e06e19] disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 size={15} />
                {actionBusy ? 'Importando...' : 'Aprovar e importar'}
              </button>
            </div>
          ) : undefined
        }
      >
        {selected && (
          <div className="space-y-6">
            {/* Titular */}
            <section>
              <h3 className="text-sm font-semibold text-[#1E2732] mb-2">Titular</h3>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                <div><dt className="text-gray-500">Nome completo</dt><dd className="text-[#1E2732] font-medium">{selected.titular.nomeCompleto}</dd></div>
                <div><dt className="text-gray-500">CPF / RG</dt><dd className="text-[#1E2732] tabular-nums">{selected.titular.cpf}{selected.titular.rg ? ` · ${selected.titular.rg}` : ''}</dd></div>
                <div><dt className="text-gray-500">Estado civil</dt><dd className="text-[#1E2732]">{selected.titular.estadoCivil || '—'}{selected.titular.regimeCasamento ? ` (${selected.titular.regimeCasamento})` : ''}</dd></div>
                <div><dt className="text-gray-500">Profissão / Nacionalidade</dt><dd className="text-[#1E2732]">{selected.titular.profissao || '—'} · {selected.titular.nacionalidade || '—'}</dd></div>
                <div><dt className="text-gray-500">Celular / WhatsApp</dt><dd className="text-[#1E2732] tabular-nums">{selected.titular.celularWhatsapp}</dd></div>
                <div><dt className="text-gray-500">E-mail</dt><dd className="text-[#1E2732]">{selected.titular.email}</dd></div>
                <div className="sm:col-span-2"><dt className="text-gray-500">Endereço</dt><dd className="text-[#1E2732]">{formatEnderecoResumo(selected.titular.endereco) || '—'}</dd></div>
              </dl>
            </section>

            {/* Dados Bancários */}
            {selected.titular.dadosBancarios &&
              (selected.titular.dadosBancarios.banco || selected.titular.dadosBancarios.pix) && (
                <section className="pt-4 border-t border-gray-200">
                  <h3 className="text-sm font-semibold text-[#1E2732] mb-2">Dados bancários</h3>
                  <p className="text-xs text-gray-700 tabular-nums">
                    {[
                      selected.titular.dadosBancarios.banco,
                      selected.titular.dadosBancarios.agencia && `Ag: ${selected.titular.dadosBancarios.agencia}`,
                      selected.titular.dadosBancarios.conta && `Conta: ${selected.titular.dadosBancarios.conta}`,
                      selected.titular.dadosBancarios.tipoConta,
                      selected.titular.dadosBancarios.pix && `PIX: ${selected.titular.dadosBancarios.pix}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </section>
              )}

            {/* 2º Participante */}
            {selected.possuiSegundoParticipante && selected.segundoParticipante && (
              <section className="pt-4 border-t border-gray-200">
                <h3 className="text-sm font-semibold text-[#1E2732] mb-2">
                  {ONBOARDING_ROUTE_REGISTRY[selected.tipoFicha]?.papelSegundoParticipante || '2º Participante'}
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                  <div><dt className="text-gray-500">Nome</dt><dd className="text-[#1E2732] font-medium">{selected.segundoParticipante.nomeCompleto}</dd></div>
                  <div><dt className="text-gray-500">CPF / RG</dt><dd className="text-[#1E2732] tabular-nums">{selected.segundoParticipante.cpf}{selected.segundoParticipante.rg ? ` · ${selected.segundoParticipante.rg}` : ''}</dd></div>
                  <div><dt className="text-gray-500">Celular / WhatsApp</dt><dd className="text-[#1E2732] tabular-nums">{selected.segundoParticipante.celularWhatsapp}</dd></div>
                  <div><dt className="text-gray-500">E-mail</dt><dd className="text-[#1E2732]">{selected.segundoParticipante.email}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-gray-500">Endereço</dt><dd className="text-[#1E2732]">{formatEnderecoResumo(selected.segundoParticipante.endereco) || '—'}</dd></div>
                </dl>
              </section>
            )}

            {/* Imóvel (Vendedor) */}
            {selected.imovelInfo && (
              <section className="pt-4 border-t border-gray-200">
                <h3 className="text-sm font-semibold text-[#1E2732] mb-2">Dados do imóvel</h3>
                <dl className="grid grid-cols-2 gap-4 text-xs">
                  <div><dt className="text-gray-500">SQL / IPTU</dt><dd className="text-[#1E2732] tabular-nums">{selected.imovelInfo.sqlIptu || '—'} ({selected.imovelInfo.iptuExercicio || '—'})</dd></div>
                  <div><dt className="text-gray-500">Matrícula / Cartório</dt><dd className="text-[#1E2732] tabular-nums">{selected.imovelInfo.matriculaNumero || '—'} · {selected.imovelInfo.matriculaCartorio || '—'}</dd></div>
                </dl>
              </section>
            )}

            {/* Documentos */}
            <section className="pt-4 border-t border-gray-200 space-y-3">
              <h3 className="text-sm font-semibold text-[#1E2732]">Documentos recebidos</h3>
              {(selected.documentos || []).map((doc) => (
                <div key={doc.checklistItemId} className="rounded-lg border border-gray-200 p-3">
                  <div className="text-xs font-semibold text-[#1E2732]">{doc.label}</div>
                  {doc.textoInformado && (
                    <p className="text-xs text-gray-600 mt-0.5">{doc.textoInformado}</p>
                  )}
                  <div className="mt-2">
                    {doc.arquivos?.length > 0 ? (
                      doc.arquivos.map((f) => renderFileRow(selected.id, f))
                    ) : (
                      <p className="text-[11px] text-gray-400">Nenhum arquivo anexado.</p>
                    )}
                  </div>
                </div>
              ))}

              {selected.outrosDocumentos?.length > 0 && (
                <div className="rounded-lg border border-gray-200 p-3">
                  <div className="text-xs font-semibold text-[#1E2732] mb-1">Outros documentos</div>
                  {selected.outrosDocumentos.map((f) => renderFileRow(selected.id, f))}
                </div>
              )}
            </section>

            {/* E-mail status */}
            <section className="pt-4 border-t border-gray-200 text-xs text-gray-500">
              Notificação por e-mail:{' '}
              <span className="font-medium text-[#1E2732]">
                {selected.emailNotificacao?.enviado
                  ? `Enviado (${selected.emailNotificacao.modo === 'anexos' ? 'com anexos' : 'via link do painel'})`
                  : `Não enviado${selected.emailNotificacao?.erro ? ` — ${selected.emailNotificacao.erro}` : ''}`}
              </span>
            </section>

            {/* Vínculo na aprovação */}
            {canOperate && selected.status !== 'aprovado' && (
              <section className="pt-4 border-t border-gray-200 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Vincular em Intermediações (Vendas) ao aprovar
                  </label>
                  <select
                    value={approveNegocioId}
                    onChange={(e) => setApproveNegocioId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                  >
                    <option value="">Criar nova transação de venda automaticamente</option>
                    {negocios.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Motivo (somente em caso de rejeição)
                  </label>
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Ex.: Documento ilegível"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                  />
                </div>
              </section>
            )}
          </div>
        )}
      </DataModal>
    </div>
  );
}
