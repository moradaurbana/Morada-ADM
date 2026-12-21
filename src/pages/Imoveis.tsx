import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, addDoc, updateDoc, doc, deleteDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { Plus, Edit2, Trash2, MapPin, Home } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { syncBackendSchedulerFromFirestore } from '../lib/operationalAlerts';
import {
  PageHeader,
  FilterBar,
  ViewToggle,
  DataModal,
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

interface Imovel {
  id: string;
  codigo: string;
  tipo: 'Apartamento' | 'Casa' | 'Comercial' | 'Outro';
  endereco: string;
  nomeCondominio?: string;
  cep: string;
  area: number;
  dormitorios: number;
  vagas: number;
  valorLocacao: number;
  valorCondominio: number;
  condominioPagoPelaAdm?: boolean;
  diaVencimentoCondominio?: number | null;
  valorIptu: number;
  iptuAtivo: boolean;
  iptuPagoPelaAdm: boolean;
  diaVencimentoIptu?: number | null;
  iptuNumParcelas: number;
  iptuMesInicio: number;
  caracteristicas: string;
  status: 'Disponível' | 'Locado' | 'Inativo';
  proprietarioId: string;
  coProprietariosIds?: string[];
  createdAt: string;
}

interface Proprietario {
  id: string;
  nome: string;
}

export default function Imoveis() {
  const [imoveis, setImoveis] = useState<Imovel[]>([]);
  const [proprietarios, setProprietarios] = useState<Proprietario[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('basico');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('Todos');
  const [sortBy, setSortBy] = useState<string>('codigo_asc');
  const [saving, setSaving] = useState(false);

  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const { viewMode, setViewMode, density, toggleDensity, cellPadding, rowText } =
    useViewPreferences('imoveis', 'cards');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
    setValue,
    watch,
  } = useForm<Imovel>();
  const coProprietariosIds = watch('coProprietariosIds') || [];

  const addCoProprietario = () => {
    setValue('coProprietariosIds', [...coProprietariosIds, ''], { shouldDirty: true });
  };

  const removeCoProprietario = (index: number) => {
    const newIds = [...coProprietariosIds];
    newIds.splice(index, 1);
    setValue('coProprietariosIds', newIds, { shouldDirty: true });
  };

  const updateCoProprietario = (index: number, value: string) => {
    const newIds = [...coProprietariosIds];
    newIds[index] = value;
    setValue('coProprietariosIds', newIds, { shouldDirty: true });
  };

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [imoveisSnap, propsSnap] = await Promise.all([
        getDocs(collection(db, 'imoveis')),
        getDocs(collection(db, 'proprietarios')),
      ]);

      const imoveisData = imoveisSnap.docs.map(d => ({ id: d.id, ...d.data() } as Imovel));
      const propsData = propsSnap.docs.map(d => ({ id: d.id, nome: d.data().nome } as Proprietario));

      imoveisData.sort((a, b) =>
        (a.codigo || '').localeCompare(b.codigo || '', undefined, { numeric: true, sensitivity: 'base' })
      );
      propsData.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' }));

      setImoveis(imoveisData);
      setProprietarios(propsData);
    } catch (error) {
      setLoadError('Não foi possível carregar o portfólio de imóveis.');
      handleFirestoreError(error, OperationType.LIST, 'imoveis');
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = async (data: Imovel) => {
    try {
      setSaving(true);
      const formattedData = {
        ...data,
        area: Number(data.area) || 0,
        dormitorios: Number(data.dormitorios) || 0,
        vagas: Number(data.vagas) || 0,
        valorLocacao: Number(data.valorLocacao) || 0,
        valorCondominio: Number(data.valorCondominio) || 0,
        condominioPagoPelaAdm: Boolean(data.condominioPagoPelaAdm),
        diaVencimentoCondominio: data.diaVencimentoCondominio
          ? Math.min(31, Math.max(1, Number(data.diaVencimentoCondominio)))
          : null,
        valorIptu: Number(data.valorIptu) || 0,
        iptuAtivo: data.iptuAtivo || false,
        iptuPagoPelaAdm: data.iptuPagoPelaAdm || false,
        diaVencimentoIptu: data.diaVencimentoIptu
          ? Math.min(31, Math.max(1, Number(data.diaVencimentoIptu)))
          : null,
        iptuNumParcelas: Number(data.iptuNumParcelas) || 10,
        iptuMesInicio: Number(data.iptuMesInicio) || 2,
        coProprietariosIds: (data.coProprietariosIds || []).filter(id => id !== ''),
      };

      if (editingId) {
        await updateDoc(doc(db, 'imoveis', editingId), formattedData);
      } else {
        await addDoc(collection(db, 'imoveis'), {
          ...formattedData,
          createdAt: new Date().toISOString(),
        });
      }
      setIsModalOpen(false);
      reset();
      setEditingId(null);
      fetchData();
      void syncBackendSchedulerFromFirestore();
    } catch (error) {
      handleFirestoreError(error, editingId ? OperationType.UPDATE : OperationType.CREATE, 'imoveis');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (imovel: Imovel) => {
    reset(imovel);
    setEditingId(imovel.id);
    setActiveTab('basico');
    setIsModalOpen(true);
  };

  const handleDelete = (id: string) => {
    setConfirmDelete(id);
  };

  const confirmDeleteAction = async () => {
    if (!confirmDelete) return;
    try {
      await deleteDoc(doc(db, 'imoveis', confirmDelete));
      setConfirmDelete(null);
      fetchData();
      void syncBackendSchedulerFromFirestore();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `imoveis/${confirmDelete}`);
    }
  };

  const openNewModal = () => {
    reset({
      codigo: '',
      tipo: 'Apartamento',
      status: 'Disponível',
      proprietarioId: '',
      coProprietariosIds: [],
      endereco: '',
      cep: '',
      nomeCondominio: '',
      area: 0,
      dormitorios: 0,
      vagas: 0,
      caracteristicas: '',
      valorLocacao: 0,
      valorCondominio: 0,
      valorIptu: 0,
      iptuAtivo: false,
      iptuPagoPelaAdm: false,
      iptuNumParcelas: 10,
      iptuMesInicio: 2,
    });
    setEditingId(null);
    setActiveTab('basico');
    setIsModalOpen(true);
  };

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);

  const getProprietarioName = (id: string) =>
    proprietarios.find(p => p.id === id)?.nome || 'Desconhecido';

  const getStatusClass = (status: Imovel['status']) => {
    if (status === 'Disponível') return 'text-emerald-700';
    if (status === 'Locado') return 'text-blue-700';
    return 'text-gray-500';
  };

  const counts = useMemo(
    () => ({
      Todos: imoveis.length,
      Disponível: imoveis.filter(i => i.status === 'Disponível').length,
      Locado: imoveis.filter(i => i.status === 'Locado').length,
      Inativo: imoveis.filter(i => i.status === 'Inativo').length,
    }),
    [imoveis]
  );

  const filteredImoveis = useMemo(() => {
    const list = imoveis.filter(imovel => {
      const propName = getProprietarioName(imovel.proprietarioId);
      const coNames = (imovel.coProprietariosIds || []).map(getProprietarioName).join(' ');
      const matchesSearch = matchesMultiFieldSearch(debouncedSearch, [
        imovel.codigo,
        imovel.endereco,
        imovel.nomeCondominio,
        imovel.cep,
        imovel.tipo,
        propName,
        coNames,
      ]);
      const matchesStatus = filterStatus === 'Todos' || imovel.status === filterStatus;
      return matchesSearch && matchesStatus;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'aluguel_desc') return (b.valorLocacao || 0) - (a.valorLocacao || 0);
      if (sortBy === 'aluguel_asc') return (a.valorLocacao || 0) - (b.valorLocacao || 0);
      if (sortBy === 'area_desc') return (b.area || 0) - (a.area || 0);
      return (a.codigo || '').localeCompare(b.codigo || '', undefined, { numeric: true, sensitivity: 'base' });
    });
    return sorted;
  }, [imoveis, proprietarios, debouncedSearch, filterStatus, sortBy]);

  const hasActiveFilters = Boolean(searchTerm.trim() || filterStatus !== 'Todos');

  const clearFilters = () => {
    setSearchTerm('');
    setFilterStatus('Todos');
  };

  const modalTabs = [
    { id: 'basico', label: 'Dados & Proprietários', hasError: Boolean(errors.codigo || errors.proprietarioId) },
    { id: 'endereco', label: 'Endereço & Características', hasError: Boolean(errors.endereco) },
    { id: 'valores', label: 'Valores, Condomínio & IPTU', hasError: Boolean(errors.valorLocacao) },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Imóveis"
        subtitle="Gerencie o portfólio, proprietários e encargos recorrentes"
        count={imoveis.length}
        countLabel="imóveis"
        actions={
          <button
            type="button"
            onClick={openNewModal}
            className="h-9 bg-[#F47B20] text-white px-4 rounded-lg hover:bg-[#d96a1b] transition-colors inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap shrink-0"
          >
            <Plus size={16} />
            Novo Imóvel
          </button>
        }
      />

      {loadError && <ErrorState message={loadError} onRetry={fetchData} />}

      <FilterBar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Buscar por código, endereço, condomínio, CEP ou proprietário..."
        filters={[
          { value: 'Todos', label: 'Todos', count: counts.Todos },
          { value: 'Disponível', label: 'Disponível', count: counts.Disponível },
          { value: 'Locado', label: 'Locado', count: counts.Locado },
          { value: 'Inativo', label: 'Inativo', count: counts.Inativo },
        ]}
        activeFilter={filterStatus}
        onFilterChange={setFilterStatus}
        sortOptions={[
          { value: 'codigo_asc', label: 'Código (A–Z)' },
          { value: 'aluguel_desc', label: 'Maior aluguel' },
          { value: 'aluguel_asc', label: 'Menor aluguel' },
          { value: 'area_desc', label: 'Maior área (m²)' },
        ]}
        sortValue={sortBy}
        onSortChange={setSortBy}
        resultCount={filteredImoveis.length}
        totalCount={imoveis.length}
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
        viewMode === 'table' ? <SkeletonTable rows={6} cols={6} /> : <SkeletonCards count={6} />
      ) : filteredImoveis.length === 0 ? (
        <EmptyState
          icon={<Home size={20} />}
          title={hasActiveFilters ? 'Nenhum imóvel encontrado' : 'Nenhum imóvel cadastrado'}
          description={
            hasActiveFilters
              ? 'Ajuste sua pesquisa ou limpe os filtros para visualizar todos os imóveis.'
              : 'Cadastre o primeiro imóvel para associá-lo a contratos e rotinas financeiras.'
          }
          actionLabel={hasActiveFilters ? 'Limpar filtros' : 'Novo Imóvel'}
          onAction={hasActiveFilters ? clearFilters : openNewModal}
        />
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredImoveis.map(imovel => {
            const propName = getProprietarioName(imovel.proprietarioId);
            const coCount = imovel.coProprietariosIds?.length || 0;
            return (
              <div
                key={imovel.id}
                className="bg-white rounded-xl border border-gray-200 overflow-hidden flex flex-col hover:border-gray-300 transition-colors"
              >
                <div className="p-5 pb-3 flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className={cn('font-semibold', getStatusClass(imovel.status))}>
                        {imovel.status}
                      </span>
                      <span aria-hidden="true" className="text-gray-300">·</span>
                      <span className="text-gray-500 font-mono tabular-nums">{imovel.codigo}</span>
                    </div>
                    <h3 className="font-bold text-[#1E2732] text-base mt-0.5 truncate" title={imovel.nomeCondominio || imovel.tipo}>
                      {imovel.tipo}
                      {imovel.nomeCondominio ? ` — ${imovel.nomeCondominio}` : ''}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEdit(imovel)}
                      title="Editar imóvel"
                      aria-label={`Editar ${imovel.codigo}`}
                      className="p-1.5 text-gray-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                    >
                      <Edit2 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(imovel.id)}
                      title="Excluir imóvel"
                      aria-label={`Excluir ${imovel.codigo}`}
                      className="p-1.5 text-gray-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="px-5 pb-5 flex-1 flex flex-col gap-3.5">
                  <div className="flex items-start gap-2 text-xs text-gray-600">
                    <MapPin size={14} className="mt-0.5 shrink-0 text-gray-400" />
                    <TruncatedText text={imovel.endereco} className="line-clamp-2 whitespace-normal" />
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-xs border-y border-gray-100 py-2.5">
                    <div>
                      <p className="text-gray-400 text-[11px]">Área</p>
                      <p className="font-semibold text-[#1E2732] tabular-nums">{imovel.area || 0} m²</p>
                    </div>
                    <div className="border-x border-gray-100">
                      <p className="text-gray-400 text-[11px]">Quartos</p>
                      <p className="font-semibold text-[#1E2732] tabular-nums">{imovel.dormitorios || 0}</p>
                    </div>
                    <div>
                      <p className="text-gray-400 text-[11px]">Vagas</p>
                      <p className="font-semibold text-[#1E2732] tabular-nums">{imovel.vagas || 0}</p>
                    </div>
                  </div>

                  <div className="mt-auto space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-gray-500">Aluguel</span>
                      <span className="font-bold text-[#1E2732] tabular-nums">
                        {formatCurrency(imovel.valorLocacao)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-gray-500">Condomínio</span>
                      <span className="font-medium text-gray-700 tabular-nums">
                        {formatCurrency(imovel.valorCondominio)}
                        {imovel.condominioPagoPelaAdm && imovel.diaVencimentoCondominio
                          ? ` · Adm d.${imovel.diaVencimentoCondominio}`
                          : ''}
                      </span>
                    </div>
                    {imovel.iptuPagoPelaAdm && (
                      <div className="flex justify-between gap-2">
                        <span className="text-gray-500">IPTU (Adm)</span>
                        <span className="font-medium text-gray-700 tabular-nums">
                          {formatCurrency(imovel.valorIptu)}
                          {imovel.diaVencimentoIptu ? ` · d.${imovel.diaVencimentoIptu}` : ''}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between items-center gap-2 pt-2 border-t border-gray-100">
                      <span className="text-gray-400 shrink-0">Proprietário</span>
                      <span
                        className="font-medium text-gray-700 truncate max-w-[190px]"
                        title={`${propName}${coCount > 0 ? ` (+${coCount} coproprietário(s))` : ''}`}
                      >
                        {propName}
                        {coCount > 0 && <span className="text-blue-700"> (+{coCount})</span>}
                      </span>
                    </div>
                  </div>
                </div>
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
                  <th className={cellPadding}>Código / Tipo</th>
                  <th className={cellPadding}>Endereço</th>
                  <th className={cellPadding}>Proprietário</th>
                  <th className={cn(cellPadding, 'text-right')}>Área</th>
                  <th className={cn(cellPadding, 'text-right')}>Aluguel</th>
                  <th className={cn(cellPadding, 'text-right')}>Cond. / IPTU</th>
                  <th className={cellPadding}>Status</th>
                  <th className={cn(cellPadding, 'text-right')}>Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredImoveis.map(imovel => {
                  const propName = getProprietarioName(imovel.proprietarioId);
                  const coCount = imovel.coProprietariosIds?.length || 0;
                  return (
                    <tr key={imovel.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className={cn(cellPadding, 'whitespace-nowrap')}>
                        <div className="font-mono font-semibold text-[#1E2732] tabular-nums text-xs">
                          {imovel.codigo}
                        </div>
                        <div className="text-xs text-gray-500">{imovel.tipo}</div>
                      </td>
                      <td className={cn(cellPadding, 'max-w-[260px]')}>
                        <TruncatedText text={imovel.endereco} className="text-[#1E2732]" />
                        {imovel.nomeCondominio && (
                          <TruncatedText text={imovel.nomeCondominio} className="text-xs text-gray-500" />
                        )}
                      </td>
                      <td className={cn(cellPadding, 'max-w-[200px]')}>
                        <span
                          className="block truncate text-gray-700 text-xs"
                          title={`${propName}${coCount > 0 ? ` (+${coCount})` : ''}`}
                        >
                          {propName}
                          {coCount > 0 && <span className="text-blue-700 font-medium"> (+{coCount})</span>}
                        </span>
                      </td>
                      <td className={cn(cellPadding, 'text-right tabular-nums text-xs text-gray-700 whitespace-nowrap')}>
                        {imovel.area || 0} m²
                      </td>
                      <td className={cn(cellPadding, 'text-right font-semibold text-[#1E2732] tabular-nums text-xs whitespace-nowrap')}>
                        {formatCurrency(imovel.valorLocacao)}
                      </td>
                      <td className={cn(cellPadding, 'text-right tabular-nums text-xs text-gray-600 whitespace-nowrap')}>
                        <div>{formatCurrency(imovel.valorCondominio)}</div>
                        {(imovel.condominioPagoPelaAdm || imovel.iptuPagoPelaAdm) && (
                          <div className="text-[11px] text-amber-700">
                            {imovel.condominioPagoPelaAdm ? 'Cond. Adm' : ''}
                            {imovel.condominioPagoPelaAdm && imovel.iptuPagoPelaAdm ? ' · ' : ''}
                            {imovel.iptuPagoPelaAdm ? 'IPTU Adm' : ''}
                          </div>
                        )}
                      </td>
                      <td className={cn(cellPadding, 'text-xs font-semibold whitespace-nowrap', getStatusClass(imovel.status))}>
                        {imovel.status}
                      </td>
                      <td className={cn(cellPadding, 'text-right whitespace-nowrap')}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEdit(imovel)}
                            title="Editar imóvel"
                            aria-label={`Editar ${imovel.codigo}`}
                            className="p-1.5 text-gray-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(imovel.id)}
                            title="Excluir imóvel"
                            aria-label={`Excluir ${imovel.codigo}`}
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
        title={editingId ? 'Editar Imóvel' : 'Novo Imóvel'}
        subtitle="Organize dados cadastrais, endereço, características e encargos recorrentes"
        size="3xl"
        isDirty={isDirty}
        tabs={modalTabs}
        activeTab={activeTab}
        onTabChange={setActiveTab}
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
              form="form-imovel"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium bg-[#1E2732] text-white rounded-lg hover:bg-gray-800 disabled:opacity-60 transition-colors"
            >
              {saving ? 'Salvando...' : 'Salvar Imóvel'}
            </button>
          </>
        }
      >
        <form id="form-imovel" onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          {activeTab === 'basico' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Código *</label>
                <input
                  {...register('codigo', { required: true })}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  placeholder="Ex: MU-001"
                />
                {errors.codigo && <span className="text-xs text-red-600">Campo obrigatório</span>}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Tipo *</label>
                <select
                  {...register('tipo')}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                >
                  <option value="Apartamento">Apartamento</option>
                  <option value="Casa">Casa</option>
                  <option value="Comercial">Comercial</option>
                  <option value="Outro">Outro</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Status *</label>
                <select
                  {...register('status')}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                >
                  <option value="Disponível">Disponível</option>
                  <option value="Locado">Locado</option>
                  <option value="Inativo">Inativo</option>
                </select>
              </div>
              <div className="space-y-1 md:col-span-3">
                <label className="text-xs font-medium text-gray-700">Proprietário Principal *</label>
                <select
                  {...register('proprietarioId', { required: true })}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                >
                  <option value="">Selecione um proprietário</option>
                  {proprietarios.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.nome}
                    </option>
                  ))}
                </select>
                {errors.proprietarioId && <span className="text-xs text-red-600">Campo obrigatório</span>}
              </div>

              <div className="space-y-2 md:col-span-3 pt-2 border-t border-gray-100">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-medium text-gray-700">Co-proprietários (opcional)</label>
                  <button
                    type="button"
                    onClick={addCoProprietario}
                    className="text-xs text-[#F47B20] font-semibold hover:underline inline-flex items-center gap-1"
                  >
                    <Plus size={14} /> Adicionar Co-proprietário
                  </button>
                </div>
                {coProprietariosIds.length === 0 ? (
                  <p className="text-xs text-gray-400">Nenhum co-proprietário vinculado a este imóvel.</p>
                ) : (
                  coProprietariosIds.map((id, index) => (
                    <div key={index} className="flex gap-2 items-center">
                      <select
                        value={id}
                        onChange={e => updateCoProprietario(index, e.target.value)}
                        className="flex-1 h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                      >
                        <option value="">Selecione um co-proprietário</option>
                        {proprietarios.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.nome}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => removeCoProprietario(index)}
                        aria-label="Remover co-proprietário"
                        className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'endereco' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="space-y-1 md:col-span-3">
                  <label className="text-xs font-medium text-gray-700">Endereço Completo *</label>
                  <input
                    {...register('endereco', { required: true })}
                    className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  />
                  {errors.endereco && <span className="text-xs text-red-600">Campo obrigatório</span>}
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">CEP</label>
                  <input
                    {...register('cep')}
                    className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  />
                </div>
                <div className="space-y-1 md:col-span-4">
                  <label className="text-xs font-medium text-gray-700">Nome do Condomínio (opcional)</label>
                  <input
                    {...register('nomeCondominio')}
                    className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                    placeholder="Ex: Condomínio Morada do Sol"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-4 border-t border-gray-100">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">Área (m²)</label>
                  <input
                    type="number"
                    step="0.01"
                    {...register('area')}
                    className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">Dormitórios</label>
                  <input
                    type="number"
                    {...register('dormitorios')}
                    className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">Vagas</label>
                  <input
                    type="number"
                    {...register('vagas')}
                    className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  />
                </div>
                <div className="space-y-1 col-span-3">
                  <label className="text-xs font-medium text-gray-700">Outras Características</label>
                  <textarea
                    {...register('caracteristicas')}
                    rows={3}
                    className="w-full p-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                    placeholder="Piscina, churrasqueira, etc..."
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'valores' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">Valor Locação (R$) *</label>
                  <input
                    type="number"
                    step="0.01"
                    {...register('valorLocacao', { required: true })}
                    className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">Condomínio (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    {...register('valorCondominio')}
                    className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">IPTU (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    {...register('valorIptu')}
                    className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-gray-100">
                <div className="space-y-3">
                  <label className="flex items-center gap-2 text-sm font-semibold text-[#1E2732] cursor-pointer">
                    <input
                      type="checkbox"
                      {...register('condominioPagoPelaAdm')}
                      className="w-4 h-4 text-[#F47B20] border-gray-300 rounded focus:ring-[#F47B20]"
                    />
                    Condomínio pago pela administração
                  </label>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-gray-700">Dia de Vencimento do Condomínio (1–31)</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      {...register('diaVencimentoCondominio')}
                      className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                      placeholder="Ex: 10"
                    />
                    <p className="text-[11px] text-gray-500">
                      Gera alertas antecipados na plataforma e por WhatsApp para pagamento do boleto.
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="flex items-center gap-2 text-sm font-semibold text-[#1E2732] cursor-pointer">
                    <input
                      type="checkbox"
                      {...register('iptuAtivo')}
                      className="w-4 h-4 text-[#F47B20] border-gray-300 rounded focus:ring-[#F47B20]"
                    />
                    Ativar cobrança automática de IPTU
                  </label>
                  <label className="flex items-center gap-2 text-sm font-semibold text-[#1E2732] cursor-pointer">
                    <input
                      type="checkbox"
                      {...register('iptuPagoPelaAdm')}
                      className="w-4 h-4 text-[#F47B20] border-gray-300 rounded focus:ring-[#F47B20]"
                    />
                    IPTU pago pela administração
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-gray-700">Dia Venc.</label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        {...register('diaVencimentoIptu')}
                        className="w-full h-9 px-2.5 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] outline-none"
                        placeholder="15"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-gray-700">Parcelas</label>
                      <input
                        type="number"
                        {...register('iptuNumParcelas')}
                        className="w-full h-9 px-2.5 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] outline-none"
                        placeholder="10"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-gray-700">Mês Início</label>
                      <select
                        {...register('iptuMesInicio')}
                        className="w-full h-9 px-2 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] outline-none bg-white"
                      >
                        {['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'].map(
                          (m, i) => (
                            <option key={m} value={String(i + 1)}>
                              {m}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </form>
      </DataModal>

      <ConfirmDialog
        isOpen={!!confirmDelete}
        title="Excluir Imóvel"
        message="Tem certeza que deseja excluir este imóvel? Esta ação não pode ser desfeita."
        onConfirm={confirmDeleteAction}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
