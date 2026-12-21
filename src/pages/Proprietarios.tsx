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

interface Proprietario {
  id: string;
  nome: string;
  documento: string;
  rgInscricao: string;
  endereco: string;
  telefone: string;
  nomeFinanceiro?: string;
  whatsappFinanceiro?: string;
  email: string;
  dadosBancarios: string;
  tipoPessoa: 'PF' | 'PJ';
  createdAt: string;
}

interface VinculosResumo {
  imoveis: number;
  contratosAtivos: number;
  comRateioMultiplo: boolean;
}

export default function Proprietarios() {
  const [proprietarios, setProprietarios] = useState<Proprietario[]>([]);
  const [vinculos, setVinculos] = useState<Record<string, VinculosResumo>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterTipo, setFilterTipo] = useState<string>('Todos');
  const [sortBy, setSortBy] = useState<string>('nome_asc');
  const [saving, setSaving] = useState(false);

  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const { viewMode, setViewMode, density, toggleDensity, cellPadding, rowText } =
    useViewPreferences('proprietarios', 'table');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<Proprietario>();

  useEffect(() => {
    fetchProprietarios();
  }, []);

  const fetchProprietarios = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [propsSnap, imoveisSnap, contratosSnap] = await Promise.all([
        getDocs(collection(db, 'proprietarios')),
        getDocs(collection(db, 'imoveis')),
        getDocs(collection(db, 'contratos')),
      ]);

      const data = propsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Proprietario));
      data.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' }));

      const map: Record<string, VinculosResumo> = {};
      const ensure = (id?: string) => {
        if (!id) return null;
        if (!map[id]) map[id] = { imoveis: 0, contratosAtivos: 0, comRateioMultiplo: false };
        return map[id];
      };

      imoveisSnap.forEach(d => {
        const im = d.data();
        const principal = ensure(im.proprietarioId);
        if (principal) principal.imoveis += 1;
        if (Array.isArray(im.coProprietariosIds)) {
          im.coProprietariosIds.forEach((cid: string) => {
            const co = ensure(cid);
            if (co) co.imoveis += 1;
          });
        }
      });

      contratosSnap.forEach(d => {
        const c = d.data();
        if (c.status !== 'Ativo') return;
        const coIds: string[] = Array.isArray(c.coProprietariosIds)
          ? c.coProprietariosIds.filter(Boolean)
          : [];
        const hasMultiple = coIds.length > 0;
        const principal = ensure(c.proprietarioId);
        if (principal) {
          principal.contratosAtivos += 1;
          if (hasMultiple) principal.comRateioMultiplo = true;
        }
        coIds.forEach(cid => {
          const co = ensure(cid);
          if (co) {
            co.contratosAtivos += 1;
            co.comRateioMultiplo = true;
          }
        });
      });

      setProprietarios(data);
      setVinculos(map);
    } catch (error) {
      setLoadError('Não foi possível carregar a lista de proprietários.');
      handleFirestoreError(error, OperationType.LIST, 'proprietarios');
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = async (data: Proprietario) => {
    try {
      setSaving(true);
      if (editingId) {
        await updateDoc(doc(db, 'proprietarios', editingId), { ...data });
      } else {
        await addDoc(collection(db, 'proprietarios'), {
          ...data,
          createdAt: new Date().toISOString(),
        });
      }
      setIsModalOpen(false);
      reset();
      setEditingId(null);
      fetchProprietarios();
    } catch (error) {
      handleFirestoreError(error, editingId ? OperationType.UPDATE : OperationType.CREATE, 'proprietarios');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (proprietario: Proprietario) => {
    reset(proprietario);
    setEditingId(proprietario.id);
    setIsModalOpen(true);
  };

  const handleDelete = (id: string) => {
    setConfirmDelete(id);
  };

  const confirmDeleteAction = async () => {
    if (!confirmDelete) return;
    try {
      await deleteDoc(doc(db, 'proprietarios', confirmDelete));
      setConfirmDelete(null);
      fetchProprietarios();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `proprietarios/${confirmDelete}`);
    }
  };

  const openNewModal = () => {
    reset({
      tipoPessoa: 'PF',
      nome: '',
      documento: '',
      rgInscricao: '',
      endereco: '',
      telefone: '',
      email: '',
      dadosBancarios: '',
      nomeFinanceiro: '',
      whatsappFinanceiro: '',
    });
    setEditingId(null);
    setIsModalOpen(true);
  };

  const getPendencias = (prop: Proprietario): string[] => {
    const p: string[] = [];
    if (!prop.documento?.trim()) p.push('Sem CPF/CNPJ');
    if (!prop.email?.trim()) p.push('Sem e-mail');
    if (!prop.dadosBancarios?.trim()) p.push('Sem dados bancários');
    return p;
  };

  const counts = useMemo(() => {
    return {
      Todos: proprietarios.length,
      PF: proprietarios.filter(p => p.tipoPessoa === 'PF').length,
      PJ: proprietarios.filter(p => p.tipoPessoa === 'PJ').length,
    };
  }, [proprietarios]);

  const filteredProprietarios = useMemo(() => {
    const list = proprietarios.filter(prop => {
      const matchesSearch = matchesMultiFieldSearch(debouncedSearch, [
        prop.nome,
        prop.email,
        prop.documento,
        prop.telefone,
        prop.nomeFinanceiro,
        prop.whatsappFinanceiro,
        prop.endereco,
      ]);
      const matchesTipo = filterTipo === 'Todos' || prop.tipoPessoa === filterTipo;
      return matchesSearch && matchesTipo;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'nome_desc') return (b.nome || '').localeCompare(a.nome || '', 'pt-BR', { sensitivity: 'base' });
      if (sortBy === 'imoveis_desc') return (vinculos[b.id]?.imoveis || 0) - (vinculos[a.id]?.imoveis || 0);
      if (sortBy === 'recentes') return (b.createdAt || '').localeCompare(a.createdAt || '');
      return (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' });
    });
    return sorted;
  }, [proprietarios, debouncedSearch, filterTipo, sortBy, vinculos]);

  const hasActiveFilters = Boolean(searchTerm.trim() || filterTipo !== 'Todos');

  const clearFilters = () => {
    setSearchTerm('');
    setFilterTipo('Todos');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Proprietários"
        subtitle="Gerencie os locadores, contatos financeiros e dados bancários"
        count={proprietarios.length}
        countLabel="proprietários"
        actions={
          <button
            type="button"
            onClick={openNewModal}
            className="h-9 bg-[#F47B20] text-white px-4 rounded-lg hover:bg-[#d96a1b] transition-colors inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap shrink-0"
          >
            <Plus size={16} />
            Novo Proprietário
          </button>
        }
      />

      {loadError && <ErrorState message={loadError} onRetry={fetchProprietarios} />}

      <FilterBar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Buscar por nome, CPF/CNPJ, e-mail, telefone ou endereço..."
        filters={[
          { value: 'Todos', label: 'Todos', count: counts.Todos },
          { value: 'PF', label: 'Pessoa Física', count: counts.PF },
          { value: 'PJ', label: 'Pessoa Jurídica', count: counts.PJ },
        ]}
        activeFilter={filterTipo}
        onFilterChange={setFilterTipo}
        sortOptions={[
          { value: 'nome_asc', label: 'Nome (A–Z)' },
          { value: 'nome_desc', label: 'Nome (Z–A)' },
          { value: 'imoveis_desc', label: 'Mais imóveis vinculados' },
          { value: 'recentes', label: 'Mais recentes' },
        ]}
        sortValue={sortBy}
        onSortChange={setSortBy}
        resultCount={filteredProprietarios.length}
        totalCount={proprietarios.length}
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
      ) : filteredProprietarios.length === 0 ? (
        <EmptyState
          icon={<Users size={20} />}
          title={hasActiveFilters ? 'Nenhum proprietário encontrado' : 'Nenhum proprietário cadastrado'}
          description={
            hasActiveFilters
              ? 'Tente ajustar os termos de busca ou limpar os filtros ativos.'
              : 'Cadastre o primeiro proprietário para vincular imóveis e contratos.'
          }
          actionLabel={hasActiveFilters ? 'Limpar filtros' : 'Novo Proprietário'}
          onAction={hasActiveFilters ? clearFilters : openNewModal}
        />
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredProprietarios.map(prop => {
            const vinc = vinculos[prop.id];
            const pendencias = getPendencias(prop);
            return (
              <div
                key={prop.id}
                className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col gap-3 hover:border-gray-300 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-gray-500 flex items-center gap-1.5">
                      <span className="font-semibold text-[#1E2732]">{prop.tipoPessoa}</span>
                      {prop.documento && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums font-mono text-[11px]">{prop.documento}</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-[#1E2732] mt-0.5 truncate" title={prop.nome}>
                      {prop.nome}
                    </h3>
                    {prop.email && (
                      <TruncatedText text={prop.email} className="text-xs text-gray-500 mt-0.5" />
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEdit(prop)}
                      title="Editar proprietário"
                      aria-label={`Editar ${prop.nome}`}
                      className="p-1.5 text-gray-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                    >
                      <Edit2 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(prop.id)}
                      title="Excluir proprietário"
                      aria-label={`Excluir ${prop.nome}`}
                      className="p-1.5 text-gray-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="pt-3 border-t border-gray-100 space-y-1.5 text-xs text-gray-600">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-400">Telefone</span>
                    <span className="tabular-nums text-[#1E2732]">{prop.telefone || '—'}</span>
                  </div>
                  {(prop.nomeFinanceiro || prop.whatsappFinanceiro) && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-gray-400">WhatsApp Fin.</span>
                      <span className="text-emerald-700 truncate max-w-[190px]" title={`${prop.nomeFinanceiro || ''} ${prop.whatsappFinanceiro || ''}`}>
                        {prop.nomeFinanceiro || prop.nome.split(' ')[0]}
                        {prop.whatsappFinanceiro ? ` · ${prop.whatsappFinanceiro}` : ''}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-400">Vínculos</span>
                    <span className="tabular-nums text-[#1E2732]">
                      {vinc?.imoveis || 0} {vinc?.imoveis === 1 ? 'imóvel' : 'imóveis'} · {vinc?.contratosAtivos || 0}{' '}
                      {vinc?.contratosAtivos === 1 ? 'contrato ativo' : 'contratos ativos'}
                    </span>
                  </div>
                </div>

                {(pendencias.length > 0 || vinc?.comRateioMultiplo) && (
                  <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                    {vinc?.comRateioMultiplo && (
                      <span className="text-blue-700 font-medium">Coproprietário em contrato ativo</span>
                    )}
                    {pendencias.length > 0 && (
                      <span className="text-amber-700 font-medium">{pendencias.join(' · ')}</span>
                    )}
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
                  <th className={cellPadding}>Nome / Razão Social</th>
                  <th className={cellPadding}>CPF / CNPJ</th>
                  <th className={cellPadding}>Contato</th>
                  <th className={cellPadding}>Vínculos</th>
                  <th className={cellPadding}>Situação</th>
                  <th className={cn(cellPadding, 'text-right')}>Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredProprietarios.map(prop => {
                  const vinc = vinculos[prop.id];
                  const pendencias = getPendencias(prop);
                  return (
                    <tr key={prop.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className={cn(cellPadding, 'max-w-[260px]')}>
                        <TruncatedText text={prop.nome} className="font-semibold text-[#1E2732]" />
                        <div className="text-xs text-gray-500 flex items-center gap-1.5 min-w-0">
                          <span className="font-medium text-gray-600 shrink-0">{prop.tipoPessoa}</span>
                          {prop.email && (
                            <>
                              <span aria-hidden="true">·</span>
                              <TruncatedText text={prop.email} />
                            </>
                          )}
                        </div>
                      </td>
                      <td className={cn(cellPadding, 'text-gray-700 tabular-nums font-mono text-xs whitespace-nowrap')}>
                        {prop.documento || '—'}
                      </td>
                      <td className={cn(cellPadding, 'text-gray-600 max-w-[220px]')}>
                        <p className="tabular-nums text-xs text-[#1E2732]">{prop.telefone || '—'}</p>
                        {(prop.nomeFinanceiro || prop.whatsappFinanceiro) && (
                          <p
                            className="text-xs text-emerald-700 truncate mt-0.5"
                            title={`Financeiro: ${prop.nomeFinanceiro || prop.nome.split(' ')[0]} ${prop.whatsappFinanceiro || ''}`}
                          >
                            Fin: {prop.nomeFinanceiro || prop.nome.split(' ')[0]}
                            {prop.whatsappFinanceiro ? ` (${prop.whatsappFinanceiro})` : ''}
                          </p>
                        )}
                      </td>
                      <td className={cn(cellPadding, 'text-xs text-gray-600 tabular-nums whitespace-nowrap')}>
                        <span>{vinc?.imoveis || 0} im.</span>
                        <span className="mx-1.5 text-gray-300">·</span>
                        <span>{vinc?.contratosAtivos || 0} contr.</span>
                        {vinc?.comRateioMultiplo && (
                          <span className="block text-[11px] text-blue-700 mt-0.5">Coproprietário</span>
                        )}
                      </td>
                      <td className={cn(cellPadding, 'text-xs max-w-[200px]')}>
                        {pendencias.length > 0 ? (
                          <span className="text-amber-700 font-medium" title={pendencias.join(', ')}>
                            {pendencias[0]}
                            {pendencias.length > 1 ? ` +${pendencias.length - 1}` : ''}
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-medium">Completo</span>
                        )}
                      </td>
                      <td className={cn(cellPadding, 'text-right whitespace-nowrap')}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEdit(prop)}
                            title="Editar proprietário"
                            aria-label={`Editar ${prop.nome}`}
                            className="p-1.5 text-gray-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(prop.id)}
                            title="Excluir proprietário"
                            aria-label={`Excluir ${prop.nome}`}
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
        title={editingId ? 'Editar Proprietário' : 'Novo Proprietário'}
        subtitle="Dados cadastrais, contato financeiro e informações bancárias para repasse"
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
              form="form-proprietario"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium bg-[#1E2732] text-white rounded-lg hover:bg-gray-800 disabled:opacity-60 transition-colors"
            >
              {saving ? 'Salvando...' : 'Salvar Proprietário'}
            </button>
          </>
        }
      >
        <form id="form-proprietario" onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <CollapsibleSection title="Identificação" defaultOpen>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Tipo de Pessoa</label>
                <select
                  {...register('tipoPessoa')}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                >
                  <option value="PF">Pessoa Física</option>
                  <option value="PJ">Pessoa Jurídica</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Nome / Razão Social *</label>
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
                <label className="text-xs font-medium text-gray-700">RG / Inscrição Estadual</label>
                <input
                  {...register('rgInscricao')}
                  className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>

              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-medium text-gray-700">Endereço Completo</label>
                <input
                  {...register('endereco')}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
            </div>
          </CollapsibleSection>

          <CollapsibleSection
            title="Contato e Envio de Repasse"
            description="Defina opcionalmente outro responsável/número para comprovantes de repasse via WhatsApp."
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
                  placeholder="Ex: Roberto"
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
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Dados Bancários" defaultOpen>
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-700">Banco, Agência, Conta e PIX</label>
              <textarea
                {...register('dadosBancarios')}
                rows={3}
                className="w-full p-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
              />
            </div>
          </CollapsibleSection>
        </form>
      </DataModal>

      <ConfirmDialog
        isOpen={!!confirmDelete}
        title="Excluir Proprietário"
        message="Tem certeza que deseja excluir este proprietário? Esta ação não pode ser desfeita."
        onConfirm={confirmDeleteAction}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
