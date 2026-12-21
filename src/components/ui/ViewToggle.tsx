import React from 'react';
import { LayoutGrid, List, Rows3, Rows4 } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ViewDensity, ViewMode } from './viewUtils';

interface ViewToggleProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  density?: ViewDensity;
  onToggleDensity?: () => void;
  className?: string;
}

export function ViewToggle({
  viewMode,
  onViewModeChange,
  density,
  onToggleDensity,
  className,
}: ViewToggleProps) {
  return (
    <div className={cn('flex items-center gap-1.5 shrink-0', className)}>
      <div
        role="group"
        aria-label="Modo de visualização"
        className="inline-flex items-center p-0.5 bg-gray-100 border border-gray-200 rounded-lg"
      >
        <button
          type="button"
          onClick={() => onViewModeChange('table')}
          aria-pressed={viewMode === 'table'}
          title="Visualizar em tabela"
          className={cn(
            'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
            viewMode === 'table'
              ? 'bg-white text-[#1E2732] shadow-sm'
              : 'text-gray-600 hover:text-[#1E2732]'
          )}
        >
          <List size={14} />
          <span className="hidden sm:inline">Tabela</span>
        </button>
        <button
          type="button"
          onClick={() => onViewModeChange('cards')}
          aria-pressed={viewMode === 'cards'}
          title="Visualizar em cards"
          className={cn(
            'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
            viewMode === 'cards'
              ? 'bg-white text-[#1E2732] shadow-sm'
              : 'text-gray-600 hover:text-[#1E2732]'
          )}
        >
          <LayoutGrid size={14} />
          <span className="hidden sm:inline">Cards</span>
        </button>
      </div>

      {viewMode === 'table' && density && onToggleDensity && (
        <button
          type="button"
          onClick={onToggleDensity}
          title={
            density === 'compact'
              ? 'Alternar para densidade confortável'
              : 'Alternar para densidade compacta'
          }
          aria-label={
            density === 'compact'
              ? 'Densidade compacta ativa. Clique para confortável.'
              : 'Densidade confortável ativa. Clique para compacta.'
          }
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:text-[#1E2732] bg-white border border-gray-200 hover:bg-gray-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {density === 'compact' ? <Rows4 size={14} /> : <Rows3 size={14} />}
          <span className="hidden md:inline">{density === 'compact' ? 'Compacta' : 'Confortável'}</span>
        </button>
      )}
    </div>
  );
}
