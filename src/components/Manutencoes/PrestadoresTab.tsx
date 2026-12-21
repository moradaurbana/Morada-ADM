import React, { useMemo, useState } from 'react';
import { Prestador } from '../../types/manutencao';
import { Edit2, Mail, Phone, Trash2, Users } from 'lucide-react';
import { ConfirmDialog } from '../ConfirmDialog';
import {
  EmptyState,
  FilterBar,
  ViewToggle,
  matchesMultiFieldSearch,
  useDebouncedValue,
  useViewPreferences,
} from '../ui';

interface Props {
  prestadores: Prestador[];
  onAdd: (data: Partial<Prestador>) => Promise<void>;
  onUpdate: (id: string, data: Partial<Prestador>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onEdit?: (p: Prestador) => void;
}

export default function PrestadoresTab({ prestadores, onDelete, onEdit }: Props) {
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const [sortBy, setSortBy] = useState('nome');
  const [prestadorToDelete, setPrestadorToDelete] = useState<string | null>(null);
  const { viewMode, setViewMode, density, toggleDensity } = useViewPreferences('prestadores', 'table');

  const filtered = useMemo(() => {
    const list = prestadores.filter(p =>
      matchesMultiFieldSearch(debouncedSearch, [
        p.nome,
        p.cpfCnpj,
        p.email,
        p.telefone,
        ...(p.especialidades || []),
      ])
    );

    return [...list].sort((a, b) => {
      if (sortBy === 'nota') return (b.notaMedia || 0) - (a.notaMedia || 0);
      if (sortBy === 'servicos') return (b.quantidadeServicos || 0) - (a.quantidadeServicos || 0);
      return a.nome.localeCompare(b.nome, 'pt-BR');
    });
  }, [prestadores, debouncedSearch, sortBy]);

  const hasActiveFilters = Boolean(searchTerm.trim()) || sortBy !== 'nome';
  const cellPad = density === 'compact' ? 'px-3 py-2' : 'px-4 py-3';

  return (
    <div className="space-y-4">
      <FilterBar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Buscar por nome, CPF/CNPJ, contato ou especialidade..."
        sortValue={sortBy}
        onSortChange={setSortBy}
        sortOptions={[
          { value: 'nome', label: 'Nome (A–Z)' },
          { value: 'nota', label: 'Melhor avaliação' },
          { value: 'servicos', label: 'Mais serviços' },
        ]}
        resultCount={filtered.length}
        totalCount={prestadores.length}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={() => {
          setSearchTerm('');
          setSortBy('nome');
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
          icon={<Users size={24} className="text-gray-400" />}
          title="Nenhum prestador encontrado"
          description={hasActiveFilters ? 'Ajuste a busca para encontrar outros prestadores.' : 'Cadastre prestadores de serviço para vincular aos chamados.'}
          actionLabel={hasActiveFilters ? 'Limpar filtros' : undefined}
          onAction={hasActiveFilters ? () => { setSearchTerm(''); setSortBy('nome'); } : undefined}
        />
      ) : viewMode === 'table' ? (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500">
                  <th className={`${cellPad} font-semibold`}>Prestador</th>
                  <th className={`${cellPad} font-semibold`}>Contato</th>
                  <th className={`${cellPad} font-semibold`}>Especialidades</th>
                  <th className={`${cellPad} font-semibold whitespace-nowrap`}>Avaliação</th>
                  <th className={`${cellPad} font-semibold text-right whitespace-nowrap`}>Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map(p => (
                  <tr key={p.id} className="hover:bg-gray-50/80 transition-colors">
                    <td className={cellPad}>
                      <div className="font-semibold text-[#1E2732]">{p.nome}</div>
                      <div className="text-xs text-gray-500 tabular-nums">
                        {p.cpfCnpj ? p.cpfCnpj : 'Sem CPF/CNPJ'}
                      </div>
                    </td>
                    <td className={cellPad}>
                      <div className="flex items-center gap-1.5 text-xs text-gray-700 tabular-nums">
                        <Phone size={12} className="text-gray-400 shrink-0" />
                        <span>{p.telefone || '—'}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-gray-500 mt-0.5 truncate max-w-[220px]" title={p.email}>
                        <Mail size={12} className="text-gray-400 shrink-0" />
                        <span className="truncate">{p.email || '—'}</span>
                      </div>
                    </td>
                    <td className={`${cellPad} max-w-xs`}>
                      <div className="text-xs text-gray-700 truncate" title={(p.especialidades || []).join(', ')}>
                        {(p.especialidades || []).length > 0 ? p.especialidades.join(' · ') : 'Não informado'}
                      </div>
                    </td>
                    <td className={`${cellPad} whitespace-nowrap`}>
                      <div className="flex items-center gap-1 tabular-nums text-xs">
                        <span className="text-amber-500">★</span>
                        <span className="font-semibold text-[#1E2732]">{(p.notaMedia || 0).toFixed(1)}</span>
                        <span className="text-gray-500">({p.quantidadeServicos || 0} serv.)</span>
                      </div>
                    </td>
                    <td className={`${cellPad} text-right whitespace-nowrap`}>
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => onEdit?.(p)}
                          className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-md transition-colors"
                          title="Editar"
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          onClick={() => setPrestadorToDelete(p.id)}
                          className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                          title="Excluir"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(p => (
            <div key={p.id} className="bg-white rounded-xl border border-gray-200 p-4 hover:border-gray-300 transition-colors flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-[#1E2732] truncate">{p.nome}</div>
                  <div className="text-xs text-gray-500 tabular-nums">{p.cpfCnpj || 'Sem CPF/CNPJ'}</div>
                </div>
                <div className="text-xs tabular-nums shrink-0 flex items-center gap-1">
                  <span className="text-amber-500">★</span>
                  <span className="font-semibold text-[#1E2732]">{(p.notaMedia || 0).toFixed(1)}</span>
                </div>
              </div>
              <div className="text-xs text-gray-600 space-y-1">
                <div className="truncate">{(p.especialidades || []).join(' · ') || 'Sem especialidade'}</div>
                <div className="text-gray-500 tabular-nums">{p.telefone || 'Sem telefone'} {p.email ? `· ${p.email}` : ''}</div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-gray-100 mt-auto">
                <span className="text-xs text-gray-500 tabular-nums">{p.quantidadeServicos || 0} serviços</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => onEdit?.(p)}
                    className="px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:text-[#F47B20] hover:bg-orange-50 rounded-md transition-colors inline-flex items-center gap-1"
                  >
                    <Edit2 size={13} /> Editar
                  </button>
                  <button
                    onClick={() => setPrestadorToDelete(p.id)}
                    className="px-2.5 py-1.5 text-xs font-medium text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors inline-flex items-center gap-1"
                  >
                    <Trash2 size={13} /> Excluir
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={!!prestadorToDelete}
        title="Excluir Prestador"
        message="Tem certeza que deseja remover este prestador? Esta ação não pode ser desfeita."
        onConfirm={() => {
          if (prestadorToDelete) {
            onDelete(prestadorToDelete);
            setPrestadorToDelete(null);
          }
        }}
        onCancel={() => setPrestadorToDelete(null)}
      />
    </div>
  );
}
