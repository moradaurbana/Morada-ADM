import React, { useMemo, useState } from 'react';
import { Chamado } from '../../types/manutencao';
import { Edit2, Trash2, Wrench } from 'lucide-react';
import { ConfirmDialog } from '../ConfirmDialog';
import {
  EmptyState,
  FilterBar,
  TruncatedText,
  ViewToggle,
  matchesMultiFieldSearch,
  useDebouncedValue,
  useViewPreferences,
} from '../ui';

interface Props {
  chamados: Chamado[];
  imoveis: Record<string, any>;
  inquilinos: Record<string, any>;
  proprietarios: Record<string, any>;
  onAdd: (data: Partial<Chamado>) => Promise<void>;
  onUpdate: (id: string, data: Partial<Chamado>) => Promise<void>;
  onEdit?: (chamado: Chamado) => void;
  onDelete?: (id: string) => void;
}

export default function ChamadosTab({ chamados, imoveis, inquilinos, proprietarios, onEdit, onDelete }: Props) {
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const [statusFilter, setStatusFilter] = useState('todos');
  const [sortBy, setSortBy] = useState('recentes');
  const [chamadoToDelete, setChamadoToDelete] = useState<string | null>(null);
  const { viewMode, setViewMode, density, toggleDensity } = useViewPreferences('chamados', 'table');

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'Concluído':
      case 'Aprovado':
        return 'text-emerald-700';
      case 'Em execução':
      case 'Aguardando aprovação':
        return 'text-amber-700';
      case 'Cancelado':
      case 'Reprovado':
      case 'Suspenso':
        return 'text-red-700';
      case 'Em análise':
      case 'Agendado':
        return 'text-blue-700';
      default:
        return 'text-gray-700';
    }
  };

  const getPrioridadeColor = (prioridade: string) => {
    switch (prioridade) {
      case 'Emergencial':
        return 'text-red-700 font-semibold';
      case 'Alta':
        return 'text-[#C25E12] font-semibold';
      case 'Média':
        return 'text-blue-700';
      default:
        return 'text-gray-600';
    }
  };

  const counts = useMemo(() => {
    const abertos = chamados.filter(c => !['Concluído', 'Cancelado', 'Reprovado'].includes(c.status)).length;
    const emergenciais = chamados.filter(c => c.prioridade === 'Emergencial' || c.prioridade === 'Alta').length;
    const concluidos = chamados.filter(c => c.status === 'Concluído').length;
    return { todos: chamados.length, abertos, emergenciais, concluidos };
  }, [chamados]);

  const filtered = useMemo(() => {
    const list = chamados.filter(c => {
      if (statusFilter === 'abertos' && ['Concluído', 'Cancelado', 'Reprovado'].includes(c.status)) return false;
      if (statusFilter === 'emergenciais' && c.prioridade !== 'Emergencial' && c.prioridade !== 'Alta') return false;
      if (statusFilter === 'concluidos' && c.status !== 'Concluído') return false;

      const imovel = imoveis[c.imovelId];
      const prop = proprietarios[imovel?.proprietarioId];
      return matchesMultiFieldSearch(debouncedSearch, [
        `CH-${c.numero.toString().padStart(4, '0')}`,
        String(c.numero),
        c.categoria,
        c.subcategoria,
        c.status,
        c.prioridade,
        imovel?.endereco,
        imovel?.codigo,
        prop?.nome,
        c.solicitante?.nome,
      ]);
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'numero_desc') return b.numero - a.numero;
      if (sortBy === 'numero_asc') return a.numero - b.numero;
      return new Date(b.dataAbertura).getTime() - new Date(a.dataAbertura).getTime();
    });
  }, [chamados, imoveis, proprietarios, inquilinos, debouncedSearch, statusFilter, sortBy]);

  const hasActiveFilters = Boolean(searchTerm.trim()) || statusFilter !== 'todos' || sortBy !== 'recentes';
  const cellPad = density === 'compact' ? 'px-3 py-2' : 'px-4 py-3';

  return (
    <div className="space-y-4">
      <FilterBar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Buscar por número, imóvel, proprietário, solicitante ou categoria..."
        filters={[
          { value: 'todos', label: 'Todos', count: counts.todos },
          { value: 'abertos', label: 'Em aberto', count: counts.abertos },
          { value: 'emergenciais', label: 'Alta / Emerg.', count: counts.emergenciais },
          { value: 'concluidos', label: 'Concluídos', count: counts.concluidos },
        ]}
        activeFilter={statusFilter}
        onFilterChange={setStatusFilter}
        sortValue={sortBy}
        onSortChange={setSortBy}
        sortOptions={[
          { value: 'recentes', label: 'Mais recentes' },
          { value: 'numero_desc', label: 'Nº decrescente' },
          { value: 'numero_asc', label: 'Nº crescente' },
        ]}
        resultCount={filtered.length}
        totalCount={chamados.length}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={() => {
          setSearchTerm('');
          setStatusFilter('todos');
          setSortBy('recentes');
        }}
        rightSlot={
          <ViewToggle
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            density={density}
            onToggleDensity={toggleDensity}
          />
        }
      />

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Wrench size={24} className="text-gray-400" />}
          title="Nenhum chamado encontrado"
          description={hasActiveFilters ? 'Ajuste os filtros ou limpe a busca para visualizar outros chamados.' : 'Cadastre um novo chamado para iniciar o acompanhamento de reparos.'}
          actionLabel={hasActiveFilters ? 'Limpar filtros' : undefined}
          onAction={hasActiveFilters ? () => { setSearchTerm(''); setStatusFilter('todos'); setSortBy('recentes'); } : undefined}
        />
      ) : viewMode === 'table' ? (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500">
                  <th className={`${cellPad} font-semibold whitespace-nowrap`}>Nº / Data</th>
                  <th className={`${cellPad} font-semibold`}>Imóvel / Envolvidos</th>
                  <th className={`${cellPad} font-semibold whitespace-nowrap`}>Categoria / Prioridade</th>
                  <th className={`${cellPad} font-semibold whitespace-nowrap`}>Status</th>
                  <th className={`${cellPad} font-semibold text-right whitespace-nowrap`}>Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map(c => {
                  const imovel = imoveis[c.imovelId];
                  const prop = proprietarios[imovel?.proprietarioId];
                  return (
                    <tr key={c.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className={`${cellPad} whitespace-nowrap`}>
                        <div className="font-semibold text-[#1E2732] tabular-nums">
                          CH-{c.numero.toString().padStart(4, '0')}
                        </div>
                        <div className="text-xs text-gray-500 tabular-nums">
                          {new Date(c.dataAbertura).toLocaleDateString('pt-BR')}
                        </div>
                      </td>
                      <td className={`${cellPad} max-w-xs`}>
                        <TruncatedText text={imovel?.endereco || 'Imóvel não informado'} className="font-medium text-[#1E2732] block" />
                        <div className="text-xs text-gray-500 mt-0.5 truncate" title={prop?.nome}>
                          {prop?.nome ? `Prop.: ${prop.nome}` : 'Sem proprietário vinculado'}
                        </div>
                      </td>
                      <td className={`${cellPad} whitespace-nowrap`}>
                        <div className="text-[#1E2732]">{c.categoria}</div>
                        <div className="text-xs text-gray-500 mt-0.5 flex items-center gap-1.5">
                          <span className={getPrioridadeColor(c.prioridade)}>{c.prioridade}</span>
                          {c.reaberto && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-red-600 font-semibold" title="Chamado reincidente / reaberto">Reaberto</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className={`${cellPad} whitespace-nowrap`}>
                        <span className={`text-xs font-semibold ${getStatusColor(c.status)}`}>{c.status}</span>
                      </td>
                      <td className={`${cellPad} text-right whitespace-nowrap`}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => onEdit?.(c)}
                            className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-md transition-colors"
                            title="Visualizar / Editar"
                          >
                            <Edit2 size={15} />
                          </button>
                          <button
                            onClick={() => setChamadoToDelete(c.id)}
                            className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                            title="Excluir"
                          >
                            <Trash2 size={15} />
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
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(c => {
            const imovel = imoveis[c.imovelId];
            const prop = proprietarios[imovel?.proprietarioId];
            return (
              <div key={c.id} className="bg-white rounded-xl border border-gray-200 p-4 hover:border-gray-300 transition-colors flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#1E2732] tabular-nums">
                      CH-{c.numero.toString().padStart(4, '0')}
                    </div>
                    <div className="text-xs text-gray-500 tabular-nums">
                      {new Date(c.dataAbertura).toLocaleDateString('pt-BR')} · <span className={getPrioridadeColor(c.prioridade)}>{c.prioridade}</span>
                    </div>
                  </div>
                  <span className={`text-xs font-semibold shrink-0 ${getStatusColor(c.status)}`}>{c.status}</span>
                </div>
                <div>
                  <TruncatedText text={imovel?.endereco || 'Imóvel não informado'} className="text-sm font-medium text-[#1E2732] block" />
                  <div className="text-xs text-gray-500 mt-0.5 truncate" title={prop?.nome}>
                    {c.categoria} {prop?.nome ? `· ${prop.nome}` : ''}
                    {c.reaberto ? ' · Reaberto' : ''}
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1 pt-2 border-t border-gray-100 mt-auto">
                  <button
                    onClick={() => onEdit?.(c)}
                    className="px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:text-[#F47B20] hover:bg-orange-50 rounded-md transition-colors inline-flex items-center gap-1"
                  >
                    <Edit2 size={13} /> Editar
                  </button>
                  <button
                    onClick={() => setChamadoToDelete(c.id)}
                    className="px-2.5 py-1.5 text-xs font-medium text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors inline-flex items-center gap-1"
                  >
                    <Trash2 size={13} /> Excluir
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        isOpen={!!chamadoToDelete}
        title="Excluir Chamado"
        message="Tem certeza que deseja excluir permanentemente este chamado? Esta ação não poderá ser desfeita e removerá também todos os históricos, orçamentos e ordens de serviço vinculadas a ele."
        onConfirm={() => {
          if (chamadoToDelete) {
            onDelete?.(chamadoToDelete);
            setChamadoToDelete(null);
          }
        }}
        onCancel={() => setChamadoToDelete(null)}
      />
    </div>
  );
}
