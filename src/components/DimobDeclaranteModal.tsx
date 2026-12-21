import React, { useEffect, useState } from 'react';
import { X, Save, Loader2, CheckCircle2, AlertCircle, Building2, Calendar } from 'lucide-react';
import type {
  DimobDeclarantePermanente,
  DimobParametrosExercicio,
  VersaoRegraDimob,
} from '../lib/dimobExporter';

interface SaveResult {
  ok: boolean;
  mensagem: string;
}

interface DimobDeclaranteModalProps {
  isOpen: boolean;
  anoBase: number;
  declarante: DimobDeclarantePermanente;
  parametros: DimobParametrosExercicio;
  salvandoDeclarante: boolean;
  salvandoParametros: boolean;
  onClose: () => void;
  onSaveDeclarante: (draft: DimobDeclarantePermanente) => Promise<SaveResult>;
  onSaveParametros: (draft: DimobParametrosExercicio) => Promise<SaveResult>;
}

export const DimobDeclaranteModal: React.FC<DimobDeclaranteModalProps> = ({
  isOpen,
  anoBase,
  declarante,
  parametros,
  salvandoDeclarante,
  salvandoParametros,
  onClose,
  onSaveDeclarante,
  onSaveParametros,
}) => {
  const [draftDeclarante, setDraftDeclarante] = useState<DimobDeclarantePermanente>(declarante);
  const [draftParametros, setDraftParametros] = useState<DimobParametrosExercicio>(parametros);
  const [sujoDeclarante, setSujoDeclarante] = useState(false);
  const [sujoParametros, setSujoParametros] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  // Inicializa o rascunho local apenas ao abrir o modal, isolando a digitação da tela principal e do PDF
  useEffect(() => {
    if (!isOpen) return;
    setDraftDeclarante({
      razaoSocial: declarante.razaoSocial || '',
      cnpj: declarante.cnpj || '',
      cpfResponsavel: declarante.cpfResponsavel || '',
      endereco: declarante.endereco || '',
      cidade: declarante.cidade || '',
      uf: declarante.uf || '',
      codigoMunicipioTom: declarante.codigoMunicipioTom || '',
    });
    setDraftParametros({
      exercicio: anoBase,
      versaoRegra: parametros.versaoRegra || (anoBase <= 2025 ? 'DIMOB_2025_V1' : 'DIMOB_2026_V1'),
      retificadora: Boolean(parametros.retificadora),
      numeroReciboAnterior: parametros.numeroReciboAnterior || '',
      situacaoEspecial: Boolean(parametros.situacaoEspecial),
    });
    setSujoDeclarante(false);
    setSujoParametros(false);
    setFeedback(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, anoBase]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !salvandoDeclarante && !salvandoParametros) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, salvandoDeclarante, salvandoParametros, onClose]);

  if (!isOpen) return null;

  const ocupado = salvandoDeclarante || salvandoParametros;

  const updateDeclarante = <K extends keyof DimobDeclarantePermanente>(
    campo: K,
    valor: DimobDeclarantePermanente[K]
  ) => {
    setDraftDeclarante(prev => ({ ...prev, [campo]: valor }));
    setSujoDeclarante(true);
    setFeedback(null);
  };

  const updateParametro = <K extends keyof DimobParametrosExercicio>(
    campo: K,
    valor: DimobParametrosExercicio[K]
  ) => {
    setDraftParametros(prev => ({ ...prev, [campo]: valor }));
    setSujoParametros(true);
    setFeedback(null);
  };

  const handleSalvarDeclarante = async () => {
    const res = await onSaveDeclarante({
      ...draftDeclarante,
      uf: draftDeclarante.uf.toUpperCase().slice(0, 2),
      codigoMunicipioTom: draftDeclarante.codigoMunicipioTom.replace(/\D/g, '').slice(0, 4),
    });
    setFeedback({ tipo: res.ok ? 'ok' : 'erro', texto: res.mensagem });
    if (res.ok) {
      setSujoDeclarante(false);
    }
  };

  const handleSalvarParametros = async () => {
    const res = await onSaveParametros({
      ...draftParametros,
      exercicio: anoBase,
      numeroReciboAnterior: (draftParametros.numeroReciboAnterior || '').replace(/\D/g, '').slice(0, 10),
    });
    setFeedback({ tipo: res.ok ? 'ok' : 'erro', texto: res.mensagem });
    if (res.ok) {
      setSujoParametros(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!ocupado) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dimob-declarante-modal-title"
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-gray-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-gray-200 bg-white px-6 py-4 rounded-t-2xl">
          <div>
            <h3 id="dimob-declarante-modal-title" className="text-base font-bold text-[#1E2732]">
              Declarante (R01) e Parâmetros do Exercício {anoBase}
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Edição em rascunho local: nenhuma alteração recalcula o lote ou o PDF até salvar explicitamente.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={ocupado}
            className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors disabled:opacity-50"
            aria-label="Fechar modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {feedback && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                feedback.tipo === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {feedback.tipo === 'ok' ? (
                <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle size={15} className="shrink-0 mt-0.5 text-red-600" />
              )}
              <span>{feedback.texto}</span>
            </div>
          )}

          {/* Bloco 1: Cadastro Permanente (R01) */}
          <section className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 size={16} className="text-[#1E2732]" />
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#1E2732]">
                    Cadastro Permanente do Declarante (R01)
                  </h4>
                  <p className="text-[11px] text-gray-500">
                    Gravado em <code className="text-[10px] bg-gray-200/70 px-1 py-0.5 rounded">configuracoes_sistema/dimob_declarante</code>
                  </p>
                </div>
              </div>
              {sujoDeclarante && (
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                  Alterações não salvas
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Razão Social (Declarante)
                </label>
                <input
                  type="text"
                  value={draftDeclarante.razaoSocial}
                  onChange={e => updateDeclarante('razaoSocial', e.target.value)}
                  placeholder="Razão social da imobiliária"
                  className="w-full px-3 py-2 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#F47B20]/40 focus:border-[#F47B20]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  CNPJ do Declarante
                </label>
                <input
                  type="text"
                  value={draftDeclarante.cnpj}
                  onChange={e => updateDeclarante('cnpj', e.target.value)}
                  placeholder="00.000.000/0001-00"
                  className="w-full px-3 py-2 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#F47B20]/40 focus:border-[#F47B20]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  CPF do Responsável PJ
                </label>
                <input
                  type="text"
                  value={draftDeclarante.cpfResponsavel}
                  onChange={e => updateDeclarante('cpfResponsavel', e.target.value)}
                  placeholder="000.000.000-00"
                  className="w-full px-3 py-2 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#F47B20]/40 focus:border-[#F47B20]"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Endereço Completo da Sede
                </label>
                <input
                  type="text"
                  value={draftDeclarante.endereco}
                  onChange={e => updateDeclarante('endereco', e.target.value)}
                  placeholder="Logradouro, número e bairro"
                  className="w-full px-3 py-2 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#F47B20]/40 focus:border-[#F47B20]"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">Cidade</label>
                  <input
                    type="text"
                    value={draftDeclarante.cidade}
                    onChange={e => updateDeclarante('cidade', e.target.value)}
                    placeholder="Cidade"
                    className="w-full px-2.5 py-2 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#F47B20]/40 focus:border-[#F47B20]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">UF</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={draftDeclarante.uf}
                    onChange={e => updateDeclarante('uf', e.target.value.toUpperCase().slice(0, 2))}
                    placeholder="UF"
                    className="w-full px-2.5 py-2 text-xs bg-white border border-gray-200 rounded-lg uppercase focus:outline-none focus:ring-2 focus:ring-[#F47B20]/40 focus:border-[#F47B20]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">TOM (4 díg.)</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={draftDeclarante.codigoMunicipioTom}
                    onChange={e =>
                      updateDeclarante('codigoMunicipioTom', e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="0000"
                    className="w-full px-2.5 py-2 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#F47B20]/40 focus:border-[#F47B20]"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleSalvarDeclarante}
                disabled={ocupado}
                className="px-4 py-2 bg-[#1E2732] text-white rounded-lg text-xs font-semibold hover:bg-slate-800 transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                {salvandoDeclarante ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Salvar Cadastro Permanente (R01)
              </button>
            </div>
          </section>

          {/* Bloco 2: Parâmetros do Exercício */}
          <section className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar size={16} className="text-[#1E2732]" />
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#1E2732]">
                    Parâmetros do Exercício {anoBase}
                  </h4>
                  <p className="text-[11px] text-gray-500">
                    Gravado em{' '}
                    <code className="text-[10px] bg-gray-200/70 px-1 py-0.5 rounded">
                      configuracoes_sistema/dimob_metadados_{anoBase}
                    </code>{' '}
                    (merge preservando metadados TOM existentes)
                  </p>
                </div>
              </div>
              {sujoParametros && (
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                  Alterações não salvas
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-2 text-gray-700 font-medium">
                Versão da Regra:
                <select
                  value={draftParametros.versaoRegra || 'DIMOB_2026_V1'}
                  onChange={e => updateParametro('versaoRegra', e.target.value as VersaoRegraDimob)}
                  className="px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#F47B20]/40 focus:border-[#F47B20]"
                >
                  <option value="DIMOB_2025_V1">DIMOB_2025_V1</option>
                  <option value="DIMOB_2026_V1">DIMOB_2026_V1</option>
                  <option value="DIMOB_2026_V2">DIMOB_2026_V2 (Rateio Coproprietários)</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(draftParametros.retificadora)}
                  onChange={e => updateParametro('retificadora', e.target.checked)}
                />
                Declaração Retificadora
              </label>

              {draftParametros.retificadora && (
                <input
                  type="text"
                  value={draftParametros.numeroReciboAnterior || ''}
                  onChange={e =>
                    updateParametro('numeroReciboAnterior', e.target.value.replace(/\D/g, '').slice(0, 10))
                  }
                  placeholder="Nº Recibo Anterior (10 díg.)"
                  className="px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#F47B20]/40 focus:border-[#F47B20]"
                />
              )}

              <label className="flex items-center gap-2 text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(draftParametros.situacaoEspecial)}
                  onChange={e => updateParametro('situacaoEspecial', e.target.checked)}
                />
                Situação Especial
              </label>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleSalvarParametros}
                disabled={ocupado}
                className="px-4 py-2 bg-[#F47B20] text-white rounded-lg text-xs font-semibold hover:bg-[#d96a1b] transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                {salvandoParametros ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Salvar Parâmetros do Exercício
              </button>
            </div>
          </section>
        </div>

        {/* Rodapé */}
        <div className="flex items-center justify-end gap-3 border-t border-gray-200 bg-gray-50 px-6 py-3.5 rounded-b-2xl">
          <button
            type="button"
            onClick={onClose}
            disabled={ocupado}
            className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-100 transition-colors disabled:opacity-50"
          >
            Cancelar / Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
