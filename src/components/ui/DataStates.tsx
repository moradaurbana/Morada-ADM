import React from 'react';
import { AlertCircle, Inbox, RotateCcw } from 'lucide-react';
import { cn } from '../../lib/utils';

interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'bg-white border border-gray-200 rounded-xl py-12 px-6 text-center flex flex-col items-center justify-center',
        className
      )}
    >
      <div className="w-11 h-11 rounded-xl bg-gray-100 text-gray-400 flex items-center justify-center mb-3">
        {icon || <Inbox size={20} />}
      </div>
      <h3 className="text-sm font-semibold text-[#1E2732]">{title}</h3>
      {description && (
        <p className="text-xs text-gray-500 mt-1 max-w-md leading-relaxed">{description}</p>
      )}
      {(actionLabel || secondaryActionLabel) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="px-4 py-2 text-xs font-medium text-white bg-[#F47B20] hover:bg-[#d96a1b] rounded-lg transition-colors whitespace-nowrap"
            >
              {actionLabel}
            </button>
          )}
          {secondaryActionLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="px-4 py-2 text-xs font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors whitespace-nowrap"
            >
              {secondaryActionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = 'Não foi possível carregar os dados',
  message,
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div
      className={cn(
        'bg-red-50 border border-red-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4',
        className
      )}
      role="alert"
    >
      <div className="flex items-start gap-3 min-w-0">
        <AlertCircle size={18} className="text-red-600 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-red-900">{title}</h3>
          <p className="text-xs text-red-700 mt-0.5">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-800 bg-white border border-red-200 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw size={13} />
          Tentar novamente
        </button>
      )}
    </div>
  );
}

export function SkeletonTable({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden animate-pulse">
      <div className="bg-gray-50 border-b border-gray-200 px-4 py-3 grid gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: cols }).map((_, idx) => (
          <div key={idx} className="h-3 bg-gray-200 rounded w-3/4" />
        ))}
      </div>
      <div className="divide-y divide-gray-100">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={rIdx}
            className="px-4 py-3.5 grid gap-4 items-center"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((_, cIdx) => (
              <div
                key={cIdx}
                className={cn(
                  'h-3.5 bg-gray-100 rounded',
                  cIdx === 0 ? 'w-4/5' : cIdx === cols - 1 ? 'w-1/2 ml-auto' : 'w-2/3'
                )}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonCards({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 flex-1">
              <div className="h-4 bg-gray-200 rounded w-2/3" />
              <div className="h-3 bg-gray-100 rounded w-1/2" />
            </div>
            <div className="h-7 w-14 bg-gray-100 rounded-lg" />
          </div>
          <div className="pt-3 border-t border-gray-100 space-y-2">
            <div className="h-3 bg-gray-100 rounded w-5/6" />
            <div className="h-3 bg-gray-100 rounded w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TruncatedText({
  text,
  fallback = '—',
  className,
}: {
  text?: string | number | null;
  fallback?: string;
  className?: string;
}) {
  const display = text !== undefined && text !== null && String(text).trim() !== '' ? String(text) : fallback;
  return (
    <span className={cn('block truncate', className)} title={display !== fallback ? display : undefined}>
      {display}
    </span>
  );
}
