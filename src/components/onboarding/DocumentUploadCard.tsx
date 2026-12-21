import React, { useRef } from 'react';
import { Upload, CheckCircle2, FileText, Trash2, AlertCircle } from 'lucide-react';
import type { OnboardingChecklistItem } from '../../types/onboarding';
import { formatBytes } from '../../lib/onboardingMasks';
import { cn } from '../../lib/utils';

interface DocumentUploadCardProps {
  item: OnboardingChecklistItem;
  texto: string;
  onTextoChange: (value: string) => void;
  files: File[];
  onAddFiles: (files: FileList | null) => void;
  onRemoveFile: (index: number) => void;
  maxFileMb: number;
  errorMessage?: string;
}

const ACCEPTED_TYPES = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';

export function DocumentUploadCard({
  item,
  texto,
  onTextoChange,
  files,
  onAddFiles,
  onRemoveFile,
  maxFileMb,
  errorMessage,
}: DocumentUploadCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hasFiles = files.length > 0;
  const hasConfirmation =
    (!item.exigeArquivo || hasFiles) && (!item.exigeTexto || texto.trim().length > 0);
  const showComplete = hasFiles && hasConfirmation;

  return (
    <div
      className={cn(
        'bg-white rounded-2xl border p-5 transition-colors',
        errorMessage
          ? 'border-red-300'
          : showComplete
          ? 'border-[#F47B20]/60'
          : 'border-[#D3D7DE]'
      )}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3 className="text-[15px] font-semibold text-[#1E2732]">{item.label}</h3>
            <span className="text-xs text-[#7B8491]">
              {item.obrigatorio ? 'Obrigatório' : 'Opcional'}
            </span>
          </div>
          {item.descricao && (
            <p className="text-xs text-[#7B8491] mt-1 leading-relaxed">{item.descricao}</p>
          )}
        </div>
        {showComplete && (
          <CheckCircle2
            size={20}
            className="text-[#F47B20] shrink-0 mt-0.5"
            aria-label="Documento anexado"
          />
        )}
      </div>

      {/* Campo de texto logo acima do upload */}
      <div className="mb-3">
        <label className="block text-xs font-medium text-[#7B8491] mb-1.5">
          {item.exigeTexto ? 'Informações obrigatórias' : 'Identificação / observação (opcional)'}
        </label>
        <input
          type="text"
          value={texto}
          onChange={(e) => onTextoChange(e.target.value)}
          placeholder={item.placeholderTexto || 'Informe número, cartório ou observação'}
          maxLength={500}
          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white border border-[#D3D7DE] text-sm text-[#1E2732] placeholder:text-[#7B8491]/70 focus:border-[#F47B20] focus:outline-none transition-colors"
        />
      </div>

      {/* Área de upload logo abaixo */}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPTED_TYPES}
        className="hidden"
        onChange={(e) => {
          onAddFiles(e.target.files);
          if (inputRef.current) inputRef.current.value = '';
        }}
      />

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className={cn(
          'w-full min-h-[52px] px-4 py-3 rounded-xl border border-dashed flex items-center justify-center gap-2.5 text-sm font-medium transition-colors cursor-pointer',
          hasFiles
            ? 'bg-[#F47B20]/[0.06] border-[#F47B20]/50 text-[#1E2732] hover:bg-[#F47B20]/[0.1]'
            : 'bg-[#F4F4F9] border-[#D3D7DE] text-[#1E2732] hover:border-[#F47B20] hover:bg-[#F4F4F9]/80'
        )}
      >
        <Upload size={17} className={hasFiles ? 'text-[#F47B20]' : 'text-[#7B8491]'} />
        <span>
          {hasFiles ? 'Adicionar outro arquivo (foto ou PDF)' : 'Enviar foto ou PDF'}
        </span>
      </button>

      <p className="text-[11px] text-[#7B8491] mt-1.5">
        PDF, JPG, PNG ou WEBP · até {maxFileMb} MB por arquivo
      </p>

      {/* Lista de arquivos anexados com confirmação */}
      {files.length > 0 && (
        <ul className="mt-3 divide-y divide-[#D3D7DE]/60 border-t border-[#D3D7DE]/60">
          {files.map((file, idx) => (
            <li
              key={`${file.name}-${file.size}-${idx}`}
              className="flex items-center justify-between gap-3 py-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText size={16} className="text-[#F47B20] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#1E2732] truncate">{file.name}</p>
                  <p className="text-[11px] text-[#7B8491] tabular-nums">
                    {formatBytes(file.size)} · Pronto para envio
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onRemoveFile(idx)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#7B8491] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                aria-label={`Remover ${file.name}`}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {errorMessage && (
        <div className="mt-2.5 flex items-start gap-1.5 text-xs text-red-600">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
}
