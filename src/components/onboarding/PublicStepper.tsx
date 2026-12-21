import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface StepItem {
  id: number;
  label: string;
  shortLabel: string;
}

interface PublicStepperProps {
  steps: StepItem[];
  currentStep: number;
  onStepClick?: (stepId: number) => void;
}

export function PublicStepper({ steps, currentStep, onStepClick }: PublicStepperProps) {
  const progressPct = Math.round(((currentStep - 1) / Math.max(1, steps.length - 1)) * 100);

  return (
    <div className="w-full" aria-label="Progresso do cadastro">
      {/* Barra fina de progresso */}
      <div className="relative h-1 w-full bg-[#D3D7DE]/70 rounded-full overflow-hidden mb-5">
        <div
          className="h-full bg-[#F47B20] transition-transform duration-300 ease-out origin-left"
          style={{ transform: `scaleX(${Math.max(0.08, progressPct / 100)})` }}
        />
      </div>

      {/* Etapas */}
      <ol className="grid grid-cols-4 gap-2">
        {steps.map((step) => {
          const isCompleted = step.id < currentStep;
          const isActive = step.id === currentStep;
          const canJump = Boolean(onStepClick && isCompleted);

          return (
            <li key={step.id} className="flex flex-col items-center text-center">
              <button
                type="button"
                disabled={!canJump}
                onClick={() => canJump && onStepClick?.(step.id)}
                className={cn(
                  'group flex flex-col items-center gap-1.5 min-h-[44px] w-full rounded-xl px-1 py-1 transition-colors',
                  canJump ? 'cursor-pointer hover:bg-[#1E2732]/[0.03]' : 'cursor-default'
                )}
                aria-current={isActive ? 'step' : undefined}
              >
                <span
                  className={cn(
                    'w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums transition-colors',
                    isCompleted && 'bg-[#F47B20] text-white',
                    isActive && 'bg-[#1E2732] text-white ring-4 ring-[#F47B20]/20',
                    !isCompleted && !isActive && 'bg-white border border-[#D3D7DE] text-[#7B8491]'
                  )}
                >
                  {isCompleted ? <Check size={14} strokeWidth={2.5} /> : step.id}
                </span>
                <span
                  className={cn(
                    'text-[11px] sm:text-xs leading-tight transition-colors',
                    isActive && 'font-semibold text-[#1E2732]',
                    isCompleted && 'font-medium text-[#1E2732]/80',
                    !isCompleted && !isActive && 'text-[#7B8491]'
                  )}
                >
                  <span className="sm:hidden">{step.shortLabel}</span>
                  <span className="hidden sm:inline">{step.label}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
