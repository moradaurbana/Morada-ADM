import React from 'react';
import { Search, X, ArrowUpDown, RotateCcw } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface FilterOption {
  value: string;
  label: string;
  count?: number;
}

export interface SortOption {
  value: string;
  label: string;
}

interface FilterBarProps {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  filters?: FilterOption[];
  activeFilter?: string;
  onFilterChange?: (value: string) => void;
  sortOptions?: SortOption[];
  sortValue?: string;
  onSortChange?: (value: string) => void;
  resultCount?: number;
  totalCount?: number;
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
  rightSlot?: React.ReactNode;
  extraControls?: React.ReactNode;
  className?: string;
}

export function FilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Buscar...',
  filters,
  activeFilter,
  onFilterChange,
  sortOptions,
  sortValue,
  onSortChange,
  resultCount,
  totalCount,
  hasActiveFilters,
  onClearFilters,
  rightSlot,
  extraControls,
  className,
}: FilterBarProps) {
  const showClear =
    Boolean(onClearFilters) &&
    (hasActiveFilters ?? Boolean(searchValue.trim() || (activeFilter && activeFilter !== 'all' && activeFilter !== 'todos')));

  return (
    <div
      className={cn(
        'bg-white border border-gray-200 rounded-xl p-3 sm:p-4 space-y-3',
        className
      )}
    >
      {/* Linha principal: busca + controles + toggle */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
          />
          <input
            type="text"
            value={searchValue}
            onChange={e => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full h-9 pl-9 pr-8 text-sm bg-gray-50 border border-gray-200 rounded-lg text-[#1E2732] placeholder:text-gray-400 focus:bg-white focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none transition-colors"
          />
          {searchValue && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700 rounded transition-colors"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {extraControls}

          {sortOptions && sortOptions.length > 0 && onSortChange && (
            <div className="relative inline-flex items-center">
              <ArrowUpDown
                size={13}
                className="absolute left-2.5 text-gray-400 pointer-events-none"
              />
              <select
                value={sortValue}
                onChange={e => onSortChange(e.target.value)}
                aria-label="Ordenar registros"
                className="h-9 pl-7 pr-3 text-xs font-medium bg-white border border-gray-200 rounded-lg text-gray-700 hover:bg-gray-50 focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none transition-colors cursor-pointer"
              >
                {sortOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {showClear && (
            <button
              type="button"
              onClick={onClearFilters}
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-gray-600 hover:text-[#1E2732] hover:bg-gray-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw size={13} />
              Limpar filtros
            </button>
          )}

          {rightSlot}
        </div>
      </div>

      {/* Linha secundária: filtros rápidos + contador de resultados */}
      {((filters && filters.length > 0 && onFilterChange) || typeof resultCount === 'number') && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2 border-t border-gray-100">
          {filters && filters.length > 0 && onFilterChange ? (
            <div
              role="group"
              aria-label="Filtros rápidos"
              className="flex flex-wrap items-center gap-1"
            >
              {filters.map(opt => {
                const isActive = activeFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onFilterChange(opt.value)}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
                      isActive
                        ? 'bg-[#1E2732] text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200/80 hover:text-[#1E2732]'
                    )}
                  >
                    <span>{opt.label}</span>
                    {typeof opt.count === 'number' && (
                      <span
                        className={cn(
                          'tabular-nums text-[11px]',
                          isActive ? 'text-gray-300' : 'text-gray-400'
                        )}
                      >
                        {opt.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div />
          )}

          {typeof resultCount === 'number' && (
            <p className="text-xs text-gray-500 tabular-nums whitespace-nowrap shrink-0">
              {typeof totalCount === 'number' && totalCount !== resultCount
                ? `Mostrando ${resultCount} de ${totalCount} resultados`
                : `${resultCount} ${resultCount === 1 ? 'resultado' : 'resultados'}`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
