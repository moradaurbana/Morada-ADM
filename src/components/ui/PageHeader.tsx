import React from 'react';
import { cn } from '../../lib/utils';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  count?: number;
  countLabel?: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  count,
  countLabel = 'registros',
  meta,
  actions,
  className,
}: PageHeaderProps) {
  const label =
    count === 1 && countLabel === 'registros'
      ? 'registro'
      : count === 1 && countLabel.endsWith('s')
      ? countLabel.slice(0, -1)
      : countLabel;

  return (
    <div
      className={cn(
        'flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-1',
        className
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#1E2732]">{title}</h1>
          {typeof count === 'number' && (
            <span className="text-xs font-medium text-gray-500 tabular-nums whitespace-nowrap">
              {count} {label}
            </span>
          )}
        </div>
        {(subtitle || meta) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-500">
            {subtitle && <span>{subtitle}</span>}
            {subtitle && meta && <span aria-hidden="true" className="text-gray-300">·</span>}
            {meta && <span className="text-xs text-gray-500">{meta}</span>}
          </div>
        )}
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}
