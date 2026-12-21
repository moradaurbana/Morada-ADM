import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  RotateCcw,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { TransacaoIntermediacao, ParcelaComissao, RepasseParceiro } from '../pages/Intermediacoes';

interface PainelPrevisibilidadeComissoesProps {
  transacoes: TransacaoIntermediacao[];
  repassesAdm: any[];
  loading: boolean;
  onBaixarParcela: (transacaoId: string, parcelaId: string, dataRecebimento: string) => Promise<void>;
  onEstornarParcela: (transacaoId: string, parcelaId: string) => Promise<void>;
  onPagarRepasse: (transacaoId: string, repasseId: string, dataRepasse: string) => Promise<void>;
  onEstornarRepasse: (transacaoId: string, repasseId: string) => Promise<void>;
  onAbrirTransacao: (transacao: TransacaoIntermediacao) => void;
}

const MESES_OPCOES = [
  { value: 'todos', label: 'Ano inteiro (Todos os meses)' },
  { value: '01', label: 'Janeiro' },
  { value: '02', label: 'Fevereiro' },
  { value: '03', label: 'Março' },
  { value: '04', label: 'Abril' },
  { value: '05', label: 'Maio' },
  { value: '06', label: 'Junho' },
  { value: '07', label: 'Julho' },
  { value: '08', label: 'Agosto' },
  { value: '09', label: 'Setembro' },
  { value: '10', label: 'Outubro' },
  { value: '11', label: 'Novembro' },
  { value: '12', label: 'Dezembro' },
];

const ESTAGIO_LABELS: Record<string, string> = {
  em_negociacao: 'Em Negociação',
  previsto: 'Previsto',
  fechado: 'Fechado',
  cancelado: 'Cancelado',
};

const ESTAGIO_BADGE: Record<string, string> = {
  em_negociacao: 'bg-amber-100 text-amber-800',
  previsto: 'bg-blue-100 text-blue-800',
  fechado: 'bg-green-100 text-green-800',
  cancelado: 'bg-red-100 text-red-800',
};

