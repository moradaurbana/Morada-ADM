import React, { useEffect, useState } from 'react';
import { X, ChevronDown, AlertTriangle } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface DataModalTab {
  id: string;
  label: string;
  count?: number;
  hasError?: boolean;
}

interface DataModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  variant?: 'modal' | 'drawer';
  size?: 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  isDirty?: boolean;
  tabs?: DataModalTab[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<DataModalProps['size']>, string> = {
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
};

export function DataModal({
  isOpen,
  onClose,
  title,
  subtitle,
  variant = 'modal',
  size = '2xl',
  isDirty = false,
  tabs,
  activeTab,
  onTabChange,
  footer,
  children,
  className,
}: DataModalProps) {
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const requestClose = () => {
    if (isDirty) {
      setConfirmDiscardOpen(true);
    } else {
      onClose();
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setConfirmDiscardOpen(false);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDiscardOpen) {
          setConfirmDiscardOpen(false);
        } else {
          requestClose();
        }
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, isDirty, confirmDiscardOpen]);

  if (!isOpen) return null;

  const isDrawer = variant === 'drawer';

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 bg-black/50 flex',
        isDrawer ? 'justify-end items-stretch' : 'items-center justify-center p-3 sm:p-5'
      )}
      onMouseDown={e => {
        if (e.target === e.currentTarget) requestClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={cn(
          'bg-white flex flex-col overflow-hidden shadow-xl relative w-full',
          isDrawer
            ? cn('h-full border-l border-gray-200', SIZE_CLASSES[size])
            : cn('rounded-xl border border-gray-200 max-h-[92vh]', SIZE_CLASSES[size]),
          className
        )}
      >
        {/* Cabeçalho fixo */}
        <div className="px-5 sm:px-6 py-4 border-b border-gray-200 flex items-start justify-between gap-4 shrink-0 bg-white">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-[#1E2732] truncate" title={title}>
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-gray-500 mt-0.5 truncate" title={subtitle}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Fechar janela"
            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Abas fixas (opcional) */}
        {tabs && tabs.length > 0 && onTabChange && (
          <div className="px-5 sm:px-6 border-b border-gray-200 bg-gray-50/60 flex items-center gap-1 overflow-x-auto shrink-0">
            {tabs.map(tab => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={cn(
                    'relative px-3 py-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors border-b-2',
                    isActive
                      ? 'border-[#F47B20] text-[#1E2732]'
                      : 'border-transparent text-gray-500 hover:text-[#1E2732]'
                  )}
                >
                  {tab.label}
                  {typeof tab.count === 'number' && (
                    <span className="ml-1.5 text-[11px] tabular-nums text-gray-400">
                      {tab.count}
                    </span>
                  )}
                  {tab.hasError && (
                    <span className="ml-1.5 text-[11px] font-bold text-red-600" aria-label="Erro nesta aba">
                      !
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Área de rolagem única */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-5 sm:px-6 py-5">
          {children}
        </div>

        {/* Rodapé fixo */}
        {footer && (
          <div className="px-5 sm:px-6 py-3.5 border-t border-gray-200 bg-gray-50 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}

        {/* Confirmação de descarte de alterações não salvas */}
        {confirmDiscardOpen && (
          <div className="absolute inset-0 z-20 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-white border border-gray-200 rounded-xl shadow-lg max-w-sm w-full p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-amber-50 text-amber-700 shrink-0">
                  <AlertTriangle size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#1E2732]">Descartar alterações?</h3>
                  <p className="text-xs text-gray-600 mt-1 leading-relaxed">
                    Existem alterações não salvas neste formulário. Se fechar agora, elas serão perdidas.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDiscardOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                >
                  Continuar editando
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscardOpen(false);
                    onClose();
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
                >
                  Descartar e sair
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface CollapsibleSectionProps {
  title: string;
  description?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
  className?: string;
}

export function CollapsibleSection({
  title,
  description,
  defaultOpen = true,
  children,
  className,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className={cn('border-t border-gray-200 pt-4 first:border-t-0 first:pt-0', className)}>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 text-left py-1 group"
      >
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[#1E2732] group-hover:text-[#F47B20] transition-colors">
            {title}
          </h3>
          {description && (
            <p className="text-xs text-gray-500 mt-0.5">{description}</p>
          )}
        </div>
        <ChevronDown
          size={16}
          className={cn(
            'text-gray-400 shrink-0 transition-transform duration-150',
            open ? 'rotate-180' : 'rotate-0'
          )}
        />
      </button>
      {open && <div className="mt-3 space-y-4">{children}</div>}
    </section>
  );
}
