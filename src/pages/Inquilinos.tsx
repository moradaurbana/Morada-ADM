import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, addDoc, updateDoc, doc, deleteDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { Plus, Edit2, Trash2, Users } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  PageHeader,
  FilterBar,
  ViewToggle,
  DataModal,
  CollapsibleSection,
  EmptyState,
  ErrorState,
  SkeletonTable,
  SkeletonCards,
  TruncatedText,
  useDebouncedValue,
  useViewPreferences,
  matchesMultiFieldSearch,
} from '../components/ui';
import { cn } from '../lib/utils';

interface Inquilino {
  id: string;
  nome: string;
  documento: string;
  telefone: string;
  email: string;
  profissao: string;
  tipoGarantia: 'Fiador' | 'Seguro Fiança' | 'Caução' | 'Sem Garantia' | 'Título de capitalização';
  dadosGarantia: string;
  enderecoAnterior: string;
  nomeFinanceiro?: string;
  whatsappFinanceiro?: string;
  whatsappGrupo?: string;
  createdAt: string;
}

const GARANTIA_OPTIONS = [
  'Fiador',
  'Seguro Fiança',
  'Caução',
  'Título de capitalização',
  'Sem Garantia',
] as const;

export default function Inquilinos() {
  const [inquilinos, setInquilinos] = useState<Inquilino[]>([]);
  const [contratosAtivosPorInquilino, setContratosAtivosPorInquilino] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterGarantia, setFilterGarantia] = useState<string>('Todos');
  const [sortBy, setSortBy] = useState<string>('nome_asc');
  const [saving, setSaving] = useState(false);

  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const { viewMode, setViewMode, density, toggleDensity, cellPadding, rowText } =
    useViewPreferences('inquilinos', 'table');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<Inquilino>();

  useEffect(() => {
    fetchInquilinos();
  }, []);

  const fetchInquilinos = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [inqsSnap, contratosSnap] = await Promise.all([
        getDocs(collection(db, 'inquilinos')),
        getDocs(collection(db, 'contratos')),
      ]);
      const data = inqsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Inquilino));
      data.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' }));

      const map: Record<string, string[]> = {};
      contratosSnap.forEach(d => {
        const c = d.data();
        if (c.status !== 'Ativo') return;
        const code = String(c.codigo || d.id.slice(0, 6));
        const push = (id?: string) => {
          if (!id) return;
          if (!map[id]) map[id] = [];
          if (!map[id].includes(code)) map[id].push(code);
        };
        push(c.inquilinoId);
        if (Array.isArray(c.coInquilinosIds)) {
          c.coInquilinosIds.forEach((cid: string) => push(cid));
        }
      });

      setInquilinos(data);
      setContratosAtivosPorInquilino(map);
    } catch (error) {
      setLoadError('Não foi possível carregar a lista de inquilinos.');
      handleFirestoreError(error, OperationType.LIST, 'inquilinos');
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = async (data: Inquilino) => {
    try {
      setSaving(true);
      if (editingId) {
        await updateDoc(doc(db, 'inquilinos', editingId), { ...data });
      } else {
        await addDoc(collection(db, 'inquilinos'), {
          ...data,
          createdAt: new Date().toISOString(),
        });
      }
      setIsModalOpen(false);
      reset();
      setEditingId(null);
      fetchInquilinos();
    } catch (error) {
      handleFirestoreError(error, editingId ? OperationType.UPDATE : OperationType.CREATE, 'inquilinos');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (inquilino: Inquilino) => {
    reset(inquilino);
    setEditingId(inquilino.id);
    setIsModalOpen(true);
  };

  const handleDelete = (id: string) => {
    setConfirmDelete(id);
  };

  const confirmDeleteAction = async () => {
    if (!confirmDelete) return;
    try {
      await deleteDoc(doc(db, 'inquilinos', confirmDelete));
      setConfirmDelete(null);
      fetchInquilinos();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `inquilinos/${confirmDelete}`);
    }
  };

  const openNewModal = () => {
    reset({
      nome: '',
      documento: '',
      telefone: '',
      email: '',
      profissao: '',
      tipoGarantia: 'Fiador',
      dadosGarantia: '',
      enderecoAnterior: '',
      nomeFinanceiro: '',
      whatsappFinanceiro: '',
      whatsappGrupo: '',
    });
    setEditingId(null);
    setIsModalOpen(true);
  };

  const getPendencias = (inq: Inquilino): string[] => {
    const p: string[] = [];
    if (!inq.documento?.trim()) p.push('Sem CPF/CNPJ');
    if (!inq.email?.trim()) p.push('Sem e-mail');
    if (!inq.telefone?.trim() && !inq.whatsappFinanceiro?.trim() && !inq.whatsappGrupo?.trim()) {
      p.push('Sem contato');
    }
    return p;
  };

  const counts = useMemo(() => {
    const map: Record<string, number> = { Todos: inquilinos.length };
    GARANTIA_OPTIONS.forEach(opt => {
      map[opt] = inquilinos.filter(i => i.tipoGarantia === opt).length;
    });
    return map;
  }, [inquilinos]);

  const filteredInquilinos = useMemo(() => {
    const list = inquilinos.filter(inq => {
      const contratosStr = (contratosAtivosPorInquilino[inq.id] || []).join(' ');
      const matchesSearch = matchesMultiFieldSearch(debouncedSearch, [
        inq.nome,
        inq.email,
        inq.documento,
        inq.telefone,
        inq.profissao,
        inq.nomeFinanceiro,
        inq.whatsappFinanceiro,
        inq.tipoGarantia,
        contratosStr,
      ]);
      const matchesGarantia = filterGarantia === 'Todos' || inq.tipoGarantia === filterGarantia;
      return matchesSearch && matchesGarantia;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'nome_desc') return (b.nome || '').localeCompare(a.nome || '', 'pt-BR', { sensitivity: 'base' });
      if (sortBy === 'recentes') return (b.createdAt || '').localeCompare(a.createdAt || '');
      if (sortBy === 'garantia') return (a.tipoGarantia || '').localeCompare(b.tipoGarantia || '', 'pt-BR');
      return (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' });
    });
    return sorted;
  }, [inquilinos, debouncedSearch, filterGarantia, sortBy, contratosAtivosPorInquilino]);

  const hasActiveFilters = Boolean(searchTerm.trim() || filterGarantia !== 'Todos');

  const clearFilters = () => {
    setSearchTerm('');
    setFilterGarantia('Todos');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inquilinos"
        subtitle="Gerencie locatários, garantias e canais de cobrança"
        count={inquilinos.length}
        countLabel="inquilinos"
        actions={
          <button
            type="button"
            onClick={openNewModal}
            className="h-9 bg-[#F47B20] text-white px-4 rounded-lg hover:bg-[#d96a1b] transition-colors inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap shrink-0"
          >
            <Plus size={16} />
            Novo Inquilino
          </button>
        }
      />

      {loadError && <ErrorState message={loadError} onRetry={fetchInquilinos} />}

      <FilterBar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Buscar por nome, CPF/CNPJ, e-mail, telefone ou contrato..."
        filters={[
          { value: 'Todos', label: 'Todos', count: counts.Todos },
          ...GARANTIA_OPTIONS.map(opt => ({ value: opt, label: opt, count: counts[opt] })),
        ]}
        activeFilter={filterGarantia}
        onFilterChange={setFilterGarantia}
        sortOptions={[
          { value: 'nome_asc', label: 'Nome (A–Z)' },
          { value: 'nome_desc', label: 'Nome (Z–A)' },
          { value: 'garantia', label: 'Tipo de garantia' },
          { value: 'recentes', label: 'Mais recentes' },
        ]}
        sortValue={sortBy}
        onSortChange={setSortBy}
        resultCount={filteredInquilinos.length}
        totalCount={inquilinos.length}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={clearFilters}
        rightSlot={
          <ViewToggle
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            density={density}
            onToggleDensity={toggleDensity}
          />
        }
      />

      {loading ? (
        viewMode === 'table' ? <SkeletonTable rows={6} cols={5} /> : <SkeletonCards count={6} />
      ) : filteredInquilinos.length === 0 ? (
        <EmptyState
          icon={<Users size={20} />}
          title={hasActiveFilters ? 'Nenhum inquilino encontrado' : 'Nenhum inquilino cadastrado'}
          description={
            hasActiveFilters
              ? 'Tente ajustar a busca ou limpar os filtros ativos.'
              : 'Cadastre o primeiro inquilino para vinculá-lo a contratos de locação.'
          }
          actionLabel={hasActiveFilters ? 'Limpar filtros' : 'Novo Inquilino'}
          onAction={hasActiveFilters ? clearFilters : openNewModal}
        />
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredInquilinos.map(inq => {
            const cCodes = contratosAtivosPorInquilino[inq.id] || [];
            const pendencias = getPendencias(inq);
            return (
              <div
                key={inq.id}
                className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col gap-3 hover:border-gray-300 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-gray-500 flex items-center gap-1.5">
                      <span className="font-semibold text-[#1E2732]">{inq.tipoGarantia}</span>
                      {inq.documento && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums font-mono text-[11px]">{inq.documento}</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-[#1E2732] mt-0.5 truncate" title={inq.nome}>
                      {inq.nome}
                    </h3>
                    {inq.email && <TruncatedText text={inq.email} className="text-xs text-gray-500 mt-0.5" />}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEdit(inq)}
                      title="Editar inquilino"
                      aria-label={`Editar ${inq.nome}`}
                      className="p-1.5 text-gray-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                    >
                      <Edit2 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(inq.id)}
                      title="Excluir inquilino"
                      aria-label={`Excluir ${inq.nome}`}
                      className="p-1.5 text-gray-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="pt-3 border-t border-gray-100 space-y-1.5 text-xs text-gray-600">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-400">Telefone</span>
                    <span className="tabular-nums text-[#1E2732]">{inq.telefone || '—'}</span>
                  </div>
                  {(inq.nomeFinanceiro || inq.whatsappFinanceiro || inq.whatsappGrupo) && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-gray-400">Canal cobrança</span>
                      <span className="text-emerald-700 truncate max-w-[190px]" title={inq.whatsappGrupo || inq.whatsappFinanceiro || inq.nomeFinanceiro}>
                        {inq.whatsappGrupo
                          ? 'Grupo WhatsApp'
                          : `${inq.nomeFinanceiro || inq.nome.split(' ')[0]}${inq.whatsappFinanceiro ? ` · ${inq.whatsappFinanceiro}` : ''}`}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-400">Contratos ativos</span>
                    <span className="tabular-nums font-mono text-[#1E2732]">
                      {cCodes.length > 0 ? cCodes.join(', ') : 'Nenhum'}
                    </span>
                  </div>
                </div>

                {pendencias.length > 0 && (
                  <div className="pt-2 border-t border-gray-100 text-[11px] font-medium text-amber-700">
                    {pendencias.join(' · ')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className={cn('w-full text-left border-collapse', rowText)}>
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-500">
                  <th className={cellPadding}>Nome</th>
                  <th className={cellPadding}>CPF / CNPJ</th>
                  <th className={cellPadding}>Contato</th>
                  <th className={cellPadding}>Garantia</th>
                  <th className={cellPadding}>Contratos Ativos</th>
                  <th className={cn(cellPadding, 'text-right')}>Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredInquilinos.map(inq => {
                  const cCodes = contratosAtivosPorInquilino[inq.id] || [];
                  const pendencias = getPendencias(inq);
                  return (
                    <tr key={inq.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className={cn(cellPadding, 'max-w-[260px]')}>
                        <TruncatedText text={inq.nome} className="font-semibold text-[#1E2732]" />
                        <div className="text-xs text-gray-500 flex items-center gap-1.5 min-w-0">
                          {inq.email ? <TruncatedText text={inq.email} /> : <span className="text-amber-700">Sem e-mail</span>}
                          {pendencias.length > 0 && inq.email && (
                            <span className="text-amber-700 shrink-0">· {pendencias[0]}</span>
                          )}
                        </div>
                      </td>
                      <td className={cn(cellPadding, 'text-gray-700 tabular-nums font-mono text-xs whitespace-nowrap')}>
                        {inq.documento || '—'}
                      </td>
                      <td className={cn(cellPadding, 'text-gray-600 max-w-[220px]')}>
                        <p className="tabular-nums text-xs text-[#1E2732]">{inq.telefone || '—'}</p>
                        {(inq.nomeFinanceiro || inq.whatsappFinanceiro || inq.whatsappGrupo) && (
                          <p
                            className="text-xs text-emerald-700 truncate mt-0.5"
                            title={inq.whatsappGrupo ? `Grupo: ${inq.whatsappGrupo}` : `${inq.nomeFinanceiro || ''} ${inq.whatsappFinanceiro || ''}`}
                          >
                            {inq.whatsappGrupo
                              ? 'Grupo WhatsApp configurado'
                              : `Fin: ${inq.nomeFinanceiro || inq.nome.split(' ')[0]}${inq.whatsappFinanceiro ? ` (${inq.whatsappFinanceiro})` : ''}`}
                          </p>
                        )}
                      </td>
                      <td className={cn(cellPadding, 'text-xs text-gray-700 whitespace-nowrap')}>
                        {inq.tipoGarantia || '—'}
                      </td>
                      <td className={cn(cellPadding, 'text-xs font-mono tabular-nums text-gray-700 whitespace-nowrap')}>
                        {cCodes.length > 0 ? cCodes.join(', ') : <span className="font-sans text-gray-400">—</span>}
                      </td>
                      <td className={cn(cellPadding, 'text-right whitespace-nowrap')}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEdit(inq)}
                            title="Editar inquilino"
                            aria-label={`Editar ${inq.nome}`}
                            className="p-1.5 text-gray-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(inq.id)}
                            title="Excluir inquilino"
                            aria-label={`Excluir ${inq.nome}`}
                            className="p-1.5 text-gray-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                          >
                            <Trash2 size={16} />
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
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingId ? 'Editar Inquilino' : 'Novo Inquilino'}
        subtitle="Dados do locatário, canal de cobrança e garantia contratual"
        size="2xl"
        isDirty={isDirty}
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-200 rounded-lg transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="form-inquilino"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium bg-[#1E2732] text-white rounded-lg hover:bg-gray-800 disabled:opacity-60 transition-colors"
            >
              {saving ? 'Salvando...' : 'Salvar Inquilino'}
            </button>
          </>
        }
      >
        <form id="form-inquilino" onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <CollapsibleSection title="Identificação" defaultOpen>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-medium text-gray-700">Nome Completo *</label>
                <input
                  {...register('nome', { required: true })}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
                {errors.nome && <span className="text-xs text-red-600">Campo obrigatório</span>}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">CPF / CNPJ *</label>
                <input
                  {...register('documento', { required: true })}
                  className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
                {errors.documento && <span className="text-xs text-red-600">Campo obrigatório</span>}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Profissão</label>
                <input
                  {...register('profissao')}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>

              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-medium text-gray-700">Endereço Anterior</label>
                <input
                  {...register('enderecoAnterior')}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
            </div>
          </CollapsibleSection>

          <CollapsibleSection
            title="Contato e Envio de Cobrança"
            description="Preencha os campos de WhatsApp financeiro ou grupo caso a cobrança vá para outro destinatário."
            defaultOpen
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Telefone / WhatsApp</label>
                <input
                  {...register('telefone')}
                  className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">E-mail</label>
                <input
                  type="email"
                  {...register('email')}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Responsável / Saudação WhatsApp</label>
                <input
                  {...register('nomeFinanceiro')}
                  placeholder="Ex: Ana Lúcia"
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">WhatsApp Financeiro</label>
                <input
                  {...register('whatsappFinanceiro')}
                  placeholder="Se vazio, usa o telefone principal"
                  className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>

              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-medium text-gray-700">
                  ID do Grupo do WhatsApp (opcional — ex: 1203630...@g.us)
                </label>
                <input
                  {...register('whatsappGrupo')}
                  placeholder="Se preenchido, os disparos irão para este grupo em vez do número particular"
                  className="w-full h-10 px-3 text-sm font-mono border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Garantia Locatícia" defaultOpen>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Tipo de Garantia</label>
                <select
                  {...register('tipoGarantia')}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                >
                  {GARANTIA_OPTIONS.map(opt => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-medium text-gray-700">
                  Dados da Garantia (nome do fiador, valor caução, apólice, etc.)
                </label>
                <textarea
                  {...register('dadosGarantia')}
                  rows={3}
                  className="w-full p-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
            </div>
          </CollapsibleSection>
        </form>
      </DataModal>

      <ConfirmDialog
        isOpen={!!confirmDelete}
        title="Excluir Inquilino"
        message="Tem certeza que deseja excluir este inquilino? Esta ação não pode ser desfeita."
        onConfirm={confirmDeleteAction}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