function parseLocalDate(dateStr?: string): Date | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return null;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function getTodayLocal(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffInDays(target: Date, base: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((target.getTime() - base.getTime()) / msPerDay);
}

function formatDateBr(dateStr?: string): string {
  const dt = parseLocalDate(dateStr);
  if (!dt) return '-';
  const d = String(dt.getDate()).padStart(2, '0');
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const y = dt.getFullYear();
  return `${d}/${m}/${y}`;
}

function matchesPeriodo(dateStr: string | undefined, ano: number, mes: string): boolean {
  const dt = parseLocalDate(dateStr);
  if (!dt) return false;
  if (dt.getFullYear() !== ano) return false;
  if (mes === 'todos') return true;
  return String(dt.getMonth() + 1).padStart(2, '0') === mes;
}

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

type FiltroParcelas = 'em_aberto' | 'atrasadas' | '30d' | '60d' | '90d' | 'recebidas_periodo';
type FiltroRepasses = 'pendentes_fechados' | 'pendentes_todos' | 'pagos_periodo';

export default function PainelPrevisibilidadeComissoes({
  transacoes,
  repassesAdm,
  loading,
  onBaixarParcela,
  onEstornarParcela,
  onPagarRepasse,
  onEstornarRepasse,
  onAbrirTransacao,
}: PainelPrevisibilidadeComissoesProps) {
  const hoje = getTodayLocal();
  const hojeIso = getTodayIso();

  const [anoFiltro, setAnoFiltro] = useState<number>(hoje.getFullYear());
  const [mesFiltro, setMesFiltro] = useState<string>('todos');

  const [filtroParcelas, setFiltroParcelas] = useState<FiltroParcelas>('em_aberto');
  const [filtroRepasses, setFiltroRepasses] = useState<FiltroRepasses>('pendentes_fechados');

  // Estados inline de baixa rápida
  const [baixaParcelaTarget, setBaixaParcelaTarget] = useState<{ transacaoId: string; parcelaId: string } | null>(null);
  const [baixaParcelaData, setBaixaParcelaData] = useState<string>(hojeIso);

  const [baixaRepasseTarget, setBaixaRepasseTarget] = useState<{ transacaoId: string; repasseId: string } | null>(null);
  const [baixaRepasseData, setBaixaRepasseData] = useState<string>(hojeIso);

  const [processandoId, setProcessandoId] = useState<string | null>(null);
  const [erroOperacao, setErroOperacao] = useState<string | null>(null);

  const anosDisponiveis = useMemo(() => {
    const setAnos = new Set<number>([hoje.getFullYear() - 1, hoje.getFullYear(), hoje.getFullYear() + 1]);
    transacoes.forEach(t => {
      const dtT = parseLocalDate(t.dataTransacao);
      if (dtT) setAnos.add(dtT.getFullYear());
      (t.parcelas || []).forEach(p => {
        const dtV = parseLocalDate(p.dataVencimento);
        if (dtV) setAnos.add(dtV.getFullYear());
        const dtR = parseLocalDate(p.dataRecebimento);
        if (dtR) setAnos.add(dtR.getFullYear());
      });
    });
    return Array.from(setAnos).sort((a, b) => b - a);
  }, [transacoes, hoje]);

  // Flatten de parcelas e repasses ativos (excluindo transações canceladas para previsão/realizado)
  const {
    kpis,
    previsaoPorMes,
    parcelasLista,
    repassesLista,
    admResumo,
  } = useMemo(() => {
    let atrasado = 0;
    let qtdAtrasado = 0;
    let prox30 = 0;
    let qtd30 = 0;
    let janela31a60 = 0;
    let qtd31a60 = 0;
    let janela61a90 = 0;
    let qtd61a90 = 0;
    let acima90 = 0;
    let qtdAcima90 = 0;

    let brutoRecebidoPeriodo = 0;
    let qtdRecebidasPeriodo = 0;
    let repassesPagosPeriodo = 0;
    let qtdRepassesPagosPeriodo = 0;
    let repassesPendentesFechados = 0;
    let qtdRepassesPendentesFechados = 0;

    const mesesFuturosMap: Record<string, { mesChave: string; label: string; valor: number; qtd: number }> = {};

    const allParcelas: Array<{
      transacao: TransacaoIntermediacao;
      parcela: ParcelaComissao;
      diffDias: number | null;
    }> = [];

    const allRepasses: Array<{
      transacao: TransacaoIntermediacao;
      repasse: RepasseParceiro;
      parcelaVinculada?: ParcelaComissao;
    }> = [];

    transacoes.forEach(t => {
      if (!t.id || t.estagio === 'cancelado') return;

      (t.parcelas || []).forEach(p => {
        const dtVenc = parseLocalDate(p.dataVencimento);
        const diffDias = dtVenc ? diffInDays(dtVenc, hoje) : null;

        if (p.status === 'Pendente') {
          if (diffDias !== null) {
            if (diffDias < 0) {
              atrasado += Number(p.valor || 0);
              qtdAtrasado += 1;
            } else if (diffDias <= 30) {
              prox30 += Number(p.valor || 0);
              qtd30 += 1;
            } else if (diffDias <= 60) {
              janela31a60 += Number(p.valor || 0);
              qtd31a60 += 1;
            } else if (diffDias <= 90) {
              janela61a90 += Number(p.valor || 0);
              qtd61a90 += 1;
            } else {
              acima90 += Number(p.valor || 0);
              qtdAcima90 += 1;
            }

            // Agrupamento por mês de vencimento (todas as pendentes futuras + mês atual)
            if (dtVenc && diffDias >= 0) {
              const ym = `${dtVenc.getFullYear()}-${String(dtVenc.getMonth() + 1).padStart(2, '0')}`;
              const label = `${String(dtVenc.getMonth() + 1).padStart(2, '0')}/${dtVenc.getFullYear()}`;
              if (!mesesFuturosMap[ym]) {
                mesesFuturosMap[ym] = { mesChave: ym, label, valor: 0, qtd: 0 };
              }
              mesesFuturosMap[ym].valor += Number(p.valor || 0);
              mesesFuturosMap[ym].qtd += 1;
            }
          }
        } else if (p.status === 'Recebido') {
          const dataEfetiva = p.dataRecebimento || p.dataVencimento || t.dataTransacao;
          if (matchesPeriodo(dataEfetiva, anoFiltro, mesFiltro)) {
            brutoRecebidoPeriodo += Number(p.valor || 0);
            qtdRecebidasPeriodo += 1;
          }
        }

        allParcelas.push({ transacao: t, parcela: p, diffDias });
      });

      (t.repassesParceiros || []).forEach(r => {
        const parcelaVinc = r.parcelaId
          ? (t.parcelas || []).find(p => p.id === r.parcelaId)
          : undefined;

        if (r.status === 'Pendente' && t.estagio === 'fechado') {
          repassesPendentesFechados += Number(r.valorRepasse || 0);
          qtdRepassesPendentesFechados += 1;
        } else if (r.status === 'Pago') {
          const dataEfetivaRepasse =
            r.dataRepasse || parcelaVinc?.dataRecebimento || t.dataTransacao;
          if (matchesPeriodo(dataEfetivaRepasse, anoFiltro, mesFiltro)) {
            repassesPagosPeriodo += Number(r.valorRepasse || 0);
            qtdRepassesPagosPeriodo += 1;
          }
        }

        allRepasses.push({ transacao: t, repasse: r, parcelaVinculada: parcelaVinc });
      });
    });

    // Filtrar listas conforme seleção do usuário
    const parcelasFiltradas = allParcelas
      .filter(({ parcela, diffDias, transacao }) => {
        if (filtroParcelas === 'em_aberto') return parcela.status === 'Pendente';
        if (filtroParcelas === 'atrasadas') return parcela.status === 'Pendente' && diffDias !== null && diffDias < 0;
        if (filtroParcelas === '30d') return parcela.status === 'Pendente' && diffDias !== null && diffDias >= 0 && diffDias <= 30;
        if (filtroParcelas === '60d') return parcela.status === 'Pendente' && diffDias !== null && diffDias >= 31 && diffDias <= 60;
        if (filtroParcelas === '90d') return parcela.status === 'Pendente' && diffDias !== null && diffDias >= 61 && diffDias <= 90;
        if (filtroParcelas === 'recebidas_periodo') {
          if (parcela.status !== 'Recebido') return false;
          const dataEfetiva = parcela.dataRecebimento || parcela.dataVencimento || transacao.dataTransacao;
          return matchesPeriodo(dataEfetiva, anoFiltro, mesFiltro);
        }
        return true;
      })
      .sort((a, b) => {
        const da = parseLocalDate(a.parcela.dataVencimento)?.getTime() || 0;
        const db = parseLocalDate(b.parcela.dataVencimento)?.getTime() || 0;
        return da - db;
      });

    const repassesFiltrados = allRepasses.filter(({ transacao, repasse, parcelaVinculada }) => {
      if (filtroRepasses === 'pendentes_fechados') {
        return repasse.status === 'Pendente' && transacao.estagio === 'fechado';
      }
      if (filtroRepasses === 'pendentes_todos') {
        return repasse.status === 'Pendente';
      }
      if (filtroRepasses === 'pagos_periodo') {
        if (repasse.status !== 'Pago') return false;
        const dataEfetiva = repasse.dataRepasse || parcelaVinculada?.dataRecebimento || transacao.dataTransacao;
        return matchesPeriodo(dataEfetiva, anoFiltro, mesFiltro);
      }
      return true;
    });

    // Bloco complementar de Administração (Somente leitura sobre repasses pagos)
    let taxaAdmTotal = 0;
    let itensDimobTotal = 0;
    let qtdRepassesAdm = 0;

    (repassesAdm || []).forEach((r: any) => {
      if (r.status !== 'Pago' || !r.mesReferencia || typeof r.mesReferencia !== 'string') return;
      const parts = r.mesReferencia.split('/');
      if (parts.length !== 2) return;
      const mesRep = parts[0].padStart(2, '0');
      const anoRep = Number(parts[1]);
      if (anoRep !== anoFiltro) return;
      if (mesFiltro !== 'todos' && mesRep !== mesFiltro) return;

      taxaAdmTotal += Number(r.taxaAdministracao || 0);
      if (Array.isArray(r.itensAdicionais)) {
        r.itensAdicionais.forEach((item: any) => {
          if (!item?.paraDimob) return;
          const nat = item.naturezaDimob as string | undefined;
          const isIrrfLegado = !nat && /\birrf\b|imposto\s+de\s+renda/i.test(item.descricao || '');
          if (nat === 'comissao' || (!nat && !isIrrfLegado)) {
            itensDimobTotal += Number(item.valor || 0);
          }
        });
      }
      qtdRepassesAdm += 1;
    });

    const previsaoOrdenada = Object.values(mesesFuturosMap).sort((a, b) =>
      a.mesChave.localeCompare(b.mesChave)
    );

    return {
      kpis: {
        atrasado,
        qtdAtrasado,
        prox30,
        qtd30,
        janela31a60,
        qtd31a60,
        ate60: prox30 + janela31a60,
        janela61a90,
        qtd61a90,
        ate90: prox30 + janela31a60 + janela61a90,
        acima90,
        qtdAcima90,
        brutoRecebidoPeriodo,
        qtdRecebidasPeriodo,
        repassesPagosPeriodo,
        qtdRepassesPagosPeriodo,
        liquidoImobiliariaPeriodo: brutoRecebidoPeriodo - repassesPagosPeriodo,
        repassesPendentesFechados,
        qtdRepassesPendentesFechados,
      },
      previsaoPorMes: previsaoOrdenada,
      parcelasLista: parcelasFiltradas,
      repassesLista: repassesFiltrados,
      admResumo: {
        taxaAdmTotal,
        itensDimobTotal,
        totalRealizado: taxaAdmTotal + itensDimobTotal,
        qtdRepassesAdm,
      },
    };
  }, [transacoes, repassesAdm, anoFiltro, mesFiltro, filtroParcelas, filtroRepasses, hoje]);

  const confirmarBaixaParcela = async () => {
    if (!baixaParcelaTarget) return;
    setErroOperacao(null);
    const key = `${baixaParcelaTarget.transacaoId}_${baixaParcelaTarget.parcelaId}`;
    try {
      setProcessandoId(key);
      await onBaixarParcela(
        baixaParcelaTarget.transacaoId,
        baixaParcelaTarget.parcelaId,
        baixaParcelaData || hojeIso
      );
      setBaixaParcelaTarget(null);
    } catch (err: any) {
      setErroOperacao(err?.message || 'Erro ao dar baixa na parcela.');
    } finally {
      setProcessandoId(null);
    }
  };

  const confirmarEstornoParcela = async (transacaoId: string, parcelaId: string) => {
    if (!confirm('Deseja estornar esta parcela para o status Pendente?')) return;
    setErroOperacao(null);
    const key = `${transacaoId}_${parcelaId}`;
    try {
      setProcessandoId(key);
      await onEstornarParcela(transacaoId, parcelaId);
    } catch (err: any) {
      setErroOperacao(err?.message || 'Erro ao estornar parcela.');
    } finally {
      setProcessandoId(null);
    }
  };

  const confirmarPagarRepasse = async () => {
    if (!baixaRepasseTarget) return;
    setErroOperacao(null);
    const key = `rep_${baixaRepasseTarget.transacaoId}_${baixaRepasseTarget.repasseId}`;
    try {
      setProcessandoId(key);
      await onPagarRepasse(
        baixaRepasseTarget.transacaoId,
        baixaRepasseTarget.repasseId,
        baixaRepasseData || hojeIso
      );
      setBaixaRepasseTarget(null);
    } catch (err: any) {
      setErroOperacao(err?.message || 'Erro ao registrar pagamento do repasse.');
    } finally {
      setProcessandoId(null);
    }
  };

  const confirmarEstornoRepasse = async (transacaoId: string, repasseId: string) => {
    if (!confirm('Deseja estornar este repasse de parceiro para Pendente?')) return;
    setErroOperacao(null);
    const key = `rep_${transacaoId}_${repasseId}`;
    try {
      setProcessandoId(key);
      await onEstornarRepasse(transacaoId, repasseId);
    } catch (err: any) {
      setErroOperacao(err?.message || 'Erro ao estornar repasse.');
    } finally {
      setProcessandoId(null);
    }
  };

  const labelPeriodoAtual =
    mesFiltro === 'todos'
      ? `Ano ${anoFiltro}`
      : `${MESES_OPCOES.find(m => m.value === mesFiltro)?.label || mesFiltro}/${anoFiltro}`;

  if (loading) {
    return (
      <div className="bg-white p-12 rounded-2xl border border-gray-100 text-center text-gray-500">
        Carregando painel de previsibilidade e controle de comissões...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {erroOperacao && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center justify-between gap-3">
          <span>{erroOperacao}</span>
          <button type="button" onClick={() => setErroOperacao(null)} className="text-red-600 hover:text-red-900">
            <X size={16} />
          </button>
        </div>
      )}

      {/* 1. Previsibilidade de Caixa Futuro (30 / 60 / 90 dias + Atrasado) */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#1E2732] uppercase tracking-wider flex items-center gap-2">
              <Clock size={16} className="text-[#F47B20]" />
              Previsibilidade de Recebimento (Parcelas Pendentes • Exceto Cancelados)
            </h2>
            <p className="text-xs text-gray-500">
              Clique em um card para filtrar a lista de parcelas abaixo.
            </p>
          </div>
          {kpis.acima90 > 0 && (
            <span className="text-xs bg-gray-100 text-gray-700 px-3 py-1 rounded-full font-medium">
              + {formatCurrency(kpis.acima90)} ({kpis.qtdAcima90} parc.) acima de 90 dias
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card Atrasado */}
          <button
            type="button"
            onClick={() => setFiltroParcelas('atrasadas')}
            className={`text-left p-5 rounded-2xl border transition-all bg-white shadow-sm hover:shadow-md ${
              filtroParcelas === 'atrasadas' ? 'border-red-400 ring-2 ring-red-100' : 'border-gray-100'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wide text-red-700">Total Atrasado</span>
              <span className="p-2 rounded-xl bg-red-50 text-red-600">
                <AlertTriangle size={18} />
              </span>
            </div>
            <p className="text-2xl font-bold text-red-600 tabular-nums">{formatCurrency(kpis.atrasado)}</p>
            <p className="text-xs text-gray-500 mt-1">
              {kpis.qtdAtrasado} {kpis.qtdAtrasado === 1 ? 'parcela vencida' : 'parcelas vencidas'} em aberto
            </p>
          </button>

          {/* Card 30 dias */}
          <button
            type="button"
            onClick={() => setFiltroParcelas('30d')}
            className={`text-left p-5 rounded-2xl border transition-all bg-white shadow-sm hover:shadow-md ${
              filtroParcelas === '30d' ? 'border-[#F47B20] ring-2 ring-orange-100' : 'border-gray-100'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wide text-gray-600">Próximos 30 dias</span>
              <span className="p-2 rounded-xl bg-orange-50 text-[#F47B20]">
                <Calendar size={18} />
              </span>
            </div>
            <p className="text-2xl font-bold text-[#1E2732] tabular-nums">{formatCurrency(kpis.prox30)}</p>
            <p className="text-xs text-gray-500 mt-1">
              {kpis.qtd30} {kpis.qtd30 === 1 ? 'parcela' : 'parcelas'} (0 a 30 dias)
            </p>
          </button>

          {/* Card 31 a 60 dias */}
          <button
            type="button"
            onClick={() => setFiltroParcelas('60d')}
            className={`text-left p-5 rounded-2xl border transition-all bg-white shadow-sm hover:shadow-md ${
              filtroParcelas === '60d' ? 'border-blue-400 ring-2 ring-blue-100' : 'border-gray-100'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wide text-gray-600">31 a 60 dias</span>
              <span className="p-2 rounded-xl bg-blue-50 text-blue-600">
                <Calendar size={18} />
              </span>
            </div>
            <p className="text-2xl font-bold text-[#1E2732] tabular-nums">{formatCurrency(kpis.janela31a60)}</p>
            <p className="text-xs text-gray-500 mt-1">
              {kpis.qtd31a60} parc. • Acumulado 60d: <strong>{formatCurrency(kpis.ate60)}</strong>
            </p>
          </button>

          {/* Card 61 a 90 dias */}
          <button
            type="button"
            onClick={() => setFiltroParcelas('90d')}
            className={`text-left p-5 rounded-2xl border transition-all bg-white shadow-sm hover:shadow-md ${
              filtroParcelas === '90d' ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-gray-100'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wide text-gray-600">61 a 90 dias</span>
              <span className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
                <Calendar size={18} />
              </span>
            </div>
            <p className="text-2xl font-bold text-[#1E2732] tabular-nums">{formatCurrency(kpis.janela61a90)}</p>
            <p className="text-xs text-gray-500 mt-1">
              {kpis.qtd61a90} parc. • Acumulado 90d: <strong>{formatCurrency(kpis.ate90)}</strong>
            </p>
          </button>
        </div>

        {/* Previsão resumida por mês de vencimento */}
        {previsaoPorMes.length > 0 && (
          <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-3">
              Cronograma Futuro por Mês de Vencimento (Parcelas Pendentes)
            </p>
            <div className="flex flex-wrap gap-2.5">
              {previsaoPorMes.map(m => (
                <div
                  key={m.mesChave}
                  className="px-3.5 py-2 rounded-xl bg-gray-50 border border-gray-200 flex items-center gap-3 text-xs"
                >
                  <span className="font-bold text-[#1E2732]">{m.label}</span>
                  <span className="text-[#F47B20] font-bold tabular-nums">{formatCurrency(m.valor)}</span>
                  <span className="text-[11px] text-gray-400">({m.qtd} parc.)</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2. Filtro de Período + Realizado no Período + Repasses Pendentes */}
      <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-100 pb-4">
          <div>
            <h2 className="text-sm font-bold text-[#1E2732] uppercase tracking-wider flex items-center gap-2">
              <DollarSign size={16} className="text-green-600" />
              Realizado no Período & Repasses ({labelPeriodoAtual})
            </h2>
            <p className="text-xs text-gray-500">
              Valores efetivamente recebidos no período selecionado e compromissos com corretores parceiros.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={mesFiltro}
              onChange={(e) => setMesFiltro(e.target.value)}
              className="p-2 border border-gray-300 rounded-xl text-xs font-medium bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
            >
              {MESES_OPCOES.map(m => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
            <select
              value={anoFiltro}
              onChange={(e) => setAnoFiltro(Number(e.target.value))}
              className="p-2 border border-gray-300 rounded-xl text-xs font-medium bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
            >
              {anosDisponiveis.map(ano => (
                <option key={ano} value={ano}>{ano}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setAnoFiltro(hoje.getFullYear());
                setMesFiltro(String(hoje.getMonth() + 1).padStart(2, '0'));
              }}
              className="px-3 py-2 text-xs font-semibold bg-gray-100 text-gray-700 hover:bg-gray-200 rounded-xl transition-colors"
            >
              Mês Atual
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Bruto Recebido */}
          <div className="p-4 rounded-xl bg-green-50/60 border border-green-200">
            <div className="flex items-center justify-between text-xs font-bold text-green-800 uppercase mb-1.5">
              <span>Bruto da Imobiliária</span>
              <ArrowUpRight size={16} className="text-green-600" />
            </div>
            <p className="text-2xl font-bold text-green-700 tabular-nums">
              {formatCurrency(kpis.brutoRecebidoPeriodo)}
            </p>
            <p className="text-[11px] text-green-700/80 mt-1">
              {kpis.qtdRecebidasPeriodo} {kpis.qtdRecebidasPeriodo === 1 ? 'parcela baixada' : 'parcelas baixadas'} em {labelPeriodoAtual}
            </p>
          </div>

          {/* Repasses Pagos */}
          <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200">
            <div className="flex items-center justify-between text-xs font-bold text-amber-900 uppercase mb-1.5">
              <span>Repasses a Parceiros</span>
              <ArrowDownRight size={16} className="text-amber-700" />
            </div>
            <p className="text-2xl font-bold text-amber-800 tabular-nums">
              - {formatCurrency(kpis.repassesPagosPeriodo)}
            </p>
            <p className="text-[11px] text-amber-800/80 mt-1">
              {kpis.qtdRepassesPagosPeriodo} {kpis.qtdRepassesPagosPeriodo === 1 ? 'repasse pago' : 'repasses pagos'} em {labelPeriodoAtual}
            </p>
          </div>

          {/* Líquido Imobiliária */}
          <div className="p-4 rounded-xl bg-[#1E2732] text-white">
            <div className="flex items-center justify-between text-xs font-bold text-gray-300 uppercase mb-1.5">
              <span>Líquido da Imobiliária</span>
              <Wallet size={16} className="text-[#F47B20]" />
            </div>
            <p className="text-2xl font-bold text-white tabular-nums">
              {formatCurrency(kpis.liquidoImobiliariaPeriodo)}
            </p>
            <p className="text-[11px] text-gray-300 mt-1">
              Bruto recebido menos repasses pagos
            </p>
          </div>

          {/* Repasses Pendentes (Negócios Fechados) */}
          <button
            type="button"
            onClick={() => setFiltroRepasses('pendentes_fechados')}
            className="text-left p-4 rounded-xl bg-purple-50/70 border border-purple-200 hover:border-purple-400 transition-colors"
          >
            <div className="flex items-center justify-between text-xs font-bold text-purple-900 uppercase mb-1.5">
              <span>Repasses Pendentes</span>
              <Users size={16} className="text-purple-700" />
            </div>
            <p className="text-2xl font-bold text-purple-800 tabular-nums">
              {formatCurrency(kpis.repassesPendentesFechados)}
            </p>
            <p className="text-[11px] text-purple-800/80 mt-1">
              {kpis.qtdRepassesPendentesFechados} em aberto em negócios fechados
            </p>
          </button>
        </div>
      </div>

      {/* 3. Baixa Rápida de Parcelas da Comissão */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#1E2732]">Parcelas de Comissões (Baixa Rápida)</h3>
            <p className="text-xs text-gray-500">
              Registre o recebimento efetivo para atualizar o fluxo de caixa realizado imediatamente.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'em_aberto', label: 'Em Aberto (Todas)' },
                { id: 'atrasadas', label: `Atrasadas (${kpis.qtdAtrasado})` },
                { id: '30d', label: '0–30d' },
                { id: '60d', label: '31–60d' },
                { id: '90d', label: '61–90d' },
                { id: 'recebidas_periodo', label: 'Recebidas no Período' },
              ] as Array<{ id: FiltroParcelas; label: string }>
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFiltroParcelas(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  filtroParcelas === tab.id
                    ? 'bg-[#F47B20] text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {parcelasLista.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-500">
            Nenhuma parcela encontrada neste filtro.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50 text-gray-600 uppercase tracking-wider font-bold border-b border-gray-200">
                  <th className="p-3.5">Negócio / Imóvel</th>
                  <th className="p-3.5">Partes</th>
                  <th className="p-3.5">Estágio</th>
                  <th className="p-3.5">Parcela / Vencimento</th>
                  <th className="p-3.5 text-right">Valor</th>
                  <th className="p-3.5 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {parcelasLista.map(({ transacao, parcela, diffDias }) => {
                  const isTarget =
                    baixaParcelaTarget?.transacaoId === transacao.id &&
                    baixaParcelaTarget?.parcelaId === parcela.id;
                  const rowKey = `${transacao.id}_${parcela.id}`;
                  const isBusy = processandoId === rowKey;

                  return (
                    <tr key={rowKey} className="hover:bg-gray-50/70">
                      <td className="p-3.5">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              transacao.tipo === 'venda'
                                ? 'bg-purple-100 text-purple-800'
                                : 'bg-orange-100 text-orange-800'
                            }`}
                          >
                            {transacao.tipo === 'venda' ? 'Venda' : 'Loc. sem Adm'}
                          </span>
                          <button
                            type="button"
                            onClick={() => onAbrirTransacao(transacao)}
                            className="text-gray-400 hover:text-[#F47B20]"
                            title="Abrir cadastro da transação"
                          >
                            <ExternalLink size={13} />
                          </button>
                        </div>
                        <p className="font-semibold text-[#1E2732] line-clamp-1 max-w-[240px]">
                          {transacao.imovelCodigo ? `[${transacao.imovelCodigo}] ` : ''}
                          {transacao.imovelEndereco}
                        </p>
                      </td>
                      <td className="p-3.5 text-gray-600">
                        <p className="truncate max-w-[180px]" title={transacao.proprietarioNome}>
                          <span className="text-gray-400">De:</span> {transacao.proprietarioNome}
                        </p>
                        <p className="truncate max-w-[180px]" title={transacao.clienteNome}>
                          <span className="text-gray-400">Para:</span> {transacao.clienteNome}
                        </p>
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            ESTAGIO_BADGE[transacao.estagio] || 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {ESTAGIO_LABELS[transacao.estagio] || transacao.estagio}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <p className="font-semibold text-[#1E2732]">
                          Parcela #{parcela.numero} • {formatDateBr(parcela.dataVencimento)}
                        </p>
                        {parcela.status === 'Recebido' ? (
                          <span className="text-[11px] text-green-700 font-medium">
                            Recebida em {formatDateBr(parcela.dataRecebimento || parcela.dataVencimento)}
                          </span>
                        ) : diffDias !== null && diffDias < 0 ? (
                          <span className="text-[11px] text-red-600 font-bold">
                            Atrasada há {Math.abs(diffDias)} {Math.abs(diffDias) === 1 ? 'dia' : 'dias'}
                          </span>
                        ) : diffDias === 0 ? (
                          <span className="text-[11px] text-orange-600 font-bold">Vence hoje</span>
                        ) : diffDias !== null ? (
                          <span className="text-[11px] text-gray-500">Vence em {diffDias} dias</span>
                        ) : null}
                      </td>
                      <td className="p-3.5 text-right font-bold text-[#1E2732] tabular-nums">
                        {formatCurrency(parcela.valor)}
                      </td>
                      <td className="p-3.5 text-right">
                        {parcela.status === 'Pendente' ? (
                          isTarget ? (
                            <div className="inline-flex items-center gap-1.5 bg-green-50 p-1.5 rounded-xl border border-green-200">
                              <input
                                type="date"
                                value={baixaParcelaData}
                                onChange={(e) => setBaixaParcelaData(e.target.value)}
                                className="p-1 text-[11px] border border-gray-300 rounded-lg bg-white"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={confirmarBaixaParcela}
                                className="px-2.5 py-1 bg-green-600 text-white rounded-lg hover:bg-green-700 font-semibold flex items-center gap-1 disabled:opacity-50"
                              >
                                <Check size={13} /> Confirmar
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setBaixaParcelaTarget(null)}
                                className="p-1 text-gray-500 hover:text-gray-800"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setBaixaParcelaData(hojeIso);
                                setBaixaParcelaTarget({ transacaoId: transacao.id!, parcelaId: parcela.id });
                              }}
                              className="px-3 py-1.5 bg-green-600 text-white rounded-lg hover:bg-green-700 font-semibold inline-flex items-center gap-1.5"
                            >
                              <CheckCircle2 size={14} /> Dar Baixa
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => confirmarEstornoParcela(transacao.id!, parcela.id)}
                            className="px-2.5 py-1 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg inline-flex items-center gap-1 text-[11px] font-medium"
                            title="Estornar recebimento para Pendente"
                          >
                            <RotateCcw size={12} /> Estornar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 4. Repasses a Corretores Parceiros / Terceiros */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#1E2732]">Repasses a Parceiros / Terceiros</h3>
            <p className="text-xs text-gray-500">
              Controle de valores devidos e pagamentos realizados a corretores e imobiliárias parceiras.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'pendentes_fechados', label: `Pendentes Fechados (${kpis.qtdRepassesPendentesFechados})` },
                { id: 'pendentes_todos', label: 'Todos Pendentes' },
                { id: 'pagos_periodo', label: 'Pagos no Período' },
              ] as Array<{ id: FiltroRepasses; label: string }>
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFiltroRepasses(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  filtroRepasses === tab.id
                    ? 'bg-[#1E2732] text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {repassesLista.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-500">
            Nenhum repasse a parceiro encontrado neste filtro.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50 text-gray-600 uppercase tracking-wider font-bold border-b border-gray-200">
                  <th className="p-3.5">Parceiro</th>
                  <th className="p-3.5">Negócio / Imóvel</th>
                  <th className="p-3.5">Parcela Vinculada</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Valor Repasse</th>
                  <th className="p-3.5 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {repassesLista.map(({ transacao, repasse, parcelaVinculada }) => {
                  const isTarget =
                    baixaRepasseTarget?.transacaoId === transacao.id &&
                    baixaRepasseTarget?.repasseId === repasse.id;
                  const rowKey = `rep_${transacao.id}_${repasse.id}`;
                  const isBusy = processandoId === rowKey;

                  return (
                    <tr key={rowKey} className="hover:bg-gray-50/70">
                      <td className="p-3.5">
                        <p className="font-bold text-[#1E2732]">{repasse.nomeParceiro || 'Parceiro não informado'}</p>
                        {repasse.documentoParceiro && (
                          <p className="text-[11px] text-gray-500">{repasse.documentoParceiro}</p>
                        )}
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-[#1E2732] line-clamp-1 max-w-[220px]">
                            {transacao.imovelEndereco}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              ESTAGIO_BADGE[transacao.estagio] || 'bg-gray-100 text-gray-700'
                            }`}
                          >
                            {ESTAGIO_LABELS[transacao.estagio] || transacao.estagio}
                          </span>
                        </div>
                      </td>
                      <td className="p-3.5">
                        {parcelaVinculada ? (
                          <div>
                            <span className="font-medium text-gray-700">
                              Parcela #{parcelaVinculada.numero} ({formatCurrency(parcelaVinculada.valor)})
                            </span>
                            <span
                              className={`block text-[11px] font-semibold ${
                                parcelaVinculada.status === 'Recebido' ? 'text-green-700' : 'text-amber-700'
                              }`}
                            >
                              {parcelaVinculada.status === 'Recebido'
                                ? 'Comissão recebida'
                                : 'Aguardando recebimento da parcela'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-gray-400">Geral / Sem vínculo específico</span>
                        )}
                      </td>
                      <td className="p-3.5">
                        {repasse.status === 'Pago' ? (
                          <span className="inline-flex items-center gap-1 text-green-700 bg-green-50 px-2.5 py-0.5 rounded-full font-semibold">
                            Pago {repasse.dataRepasse ? `em ${formatDateBr(repasse.dataRepasse)}` : ''}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full font-semibold">
                            Pendente
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-right font-bold text-[#1E2732] tabular-nums">
                        {formatCurrency(repasse.valorRepasse)}
                      </td>
                      <td className="p-3.5 text-right">
                        {repasse.status === 'Pendente' ? (
                          isTarget ? (
                            <div className="inline-flex items-center gap-1.5 bg-blue-50 p-1.5 rounded-xl border border-blue-200">
                              <input
                                type="date"
                                value={baixaRepasseData}
                                onChange={(e) => setBaixaRepasseData(e.target.value)}
                                className="p-1 text-[11px] border border-gray-300 rounded-lg bg-white"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={confirmarPagarRepasse}
                                className="px-2.5 py-1 bg-[#1E2732] text-white rounded-lg hover:bg-gray-800 font-semibold flex items-center gap-1 disabled:opacity-50"
                              >
                                <Check size={13} /> Pagar
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setBaixaRepasseTarget(null)}
                                className="p-1 text-gray-500 hover:text-gray-800"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setBaixaRepasseData(hojeIso);
                                setBaixaRepasseTarget({ transacaoId: transacao.id!, repasseId: repasse.id });
                              }}
                              className="px-3 py-1.5 bg-[#1E2732] text-white rounded-lg hover:bg-gray-800 font-semibold inline-flex items-center gap-1.5"
                            >
                              <CheckCircle2 size={14} /> Pagar Repasse
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => confirmarEstornoRepasse(transacao.id!, repasse.id)}
                            className="px-2.5 py-1 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg inline-flex items-center gap-1 text-[11px] font-medium"
                          >
                            <RotateCcw size={12} /> Estornar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5. Bloco Complementar de Administração (Somente Leitura / Separado) */}
      <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Building2 size={18} className="text-slate-600" />
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wide">
              Indicador Complementar — Administração de Imóveis (Somente Leitura)
            </h3>
          </div>
          <p className="text-xs text-slate-600">
            Comissões já realizadas em contratos administrados no período ({labelPeriodoAtual}) — {admResumo.qtdRepassesAdm}{' '}
            {admResumo.qtdRepassesAdm === 1 ? 'repasse pago' : 'repasses pagos'}. Bloco informativo separado das intermediações acima.
          </p>
          <p className="text-[11px] text-slate-500">
            Taxa de Adm mensal: <strong>{formatCurrency(admResumo.taxaAdmTotal)}</strong> • Itens marcados DIMOB (ex: 1º aluguel):{' '}
            <strong>{formatCurrency(admResumo.itensDimobTotal)}</strong>
          </p>
        </div>

        <div className="flex items-center gap-4 shrink-0 bg-white px-5 py-3.5 rounded-xl border border-slate-200 shadow-sm">
          <div>
            <span className="text-[11px] font-semibold text-slate-500 uppercase block">
              Total Realizado (Adm)
            </span>
            <span className="text-xl font-bold text-[#1E2732] tabular-nums">
              {formatCurrency(admResumo.totalRealizado)}
            </span>
          </div>
          <div className="h-8 w-px bg-slate-200" />
          <div>
            <span className="text-[11px] font-semibold text-slate-500 uppercase block">
              Visão Combinada (Líquido + Adm)
            </span>
            <span className="text-xl font-bold text-[#F47B20] tabular-nums">
              {formatCurrency(kpis.liquidoImobiliariaPeriodo + admResumo.totalRealizado)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
