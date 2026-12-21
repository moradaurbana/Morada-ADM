import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, addDoc, updateDoc, doc, deleteDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { Plus, Edit2, Trash2, FileText, AlertTriangle, Clock } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { format, differenceInDays, parseISO, setYear, getYear, isBefore, addYears, isAfter, subMonths } from 'date-fns';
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

interface Contrato {
  id: string;
  codigo: string;
  imovelId: string;
  proprietarioId: string;
  inquilinoId: string;
  dataInicio: string;
  dataTermino: string;
  prazoMeses: number;
  tipoGarantia: string;
  valorAluguel: number;
  indiceReajuste: 'IGP-M' | 'IPCA' | 'INPC' | 'Outro';
  diaVencimento: number;
  taxaAdministracao: number;
  taxasAdicionais: string;
  status: 'Ativo' | 'Encerrado' | 'Inadimplente';
  lastAdjustmentDate?: string;
  coInquilinosIds?: string[];
  coProprietariosIds?: string[];
  createdAt: string;
}

interface ReferenceData {
  id: string;
  nome?: string;
  codigo?: string;
  endereco?: string;
}

export default function Contratos() {
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [imoveis, setImoveis] = useState<ReferenceData[]>([]);
  const [proprietarios, setProprietarios] = useState<ReferenceData[]>([]);
  const [inquilinos, setInquilinos] = useState<ReferenceData[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('partes');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('Todos');
  const [sortBy, setSortBy] = useState<string>('codigo_asc');
  const [saving, setSaving] = useState(false);

  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const { viewMode, setViewMode, density, toggleDensity, cellPadding, rowText } =
    useViewPreferences('contratos', 'table');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
    setValue,
    watch,
  } = useForm<Contrato>();
  const coInquilinosIds = watch('coInquilinosIds') || [];
  const coProprietariosIds = watch('coProprietariosIds') || [];

  const addCoInquilino = () => {
    setValue('coInquilinosIds', [...coInquilinosIds, ''], { shouldDirty: true });
  };

  const removeCoInquilino = (index: number) => {
    const newIds = [...coInquilinosIds];
    newIds.splice(index, 1);
    setValue('coInquilinosIds', newIds, { shouldDirty: true });
  };

  const updateCoInquilino = (index: number, value: string) => {
    const newIds = [...coInquilinosIds];
    newIds[index] = value;
    setValue('coInquilinosIds', newIds, { shouldDirty: true });
  };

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
      const [contratosSnap, imoveisSnap, propsSnap, inqsSnap] = await Promise.all([
        getDocs(collection(db, 'contratos')),
        getDocs(collection(db, 'imoveis')),
        getDocs(collection(db, 'proprietarios')),
        getDocs(collection(db, 'inquilinos')),
      ]);

      const fetchedContratos = contratosSnap.docs.map(d => ({ id: d.id, ...d.data() } as Contrato));
      fetchedContratos.sort((a, b) =>
        (a.codigo || '').localeCompare(b.codigo || '', undefined, { numeric: true, sensitivity: 'base' })
      );

      const propsData = propsSnap.docs.map(d => ({ id: d.id, nome: d.data().nome } as ReferenceData));
      const inqsData = inqsSnap.docs.map(d => ({ id: d.id, nome: d.data().nome } as ReferenceData));
      const imosData = imoveisSnap.docs.map(
        d => ({ id: d.id, codigo: d.data().codigo, endereco: d.data().endereco } as ReferenceData)
      );

      propsData.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' }));
      inqsData.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' }));
      imosData.sort((a, b) =>
        (a.codigo || '').localeCompare(b.codigo || '', undefined, { numeric: true, sensitivity: 'base' })
      );

      setContratos(fetchedContratos);
      setImoveis(imosData);
      setProprietarios(propsData);
      setInquilinos(inqsData);
    } catch (error) {
      setLoadError('Não foi possível carregar os contratos de locação.');
      handleFirestoreError(error, OperationType.LIST, 'contratos');
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = async (data: Contrato) => {
    try {
      setSaving(true);
      const formattedData = {
        ...data,
        prazoMeses: Number(data.prazoMeses) || 0,
        valorAluguel: Number(data.valorAluguel) || 0,
        diaVencimento: Number(data.diaVencimento) || 1,
        taxaAdministracao: Number(data.taxaAdministracao) || 0,
        coInquilinosIds: (data.coInquilinosIds || []).filter(id => id !== ''),
        coProprietariosIds: (data.coProprietariosIds || []).filter(id => id !== ''),
      };

      if (editingId) {
        await updateDoc(doc(db, 'contratos', editingId), formattedData);
      } else {
        await addDoc(collection(db, 'contratos'), {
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
      handleFirestoreError(error, editingId ? OperationType.UPDATE : OperationType.CREATE, 'contratos');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (contrato: Contrato) => {
    reset({
      ...contrato,
      dataInicio: contrato.dataInicio ? contrato.dataInicio.split('T')[0] : '',
      dataTermino: contrato.dataTermino ? contrato.dataTermino.split('T')[0] : '',
    });
    setEditingId(contrato.id);
    setActiveTab('partes');
    setIsModalOpen(true);
  };

  const handleDelete = (id: string) => {
    setConfirmDelete(id);
  };

  const confirmDeleteAction = async () => {
    if (!confirmDelete) return;
    try {
      await deleteDoc(doc(db, 'contratos', confirmDelete));
      setConfirmDelete(null);
      fetchData();
      void syncBackendSchedulerFromFirestore();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `contratos/${confirmDelete}`);
    }
  };

  const openNewModal = () => {
    let nextCodigo = 'CT-0001';
    if (contratos.length > 0) {
      const codigos = contratos
        .map(c => {
          const match = c.codigo.match(/CT-(\d+)/i);
          return match ? parseInt(match[1], 10) : 0;
        })
        .filter(n => n > 0);
      if (codigos.length > 0) {
        const maxCodigo = Math.max(...codigos);
        nextCodigo = `CT-${(maxCodigo + 1).toString().padStart(4, '0')}`;
      }
    }

    reset({
      codigo: nextCodigo,
      status: 'Ativo',
      imovelId: '',
      proprietarioId: '',
      inquilinoId: '',
      coProprietariosIds: [],
      coInquilinosIds: [],
      dataInicio: '',
      dataTermino: '',
      indiceReajuste: 'IGP-M',
      diaVencimento: 5,
      taxaAdministracao: 10,
      tipoGarantia: '',
    });
    setEditingId(null);
    setActiveTab('partes');
    setIsModalOpen(true);
  };

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);

  const getNome = (id: string, list: ReferenceData[]) =>
    list.find(item => item.id === id)?.nome || 'Desconhecido';

  const getImovelInfo = (id: string) => {
    const imovel = imoveis.find(item => item.id === id);
    return imovel ? `${imovel.codigo} - ${imovel.endereco}` : 'Desconhecido';
  };

  const getContractAlerts = (contrato: Contrato) => {
    const hoje = new Date();
    const alerts: Array<{ key: string; label: string; critical: boolean; icon: 'clock' | 'alert' }> = [];

    const dTermino = contrato.dataTermino ? parseISO(contrato.dataTermino) : null;
    if (dTermino && !Number.isNaN(dTermino.getTime())) {
      const diff = differenceInDays(dTermino, hoje);
      if (diff <= 40 && diff >= -30) {
        alerts.push({
          key: 'venc',
          label: diff < 0 ? `Vencido há ${Math.abs(diff)}d` : `Vence em ${diff}d`,
          critical: diff <= 15,
          icon: 'clock',
        });
      }
    }

    const dInicio = contrato.dataInicio ? parseISO(contrato.dataInicio) : null;
    if (dInicio && !Number.isNaN(dInicio.getTime())) {
      let proximo = setYear(dInicio, getYear(hoje));
      if (isBefore(proximo, hoje) && differenceInDays(hoje, proximo) > 30) {
        proximo = addYears(proximo, 1);
      }
      const diffR = differenceInDays(proximo, hoje);

      let jaAjustado = false;
      if (contrato.lastAdjustmentDate) {
        const ultimaData = parseISO(contrato.lastAdjustmentDate);
        if (getYear(ultimaData) === getYear(proximo) || isAfter(ultimaData, subMonths(proximo, 1))) {
          jaAjustado = true;
        }
      }

      const meses = Math.floor(differenceInDays(hoje, dInicio) / 30);
      if (!jaAjustado && meses >= 11 && diffR <= 40 && diffR >= -30) {
        alerts.push({
          key: 'reaj',
          label: diffR < 0 ? `Reajuste atrasado ${Math.abs(diffR)}d` : `Reajuste em ${diffR}d`,
          critical: diffR <= 15,
          icon: 'alert',
        });
      }
    }

    return alerts;
  };

  const counts = useMemo(
    () => ({
      Todos: contratos.length,
      Ativo: contratos.filter(c => c.status === 'Ativo').length,
      Inadimplente: contratos.filter(c => c.status === 'Inadimplente').length,
      Encerrado: contratos.filter(c => c.status === 'Encerrado').length,
    }),
    [contratos]
  );

  const filteredContratos = useMemo(() => {
    const list = contratos.filter(contrato => {
      const imovelInfo = getImovelInfo(contrato.imovelId);
      const inquilinoNome = getNome(contrato.inquilinoId, inquilinos);
      const proprietarioNome = getNome(contrato.proprietarioId, proprietarios);
      const coPropNames = (contrato.coProprietariosIds || []).map(id => getNome(id, proprietarios)).join(' ');
      const coInqNames = (contrato.coInquilinosIds || []).map(id => getNome(id, inquilinos)).join(' ');

      const matchesSearch = matchesMultiFieldSearch(debouncedSearch, [
        contrato.codigo,
        imovelInfo,
        inquilinoNome,
        proprietarioNome,
        coPropNames,
        coInqNames,
        contrato.indiceReajuste,
      ]);
      const matchesStatus = filterStatus === 'Todos' || contrato.status === filterStatus;
      return matchesSearch && matchesStatus;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'aluguel_desc') return (b.valorAluguel || 0) - (a.valorAluguel || 0);
      if (sortBy === 'aluguel_asc') return (a.valorAluguel || 0) - (b.valorAluguel || 0);
      if (sortBy === 'termino_asc') return (a.dataTermino || '9999').localeCompare(b.dataTermino || '9999');
      return (a.codigo || '').localeCompare(b.codigo || '', undefined, { numeric: true, sensitivity: 'base' });
    });
    return sorted;
  }, [contratos, imoveis, inquilinos, proprietarios, debouncedSearch, filterStatus, sortBy]);

  const hasActiveFilters = Boolean(searchTerm.trim() || filterStatus !== 'Todos');

  const clearFilters = () => {
    setSearchTerm('');
    setFilterStatus('Todos');
  };

  const getStatusClass = (status: Contrato['status']) => {
    if (status === 'Ativo') return 'text-emerald-700';
    if (status === 'Inadimplente') return 'text-red-700';
    return 'text-gray-500';
  };

  const modalTabs = [
    {
      id: 'partes',
      label: 'Partes & Imóvel',
      hasError: Boolean(errors.codigo || errors.imovelId || errors.proprietarioId || errors.inquilinoId),
    },
    {
      id: 'valores',
      label: 'Prazos, Valores & Reajuste',
      hasError: Boolean(errors.dataInicio || errors.dataTermino || errors.diaVencimento || errors.valorAluguel),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Contratos"
        subtitle="Gestão de contratos de locação, prazos, reajustes e coproprietários"
        count={contratos.length}
        countLabel="contratos"
        actions={
          <button
            type="button"
            onClick={openNewModal}
            className="h-9 bg-[#F47B20] text-white px-4 rounded-lg hover:bg-[#d96a1b] transition-colors inline-flex items-center gap-2 text-sm font-medium whitespace-nowrap shrink-0"
          >
            <Plus size={16} />
            Novo Contrato
          </button>
        }
      />

      {loadError && <ErrorState message={loadError} onRetry={fetchData} />}

      <FilterBar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Buscar por código, imóvel, inquilino ou proprietário..."
        filters={[
          { value: 'Todos', label: 'Todos', count: counts.Todos },
          { value: 'Ativo', label: 'Ativo', count: counts.Ativo },
          { value: 'Inadimplente', label: 'Inadimplente', count: counts.Inadimplente },
          { value: 'Encerrado', label: 'Encerrado', count: counts.Encerrado },
        ]}
        activeFilter={filterStatus}
        onFilterChange={setFilterStatus}
        sortOptions={[
          { value: 'codigo_asc', label: 'Código (A–Z)' },
          { value: 'termino_asc', label: 'Término mais próximo' },
          { value: 'aluguel_desc', label: 'Maior aluguel' },
          { value: 'aluguel_asc', label: 'Menor aluguel' },
        ]}
        sortValue={sortBy}
        onSortChange={setSortBy}
        resultCount={filteredContratos.length}
        totalCount={contratos.length}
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
      ) : filteredContratos.length === 0 ? (
        <EmptyState
          icon={<FileText size={20} />}
          title={hasActiveFilters ? 'Nenhum contrato encontrado' : 'Nenhum contrato cadastrado'}
          description={
            hasActiveFilters
              ? 'Ajuste a busca ou limpe os filtros para visualizar todos os contratos.'
              : 'Crie o primeiro contrato de locação para iniciar cobranças e repasses.'
          }
          actionLabel={hasActiveFilters ? 'Limpar filtros' : 'Novo Contrato'}
          onAction={hasActiveFilters ? clearFilters : openNewModal}
        />
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredContratos.map(contrato => {
            const alerts = getContractAlerts(contrato);
            const coProps = contrato.coProprietariosIds?.length || 0;
            const coInqs = contrato.coInquilinosIds?.length || 0;
            return (
              <div
                key={contrato.id}
                className="bg-white border border-gray-200 rounded-xl p-5 flex flex-col gap-3 hover:border-gray-300 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className={cn('font-semibold', getStatusClass(contrato.status))}>
                        {contrato.status}
                      </span>
                      <span aria-hidden="true" className="text-gray-300">·</span>
                      <span className="font-mono font-semibold text-[#1E2732] tabular-nums">
                        {contrato.codigo}
                      </span>
                    </div>
                    <TruncatedText
                      text={getImovelInfo(contrato.imovelId)}
                      className="text-sm font-semibold text-[#1E2732] mt-1"
                    />
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEdit(contrato)}
                      title="Editar contrato"
                      aria-label={`Editar ${contrato.codigo}`}
                      className="p-1.5 text-gray-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                    >
                      <Edit2 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(contrato.id)}
                      title="Excluir contrato"
                      aria-label={`Excluir ${contrato.codigo}`}
                      className="p-1.5 text-gray-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-gray-100 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-400">Locatário</span>
                    <span className="text-[#1E2732] truncate max-w-[200px]" title={getNome(contrato.inquilinoId, inquilinos)}>
                      {getNome(contrato.inquilinoId, inquilinos)}
                      {coInqs > 0 ? ` (+${coInqs})` : ''}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-400">Locador</span>
                    <span className="text-gray-700 truncate max-w-[200px]" title={getNome(contrato.proprietarioId, proprietarios)}>
                      {getNome(contrato.proprietarioId, proprietarios)}
                      {coProps > 0 && <span className="text-blue-700 font-medium"> (+{coProps} cota)</span>}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-400">Vigência</span>
                    <span className="tabular-nums text-gray-700">
                      {contrato.dataInicio ? format(new Date(contrato.dataInicio), 'dd/MM/yyyy') : '—'} a{' '}
                      {contrato.dataTermino ? format(new Date(contrato.dataTermino), 'dd/MM/yyyy') : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline gap-2 pt-2 border-t border-gray-100">
                    <span className="text-gray-400">
                      Aluguel · d.{contrato.diaVencimento} · {contrato.taxaAdministracao}%
                    </span>
                    <span className="font-bold text-sm text-[#1E2732] tabular-nums">
                      {formatCurrency(contrato.valorAluguel)}
                    </span>
                  </div>
                </div>

                {alerts.length > 0 && (
                  <div className="pt-2 border-t border-gray-100 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-semibold">
                    {alerts.map(a => (
                      <span
                        key={a.key}
                        className={cn(
                          'inline-flex items-center gap-1',
                          a.critical ? 'text-red-700' : 'text-amber-700'
                        )}
                      >
                        {a.icon === 'clock' ? <Clock size={12} /> : <AlertTriangle size={12} />}
                        {a.label}
                      </span>
                    ))}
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
                  <th className={cellPadding}>Contrato / Vigência</th>
                  <th className={cellPadding}>Imóvel</th>
                  <th className={cellPadding}>Inquilino / Proprietário</th>
                  <th className={cn(cellPadding, 'text-right')}>Aluguel</th>
                  <th className={cn(cellPadding, 'text-right')}>Taxa Adm</th>
                  <th className={cellPadding}>Status</th>
                  <th className={cn(cellPadding, 'text-right')}>Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredContratos.map(contrato => {
                  const alerts = getContractAlerts(contrato);
                  const coProps = contrato.coProprietariosIds?.length || 0;
                  const coInqs = contrato.coInquilinosIds?.length || 0;
                  return (
                    <tr key={contrato.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className={cn(cellPadding, 'whitespace-nowrap')}>
                        <div className="font-mono font-semibold text-[#1E2732] tabular-nums text-xs">
                          {contrato.codigo}
                        </div>
                        <div className="text-xs text-gray-500 tabular-nums mt-0.5">
                          {contrato.dataInicio ? format(new Date(contrato.dataInicio), 'dd/MM/yy') : '—'} a{' '}
                          {contrato.dataTermino ? format(new Date(contrato.dataTermino), 'dd/MM/yy') : '—'}
                        </div>
                        {alerts.length > 0 && (
                          <div className="mt-1 flex flex-col gap-0.5">
                            {alerts.map(a => (
                              <span
                                key={a.key}
                                className={cn(
                                  'inline-flex items-center gap-1 text-[11px] font-semibold',
                                  a.critical ? 'text-red-700' : 'text-amber-700'
                                )}
                              >
                                {a.icon === 'clock' ? <Clock size={11} /> : <AlertTriangle size={11} />}
                                {a.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className={cn(cellPadding, 'max-w-[230px]')}>
                        <TruncatedText text={getImovelInfo(contrato.imovelId)} className="text-gray-700 text-xs" />
                      </td>
                      <td className={cn(cellPadding, 'max-w-[210px]')}>
                        <p
                          className="text-xs font-medium text-[#1E2732] truncate"
                          title={getNome(contrato.inquilinoId, inquilinos)}
                        >
                          I: {getNome(contrato.inquilinoId, inquilinos)}
                          {coInqs > 0 ? ` (+${coInqs})` : ''}
                        </p>
                        <p
                          className="text-xs text-gray-500 truncate mt-0.5"
                          title={getNome(contrato.proprietarioId, proprietarios)}
                        >
                          P: {getNome(contrato.proprietarioId, proprietarios)}
                          {coProps > 0 && (
                            <span className="text-blue-700 font-medium"> (+{coProps} cota)</span>
                          )}
                        </p>
                      </td>
                      <td className={cn(cellPadding, 'text-right whitespace-nowrap')}>
                        <div className="font-semibold text-[#1E2732] tabular-nums text-xs">
                          {formatCurrency(contrato.valorAluguel)}
                        </div>
                        <div className="text-[11px] text-gray-500 tabular-nums">
                          Venc. dia {contrato.diaVencimento}
                        </div>
                      </td>
                      <td className={cn(cellPadding, 'text-right tabular-nums text-xs text-gray-700 whitespace-nowrap')}>
                        <div>{contrato.taxaAdministracao}%</div>
                        <div className="text-[11px] text-gray-400">{contrato.indiceReajuste}</div>
                      </td>
                      <td className={cn(cellPadding, 'text-xs font-semibold whitespace-nowrap', getStatusClass(contrato.status))}>
                        {contrato.status}
                      </td>
                      <td className={cn(cellPadding, 'text-right whitespace-nowrap')}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEdit(contrato)}
                            title="Editar contrato"
                            aria-label={`Editar ${contrato.codigo}`}
                            className="p-1.5 text-gray-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(contrato.id)}
                            title="Excluir contrato"
                            aria-label={`Excluir ${contrato.codigo}`}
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
        title={editingId ? 'Editar Contrato' : 'Novo Contrato'}
        subtitle="Partes vinculadas, prazos, índice de reajuste e taxa de administração"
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
              form="form-contrato"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium bg-[#1E2732] text-white rounded-lg hover:bg-gray-800 disabled:opacity-60 transition-colors"
            >
              {saving ? 'Salvando...' : 'Salvar Contrato'}
            </button>
          </>
        }
      >
        <form id="form-contrato" onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          {activeTab === 'partes' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">Código *</label>
                  <input
                    {...register('codigo', { required: true })}
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none bg-gray-50"
                    placeholder="Ex: CT-0001"
                    readOnly={!editingId}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">Status *</label>
                  <select
                    {...register('status')}
                    className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  >
                    <option value="Ativo">Ativo</option>
                    <option value="Encerrado">Encerrado</option>
                    <option value="Inadimplente">Inadimplente</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Imóvel *</label>
                <select
                  {...register('imovelId', { required: true })}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                >
                  <option value="">Selecione um imóvel</option>
                  {imoveis.map(i => (
                    <option key={i.id} value={i.id}>
                      {i.codigo} - {i.endereco}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-3 pt-2 border-t border-gray-100">
                <div className="space-y-1">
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
                </div>

                <div className="space-y-2">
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
                  {coProprietariosIds.map((id, index) => (
                    <div key={index} className="flex gap-2 items-center">
                      <select
                        value={id}
                        onChange={e => updateCoProprietario(index, e.target.value)}
                        className="flex-1 h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] outline-none"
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
                  ))}
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-gray-100">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-700">Inquilino Principal *</label>
                  <select
                    {...register('inquilinoId', { required: true })}
                    className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                  >
                    <option value="">Selecione um inquilino</option>
                    {inquilinos.map(i => (
                      <option key={i.id} value={i.id}>
                        {i.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-medium text-gray-700">Co-inquilinos (opcional)</label>
                    <button
                      type="button"
                      onClick={addCoInquilino}
                      className="text-xs text-[#F47B20] font-semibold hover:underline inline-flex items-center gap-1"
                    >
                      <Plus size={14} /> Adicionar Co-inquilino
                    </button>
                  </div>
                  {coInquilinosIds.map((id, index) => (
                    <div key={index} className="flex gap-2 items-center">
                      <select
                        value={id}
                        onChange={e => updateCoInquilino(index, e.target.value)}
                        className="flex-1 h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] outline-none"
                      >
                        <option value="">Selecione um co-inquilino</option>
                        {inquilinos.map(i => (
                          <option key={i.id} value={i.id}>
                            {i.nome}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => removeCoInquilino(index)}
                        aria-label="Remover co-inquilino"
                        className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'valores' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Data Início *</label>
                <input
                  type="date"
                  {...register('dataInicio', { required: true })}
                  className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Data Término *</label>
                <input
                  type="date"
                  {...register('dataTermino', { required: true })}
                  className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Prazo (Meses)</label>
                <input
                  type="number"
                  {...register('prazoMeses')}
                  className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Dia Vencimento *</label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  {...register('diaVencimento', { required: true })}
                  className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Valor Aluguel (R$) *</label>
                <input
                  type="number"
                  step="0.01"
                  {...register('valorAluguel', { required: true })}
                  className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Taxa Adm. (%)</label>
                <input
                  type="number"
                  step="0.00001"
                  {...register('taxaAdministracao')}
                  className="w-full h-10 px-3 text-sm tabular-nums border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Índice Reajuste</label>
                <select
                  {...register('indiceReajuste')}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                >
                  <option value="IGP-M">IGP-M</option>
                  <option value="IPCA">IPCA</option>
                  <option value="INPC">INPC</option>
                  <option value="Outro">Outro</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-700">Tipo Garantia</label>
                <input
                  {...register('tipoGarantia')}
                  className="w-full h-10 px-3 text-sm border border-gray-300 rounded-lg focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none"
                />
              </div>
            </div>
          )}
        </form>
      </DataModal>

      <ConfirmDialog
        isOpen={!!confirmDelete}
        title="Excluir Contrato"
        message="Tem certeza que deseja excluir este contrato? Esta ação não pode ser desfeita."
        onConfirm={confirmDeleteAction}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
