import React, { useState, useEffect, useMemo, useRef } from 'react';
import { collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  FileText,
  Download,
  Search,
  Loader2,
  RefreshCw,
  AlertCircle,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  FileSpreadsheet,
  FileCode2,
  Save,
  History,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react';
import { EmptyState, PageHeader, SkeletonCards, useDebouncedValue } from '../components/ui';
import { Document, Page, Text, View, StyleSheet, PDFDownloadLink, Image } from '@react-pdf/renderer';
import { LOGOS } from '../constants/images';
import { DimobPDF, type DimobIntermediacaoItem } from '../components/DimobPDF';
import { DimobDeclaranteModal } from '../components/DimobDeclaranteModal';
import {
  calcularDimobAdministracao,
  type DimobContratoConsolidado,
  type DimobPendenciaRevisao,
} from '../lib/dimobCalculator';
import {
  gerarLoteExportacaoDimob,
  type DimobAuditoriaOverride,
  type DimobAvaliacaoItem,
  type DimobDeclarantePermanente,
  type DimobExportSnapshot,
  type DimobMetadadoOperacao,
  type DimobParametrosExercicio,
} from '../lib/dimobExporter';
import {
  expandirLocadoresDimob,
  percentualParaBasisPoints,
  type DimobContratoLocadorExpandido,
  type DimobRateioErro,
  type DimobRateioLocadorConfig,
} from '../lib/dimobRateio';

const brlFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const formatBRL = (value?: number) => brlFormatter.format(value || 0);

const EMPTY_DECLARANTE: DimobDeclarantePermanente = {
  razaoSocial: '',
  cnpj: '',
  cpfResponsavel: '',
  endereco: '',
  cidade: '',
  uf: '',
  codigoMunicipioTom: '',
};

const stripUndefinedDeep = <T,>(value: T): T => {
  if (Array.isArray(value)) {
    return value.map(item => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    });
    return out as T;
  }
  return value;
};

const triggerFileDownload = (content: string, fileName: string, mimeType: string) => {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
};

interface DimobMetadadosTomTableProps {
  anoBase: number;
  itensAvaliados: DimobAvaliacaoItem[];
  metadados: Record<string, DimobMetadadoOperacao>;
  contratos: any[];
  proprietarios: any[];
  salvando: boolean;
  onSaveMetadados: (nextMetadados: Record<string, DimobMetadadoOperacao>) => Promise<void>;
}

const parsePercentualInput = (raw: string): number => {
  const normalized = String(raw || '').trim().replace(',', '.');
  if (!normalized) return NaN;
  return Number(normalized);
};

const formatPercentualInput = (val?: number): string => {
  if (val === undefined || val === null || !Number.isFinite(Number(val))) return '';
  return Number(val).toFixed(2).replace('.', ',');
};

const DimobMetadadosTomTable = React.memo<DimobMetadadosTomTableProps>(
  ({ anoBase, itensAvaliados, metadados, contratos, proprietarios, salvando, onSaveMetadados }) => {
    const [draftMetadados, setDraftMetadados] = useState<Record<string, DimobMetadadoOperacao>>(metadados);
    const [rateioInputs, setRateioInputs] = useState<Record<string, Record<string, string>>>({});
    const [sujo, setSujo] = useState(false);

    useEffect(() => {
      setDraftMetadados(metadados);
      setRateioInputs({});
      setSujo(false);
    }, [metadados, anoBase]);

    const atualizarDraft = (idRef: string, patch: Partial<DimobMetadadoOperacao>) => {
      setDraftMetadados(prev => ({
        ...prev,
        [idRef]: {
          ...(prev[idRef] || {}),
          ...patch,
        },
      }));
      setSujo(true);
    };

    // Contratos com coProprietariosIds para editor compacto de rateioLocadores (usando allProprietarios)
    const contratosComCoProprietarios = useMemo(() => {
      const propMap = new Map<string, any>();
      (proprietarios || []).forEach(p => {
        if (p?.id) propMap.set(p.id, p);
      });

      return (contratos || [])
        .map(c => {
          const principalId = String(c?.proprietarioId || '').trim();
          const rawCoIds = Array.isArray(c?.coProprietariosIds)
            ? c.coProprietariosIds.map((id: any) => String(id || '').trim()).filter(Boolean)
            : [];
          if (rawCoIds.length === 0) return null;

          const seen = new Set<string>();
          let duplicadoNoCadastro = false;
          const participantes: Array<{
            id: string;
            nome: string;
            documento: string;
            isPrincipal: boolean;
            encontrado: boolean;
          }> = [];

          const pushPart = (id: string, isPrincipal: boolean) => {
            if (!id) return;
            if (seen.has(id)) {
              duplicadoNoCadastro = true;
              return;
            }
            seen.add(id);
            const pRef = propMap.get(id);
            participantes.push({
              id,
              nome: pRef?.nome || `ID ${id.slice(0, 6)}`,
              documento: pRef?.documento || 'N/I',
              isPrincipal,
              encontrado: Boolean(pRef),
            });
          };

          pushPart(principalId, true);
          rawCoIds.forEach(coId => pushPart(coId, false));

          return {
            contratoId: c.id,
            contratoCodigo: c.codigo || c.id,
            participantes,
            duplicadoNoCadastro,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort((a, b) => String(a.contratoCodigo).localeCompare(String(b.contratoCodigo), 'pt-BR'));
    }, [contratos, proprietarios]);

    const getRateioValidation = (item: (typeof contratosComCoProprietarios)[number]) => {
      const config = draftMetadados[item.contratoId]?.rateioLocadores;
      const rawMap = rateioInputs[item.contratoId];
      const temEdicaoOuConfig =
        (Array.isArray(config) && config.length > 0) ||
        (rawMap && Object.values(rawMap).some(v => String(v || '').trim() !== ''));

      if (!temEdicaoOuConfig) {
        return { ativo: false, valido: true, somaBps: 0, erros: [] as string[] };
      }

      const erros: string[] = [];
      if (item.duplicadoNoCadastro) {
        erros.push('Há locador repetido entre principal e co-proprietários no cadastro do contrato.');
      }

      const seenConfigIds = new Set<string>();
      const configById = new Map<string, number>();
      (config || []).forEach(entry => {
        const pid = String(entry?.proprietarioId || '').trim();
        if (!pid) {
          erros.push('Entrada de rateio sem proprietarioId.');
          return;
        }
        if (seenConfigIds.has(pid)) {
          erros.push(`Locador duplicado no rateio (${pid}).`);
          return;
        }
        seenConfigIds.add(pid);
        configById.set(pid, entry.percentual);
      });

      let somaBps = 0;
      let temErroCampo = false;
      item.participantes.forEach(p => {
        if (!p.encontrado) {
          erros.push(`Locador ${p.nome} não encontrado no cadastro de proprietários.`);
          temErroCampo = true;
        }
        const rawVal = rawMap?.[p.id];
        const hasRaw = rawVal !== undefined;
        const pct = hasRaw ? parsePercentualInput(rawVal) : configById.get(p.id);
        if (pct === undefined || !Number.isFinite(pct)) {
          erros.push(`Falta percentual válido para ${p.nome}.`);
          temErroCampo = true;
          return;
        }
        const bps = percentualParaBasisPoints(pct);
        if (bps === null) {
          erros.push(`Percentual inválido para ${p.nome} (> 0 e ≤ 100, até 2 casas decimais).`);
          temErroCampo = true;
          return;
        }
        somaBps += bps;
      });

      // Verifica se sobrou algum ID em config que não está mais nos participantes do contrato
      const partIds = new Set(item.participantes.map(p => p.id));
      Array.from(seenConfigIds).forEach(pid => {
        if (!partIds.has(pid)) {
          erros.push(`Rateio contém locador fora do contrato (${pid}).`);
        }
      });

      if (!temErroCampo && somaBps !== 10000) {
        const diffBps = 10000 - somaBps;
        const diffLabel = `${diffBps > 0 ? 'falta' : 'excede'} ${(Math.abs(diffBps) / 100)
          .toFixed(2)
          .replace('.', ',')}%`;
        erros.push(`Soma atual ${(somaBps / 100).toFixed(2).replace('.', ',')}% (${diffLabel} para 100,00%).`);
      }

      return {
        ativo: true,
        valido: erros.length === 0 && somaBps === 10000,
        somaBps,
        erros,
      };
    };

    const rateioValidations = contratosComCoProprietarios.map(c => ({
      contratoId: c.contratoId,
      contratoCodigo: c.contratoCodigo,
      ...getRateioValidation(c),
    }));
    const temRateioInvalido = rateioValidations.some(v => v.ativo && !v.valido);

    const atualizarRateioCampo = (
      item: (typeof contratosComCoProprietarios)[number],
      locadorId: string,
      rawValue: string
    ) => {
      const sanitized = rawValue.replace(/[^\d.,]/g, '');
      setRateioInputs(prev => ({
        ...prev,
        [item.contratoId]: {
          ...(prev[item.contratoId] || {}),
          [locadorId]: sanitized,
        },
      }));

      setDraftMetadados(prev => {
        const existing = prev[item.contratoId]?.rateioLocadores || [];
        const byId = new Map<string, number>();
        existing.forEach(e => {
          if (e?.proprietarioId) byId.set(e.proprietarioId, e.percentual);
        });
        const parsed = parsePercentualInput(sanitized);
        if (Number.isFinite(parsed)) {
          byId.set(locadorId, parsed);
        } else {
          byId.delete(locadorId);
        }
        const nextList: DimobRateioLocadorConfig[] = item.participantes
          .filter(p => byId.has(p.id))
          .map(p => ({ proprietarioId: p.id, percentual: byId.get(p.id)! }));

        return {
          ...prev,
          [item.contratoId]: {
            ...(prev[item.contratoId] || {}),
            rateioLocadores: nextList,
          },
        };
      });
      setSujo(true);
    };

    const dividirIgualmente = (item: (typeof contratosComCoProprietarios)[number]) => {
      const n = item.participantes.length;
      if (n <= 0) return;
      const baseBps = Math.floor(10000 / n);
      const residuoBps = 10000 - baseBps * n;

      const nextList: DimobRateioLocadorConfig[] = item.participantes.map(p => ({
        proprietarioId: p.id,
        percentual: (p.isPrincipal ? baseBps + residuoBps : baseBps) / 100,
      }));
      const nextRaw: Record<string, string> = {};
      nextList.forEach(entry => {
        nextRaw[entry.proprietarioId] = formatPercentualInput(entry.percentual);
      });

      setRateioInputs(prev => ({
        ...prev,
        [item.contratoId]: nextRaw,
      }));
      atualizarDraft(item.contratoId, { rateioLocadores: nextList });
    };

    const limparRateioRascunho = (contratoId: string) => {
      setRateioInputs(prev => {
        const copy = { ...prev };
        delete copy[contratoId];
        return copy;
      });
      setDraftMetadados(prev => {
        const current = prev[contratoId];
        if (!current) return prev;
        const { rateioLocadores: _omit, ...rest } = current;
        return {
          ...prev,
          [contratoId]: rest,
        };
      });
      setSujo(true);
    };

    const descartarAlteracoes = () => {
      setDraftMetadados(metadados);
      setRateioInputs({});
      setSujo(false);
    };

    const handleSalvar = async () => {
      if (temRateioInvalido) return;
      await onSaveMetadados(draftMetadados);
    };

    return (
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#1E2732]">
                Enquadramento Fiscal & Metadados TOM ({itensAvaliados.length} itens avaliados)
              </h4>
              {sujo && (
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                  Rascunho não salvo
                </span>
              )}
              {temRateioInvalido && (
                <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold uppercase">
                  Rateio inválido (salvamento bloqueado)
                </span>
              )}
            </div>
            <p className="text-[11px] text-gray-500">
              Edição em rascunho local: nenhuma operação é omitida e o lote/PDF só recalculam ao clicar em Salvar Metadados {anoBase}.
            </p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            {sujo && (
              <button
                type="button"
                onClick={descartarAlteracoes}
                disabled={salvando}
                className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-lg text-xs font-semibold hover:bg-gray-200 flex items-center gap-1.5 disabled:opacity-50"
              >
                <RotateCcw size={13} />
                Descartar
              </button>
            )}
            <button
              type="button"
              onClick={handleSalvar}
              disabled={salvando || temRateioInvalido}
              title={
                temRateioInvalido
                  ? 'Corrija o rateio de coproprietários (soma exata de 100,00%, sem duplicidade e sem campos faltantes) antes de salvar.'
                  : undefined
              }
              className="px-3.5 py-1.5 bg-[#1E2732] text-white rounded-lg text-xs font-semibold hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {salvando ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              Salvar Metadados {anoBase}
            </button>
          </div>
        </div>
        <div className="overflow-x-auto border border-gray-200 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-100 text-gray-700 uppercase tracking-wider font-bold border-b border-gray-200">
                <th className="p-2.5">Item</th>
                <th className="p-2.5">Origem / Regra</th>
                <th className="p-2.5">Estado</th>
                <th className="p-2.5">Município TOM / UF / Cidade</th>
                <th className="p-2.5">Confirmações / Motivos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-gray-600">
              {itensAvaliados.map(item => {
                const meta = draftMetadados[item.idRef] || {};
                const estadoBadge =
                  item.estado === 'VALIDADO'
                    ? 'bg-emerald-100 text-emerald-800'
                    : item.estado === 'PENDENTE_VALIDACAO'
                    ? 'bg-amber-100 text-amber-800'
                    : item.estado === 'INCONSISTENTE'
                    ? 'bg-red-100 text-red-800'
                    : 'bg-slate-100 text-slate-600';

                return (
                  <tr key={`${item.origem}_${item.idRef}`} className="hover:bg-gray-50 align-top">
                    <td className="p-2.5 font-semibold text-[#1E2732] whitespace-nowrap">{item.codigo}</td>
                    <td className="p-2.5 whitespace-nowrap">
                      <span className="block font-medium text-[#1E2732]">{item.enquadramento}</span>
                      <span className="text-[10px] text-gray-400">{item.origem}</span>
                    </td>
                    <td className="p-2.5 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${estadoBadge}`}>
                        {item.estado}
                      </span>
                    </td>
                    <td className="p-2.5">
                      {item.estado === 'NAO_APLICAVEL' ? (
                        <span className="text-[11px] text-gray-400">—</span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="text"
                            maxLength={4}
                            value={meta.codigoMunicipioTom ?? item.codigoMunicipioTomResolvido ?? ''}
                            onChange={e =>
                              atualizarDraft(item.idRef, {
                                codigoMunicipioTom: e.target.value.replace(/\D/g, '').slice(0, 4),
                              })
                            }
                            placeholder="TOM"
                            className="w-16 px-2 py-1 border border-gray-200 rounded text-[11px]"
                          />
                          <input
                            type="text"
                            maxLength={2}
                            value={meta.uf ?? item.ufResolvida ?? ''}
                            onChange={e =>
                              atualizarDraft(item.idRef, {
                                uf: e.target.value.toUpperCase().slice(0, 2),
                              })
                            }
                            placeholder="UF"
                            className="w-11 px-1.5 py-1 border border-gray-200 rounded text-[11px] uppercase"
                          />
                          <input
                            type="text"
                            value={meta.cidade ?? item.cidadeResolvida ?? ''}
                            onChange={e => atualizarDraft(item.idRef, { cidade: e.target.value })}
                            placeholder="Cidade"
                            className="w-28 px-2 py-1 border border-gray-200 rounded text-[11px]"
                          />
                          <input
                            type="text"
                            maxLength={9}
                            value={meta.cep ?? ''}
                            onChange={e => atualizarDraft(item.idRef, { cep: e.target.value })}
                            placeholder="CEP (se faltar)"
                            className="w-24 px-2 py-1 border border-gray-200 rounded text-[11px]"
                          />
                        </div>
                      )}
                    </td>
                    <td className="p-2.5 space-y-1 text-[11px]">
                      {item.estado !== 'NAO_APLICAVEL' && (
                        <div className="flex flex-wrap gap-3">
                          <label className="flex items-center gap-1 text-gray-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(meta.mesmaCidadeUfDeclaranteConfirmada)}
                              onChange={e =>
                                atualizarDraft(item.idRef, {
                                  mesmaCidadeUfDeclaranteConfirmada: e.target.checked,
                                })
                              }
                            />
                            Confirma mesma cidade/UF da sede
                          </label>
                          {item.origem === 'R02_LOCACAO_SEM_ADM' && (
                            <label className="flex items-center gap-1 text-amber-800 font-medium cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(meta.pagamentoDiretoConfirmadoSemAluguel)}
                                onChange={e =>
                                  atualizarDraft(item.idRef, {
                                    pagamentoDiretoConfirmadoSemAluguel: e.target.checked,
                                  })
                                }
                              />
                              Confirmar pag. direto s/ presumir aluguel
                            </label>
                          )}
                        </div>
                      )}
                      {item.motivos.length > 0 && (
                        <p className="text-[11px] text-gray-500">{item.motivos.join(' ')}</p>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Editor compacto de rateioLocadores (exibido apenas para contratos com coProprietariosIds) */}
        {contratosComCoProprietarios.length > 0 && (
          <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 space-y-3">
            <div>
              <h5 className="text-xs font-bold uppercase tracking-wider text-[#1E2732]">
                Rateio de Locadores — Coproprietários ({contratosComCoProprietarios.length}{' '}
                {contratosComCoProprietarios.length === 1 ? 'contrato' : 'contratos'})
              </h5>
              <p className="text-[11px] text-gray-500">
                Gravado em{' '}
                <code className="text-[10px] bg-gray-200/70 px-1 py-0.5 rounded">
                  configuracoes_sistema/dimob_metadados_{anoBase}
                </code>{' '}
                em <code>metadados[contratoId].rateioLocadores</code>. Obrigatório na regra <strong>DIMOB_2026_V2</strong>; soma exata de 100,00% (resíduo mensal alocado no locador principal).
              </p>
            </div>

            <div className="space-y-3">
              {contratosComCoProprietarios.map(cItem => {
                const validation = rateioValidations.find(v => v.contratoId === cItem.contratoId)!;
                const savedList = draftMetadados[cItem.contratoId]?.rateioLocadores || [];
                const savedById = new Map<string, number>();
                savedList.forEach(s => savedById.set(s.proprietarioId, s.percentual));

                const badgeCls = !validation.ativo
                  ? 'bg-gray-200 text-gray-700'
                  : validation.valido
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-red-100 text-red-800';

                const badgeTexto = !validation.ativo
                  ? 'Não configurado'
                  : `Soma: ${(validation.somaBps / 100).toFixed(2).replace('.', ',')}%${
                      validation.valido ? ' ✓' : ' (inválida)'
                    }`;

                return (
                  <div
                    key={cItem.contratoId}
                    className="rounded-xl border border-gray-200 bg-white p-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#1E2732]">{cItem.contratoCodigo}</span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${badgeCls}`}>
                          {badgeTexto}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => dividirIgualmente(cItem)}
                          className="px-2.5 py-1 rounded-lg border border-orange-200 bg-orange-50 text-[#d96a1b] text-[11px] font-semibold hover:bg-orange-100 transition-colors"
                        >
                          Dividir igualmente
                        </button>
                        {validation.ativo && (
                          <button
                            type="button"
                            onClick={() => limparRateioRascunho(cItem.contratoId)}
                            className="px-2.5 py-1 rounded-lg border border-gray-200 bg-gray-50 text-gray-600 text-[11px] font-medium hover:bg-gray-100 transition-colors"
                          >
                            Limpar
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {cItem.participantes.map(p => {
                        const rawVal = rateioInputs[cItem.contratoId]?.[p.id];
                        const displayVal =
                          rawVal !== undefined
                            ? rawVal
                            : savedById.has(p.id)
                            ? formatPercentualInput(savedById.get(p.id))
                            : '';

                        return (
                          <div
                            key={p.id}
                            className="flex items-center justify-between gap-2 p-2 rounded-lg border border-gray-100 bg-gray-50/70"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-semibold text-[#1E2732] truncate">
                                  {p.nome}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase shrink-0 ${
                                    p.isPrincipal
                                      ? 'bg-slate-200 text-slate-800'
                                      : 'bg-blue-50 text-blue-700'
                                  }`}
                                >
                                  {p.isPrincipal ? 'Principal' : 'Co-prop.'}
                                </span>
                              </div>
                              <span className="text-[10px] text-gray-500">{p.documento}</span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={displayVal}
                                onChange={e => atualizarRateioCampo(cItem, p.id, e.target.value)}
                                placeholder="0,00"
                                className="w-16 px-2 py-1 text-right text-xs bg-white border border-gray-200 rounded focus:outline-none focus:ring-2 focus:ring-[#F47B20]/40 focus:border-[#F47B20]"
                              />
                              <span className="text-[11px] text-gray-500 font-semibold">%</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {validation.erros.length > 0 && (
                      <ul className="text-[11px] text-red-700 list-disc pl-4 space-y-0.5">
                        {validation.erros.map((msg, errIdx) => (
                          <li key={errIdx}>{msg}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }
);
DimobMetadadosTomTable.displayName = 'DimobMetadadosTomTable';

const logo1Path = LOGOS.logo1;

// Estilos do PDF
const styles = StyleSheet.create({
  page: { padding: 40, fontFamily: 'Helvetica', fontSize: 10, color: '#334155', backgroundColor: '#ffffff' },
  coverPage: { padding: 0, backgroundColor: '#1E2732', position: 'relative' },
  coverImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.3, objectFit: 'cover' },
  coverOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#0a1118', opacity: 0.6 },
  coverContent: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, padding: 50 },
  coverHeader: { marginTop: 20 },
  coverHeaderLine: { width: 30, height: 2, backgroundColor: '#F47B20', marginBottom: 10 },
  coverBrand: { color: '#fff', fontSize: 14, fontWeight: 'bold', letterSpacing: 2 },
  coverSubBrand: { color: '#aaa', fontSize: 8, letterSpacing: 1, marginTop: 4 },
  coverMainText: { color: '#fff', fontSize: 32, fontWeight: 'bold', marginTop: 5, lineHeight: 1.1 },
  coverDocRef: { color: '#F47B20', fontSize: 10, fontWeight: 'bold', letterSpacing: 2, marginBottom: 10 },
  coverFooter: { position: 'absolute', bottom: 50, left: 50, right: 50, textAlign: 'center', color: '#999', fontSize: 8, borderTop: '1px solid #333', paddingTop: 15 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: 15, marginBottom: 25 },
  logo: { width: 80, height: 'auto', opacity: 0.9 },
  title: { fontSize: 18, fontWeight: 'bold', color: '#1E2732', letterSpacing: 1 },
  subtitle: { fontSize: 10, color: '#64748b', marginTop: 4 },
  section: { marginBottom: 25 },
  sectionTitle: { fontSize: 11, fontWeight: 'bold', color: '#F47B20', borderBottom: '1px solid #f1f5f9', paddingBottom: 4, marginBottom: 12, textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row', borderBottom: '1px solid #f8fafc', paddingVertical: 8 },
  col1: { width: '25%' },
  col2: { width: '25%' },
  col3: { width: '25%' },
  col4: { width: '25%', textAlign: 'right' },
  bold: { fontWeight: 'bold', color: '#1e293b' },
  text: { fontSize: 10, color: '#475569', lineHeight: 1.5 },
  totalRow: { flexDirection: 'row', borderTop: '1px solid #cbd5e1', paddingVertical: 10, marginTop: 10, backgroundColor: '#f8fafc' },
  footer: { position: 'absolute', bottom: 30, left: 40, right: 40, textAlign: 'center', color: '#94a3b8', fontSize: 8, borderTop: '1px solid #f1f5f9', paddingTop: 15 }
});

const CapaPDF = ({ titulo, ano }: any) => (
  <Page size="A4" style={styles.coverPage}>
    <Image src="https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?q=80&w=2070&auto=format&fit=crop" style={styles.coverImage} />
    <View style={styles.coverOverlay} />
    <View style={styles.coverContent}>
      <View style={styles.coverHeader}>
        <View style={styles.coverHeaderLine} />
        <Text style={styles.coverBrand}>MORADA URBANA</Text>
        <Text style={styles.coverSubBrand}>CONSULTORIA IMOBILIÁRIA</Text>
      </View>

      <View style={{ marginTop: 120 }}>
        <Text style={styles.coverDocRef}>DOCUMENTO DE REFERÊNCIA</Text>
        <Text style={styles.coverMainText}>{titulo}</Text>
        <Text style={[styles.coverMainText, { color: '#F47B20' }]}>IMPOSTO DE RENDA</Text>
      </View>
    </View>
    <View style={styles.coverFooter}>
      <Text>Este documento é gerado automaticamente e contém informações confidenciais.</Text>
    </View>
  </Page>
);

// Componente do PDF para Informe IR Proprietário
export const InformeIRProprietarioPDF = ({
  proprietario,
  inquilino,
  imovel,
  ano,
  repasses,
  dimobRateado,
}: {
  proprietario: any;
  inquilino: any;
  imovel: any;
  ano: number;
  repasses: any[];
  dimobRateado?: DimobContratoLocadorExpandido;
}) => {
  const usandoV2 = Boolean(dimobRateado);
  const round2Pdf = (val: number) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

  const linhasMensais = usandoV2 && dimobRateado
    ? Array.from({ length: 12 }, (_, idx) => {
        const m = idx + 1;
        const cell = dimobRateado.mesesDetalhados?.[m];
        const rendimentoBruto = round2Pdf(Number(cell?.rendimentoBruto || 0));
        const irrfRetido = round2Pdf(Number(cell?.irrfRetido || 0));
        const taxaAdministracao = round2Pdf(Number(cell?.comissao || 0));
        const valorLiquido = round2Pdf(rendimentoBruto - irrfRetido - taxaAdministracao);
        return {
          mesReferencia: cell?.mesReferencia || `${String(m).padStart(2, '0')}/${ano}`,
          rendimentoBruto,
          irrfRetido,
          taxaAdministracao,
          valorLiquido,
        };
      }).filter(
        l => l.rendimentoBruto !== 0 || l.irrfRetido !== 0 || l.taxaAdministracao !== 0
      )
    : (repasses || []).map((r: any) => ({
        ...r,
        irrfRetido: 0,
        rendimentoBruto: r.valorLiquido + r.taxaAdministracao,
      }));

  const totalBruto = usandoV2 && dimobRateado
    ? round2Pdf(dimobRateado.totalRendimento)
    : linhasMensais.reduce((acc: number, r: any) => acc + r.rendimentoBruto, 0);
  const totalIrrf = usandoV2 && dimobRateado
    ? round2Pdf(dimobRateado.totalIrrf)
    : 0;
  const totalTaxas = usandoV2 && dimobRateado
    ? round2Pdf(dimobRateado.totalComissao)
    : linhasMensais.reduce((acc: number, r: any) => acc + r.taxaAdministracao, 0);
  const totalLiquido = usandoV2 && dimobRateado
    ? round2Pdf(totalBruto - totalIrrf - totalTaxas)
    : linhasMensais.reduce((acc: number, r: any) => acc + r.valorLiquido, 0);
  const hasIrrf = usandoV2 && totalIrrf > 0;

  const formatAddress = (im: any) => {
    if (!im) return 'N/A';
    const parts = [];
    if (im.endereco) parts.push(`${im.endereco}${im.numero ? `, ${im.numero}` : ''}`);
    if (im.complemento) parts.push(im.complemento);
    if (im.bairro) parts.push(im.bairro);
    if (im.cidade || im.estado) parts.push(`${im.cidade || ''}${im.cidade && im.estado ? ' - ' : ''}${im.estado || ''}`);
    if (im.cep) parts.push(`CEP: ${im.cep}`);
    return parts.filter(Boolean).join(' - ');
  };

  return (
    <Document>
      <CapaPDF titulo="INFORME DE RENDIMENTOS" ano={ano} />
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>INFORME DE RENDIMENTOS</Text>
            <Text style={styles.subtitle}>
              Ano-Calendário: {ano}
              {usandoV2 && dimobRateado && dimobRateado.percentualCota < 100
                ? ` • Participação: ${dimobRateado.percentualCota.toFixed(2).replace('.', ',')}%`
                : ''}
            </Text>
          </View>
          <View>
            <Image src={logo1Path} style={styles.logo} />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. IDENTIFICAÇÃO</Text>
          <Text style={styles.bold}>Fonte Pagadora (Inquilino):</Text>
          <Text style={styles.text}>Nome: {inquilino?.nome || 'N/A'}</Text>
          <Text style={styles.text}>CPF/CNPJ: {inquilino?.documento || 'N/A'}</Text>
          
          <Text style={[styles.bold, { marginTop: 10 }]}>Beneficiário (Proprietário):</Text>
          <Text style={styles.text}>Nome: {proprietario.nome}</Text>
          <Text style={styles.text}>CPF/CNPJ: {proprietario.documento}</Text>
          {usandoV2 && dimobRateado && dimobRateado.percentualCota < 100 && (
            <Text style={styles.text}>
              Percentual de participação no contrato: {dimobRateado.percentualCota.toFixed(2).replace('.', ',')}%
            </Text>
          )}

          <Text style={[styles.bold, { marginTop: 10 }]}>Imóvel Objeto da Locação:</Text>
          <Text style={styles.text}>{formatAddress(imovel)}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>2. NATUREZA DO RENDIMENTO</Text>
          <Text style={styles.text}>Rendimentos de aluguéis de bens imóveis.</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>3. RESUMO FINANCEIRO ANUAL</Text>
          <View style={styles.row}>
            <Text style={[styles.text, { width: '70%' }]}>Total de Rendimentos Tributáveis</Text>
            <Text style={[styles.text, { width: '30%', textAlign: 'right' }]}>R$ {totalBruto.toFixed(2)}</Text>
          </View>
          {hasIrrf && (
            <View style={styles.row}>
              <Text style={[styles.text, { width: '70%' }]}>(-) IRRF Retido na Fonte</Text>
              <Text style={[styles.text, { width: '30%', textAlign: 'right', color: '#b45309' }]}>
                - R$ {totalIrrf.toFixed(2)}
              </Text>
            </View>
          )}
          <View style={styles.row}>
            <Text style={[styles.text, { width: '70%' }]}>(-) Taxa de Administração</Text>
            <Text style={[styles.text, { width: '30%', textAlign: 'right', color: '#ef4444' }]}>- R$ {totalTaxas.toFixed(2)}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text style={[styles.bold, { width: '70%' }]}>Rendimento Líquido</Text>
            <Text style={[styles.bold, { width: '30%', textAlign: 'right' }]}>R$ {totalLiquido.toFixed(2)}</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>4. DETALHAMENTO MENSAL</Text>
          {hasIrrf ? (
            <>
              <View style={[styles.row, { backgroundColor: '#f1f5f9' }]}>
                <Text style={[styles.bold, { width: '12%' }]}>Mês</Text>
                <Text style={[styles.bold, { width: '24%', textAlign: 'right' }]}>Rend. Bruto</Text>
                <Text style={[styles.bold, { width: '20%', textAlign: 'right' }]}>IRRF Retido</Text>
                <Text style={[styles.bold, { width: '22%', textAlign: 'right' }]}>Taxa Adm.</Text>
                <Text style={[styles.bold, { width: '22%', textAlign: 'right' }]}>Líquido</Text>
              </View>
              {linhasMensais.map((r: any, i: number) => (
                <View key={i} style={styles.row}>
                  <Text style={[styles.text, { width: '12%' }]}>{r.mesReferencia.split('/')[0]}</Text>
                  <Text style={[styles.text, { width: '24%', textAlign: 'right' }]}>R$ {r.rendimentoBruto.toFixed(2)}</Text>
                  <Text style={[styles.text, { width: '20%', textAlign: 'right', color: '#b45309' }]}>R$ {r.irrfRetido.toFixed(2)}</Text>
                  <Text style={[styles.text, { width: '22%', textAlign: 'right' }]}>R$ {r.taxaAdministracao.toFixed(2)}</Text>
                  <Text style={[styles.text, { width: '22%', textAlign: 'right' }]}>R$ {r.valorLiquido.toFixed(2)}</Text>
                </View>
              ))}
            </>
          ) : (
            <>
              <View style={[styles.row, { backgroundColor: '#f1f5f9' }]}>
                <Text style={[styles.col1, styles.bold]}>Mês</Text>
                <Text style={[styles.col2, styles.bold]}>Rendimento Bruto</Text>
                <Text style={[styles.col3, styles.bold]}>Descontos</Text>
                <Text style={[styles.col4, styles.bold]}>Valor Líquido</Text>
              </View>
              {linhasMensais.map((r: any, i: number) => (
                <View key={i} style={styles.row}>
                  <Text style={[styles.col1, styles.text]}>{r.mesReferencia.split('/')[0]}</Text>
                  <Text style={[styles.col2, styles.text]}>R$ {r.rendimentoBruto.toFixed(2)}</Text>
                  <Text style={[styles.col3, styles.text]}>R$ {r.taxaAdministracao.toFixed(2)}</Text>
                  <Text style={[styles.col4, styles.text]}>R$ {r.valorLiquido.toFixed(2)}</Text>
                </View>
              ))}
            </>
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>5. DADOS DA IMOBILIÁRIA</Text>
          <Text style={styles.text}>Morada Urbana Consultoria Imobiliária</Text>
          <Text style={styles.text}>CNPJ: 52.098.528/0001-49</Text>
          <Text style={styles.text}>Rua General Alencastro Guimarães, 253 CEP: 05101-050 – São Paulo – SP</Text>
          <Text style={styles.text}>www.moradaurbana.com.br</Text>
        </View>
      </Page>
    </Document>
  );
};

// Componente do PDF para Informe IR Inquilino
export const InformeIRInquilinoPDF = ({ inquilino, proprietario, imovel, ano, cobrancas }: any) => {
  const totalAluguel = cobrancas.reduce((acc: number, c: any) => acc + c.valorAluguel, 0);
  const totalCondominio = cobrancas.reduce((acc: number, c: any) => acc + (c.valorCondominio || 0), 0);
  const totalIptu = cobrancas.reduce((acc: number, c: any) => acc + (c.valorIptu || 0), 0);
  const totalOutros = cobrancas.reduce((acc: number, c: any) => acc + (c.taxasExtras || 0), 0);
  const totalEncargos = totalCondominio + totalIptu + totalOutros;

  const formatAddress = (im: any) => {
    if (!im) return 'N/A';
    const parts = [];
    if (im.endereco) parts.push(`${im.endereco}${im.numero ? `, ${im.numero}` : ''}`);
    if (im.complemento) parts.push(im.complemento);
    if (im.bairro) parts.push(im.bairro);
    if (im.cidade || im.estado) parts.push(`${im.cidade || ''}${im.cidade && im.estado ? ' - ' : ''}${im.estado || ''}`);
    if (im.cep) parts.push(`CEP: ${im.cep}`);
    return parts.filter(Boolean).join(' - ');
  };

  return (
    <Document>
      <CapaPDF titulo="INFORME DE PAGAMENTOS" ano={ano} />
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>INFORME DE PAGAMENTOS</Text>
            <Text style={styles.subtitle}>Ano-Calendário: {ano}</Text>
          </View>
          <View>
            <Image src={logo1Path} style={styles.logo} />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. IDENTIFICAÇÃO</Text>
          <Text style={styles.bold}>Fonte Pagadora (Inquilino):</Text>
          <Text style={styles.text}>Nome: {inquilino.nome}</Text>
          <Text style={styles.text}>CPF/CNPJ: {inquilino.documento}</Text>
          
          <Text style={[styles.bold, { marginTop: 10 }]}>Beneficiário (Proprietário):</Text>
          <Text style={styles.text}>Nome: {proprietario?.nome || 'N/A'}</Text>
          <Text style={styles.text}>CPF/CNPJ: {proprietario?.documento || 'N/A'}</Text>

          <Text style={[styles.bold, { marginTop: 10 }]}>Imóvel Objeto da Locação:</Text>
          <Text style={styles.text}>{formatAddress(imovel)}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>2. NATUREZA DO PAGAMENTO</Text>
          <Text style={styles.text}>Pagamento de aluguéis e encargos de bens imóveis.</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>3. RESUMO DE PAGAMENTOS</Text>
          <View style={styles.row}>
            <Text style={[styles.bold, { width: '70%' }]}>Rendimentos Tributáveis (Aluguel)</Text>
            <Text style={[styles.bold, { width: '30%', textAlign: 'right' }]}>R$ {totalAluguel.toFixed(2)}</Text>
          </View>
          <View style={[styles.row, { marginTop: 10 }]}>
            <Text style={[styles.bold, { width: '100%' }]}>Valores Pagos a Terceiros (Informativo)</Text>
          </View>
          <View style={styles.row}><Text style={[styles.text, { width: '70%' }]}>Condomínio</Text><Text style={[styles.text, { width: '30%', textAlign: 'right' }]}>R$ {totalCondominio.toFixed(2)}</Text></View>
          <View style={styles.row}><Text style={[styles.text, { width: '70%' }]}>IPTU</Text><Text style={[styles.text, { width: '30%', textAlign: 'right' }]}>R$ {totalIptu.toFixed(2)}</Text></View>
          <View style={styles.row}><Text style={[styles.text, { width: '70%' }]}>Outros Encargos</Text><Text style={[styles.text, { width: '30%', textAlign: 'right' }]}>R$ {totalOutros.toFixed(2)}</Text></View>
          <View style={styles.totalRow}>
            <Text style={[styles.bold, { width: '70%' }]}>Total de Encargos</Text>
            <Text style={[styles.bold, { width: '30%', textAlign: 'right' }]}>R$ {totalEncargos.toFixed(2)}</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>4. DETALHAMENTO MENSAL</Text>
          <View style={[styles.row, { backgroundColor: '#f1f5f9' }]}>
            <Text style={[styles.col1, styles.bold]}>Mês</Text>
            <Text style={[styles.col2, styles.bold]}>Aluguel</Text>
            <Text style={[styles.col3, styles.bold]}>Encargos</Text>
            <Text style={[styles.col4, styles.bold]}>Total Mensal</Text>
          </View>
          {cobrancas.map((c: any, i: number) => {
            const encargosMensal = (c.valorCondominio || 0) + (c.valorIptu || 0) + (c.taxasExtras || 0);
            const totalMensal = c.valorAluguel + encargosMensal;
            return (
              <View key={i} style={styles.row}>
                <Text style={[styles.col1, styles.text]}>{c.mesReferencia.split('/')[0]}</Text>
                <Text style={[styles.col2, styles.text]}>R$ {c.valorAluguel.toFixed(2)}</Text>
                <Text style={[styles.col3, styles.text]}>R$ {encargosMensal.toFixed(2)}</Text>
                <Text style={[styles.col4, styles.text]}>R$ {totalMensal.toFixed(2)}</Text>
              </View>
            );
          })}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>5. DADOS DA IMOBILIÁRIA</Text>
          <Text style={styles.text}>Morada Urbana Consultoria Imobiliária</Text>
          <Text style={styles.text}>CNPJ: 52.098.528/0001-49</Text>
          <Text style={styles.text}>Rua General Alencastro Guimarães, 253 CEP: 05101-050 – São Paulo – SP</Text>
          <Text style={styles.text}>www.moradaurbana.com.br</Text>
        </View>
      </Page>
    </Document>
  );
};

export default function Relatorios() {
  const [anoBase, setAnoBase] = useState(new Date().getFullYear() - 1);
  const [tipo, setTipo] = useState<'proprietario' | 'inquilino' | 'dimob'>('proprietario');
  const [loading, setLoading] = useState(false);
  
  const [proprietarios, setProprietarios] = useState<any[]>([]);
  const [allProprietarios, setAllProprietarios] = useState<any[]>([]);
  const [inquilinos, setInquilinos] = useState<any[]>([]);
  const [repasses, setRepasses] = useState<any[][]>([]);
  const [irV2Grupos, setIrV2Grupos] = useState<DimobContratoLocadorExpandido[]>([]);
  const [irV2Erros, setIrV2Erros] = useState<DimobRateioErro[]>([]);
  const [cobrancas, setCobrancas] = useState<any[][]>([]);
  const [contratos, setContratos] = useState<any[]>([]);
  const [imoveis, setImoveis] = useState<any[]>([]);
  const [activePessoaId, setActivePessoaId] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const debouncedBusca = useDebouncedValue(busca, 200);
  const [filtroCampo, setFiltroCampo] = useState<'todos' | 'nome' | 'documento' | 'contrato' | 'endereco'>('todos');

  const [dimobDados, setDimobDados] = useState<DimobContratoConsolidado[]>([]);
  const [dimobPendencias, setDimobPendencias] = useState<DimobPendenciaRevisao[]>([]);
  const [rawTransacoesDimob, setRawTransacoesDimob] = useState<any[]>([]);
  const [avisoIntermediacoesDimob, setAvisoIntermediacoesDimob] = useState<string | null>(null);
  const [loadingDimob, setLoadingDimob] = useState(false);

  // Camada 3B: Configuração do declarante permanente, parâmetros por exercício, metadados TOM e snapshots
  const [declarantePermanente, setDeclarantePermanente] = useState<DimobDeclarantePermanente>(EMPTY_DECLARANTE);
  const [parametrosExercicio, setParametrosExercicio] = useState<DimobParametrosExercicio>(() => {
    const anoInicial = new Date().getFullYear() - 1;
    return {
      exercicio: anoInicial,
      versaoRegra: anoInicial <= 2025 ? 'DIMOB_2025_V1' : 'DIMOB_2026_V1',
      retificadora: false,
      numeroReciboAnterior: '',
      situacaoEspecial: false,
    };
  });
  const [metadadosExercicio, setMetadadosExercicio] = useState<Record<string, DimobMetadadoOperacao>>({});
  const [auditoriaOverrideAtiva, setAuditoriaOverrideAtiva] = useState(false);
  const [justificativaOverride, setJustificativaOverride] = useState('');
  const [snapshotsHistorico, setSnapshotsHistorico] = useState<DimobExportSnapshot[]>([]);
  const [salvandoDeclarante, setSalvandoDeclarante] = useState(false);
  const [salvandoParametros, setSalvandoParametros] = useState(false);
  const [salvandoMetadados, setSalvandoMetadados] = useState(false);
  const [salvandoSnapshot, setSalvandoSnapshot] = useState(false);
  const [modalDeclaranteAberto, setModalDeclaranteAberto] = useState(false);
  const [feedbackDimob, setFeedbackDimob] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const dimobRequestSeqRef = useRef(0);

  const carregarConfiguracoesDimob = async (ano: number): Promise<{
    nextDeclarante?: DimobDeclarantePermanente;
    nextMetadados: Record<string, DimobMetadadoOperacao>;
    nextParametros: DimobParametrosExercicio;
    nextSnapshots: DimobExportSnapshot[];
  } | null> => {
    try {
      const [declSnap, metaSnap, snapQuery] = await Promise.all([
        getDoc(doc(db, 'configuracoes_sistema', 'dimob_declarante')),
        getDoc(doc(db, 'configuracoes_sistema', `dimob_metadados_${ano}`)),
        getDocs(query(collection(db, 'configuracoes_sistema'), where('tipo', '==', 'dimob_export_snapshot'))),
      ]);

      let nextDeclarante: DimobDeclarantePermanente | undefined;
      if (declSnap.exists()) {
        const d = declSnap.data() as Partial<DimobDeclarantePermanente>;
        nextDeclarante = {
          razaoSocial: d.razaoSocial || '',
          cnpj: d.cnpj || '',
          cpfResponsavel: d.cpfResponsavel || '',
          endereco: d.endereco || '',
          cidade: d.cidade || '',
          uf: d.uf || '',
          codigoMunicipioTom: d.codigoMunicipioTom || '',
        };
      }

      let nextMetadados: Record<string, DimobMetadadoOperacao> = {};
      let nextParametros: DimobParametrosExercicio = {
        exercicio: ano,
        versaoRegra: ano <= 2025 ? 'DIMOB_2025_V1' : 'DIMOB_2026_V1',
        retificadora: false,
        numeroReciboAnterior: '',
        situacaoEspecial: false,
      };

      if (metaSnap.exists()) {
        const m = metaSnap.data() as {
          parametrosExercicio?: Partial<DimobParametrosExercicio>;
          metadados?: Record<string, DimobMetadadoOperacao>;
        };
        nextMetadados = m.metadados || {};
        nextParametros = {
          exercicio: ano,
          versaoRegra: m.parametrosExercicio?.versaoRegra || (ano <= 2025 ? 'DIMOB_2025_V1' : 'DIMOB_2026_V1'),
          retificadora: Boolean(m.parametrosExercicio?.retificadora),
          numeroReciboAnterior: m.parametrosExercicio?.numeroReciboAnterior || '',
          situacaoEspecial: Boolean(m.parametrosExercicio?.situacaoEspecial),
        };
      }

      const nextSnapshots = snapQuery.docs
        .map(s => s.data() as DimobExportSnapshot & { tipo?: string })
        .filter(s => Number(s.exercicio) === ano)
        .sort((a, b) => String(b.geradoEmIso || '').localeCompare(String(a.geradoEmIso || '')));

      return { nextDeclarante, nextMetadados, nextParametros, nextSnapshots };
    } catch (err) {
      console.error('Erro ao carregar configurações DIMOB:', err);
      return null;
    }
  };

  const gerarDimob = async () => {
    const requestId = ++dimobRequestSeqRef.current;
    try {
      setLoadingDimob(true);

      const repassesQuery = query(
        collection(db, 'repasses'),
        where('status', '==', 'Pago')
      );

      // Leitura isolada e paralela: evita commits intermediários e preserva contratos se intermediações falhar
      const [configData, repassesSnap, transacoesResult] = await Promise.all([
        carregarConfiguracoesDimob(anoBase),
        getDocs(repassesQuery),
        getDocs(collection(db, 'transacoes_intermediacao'))
          .then(tSnap => ({
            ok: true as const,
            data: tSnap.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() })),
          }))
          .catch((errInt: any) => {
            console.error('Erro ao ler transacoes_intermediacao para DIMOB:', errInt);
            return { ok: false as const, data: [] as any[] };
          }),
      ]);

      // Descarta respostas obsoletas se houve novo Atualizar ou troca de anoBase em paralelo
      if (requestId !== dimobRequestSeqRef.current) return;

      const allRepasses = repassesSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const proprietariosLookup = allProprietarios.length > 0 ? allProprietarios : proprietarios;
      const { contratosConsolidados, pendenciasRevisao } = calcularDimobAdministracao({
        repasses: allRepasses,
        contratos,
        proprietarios: proprietariosLookup,
        inquilinos,
        imoveis,
        anoBase,
      });

      // Commit atômico único (sem await entre setStates): impede estado intermediário (ex.: 45 -> 40 -> 45)
      if (configData) {
        if (configData.nextDeclarante) {
          setDeclarantePermanente(configData.nextDeclarante);
        }
        setMetadadosExercicio(configData.nextMetadados);
        setParametrosExercicio(configData.nextParametros);
        setSnapshotsHistorico(configData.nextSnapshots);
      }
      setDimobDados(contratosConsolidados);
      setDimobPendencias(pendenciasRevisao);
      setRawTransacoesDimob(transacoesResult.data);
      setAvisoIntermediacoesDimob(
        transacoesResult.ok
          ? null
          : 'Não foi possível carregar as transações de intermediação para este relatório. Os contratos administrados continuam disponíveis normalmente.'
      );
    } catch (error) {
      if (requestId !== dimobRequestSeqRef.current) return;
      handleFirestoreError(error, OperationType.LIST, 'dimob_gerar');
    } finally {
      if (requestId === dimobRequestSeqRef.current) {
        setLoadingDimob(false);
      }
    }
  };

  const auditoriaOverridePayload: DimobAuditoriaOverride | undefined = useMemo(() => {
    if (!auditoriaOverrideAtiva) return undefined;
    const texto = justificativaOverride.trim();
    if (texto.length < 10) return undefined;
    return {
      confirmadoPorEmail: auth.currentUser?.email || 'operador',
      justificativa: texto,
      confirmadoEmIso: new Date().toISOString(),
    };
  }, [auditoriaOverrideAtiva, justificativaOverride]);

  const proprietariosLookup = useMemo(
    () => (allProprietarios.length > 0 ? allProprietarios : proprietarios),
    [allProprietarios, proprietarios]
  );

  const isDimobV2 = parametrosExercicio.versaoRegra === 'DIMOB_2026_V2';

  const loteExportacao = useMemo(
    () =>
      gerarLoteExportacaoDimob({
        declarantePermanente,
        parametrosExercicio: {
          ...parametrosExercicio,
          exercicio: anoBase,
        },
        contratosAdministrados: dimobDados,
        pendenciasRevisao: dimobPendencias,
        transacoesIntermediacao: rawTransacoesDimob,
        contratos,
        imoveis,
        proprietarios: proprietariosLookup,
        inquilinos,
        metadados: metadadosExercicio,
        auditoriaOverride: auditoriaOverridePayload,
        operadorEmail: auth.currentUser?.email || 'operador',
      }),
    [
      declarantePermanente,
      parametrosExercicio,
      anoBase,
      dimobDados,
      dimobPendencias,
      rawTransacoesDimob,
      contratos,
      imoveis,
      proprietariosLookup,
      inquilinos,
      metadadosExercicio,
      auditoriaOverridePayload,
    ]
  );

  // Mesma apuração unificada para Tela, PDF, CSV e .DEC
  const intermediacoesDimob: DimobIntermediacaoItem[] = useMemo(() => {
    return loteExportacao.itensAvaliados
      .filter(
        item =>
          (item.origem === 'R04_VENDA' || item.origem === 'R02_LOCACAO_SEM_ADM') &&
          item.estado !== 'NAO_APLICAVEL'
      )
      .map(item => {
        const t = rawTransacoesDimob.find(tx => tx.id === item.idRef);
        const imovelRef = t?.imovelId ? imoveis.find(im => im.id === t.imovelId) : null;
        const propRef = t?.proprietarioId ? proprietariosLookup.find(p => p.id === t.proprietarioId) : null;
        const cliRef = t?.clienteId ? inquilinos.find(i => i.id === t.clienteId) : null;
        const parcelas: any[] = Array.isArray(t?.parcelas) ? t.parcelas : [];
        const qtdRecebidas = parcelas.filter(p => p?.status === 'Recebido').length;

        return {
          id: item.idRef,
          tipo: item.origem === 'R04_VENDA' ? 'venda' : 'locacao_sem_adm',
          dataTransacao: t?.dataTransacao || '',
          imovelCodigo: t?.imovelCodigo || imovelRef?.codigo || undefined,
          imovelEndereco: t?.imovelEndereco || imovelRef?.endereco || 'Endereço não informado',
          imovelMatriculaCib: t?.imovelMatriculaCib || imovelRef?.matricula || undefined,
          proprietarioNome: t?.proprietarioNome || propRef?.nome || 'N/A',
          proprietarioDocumento: t?.proprietarioDocumento || propRef?.documento || 'N/A',
          clienteNome: t?.clienteNome || cliRef?.nome || 'N/A',
          clienteDocumento: t?.clienteDocumento || cliRef?.documento || 'N/A',
          valorOperacao: item.totais.valorOperacao,
          comissaoRecebidaAno: item.totais.comissao,
          qtdParcelasRecebidasAno: qtdRecebidas,
          qtdParcelasTotais: parcelas.length,
          repassesParceirosPagosAno: 0,
        };
      });
  }, [loteExportacao.itensAvaliados, rawTransacoesDimob, imoveis, proprietariosLookup, inquilinos]);

  const dimobDadosExibicao = useMemo<Array<DimobContratoConsolidado | DimobContratoLocadorExpandido>>(() => {
    if (!isDimobV2) return dimobDados;
    return expandirLocadoresDimob({
      contratosConsolidados: dimobDados,
      contratos,
      proprietarios: proprietariosLookup,
      metadados: metadadosExercicio,
    }).contratosExpandidos;
  }, [isDimobV2, dimobDados, contratos, proprietariosLookup, metadadosExercicio]);

  const dimobPdfDocument = useMemo(
    () => (
      <DimobPDF
        ano={anoBase}
        itensDimob={dimobDadosExibicao}
        intermediacoesDimob={intermediacoesDimob}
        pendenciasRevisao={dimobPendencias}
      />
    ),
    [anoBase, dimobDadosExibicao, intermediacoesDimob, dimobPendencias]
  );

  const salvarCadastroDeclarante = async (
    nextDeclarante: DimobDeclarantePermanente
  ): Promise<{ ok: boolean; mensagem: string }> => {
    const docPath = 'configuracoes_sistema/dimob_declarante';
    try {
      setSalvandoDeclarante(true);
      setFeedbackDimob(null);
      await setDoc(
        doc(db, 'configuracoes_sistema', 'dimob_declarante'),
        stripUndefinedDeep({
          ...nextDeclarante,
          tipo: 'dimob_declarante_permanente',
          updatedAt: new Date().toISOString(),
          updatedBy: auth.currentUser?.email || 'operador',
        })
      );
      setDeclarantePermanente(nextDeclarante);
      const mensagem = `Cadastro permanente do declarante (R01) salvo em ${docPath}.`;
      setFeedbackDimob({ tipo: 'ok', texto: mensagem });
      return { ok: true, mensagem };
    } catch (error) {
      const mensagem = `Erro ao gravar ${docPath}. Verifique suas permissões e tente novamente.`;
      setFeedbackDimob({ tipo: 'erro', texto: mensagem });
      handleFirestoreError(error, OperationType.WRITE, docPath);
      return { ok: false, mensagem };
    } finally {
      setSalvandoDeclarante(false);
    }
  };

  const salvarParametrosExercicio = async (
    nextParams: DimobParametrosExercicio
  ): Promise<{ ok: boolean; mensagem: string }> => {
    const docPath = `configuracoes_sistema/dimob_metadados_${anoBase}`;
    try {
      setSalvandoParametros(true);
      setFeedbackDimob(null);
      const payloadParams: DimobParametrosExercicio = {
        exercicio: anoBase,
        versaoRegra: nextParams.versaoRegra || (anoBase <= 2025 ? 'DIMOB_2025_V1' : 'DIMOB_2026_V1'),
        retificadora: Boolean(nextParams.retificadora),
        numeroReciboAnterior: (nextParams.numeroReciboAnterior || '').replace(/\D/g, '').slice(0, 10),
        situacaoEspecial: Boolean(nextParams.situacaoEspecial),
      };
      await setDoc(
        doc(db, 'configuracoes_sistema', `dimob_metadados_${anoBase}`),
        stripUndefinedDeep({
          tipo: 'dimob_metadados_exercicio',
          exercicio: anoBase,
          parametrosExercicio: payloadParams,
          updatedAt: new Date().toISOString(),
          updatedBy: auth.currentUser?.email || 'operador',
        }),
        { merge: true }
      );
      setParametrosExercicio(payloadParams);
      const mensagem = `Parâmetros do exercício ${anoBase} salvos em ${docPath} (metadados TOM preservados).`;
      setFeedbackDimob({ tipo: 'ok', texto: mensagem });
      return { ok: true, mensagem };
    } catch (error) {
      const mensagem = `Erro ao gravar ${docPath}. Verifique suas permissões e tente novamente.`;
      setFeedbackDimob({ tipo: 'erro', texto: mensagem });
      handleFirestoreError(error, OperationType.WRITE, docPath);
      return { ok: false, mensagem };
    } finally {
      setSalvandoParametros(false);
    }
  };

  const salvarMetadadosDoExercicio = async (
    nextMetadados: Record<string, DimobMetadadoOperacao>
  ) => {
    const docPath = `configuracoes_sistema/dimob_metadados_${anoBase}`;
    try {
      setSalvandoMetadados(true);
      setFeedbackDimob(null);
      await setDoc(
        doc(db, 'configuracoes_sistema', `dimob_metadados_${anoBase}`),
        stripUndefinedDeep({
          tipo: 'dimob_metadados_exercicio',
          exercicio: anoBase,
          metadados: nextMetadados,
          updatedAt: new Date().toISOString(),
          updatedBy: auth.currentUser?.email || 'operador',
        }),
        { merge: true }
      );
      setMetadadosExercicio(nextMetadados);
      setFeedbackDimob({
        tipo: 'ok',
        texto: `Metadados TOM do exercício ${anoBase} salvos em ${docPath} sem alterar contratos, lançamentos ou parâmetros.`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    } finally {
      setSalvandoMetadados(false);
    }
  };

  const handleExportarCsv = () => {
    triggerFileDownload(
      loteExportacao.arquivos.csvConferencia,
      `DIMOB_${anoBase}_Conferencia.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handleExportarManifesto = () => {
    triggerFileDownload(
      loteExportacao.arquivos.manifestoExternoJson,
      `DIMOB_${anoBase}_Manifesto_Externo.json`,
      'application/json;charset=utf-8'
    );
  };

  const handleExportarDecOficial = async () => {
    if (
      loteExportacao.status === 'BLOQUEADO' ||
      !loteExportacao.arquivos.decConteudo ||
      !loteExportacao.snapshotDefinitivo
    ) {
      setFeedbackDimob({
        tipo: 'erro',
        texto: 'Exportação .DEC bloqueada: resolva os apontamentos impeditivos no gate de validação.',
      });
      return;
    }

    try {
      setSalvandoSnapshot(true);
      setFeedbackDimob(null);

      // Snapshot histórico imutável (chave única com timestamp + hash, nunca sobrescreve exportações anteriores)
      const docSnapId = `dimob_snap_${anoBase}_${Date.now()}_${loteExportacao.manifestoExterno.hashIntegridade}`;
      const snapshotPersistido: DimobExportSnapshot & { tipo: string } = {
        tipo: 'dimob_export_snapshot',
        ...loteExportacao.snapshotDefinitivo,
        snapshotId: docSnapId,
      };

      await setDoc(
        doc(db, 'configuracoes_sistema', docSnapId),
        stripUndefinedDeep(snapshotPersistido)
      );

      setSnapshotsHistorico(prev => [snapshotPersistido, ...prev]);

      triggerFileDownload(
        loteExportacao.arquivos.decConteudo,
        loteExportacao.arquivos.decNomeSugerido,
        'text/plain;charset=utf-8'
      );

      setFeedbackDimob({
        tipo: 'ok',
        texto: `Arquivo ${loteExportacao.arquivos.decNomeSugerido} gerado e snapshot histórico imutável registrado (${docSnapId}).`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'configuracoes_sistema/dimob_export_snapshot');
    } finally {
      setSalvandoSnapshot(false);
    }
  };

  useEffect(() => {
    if (tipo === 'dimob') {
      gerarDimob();
    }
  }, [tipo, anoBase, contratos, proprietarios, inquilinos]);

  useEffect(() => {
    if (tipo !== 'proprietario') return;
    let cancelled = false;
    carregarConfiguracoesDimob(anoBase).then(configData => {
      if (cancelled || !configData) return;
      if (configData.nextDeclarante) {
        setDeclarantePermanente(configData.nextDeclarante);
      }
      setMetadadosExercicio(configData.nextMetadados);
      setParametrosExercicio(configData.nextParametros);
      setSnapshotsHistorico(configData.nextSnapshots);
    });
    return () => {
      cancelled = true;
    };
  }, [tipo, anoBase]);

  useEffect(() => {
    fetchBaseData();
  }, []);

  const fetchBaseData = async () => {
    try {
      const [pSnap, iSnap, cSnap, imSnap] = await Promise.all([
        getDocs(collection(db, 'proprietarios')),
        getDocs(collection(db, 'inquilinos')),
        getDocs(collection(db, 'contratos')),
        getDocs(collection(db, 'imoveis'))
      ]);

      const allProps = pSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const allInqs = iSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const allContratos = cSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const allImoveis = imSnap.docs.map(d => ({ id: d.id, ...d.data() }));

      // Preserva cadastro completo para lookup de coproprietários em DIMOB_2026_V2
      allProps.sort((a: any, b: any) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' }));

      // Identificar IDs de proprietários e inquilinos PRINCIPAIS (compatibilidade V1)
      const primaryPropIds = new Set([
        ...allImoveis.map((im: any) => im.proprietarioId),
        ...allContratos.map((c: any) => c.proprietarioId)
      ]);
      const primaryInqIds = new Set(allContratos.map((c: any) => c.inquilinoId));

      const filteredProps = allProps.filter((p: any) => primaryPropIds.has(p.id));
      const filteredInqs = allInqs.filter((i: any) => primaryInqIds.has(i.id));

      filteredInqs.sort((a: any, b: any) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' }));

      setAllProprietarios(allProps);
      setProprietarios(filteredProps);
      setInquilinos(filteredInqs);
      setContratos(allContratos);
      setImoveis(allImoveis);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'relatorios_base');
    }
  };

  const contratoIncluiProprietarioV2 = (c: any, pessoaId: string, metadadosMap: Record<string, DimobMetadadoOperacao>) => {
    if (!c) return false;
    if (c.proprietarioId === pessoaId) return true;
    if (Array.isArray(c.coProprietariosIds) && c.coProprietariosIds.includes(pessoaId)) return true;
    const rateio = metadadosMap[c.id]?.rateioLocadores;
    return Array.isArray(rateio) && rateio.some(r => r?.proprietarioId === pessoaId);
  };

  const gerarRelatorio = async (pessoaId: string) => {
    try {
      setLoading(true);
      setActivePessoaId(pessoaId);
      setIrV2Grupos([]);
      setIrV2Erros([]);
      if (tipo === 'proprietario') {
        if (isDimobV2) {
          const [configData, snap] = await Promise.all([
            carregarConfiguracoesDimob(anoBase),
            getDocs(query(collection(db, 'repasses'), where('status', '==', 'Pago'))),
          ]);
          const metadadosAtivos = configData?.nextMetadados ?? metadadosExercicio;
          if (configData) {
            setMetadadosExercicio(configData.nextMetadados);
            setParametrosExercicio(configData.nextParametros);
          }
          const allPaidRepasses = snap.docs.map(d => ({ id: d.id, ...d.data() }));
          const { contratosConsolidados } = calcularDimobAdministracao({
            repasses: allPaidRepasses,
            contratos,
            proprietarios: proprietariosLookup,
            inquilinos,
            imoveis,
            anoBase,
          });
          const { contratosExpandidos, errosRateio } = expandirLocadoresDimob({
            contratosConsolidados,
            contratos,
            proprietarios: proprietariosLookup,
            metadados: metadadosAtivos,
          });
          const contratosDaPessoa = new Set(
            contratos
              .filter(c => contratoIncluiProprietarioV2(c, pessoaId, metadadosAtivos))
              .map(c => c.id)
          );
          const errosDaPessoa = errosRateio.filter(e => contratosDaPessoa.has(e.contratoId));
          const contratosComErro = new Set(errosDaPessoa.map(e => e.contratoId));
          const gruposDoLocador = contratosExpandidos.filter(
            item => item.locadorId === pessoaId && !contratosComErro.has(item.contratoId)
          );
          setIrV2Erros(errosDaPessoa);
          setIrV2Grupos(gruposDoLocador);
          setRepasses([]);
        } else {
          const q = query(
            collection(db, 'repasses'),
            where('proprietarioId', '==', pessoaId),
            where('status', '==', 'Pago')
          );
          const snap = await getDocs(q);
          const data = snap.docs.map(d => d.data());
          
          const filtrado = data.filter(r => r.mesReferencia.endsWith(anoBase.toString()));
          
          // Agrupar por contrato
          const agrupado: Record<string, any[]> = {};
          filtrado.forEach(r => {
            if (!agrupado[r.contratoId]) agrupado[r.contratoId] = [];
            agrupado[r.contratoId].push(r);
          });

          // Ordenar cada grupo por mês
          Object.values(agrupado).forEach(grupo => {
            grupo.sort((a, b) => {
              const [mA] = a.mesReferencia.split('/');
              const [mB] = b.mesReferencia.split('/');
              return Number(mA) - Number(mB);
            });
          });

          setRepasses(Object.values(agrupado));
        }
      } else if (tipo === 'inquilino') {
        const q = query(
          collection(db, 'cobrancas'),
          where('inquilinoId', '==', pessoaId),
          where('status', '==', 'Pago')
        );
        const snap = await getDocs(q);
        const data = snap.docs.map(d => d.data());
        
        const filtrado = data.filter(c => c.mesReferencia.endsWith(anoBase.toString()));
        
        // Agrupar por contrato
        const agrupado: Record<string, any[]> = {};
        filtrado.forEach(c => {
          if (!agrupado[c.contratoId]) agrupado[c.contratoId] = [];
          agrupado[c.contratoId].push(c);
        });

        // Ordenar cada grupo por mês
        Object.values(agrupado).forEach(grupo => {
          grupo.sort((a, b) => {
            const [mA] = a.mesReferencia.split('/');
            const [mB] = b.mesReferencia.split('/');
            return Number(mA) - Number(mB);
          });
        });

        setCobrancas(Object.values(agrupado));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'relatorios_gerar');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Relatórios"
        subtitle="Geração de informes de rendimentos (IR) e consolidação DIMOB"
      />

      <div className="bg-white p-6 rounded-xl border border-gray-200 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">Ano Base</label>
            <input 
              type="number" 
              value={anoBase} 
              onChange={(e) => setAnoBase(Number(e.target.value))}
              className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none tabular-nums text-sm" 
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">Tipo de Relatório</label>
            <select 
              value={tipo} 
              onChange={(e) => {
                setTipo(e.target.value as any);
                setBusca('');
                setActivePessoaId(null);
                setIrV2Grupos([]);
                setIrV2Erros([]);
              }}
              className="w-full p-2.5 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none text-sm bg-white"
            >
              <option value="proprietario">Para Proprietário (Locador)</option>
              <option value="inquilino">Para Inquilino (Locatário)</option>
              <option value="dimob">DIMOB (Imobiliária)</option>
            </select>
          </div>
        </div>

        {tipo !== 'dimob' && (
          <div className="border-t border-gray-100 pt-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-[#1E2732]">
                  Selecione o {tipo === 'proprietario' ? 'Proprietário' : 'Inquilino'}
                </h3>
                <p className="text-xs text-gray-500">Clique em "Visualizar Dados" para carregar os informes por contrato.</p>
              </div>
              
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative w-full sm:w-44">
                  <select
                    value={filtroCampo}
                    onChange={(e) => setFiltroCampo(e.target.value as any)}
                    className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none text-xs bg-gray-50 uppercase font-semibold text-gray-700"
                  >
                    <option value="todos">Buscar em Tudo</option>
                    <option value="nome">Nome</option>
                    <option value="documento">CPF/CNPJ</option>
                    <option value="contrato">Cód. Contrato</option>
                    <option value="endereco">Endereço</option>
                  </select>
                </div>
                <div className="relative w-full md:w-80">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                  <input
                    type="text"
                    placeholder={`Pesquisar ${filtroCampo === 'todos' ? 'por dados...' : filtroCampo}...`}
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    className="w-full pl-9 pr-8 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none text-sm"
                  />
                  {busca && (
                    <button
                      type="button"
                      onClick={() => setBusca('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                      title="Limpar busca"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(tipo === 'proprietario'
                ? isDimobV2
                  ? proprietariosLookup.filter(p => {
                      const inImovel = imoveis.some(
                        im =>
                          im.proprietarioId === p.id ||
                          (Array.isArray(im.coProprietariosIds) && im.coProprietariosIds.includes(p.id))
                      );
                      const inContrato = contratos.some(c =>
                        contratoIncluiProprietarioV2(c, p.id, metadadosExercicio)
                      );
                      return inImovel || inContrato;
                    })
                  : proprietarios
                : inquilinos
              )
                .filter(pessoa => {
                  const termo = debouncedBusca.toLowerCase();
                  if (!termo) return true;

                  const pessoaContratos = contratos.filter(c =>
                    tipo === 'proprietario'
                      ? isDimobV2
                        ? contratoIncluiProprietarioV2(c, pessoa.id, metadadosExercicio)
                        : c.proprietarioId === pessoa.id
                      : c.inquilinoId === pessoa.id
                  );
                  const pessoaImoveis = imoveis.filter(im => 
                    pessoaContratos.some(c => c.imovelId === im.id)
                  );

                  const matchNome = pessoa.nome.toLowerCase().includes(termo);
                  const matchDoc = pessoa.documento.toLowerCase().includes(termo);
                  const matchContrato = pessoaContratos.some(c => c.codigo.toLowerCase().includes(termo));
                  const matchEndereco = pessoaImoveis.some(im => 
                    im.endereco.toLowerCase().includes(termo) || 
                    im.codigo.toLowerCase().includes(termo)
                  );

                  if (filtroCampo === 'nome') return matchNome;
                  if (filtroCampo === 'documento') return matchDoc;
                  if (filtroCampo === 'contrato') return matchContrato;
                  if (filtroCampo === 'endereco') return matchEndereco;
                  return matchNome || matchDoc || matchContrato || matchEndereco;
                })
                .map(pessoa => {
                  const pessoaContratos = contratos.filter(c =>
                    tipo === 'proprietario'
                      ? isDimobV2
                        ? contratoIncluiProprietarioV2(c, pessoa.id, metadadosExercicio)
                        : c.proprietarioId === pessoa.id
                      : c.inquilinoId === pessoa.id
                  );
                  const totalContratos = pessoaContratos.length;

                  return (
                    <div key={pessoa.id} className="bg-white p-4 border border-gray-200 rounded-xl hover:border-[#F47B20]/40 transition-colors flex flex-col group">
                      <div className="mb-3">
                        <div className="flex justify-between items-start gap-2 mb-1">
                          <h4 className="font-semibold text-[#1E2732] group-hover:text-[#F47B20] transition-colors line-clamp-1" title={pessoa.nome}>{pessoa.nome}</h4>
                          <span className="text-[11px] text-gray-400 tabular-nums shrink-0">
                            {totalContratos} {totalContratos === 1 ? 'contrato' : 'contratos'}
                          </span>
                        </div>
                        <div className="text-xs text-gray-500 tabular-nums mb-2.5">
                          {pessoa.documento || 'Sem CPF/CNPJ'}
                        </div>

                        {/* Lista breve de imóveis vinculados */}
                        <div className="space-y-1.5 border-t border-gray-50 pt-3">
                          {pessoaContratos.slice(0, 2).map(c => {
                            const im = imoveis.find(i => i.id === c.imovelId);
                            return (
                              <div key={c.id} className="flex items-start gap-2 text-[10px] text-gray-400">
                                <FileText size={12} className="mt-0.5 shrink-0" />
                                <span className="truncate">
                                  <span className="font-medium text-gray-600">{c.codigo}:</span> {im?.endereco}, {im?.numero}
                                </span>
                              </div>
                            );
                          })}
                          {totalContratos > 2 && (
                            <p className="text-[10px] text-gray-400 italic pl-5">+ {totalContratos - 2} outros imóveis</p>
                          )}
                        </div>
                      </div>
                      
                      <button 
                        onClick={() => gerarRelatorio(pessoa.id)}
                        className="mt-auto flex items-center justify-center gap-2 w-full py-2.5 bg-gray-50 text-gray-600 rounded-xl hover:bg-[#F47B20] hover:text-white transition-all text-sm font-bold border border-gray-100 hover:border-[#F47B20] shadow-sm active:scale-[0.98]"
                      >
                        Visualizar Dados
                      </button>

                      {activePessoaId === pessoa.id && tipo === 'proprietario' && isDimobV2 ? (
                        <div className="mt-2 space-y-2">
                          {irV2Erros.map((err, eIdx) => (
                            <div
                              key={`${err.codigo}_${err.contratoId}_${eIdx}`}
                              className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-900 text-[10px] leading-relaxed"
                            >
                              <strong className="uppercase">{err.codigo}</strong> — {err.contratoCodigo}: {err.mensagem}
                            </div>
                          ))}
                          {irV2Grupos.map((itemRateado, idx) => {
                            const contrato = contratos.find(c => c.id === itemRateado.contratoId);
                            const imovel = imoveis.find(im => im.id === contrato?.imovelId);
                            const inquilino = inquilinos.find(i => i.id === contrato?.inquilinoId);
                            const cotaLabel =
                              itemRateado.percentualCota < 100
                                ? ` — ${itemRateado.percentualCota.toFixed(2).replace('.', ',')}%`
                                : '';

                            return (
                              <PDFDownloadLink
                                key={`v2-${pessoa.id}-${itemRateado.contratoId}-${idx}`}
                                document={
                                  <InformeIRProprietarioPDF
                                    proprietario={pessoa}
                                    inquilino={inquilino}
                                    imovel={imovel}
                                    ano={anoBase}
                                    repasses={[]}
                                    dimobRateado={itemRateado}
                                  />
                                }
                                fileName={`Informe_IR_Proprietario_${anoBase}_${pessoa.nome.replace(/\s+/g, '_')}_${imovel?.codigo || itemRateado.contratoCodigo}.pdf`}
                                className="flex items-center justify-center gap-2 w-full bg-[#1E2732] text-white py-2 rounded-lg hover:bg-gray-800 transition-colors text-[10px] font-medium shadow-md shadow-gray-200"
                              >
                                {/* @ts-ignore */}
                                {({ loading }) =>
                                  loading ? (
                                    'Gerando...'
                                  ) : (
                                    <>
                                      <Download size={14} /> Baixar PDF ({imovel?.codigo || itemRateado.contratoCodigo}{cotaLabel})
                                    </>
                                  )
                                }
                              </PDFDownloadLink>
                            );
                          })}
                        </div>
                      ) : (
                        activePessoaId === pessoa.id &&
                        (tipo === 'proprietario' ? repasses : cobrancas).map((grupo, idx) => {
                          const contrato = contratos.find(c => c.id === grupo[0].contratoId);
                          const imovel = imoveis.find(im => im.id === contrato?.imovelId);
                          const inquilino = inquilinos.find(i => i.id === contrato?.inquilinoId);
                          const proprietario = proprietariosLookup.find(p => p.id === contrato?.proprietarioId);

                          return (
                            <PDFDownloadLink 
                              key={`${tipo}-${pessoa.id}-${idx}-${Date.now()}`}
                              document={tipo === 'proprietario' 
                                ? <InformeIRProprietarioPDF 
                                    proprietario={pessoa} 
                                    inquilino={inquilino}
                                    imovel={imovel}
                                    ano={anoBase} 
                                    repasses={grupo} 
                                  />
                                : <InformeIRInquilinoPDF 
                                    inquilino={pessoa} 
                                    proprietario={proprietario}
                                    imovel={imovel}
                                    ano={anoBase} 
                                    cobrancas={grupo} 
                                  />
                              }
                              fileName={`Informe_IR_${tipo === 'proprietario' ? 'Proprietario' : 'Inquilino'}_${anoBase}_${pessoa.nome.replace(/\s+/g, '_')}_${imovel?.codigo || idx}.pdf`}
                              className="mt-2 flex items-center justify-center gap-2 w-full bg-[#1E2732] text-white py-2 rounded-lg hover:bg-gray-800 transition-colors text-[10px] font-medium shadow-md shadow-gray-200"
                            >
                              {/* @ts-ignore */}
                              {({ loading }) => (loading ? 'Gerando...' : <><Download size={14} /> Baixar PDF ({imovel?.codigo || 'Contrato'})</>)}
                            </PDFDownloadLink>
                          );
                        })
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {tipo === 'dimob' && (
          <div className="border-t border-gray-100 pt-6 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-semibold text-[#1E2732]">Declaração DIMOB — Ano Base {anoBase}</h3>
                  <span
                    className={`px-2.5 py-0.5 rounded text-[11px] font-bold uppercase ${
                      loteExportacao.status === 'PRONTO'
                        ? 'bg-emerald-100 text-emerald-800'
                        : loteExportacao.status === 'APROVADO_COM_RESSALVA'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-red-100 text-red-800'
                    }`}
                  >
                    {loteExportacao.status === 'PRONTO'
                      ? 'Gate .DEC: Pronto'
                      : loteExportacao.status === 'APROVADO_COM_RESSALVA'
                      ? 'Gate .DEC: Aprovado c/ Ressalva'
                      : 'Gate .DEC: Bloqueado'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                    Regra: {loteExportacao.regraAplicada.versaoRegra}
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Apuração fiscal unificada (Tela, PDF, CSV e .DEC) • R02 (locações pagas + locação s/ adm sem presunção) e R04 (vendas por contratação efetiva).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  onClick={gerarDimob}
                  disabled={loadingDimob}
                  className="px-3.5 py-2 bg-gray-100 text-gray-700 rounded-xl hover:bg-gray-200 text-xs font-semibold transition-colors flex items-center gap-1.5"
                >
                  {loadingDimob ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                  Atualizar
                </button>
                <button
                  onClick={handleExportarCsv}
                  disabled={loadingDimob}
                  className="px-3.5 py-2 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl hover:bg-emerald-100 text-xs font-semibold transition-colors flex items-center gap-1.5"
                >
                  <FileSpreadsheet size={15} />
                  CSV Conferência
                </button>
                <button
                  onClick={handleExportarManifesto}
                  disabled={loadingDimob}
                  className="px-3.5 py-2 bg-slate-100 text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-200 text-xs font-semibold transition-colors flex items-center gap-1.5"
                >
                  <FileCode2 size={15} />
                  Manifesto Externo
                </button>
                <button
                  onClick={handleExportarDecOficial}
                  disabled={loadingDimob || salvandoSnapshot || loteExportacao.status === 'BLOQUEADO'}
                  title={
                    loteExportacao.status === 'BLOQUEADO'
                      ? 'Resolva os bloqueios abaixo para liberar o .DEC oficial'
                      : 'Gerar arquivo .DEC posicional e registrar snapshot histórico'
                  }
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm ${
                    loteExportacao.status === 'BLOQUEADO'
                      ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                      : 'bg-[#1E2732] text-white hover:bg-slate-800'
                  }`}
                >
                  {salvandoSnapshot ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                  Exportar .DEC (PGD)
                </button>
                {(dimobDados.length > 0 || intermediacoesDimob.length > 0) && (
                  <PDFDownloadLink
                    document={dimobPdfDocument}
                    fileName={`DIMOB_${anoBase}_Consolidado.pdf`}
                    className="px-4 py-2 bg-[#F47B20] text-white rounded-xl hover:bg-[#d96a1b] text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm"
                  >
                    {/* @ts-ignore */}
                    {({ loading }) => (loading ? 'Gerando PDF...' : <><Download size={15} /> PDF Consolidado</>)}
                  </PDFDownloadLink>
                )}
              </div>
            </div>

            {feedbackDimob && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                  feedbackDimob.tipo === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {feedbackDimob.tipo === 'ok' ? (
                  <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-600" />
                ) : (
                  <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
                )}
                <span>{feedbackDimob.texto}</span>
              </div>
            )}

            {avisoIntermediacoesDimob && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2.5">
                <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                <span>{avisoIntermediacoesDimob}</span>
              </div>
            )}

            {/* Card compacto de status do Declarante (R01) e Parâmetros do Exercício */}
            {(() => {
              const r01Completo = Boolean(
                declarantePermanente.razaoSocial.trim() &&
                declarantePermanente.cnpj.trim() &&
                declarantePermanente.cpfResponsavel.trim() &&
                declarantePermanente.uf.trim() &&
                declarantePermanente.codigoMunicipioTom.trim()
              );
              const versaoLabel =
                parametrosExercicio.versaoRegra || (anoBase <= 2025 ? 'DIMOB_2025_V1' : 'DIMOB_2026_V1');

              return (
                <div className="rounded-xl border border-gray-200 bg-gray-50/70 px-4 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#1E2732]">
                        Declarante (R01) & Parâmetros {anoBase}
                      </h4>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          r01Completo
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {r01Completo ? 'R01 Completo' : 'R01 Incompleto'}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>
                        CNPJ: <strong>{declarantePermanente.cnpj || 'Não informado'}</strong>
                      </span>
                      <span className="text-gray-300">•</span>
                      <span>
                        UF/TOM:{' '}
                        <strong>
                          {declarantePermanente.uf || '—'} / {declarantePermanente.codigoMunicipioTom || '—'}
                        </strong>
                      </span>
                      <span className="text-gray-300">•</span>
                      <span>
                        Regra: <strong>{versaoLabel}</strong>
                      </span>
                      <span className="text-gray-300">•</span>
                      <span>
                        Tipo: <strong>{parametrosExercicio.retificadora ? 'Retificadora' : 'Original'}</strong>
                      </span>
                      {parametrosExercicio.situacaoEspecial && (
                        <>
                          <span className="text-gray-300">•</span>
                          <span className="text-amber-700 font-semibold">Situação Especial</span>
                        </>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalDeclaranteAberto(true)}
                    className="px-3.5 py-2 bg-white border border-gray-300 text-[#1E2732] rounded-xl hover:bg-gray-100 text-xs font-semibold transition-colors flex items-center gap-1.5 self-start md:self-auto shrink-0 shadow-xs"
                  >
                    <Pencil size={13} />
                    Editar R01 / Parâmetros
                  </button>
                </div>
              );
            })()}

            {/* Gate de Validação Bloqueante (.DEC) */}
            {loteExportacao.validacao.bloqueios.length > 0 && (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs space-y-2">
                <div className="flex items-start gap-2 font-bold">
                  <ShieldAlert size={16} className="shrink-0 mt-0.5 text-red-700" />
                  <span>
                    Gate de Exportação .DEC Bloqueado ({loteExportacao.validacao.bloqueios.length}{' '}
                    {loteExportacao.validacao.bloqueios.length === 1 ? 'impedimento' : 'impedimentos'}):
                  </span>
                </div>
                <p className="text-[11px] text-red-800 pl-6">
                  O CSV de Conferência e o Manifesto Externo continuam disponíveis para análise, mas o .DEC oficial permanece bloqueado até a resolução abaixo.
                </p>
                <ul className="space-y-1 pl-6 list-disc text-red-900">
                  {loteExportacao.validacao.bloqueios.map((blq, i) => (
                    <li key={`${blq.codigo}_${blq.referencia}_${i}`}>
                      <span className="inline-block px-1.5 py-0.5 mr-1.5 rounded bg-red-200/70 text-red-950 font-bold text-[10px]">
                        {blq.codigo}
                      </span>
                      <strong>{blq.referencia}</strong>: {blq.mensagem}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Override Auditado — Restrito exclusivamente a alertas justificáveis (VALOR_ALUGUEL_ZERADO) */}
            {dimobPendencias.some(p => p.tipo === 'VALOR_ALUGUEL_ZERADO') && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-2.5">
                <div className="font-bold flex items-center gap-2">
                  <AlertCircle size={15} className="text-amber-700" />
                  Confirmação Auditada para Alerta Justificável (VALOR_ALUGUEL_ZERADO)
                </div>
                <p className="text-[11px] text-amber-800">
                  Apenas o alerta de valor de aluguel zerado em repasse complementar pode receber confirmação com justificativa auditada. Falhas estruturais, documentos inválidos, código TOM ausente/divergente ou divergências matemáticas nunca podem ser liberados por override.
                </p>
                <label className="flex items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={auditoriaOverrideAtiva}
                    onChange={e => setAuditoriaOverrideAtiva(e.target.checked)}
                  />
                  Confirmar sob auditoria interna que os repasses com valorAluguel zerado não possuem rendimento tributável não classificado
                </label>
                {auditoriaOverrideAtiva && (
                  <textarea
                    rows={2}
                    value={justificativaOverride}
                    onChange={e => setJustificativaOverride(e.target.value)}
                    placeholder="Justificativa contábil detalhada (mínimo 10 caracteres — armazenada apenas na auditoria interna, nunca no manifesto externo)..."
                    className="w-full px-3 py-2 bg-white border border-amber-300 rounded-lg text-xs"
                  />
                )}
              </div>
            )}

            {dimobPendencias.length > 0 && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-2">
                <div className="flex items-start gap-2 font-bold">
                  <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    Diagnóstico de Revisão Contábil DIMOB ({dimobPendencias.length}{' '}
                    {dimobPendencias.length === 1 ? 'pendência identificada' : 'pendências identificadas'}):
                  </span>
                </div>
                <ul className="space-y-1.5 pl-6 list-disc text-amber-900">
                  {dimobPendencias.map((pend, idx) => {
                    const badgeLabel =
                      pend.tipo === 'IRRF_LEGADO_PENDENTE'
                        ? 'IRRF Legado'
                        : pend.tipo === 'ALUGUEL_PROPORCIONAL_NAO_CLASSIFICADO'
                        ? 'Aluguel Proporcional s/ Classificação'
                        : pend.tipo === 'VALOR_ALUGUEL_ZERADO'
                        ? 'Valor Aluguel Zerado'
                        : 'Possível Duplicidade';

                    return (
                      <li key={`${pend.tipo}_${pend.contratoId}_${pend.mesReferencia}_${idx}`}>
                        <span className="inline-block px-1.5 py-0.5 mr-1.5 rounded bg-amber-200/80 text-amber-950 font-bold text-[10px] uppercase">
                          {badgeLabel}
                        </span>
                        Contrato <strong>{pend.contratoCodigo}</strong> ({pend.mesReferencia})
                        {pend.descricaoItem ? ` — "${pend.descricaoItem}"` : ''} •{' '}
                        <strong>{formatBRL(pend.valorReferencia)}</strong>
                        : <span className="text-amber-800">{pend.motivo}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {loadingDimob ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-sm text-gray-500">
                  <Loader2 size={16} className="animate-spin text-[#F47B20]" />
                  Calculando consolidação DIMOB...
                </div>
                <SkeletonCards count={4} />
              </div>
            ) : dimobDadosExibicao.length === 0 && loteExportacao.itensAvaliados.length === 0 ? (
              <EmptyState
                icon={<FileText size={24} className="text-gray-400" />}
                title={`Sem movimentação para ${anoBase}`}
                description={`Nenhum repasse pago ou operação de intermediação encontrada para o ano base ${anoBase}.`}
              />
            ) : (
              <div className="space-y-6">
                {/* Resumo Consolidado na Tela (mesma apuração do PDF, CSV e .DEC) */}
                {(() => {
                  const fmt = formatBRL;
                  const somaCentavos = (getter: (item: DimobContratoConsolidado | DimobContratoLocadorExpandido) => number) =>
                    dimobDadosExibicao.reduce((acc, i) => acc + Math.round((getter(i) || 0) * 100), 0) / 100;
                  const qtdContratosAdm = new Set(
                    dimobDadosExibicao.map(i => i.contratoId || i.contratoCodigo)
                  ).size;
                  const totalRendAdm = somaCentavos(i => i.totalRendimento || 0);
                  const totalComAdm = somaCentavos(i => i.totalComissao || 0);
                  const totalIrrfAdm = somaCentavos(i => i.totalIrrf || 0);
                  const totalOpInt = intermediacoesDimob.reduce((acc, i) => acc + (i.valorOperacao || 0), 0);
                  const totalComInt = intermediacoesDimob.reduce((acc, i) => acc + (i.comissaoRecebidaAno || 0), 0);

                  return (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="p-4 rounded-xl bg-gray-50 border border-gray-200">
                        <span className="text-[11px] font-bold uppercase text-gray-500 block">
                          1. Administração ({qtdContratosAdm} {qtdContratosAdm === 1 ? 'contrato' : 'contratos'}
                          {dimobDadosExibicao.length > qtdContratosAdm
                            ? ` • ${dimobDadosExibicao.length} cotas`
                            : ''}
                          )
                        </span>
                        <span className="text-lg font-bold text-[#1E2732] block mt-1">{fmt(totalComAdm)}</span>
                        <span className="text-[11px] text-gray-500 block">Aluguéis brutos: {fmt(totalRendAdm)}</span>
                        {totalIrrfAdm > 0 && (
                          <span className="text-[11px] text-amber-700 font-medium block mt-0.5">
                            IRRF retido na fonte: {fmt(totalIrrfAdm)}
                          </span>
                        )}
                      </div>
                      <div className="p-4 rounded-xl bg-gray-50 border border-gray-200">
                        <span className="text-[11px] font-bold uppercase text-gray-500 block">
                          2. Intermediações ({intermediacoesDimob.length} no exercício {anoBase})
                        </span>
                        <span className="text-lg font-bold text-[#1E2732] block mt-1">{fmt(totalComInt)}</span>
                        <span className="text-[11px] text-gray-500">Volume operações: {fmt(totalOpInt)}</span>
                      </div>
                      <div className="p-4 rounded-xl bg-[#1E2732] text-white">
                        <span className="text-[11px] font-bold uppercase text-gray-300 block">
                          Total Comissões Brutas (DIMOB)
                        </span>
                        <span className="text-xl font-bold text-[#F47B20] block mt-1">
                          {fmt(totalComAdm + totalComInt)}
                        </span>
                        <span className="text-[11px] text-gray-300">Administração + R04 Vendas + R02 Locações s/ Adm</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Painel de Enquadramento Fiscal & Metadados TOM isolado com rascunho local */}
                {loteExportacao.itensAvaliados.length > 0 && (
                  <DimobMetadadosTomTable
                    anoBase={anoBase}
                    itensAvaliados={loteExportacao.itensAvaliados}
                    metadados={metadadosExercicio}
                    contratos={contratos}
                    proprietarios={proprietariosLookup}
                    salvando={salvandoMetadados}
                    onSaveMetadados={salvarMetadadosDoExercicio}
                  />
                )}

                {/* Bloco A: Contratos Administrados (Fluxo Atual Preservado) */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#1E2732]">
                    Contratos Administrados (Locações com Repasse Pago em {anoBase})
                  </h4>
                  {dimobDadosExibicao.length === 0 ? (
                    <div className="p-4 text-xs text-gray-500 bg-gray-50 rounded-xl border border-gray-200">
                      Nenhum repasse de contrato administrado pago encontrado para {anoBase}.
                    </div>
                  ) : (() => {
                    const hasIrrfAdm = dimobDadosExibicao.some(i => (i.totalIrrf || 0) > 0);
                    const totalRendBlocoA =
                      dimobDadosExibicao.reduce((acc, i) => acc + Math.round((i.totalRendimento || 0) * 100), 0) / 100;
                    const totalIrrfBlocoA =
                      dimobDadosExibicao.reduce((acc, i) => acc + Math.round((i.totalIrrf || 0) * 100), 0) / 100;
                    const totalComBlocoA =
                      dimobDadosExibicao.reduce((acc, i) => acc + Math.round((i.totalComissao || 0) * 100), 0) / 100;
                    return (
                      <div className="overflow-x-auto border border-gray-200 rounded-xl">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-gray-100 text-gray-700 uppercase tracking-wider font-bold border-b border-gray-200">
                              <th className="p-3">Contrato</th>
                              <th className="p-3">Locador (Proprietário)</th>
                              <th className="p-3">Locatário (Inquilino)</th>
                              <th className="p-3 text-right">Rendimento Bruto</th>
                              {hasIrrfAdm && <th className="p-3 text-right">IRRF Retido</th>}
                              <th className="p-3 text-right">Comissão Imobiliária</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 text-gray-600">
                            {dimobDadosExibicao.map((item, idx) => {
                              const locadorKey = 'locadorId' in item && item.locadorId ? item.locadorId : idx;
                              const percentualCota =
                                'percentualCota' in item && typeof item.percentualCota === 'number'
                                  ? item.percentualCota
                                  : undefined;
                              const exibeCota = percentualCota !== undefined && percentualCota < 100;
                              return (
                                <tr key={`${item.contratoId || 'c'}_${locadorKey}`} className="hover:bg-gray-50">
                                  <td className="p-3 font-semibold text-[#1E2732]">{item.contratoCodigo}</td>
                                  <td className="p-3">
                                    <div className="text-gray-800">{item.proprietarioNome}</div>
                                    {(item.proprietarioDocumento || exibeCota) && (
                                      <div className="text-[10px] text-gray-500 mt-0.5">
                                        {item.proprietarioDocumento || 'N/I'}
                                        {exibeCota && (
                                          <span className="ml-1.5 font-semibold text-[#1E2732]">
                                            • Cota: {percentualCota.toFixed(2).replace('.', ',')}%
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                  <td className="p-3">{item.inquilinoNome}</td>
                                  <td className="p-3 text-right font-medium">
                                    {formatBRL(item.totalRendimento)}
                                  </td>
                                  {hasIrrfAdm && (
                                    <td className="p-3 text-right font-medium text-amber-700">
                                      {formatBRL(item.totalIrrf)}
                                    </td>
                                  )}
                                  <td className="p-3 text-right font-medium text-[#F47B20]">
                                    {formatBRL(item.totalComissao)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-gray-50 font-bold text-gray-800 border-t border-gray-200">
                              <td colSpan={3} className="p-3 text-right uppercase">Subtotal Administração:</td>
                              <td className="p-3 text-right">{formatBRL(totalRendBlocoA)}</td>
                              {hasIrrfAdm && (
                                <td className="p-3 text-right text-amber-700">{formatBRL(totalIrrfBlocoA)}</td>
                              )}
                              <td className="p-3 text-right text-[#F47B20]">{formatBRL(totalComBlocoA)}</td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    );
                  })()}
                </div>

                {/* Bloco B: Intermediações (Vendas R04 por contratação efetiva e Locações sem Administração R02) */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#1E2732]">
                    Intermediações — Vendas (R04) e Locações sem Administração (R02) no Exercício {anoBase}
                  </h4>
                  {intermediacoesDimob.length === 0 ? (
                    <div className="p-4 text-xs text-gray-500 bg-gray-50 rounded-xl border border-gray-200">
                      Nenhuma venda ou locação sem administração enquadrada no exercício {anoBase}.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-gray-200 rounded-xl">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-gray-100 text-gray-700 uppercase tracking-wider font-bold border-b border-gray-200">
                            <th className="p-3">Tipo</th>
                            <th className="p-3">Imóvel</th>
                            <th className="p-3">Vendedor / Locador</th>
                            <th className="p-3">Comprador / Locatário</th>
                            <th className="p-3 text-center">Parc. Rec.</th>
                            <th className="p-3 text-right">Valor Operação</th>
                            <th className="p-3 text-right">Comissão Auferida ({anoBase})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-gray-600">
                          {intermediacoesDimob.map((item) => (
                            <tr key={item.id} className="hover:bg-gray-50">
                              <td className="p-3">
                                <span
                                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                    item.tipo === 'venda'
                                      ? 'bg-purple-100 text-purple-800'
                                      : 'bg-orange-100 text-orange-800'
                                  }`}
                                >
                                  {item.tipo === 'venda' ? 'Venda' : 'Loc. s/ Adm'}
                                </span>
                              </td>
                              <td className="p-3 font-medium text-[#1E2732] max-w-[220px] truncate" title={item.imovelEndereco}>
                                {item.imovelCodigo ? `[${item.imovelCodigo}] ` : ''}
                                {item.imovelEndereco}
                              </td>
                              <td className="p-3">
                                <span className="block font-medium text-[#1E2732]">{item.proprietarioNome}</span>
                                <span className="text-[11px] text-gray-400">{item.proprietarioDocumento}</span>
                              </td>
                              <td className="p-3">
                                <span className="block font-medium text-[#1E2732]">{item.clienteNome}</span>
                                <span className="text-[11px] text-gray-400">{item.clienteDocumento}</span>
                              </td>
                              <td className="p-3 text-center font-medium">
                                {item.qtdParcelasRecebidasAno}/{item.qtdParcelasTotais}
                              </td>
                              <td className="p-3 text-right font-medium">
                                {formatBRL(item.valorOperacao)}
                              </td>
                              <td className="p-3 text-right font-bold text-[#F47B20]">
                                {formatBRL(item.comissaoRecebidaAno)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-gray-50 font-bold text-gray-800 border-t border-gray-200">
                            <td colSpan={5} className="p-3 text-right uppercase">Subtotal Intermediações:</td>
                            <td className="p-3 text-right">
                              {formatBRL(intermediacoesDimob.reduce((acc, i) => acc + i.valorOperacao, 0))}
                            </td>
                            <td className="p-3 text-right text-[#F47B20]">
                              {formatBRL(intermediacoesDimob.reduce((acc, i) => acc + i.comissaoRecebidaAno, 0))}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>

                {/* Histórico Imutável de Snapshots .DEC */}
                {snapshotsHistorico.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-gray-200">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#1E2732] flex items-center gap-1.5">
                      <History size={14} />
                      Snapshots Históricos Imutáveis de Exportação .DEC ({anoBase})
                    </h4>
                    <div className="overflow-x-auto border border-gray-200 rounded-xl">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-gray-100 text-gray-700 uppercase tracking-wider font-bold border-b border-gray-200">
                            <th className="p-2.5">Data/Hora</th>
                            <th className="p-2.5">Regra</th>
                            <th className="p-2.5">Responsável</th>
                            <th className="p-2.5">Hash Integridade</th>
                            <th className="p-2.5 text-right">R02 Bruto</th>
                            <th className="p-2.5 text-right">Comissões Totais</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-gray-600">
                          {snapshotsHistorico.map(snap => (
                            <tr key={snap.snapshotId} className="hover:bg-gray-50">
                              <td className="p-2.5 font-medium text-[#1E2732]">
                                {new Date(snap.geradoEmIso).toLocaleString('pt-BR')}
                              </td>
                              <td className="p-2.5">{snap.versaoRegra}</td>
                              <td className="p-2.5">{snap.auditoriaInterna?.responsavelEmail || '-'}</td>
                              <td className="p-2.5 font-mono text-[11px]">{snap.hashIntegridade}</td>
                              <td className="p-2.5 text-right">
                                {formatBRL(snap.resumoTotais?.r02RendimentoBruto)}
                              </td>
                              <td className="p-2.5 text-right font-semibold text-[#F47B20]">
                                {formatBRL(
                                  (snap.resumoTotais?.r02Comissao || 0) + (snap.resumoTotais?.r04Comissao || 0)
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            <DimobDeclaranteModal
              isOpen={modalDeclaranteAberto}
              anoBase={anoBase}
              declarante={declarantePermanente}
              parametros={parametrosExercicio}
              salvandoDeclarante={salvandoDeclarante}
              salvandoParametros={salvandoParametros}
              onClose={() => setModalDeclaranteAberto(false)}
              onSaveDeclarante={salvarCadastroDeclarante}
              onSaveParametros={salvarParametrosExercicio}
            />
          </div>
        )}
      </div>
    </div>
  );
}
