import React, { useEffect, useState } from 'react';
import { collection, doc, getDoc, query, where, getDocs } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ADMIN_ALERT_CONFIG_DOC_ID,
  AdminAlertConfig,
  buildOperationalAlerts,
  DEFAULT_ADMIN_ALERT_CONFIG,
} from '../lib/operationalAlerts';
import { 
  TrendingUp, 
  TrendingDown, 
  AlertCircle, 
  FileText,
  DollarSign,
  Bell,
  ArrowRight,
  CalendarClock,
  Percent,
  Building2
} from 'lucide-react';
import {
  format,
  startOfMonth,
  endOfMonth,
  subMonths,
  addMonths,
  parseISO,
  differenceInDays,
  setYear,
  getYear,
  addYears,
  isBefore,
  isAfter,
  isValid
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { useNavigate } from 'react-router-dom';
import {
  BarChart,
  Bar,
  Cell,
  LabelList,
  ReferenceLine,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { cn } from '../lib/utils';
import { PageHeader, ErrorState } from '../components/ui';

interface ExpiringContractItem {
  id: string;
  codigo: string;
  imovelEndereco: string;
  inquilinoNome: string;
  dataTermino: string;
  diasRestantes: number;
  valorAluguel: number;
}

interface InadimplenciaMensalPoint {
  name: string;
  taxaInadimplencia: number;
  valorInadimplente: number;
  totalFaturado: number;
  qtdAtrasados: number;
  qtdTotal: number;
}

interface ProjecaoLocacoesPoint {
  name: string;
  locacoesVigentes: number;
  vencimentosNoMes: number;
}

export default function Dashboard() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [metrics, setMetrics] = useState({
    recebidoPeriodo: 0,
    repassadoPeriodo: 0,
    inadimplencia: 0,
    contratosAtivos: 0,
    receitaImobiliaria: 0
  });

  const [kpiCarteira, setKpiCarteira] = useState({
    contratosAtivos: 0,
    totalImoveis: 0,
    valorCarteiraMensal: 0,
    vencimentosProximos60d: 0,
    vencimentosCriticos30d: 0,
    taxaInadimplenciaPeriodo: 0,
    totalFaturadoPeriodo: 0,
    cobrancasEmAtrasoPeriodo: 0,
  });

  const [alertSummary, setAlertSummary] = useState({
    reajustes: 0,
    vencimentos: 0,
    prestacoesPrep: 0,
    contasImovel: 0,
  });
  const [inadimplenciaMensalData, setInadimplenciaMensalData] = useState<InadimplenciaMensalPoint[]>([]);
  const [locacoesVencimentosData, setLocacoesVencimentosData] = useState<ProjecaoLocacoesPoint[]>([]);
  const [contratosVencimentoProximo, setContratosVencimentoProximo] = useState<ExpiringContractItem[]>([]);
  const navigate = useNavigate();

  const [chartData, setChartData] = useState<any[]>([]);

  useEffect(() => {
    fetchDashboardData();
  }, [selectedYear, selectedMonth]);

  const safeParseDate = (value?: string): Date | null => {
    if (!value || typeof value !== 'string') return null;
    const parsed = parseISO(value);
    if (isValid(parsed)) return parsed;
    const fallback = new Date(value);
    return isValid(fallback) ? fallback : null;
  };

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const yearStr = selectedYear.toString();
      const hoje = new Date();

      const [
        contratosSnap,
        cobrancasSnap,
        repassesSnap,
        imoveisSnap,
        inquilinosSnap,
        proprietariosSnap,
        fechamentosSnap,
        adminCfgSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'contratos'), where('status', '==', 'Ativo'))),
        getDocs(collection(db, 'cobrancas')),
        getDocs(collection(db, 'repasses')),
        getDocs(collection(db, 'imoveis')),
        getDocs(collection(db, 'inquilinos')),
        getDocs(collection(db, 'proprietarios')),
        getDocs(collection(db, 'fechamentos_mensais')),
        getDoc(doc(db, 'configuracoes_sistema', ADMIN_ALERT_CONFIG_DOC_ID)),
      ]);

      const contratosAtivos = contratosSnap.size;
      const totalImoveis = imoveisSnap.size;

      const imoveisMap: Record<string, any> = {};
      imoveisSnap.forEach(d => {
        imoveisMap[d.id] = { id: d.id, ...d.data() };
      });

      const inquilinosMap: Record<string, any> = {};
      inquilinosSnap.forEach(d => {
        inquilinosMap[d.id] = { id: d.id, ...d.data() };
      });

      let recebidoPeriodo = 0;
      let inadimplenciaPeriodo = 0;
      let totalFaturadoPeriodo = 0;
      let cobrancasEmAtrasoPeriodo = 0;

      const cobrancasPorMes: Record<
        string,
        {
          recebido: number;
          inadimplencia: number;
          totalFaturado: number;
          qtdAtrasados: number;
          qtdTotal: number;
        }
      > = {};

      cobrancasSnap.forEach(docSnap => {
        const data = docSnap.data();
        if (!data.mesReferencia || typeof data.mesReferencia !== 'string' || !data.mesReferencia.includes('/')) {
          return;
        }
        const [mesRaw, ano] = data.mesReferencia.split('/');
        const mes = mesRaw.padStart(2, '0');

        if (ano === yearStr) {
          if (!cobrancasPorMes[mes]) {
            cobrancasPorMes[mes] = {
              recebido: 0,
              inadimplencia: 0,
              totalFaturado: 0,
              qtdAtrasados: 0,
              qtdTotal: 0,
            };
          }

          const valor = Number(data.valorTotal) || 0;
          const isTargetMonth = selectedMonth === 'all' || mes === selectedMonth;
          const vencimentoDate = safeParseDate(data.dataVencimento);
          const isAtrasado =
            data.status === 'Atrasado' ||
            (data.status === 'Pendente' && !!vencimentoDate && vencimentoDate < hoje);

          cobrancasPorMes[mes].totalFaturado += valor;
          cobrancasPorMes[mes].qtdTotal += 1;
          if (isTargetMonth) totalFaturadoPeriodo += valor;

          if (data.status === 'Pago') {
            cobrancasPorMes[mes].recebido += valor;
            if (isTargetMonth) recebidoPeriodo += valor;
          } else if (isAtrasado) {
            cobrancasPorMes[mes].inadimplencia += valor;
            cobrancasPorMes[mes].qtdAtrasados += 1;
            if (isTargetMonth) {
              inadimplenciaPeriodo += valor;
              cobrancasEmAtrasoPeriodo += 1;
            }
          }
        }
      });

      let repassadoPeriodo = 0;
      let receitaImobiliariaPeriodo = 0;
      const repassesPorMes: Record<string, { repassado: number; receita: number }> = {};

      repassesSnap.forEach(docSnap => {
        const data = docSnap.data();
        if (!data.mesReferencia || typeof data.mesReferencia !== 'string' || !data.mesReferencia.includes('/')) {
          return;
        }
        const [mesRaw, ano] = data.mesReferencia.split('/');
        const mes = mesRaw.padStart(2, '0');

        if (ano === yearStr) {
          if (!repassesPorMes[mes]) repassesPorMes[mes] = { repassado: 0, receita: 0 };

          const isTargetMonth = selectedMonth === 'all' || mes === selectedMonth;

          repassesPorMes[mes].receita += Number(data.taxaAdministracao) || 0;
          if (isTargetMonth) receitaImobiliariaPeriodo += Number(data.taxaAdministracao) || 0;

          if (data.status === 'Pago') {
            repassesPorMes[mes].repassado += Number(data.valorLiquido) || 0;
            if (isTargetMonth) repassadoPeriodo += Number(data.valorLiquido) || 0;
          }
        }
      });

      setMetrics({
        recebidoPeriodo,
        repassadoPeriodo,
        inadimplencia: inadimplenciaPeriodo,
        contratosAtivos,
        receitaImobiliaria: receitaImobiliariaPeriodo,
      });

      const chartDataReal = Array.from({ length: 12 }).map((_, i) => {
        const mes = (i + 1).toString().padStart(2, '0');
        return {
          name: format(new Date(selectedYear, i), 'MMM', { locale: ptBR }).replace('.', ''),
          inadimplencia: cobrancasPorMes[mes]?.inadimplencia || 0,
          receita: repassesPorMes[mes]?.receita || 0,
          contratosAtivos,
          recebido: cobrancasPorMes[mes]?.recebido || 0,
          repassado: repassesPorMes[mes]?.repassado || 0,
        };
      });
      setChartData(chartDataReal);

      // Dados da Taxa de Inadimplência Mensal (%)
      const inadimplenciaMensalReal: InadimplenciaMensalPoint[] = Array.from({ length: 12 }).map((_, i) => {
        const mes = (i + 1).toString().padStart(2, '0');
        const info = cobrancasPorMes[mes];
        const faturado = info?.totalFaturado || 0;
        const atrasado = info?.inadimplencia || 0;
        const taxa = faturado > 0 ? Number(((atrasado / faturado) * 100).toFixed(1)) : 0;
        const label = format(new Date(selectedYear, i), 'MMM', { locale: ptBR }).replace('.', '');
        return {
          name: label.charAt(0).toUpperCase() + label.slice(1),
          taxaInadimplencia: taxa,
          valorInadimplente: Number(atrasado.toFixed(2)),
          totalFaturado: Number(faturado.toFixed(2)),
          qtdAtrasados: info?.qtdAtrasados || 0,
          qtdTotal: info?.qtdTotal || 0,
        };
      });
      setInadimplenciaMensalData(inadimplenciaMensalReal);

      // Processamento de contratos ativos, carteira, alertas e vencimentos próximos
      let valorCarteiraMensal = 0;
      let reajustesAlert = 0;
      let vencimentosAlert = 0;
      let vencimentosProximos60d = 0;
      let vencimentosCriticos30d = 0;
      const listaExpiring: ExpiringContractItem[] = [];

      const contratosDocs = contratosSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));

      contratosDocs.forEach(data => {
        valorCarteiraMensal += Number(data.valorAluguel) || 0;

        const dataTermino = safeParseDate(data.dataTermino);
        if (dataTermino) {
          const diasTermino = differenceInDays(dataTermino, hoje);
          if (diasTermino <= 40 && diasTermino >= -30) vencimentosAlert++;
          if (diasTermino <= 60 && diasTermino >= -30) {
            vencimentosProximos60d++;
            if (diasTermino <= 30) vencimentosCriticos30d++;
            const imovel = imoveisMap[data.imovelId];
            const inquilino = inquilinosMap[data.inquilinoId];
            listaExpiring.push({
              id: data.id,
              codigo: data.codigo || '—',
              imovelEndereco: imovel?.endereco || 'Imóvel não identificado',
              inquilinoNome: inquilino?.nome || 'Inquilino não identificado',
              dataTermino: data.dataTermino,
              diasRestantes: diasTermino,
              valorAluguel: Number(data.valorAluguel) || 0,
            });
          }
        }

        const dataInicio = safeParseDate(data.dataInicio);
        if (dataInicio) {
          let proximoAniv = setYear(dataInicio, getYear(hoje));
          if (isBefore(proximoAniv, hoje) && differenceInDays(hoje, proximoAniv) > 30) {
            proximoAniv = addYears(proximoAniv, 1);
          }
          const diasReajuste = differenceInDays(proximoAniv, hoje);

          let jaAjustado = false;
          if (data.lastAdjustmentDate) {
            const ultimaData = safeParseDate(data.lastAdjustmentDate);
            if (ultimaData && (getYear(ultimaData) === getYear(proximoAniv) || isAfter(ultimaData, subMonths(proximoAniv, 1)))) {
              jaAjustado = true;
            }
          }

          const mesesDesdeInicio = Math.floor(differenceInDays(hoje, dataInicio) / 30);
          if (!jaAjustado && mesesDesdeInicio >= 11 && diasReajuste <= 40 && diasReajuste >= -30) {
            reajustesAlert++;
          }
        }
      });

      listaExpiring.sort((a, b) => a.diasRestantes - b.diasRestantes);
      setContratosVencimentoProximo(listaExpiring);

      // Horizonte de 12 meses a partir do mês atual: Locações vigentes x Vencimentos no mês
      const inicioMesAtual = startOfMonth(hoje);
      const projecao12m: ProjecaoLocacoesPoint[] = Array.from({ length: 12 }).map((_, idx) => {
        const refDate = addMonths(inicioMesAtual, idx);
        const mesInicio = startOfMonth(refDate);
        const mesFim = endOfMonth(refDate);
        const mesAnoLabel = format(refDate, 'MMM/yy', { locale: ptBR }).replace('.', '');

        let locacoesVigentes = 0;
        let vencimentosNoMes = 0;

        contratosDocs.forEach(c => {
          const dtIni = safeParseDate(c.dataInicio);
          const dtFim = safeParseDate(c.dataTermino);
          if (dtIni && dtFim) {
            if (!isAfter(dtIni, mesFim) && !isBefore(dtFim, mesInicio)) {
              locacoesVigentes++;
            }
            if (!isBefore(dtFim, mesInicio) && !isAfter(dtFim, mesFim)) {
              vencimentosNoMes++;
            }
          }
        });

        return {
          name: mesAnoLabel.charAt(0).toUpperCase() + mesAnoLabel.slice(1),
          locacoesVigentes,
          vencimentosNoMes,
        };
      });
      setLocacoesVencimentosData(projecao12m);

      const taxaInadimplenciaPeriodo =
        totalFaturadoPeriodo > 0
          ? Number(((inadimplenciaPeriodo / totalFaturadoPeriodo) * 100).toFixed(1))
          : 0;

      setKpiCarteira({
        contratosAtivos,
        totalImoveis,
        valorCarteiraMensal,
        vencimentosProximos60d,
        vencimentosCriticos30d,
        taxaInadimplenciaPeriodo,
        totalFaturadoPeriodo,
        cobrancasEmAtrasoPeriodo,
      });

      const adminCfg: AdminAlertConfig = adminCfgSnap.exists()
        ? { ...DEFAULT_ADMIN_ALERT_CONFIG, ...(adminCfgSnap.data() as Partial<AdminAlertConfig>) }
        : DEFAULT_ADMIN_ALERT_CONFIG;

      const { prestacoesPrep, contasImovel } = buildOperationalAlerts({
        contratos: contratosDocs,
        imoveis: imoveisSnap.docs.map(d => ({ id: d.id, ...d.data() })),
        proprietarios: proprietariosSnap.docs.map(d => ({ id: d.id, ...d.data() })),
        inquilinos: inquilinosSnap.docs.map(d => ({ id: d.id, ...d.data() })),
        cobrancas: cobrancasSnap.docs.map(d => ({ id: d.id, ...d.data() })),
        fechamentos: fechamentosSnap.docs.map(d => ({ id: d.id, ...d.data() })),
        config: adminCfg,
        referenceDate: hoje,
      });

      setAlertSummary({
        reajustes: reajustesAlert,
        vencimentos: vencimentosAlert,
        prestacoesPrep: prestacoesPrep.filter(p => !p.concluido).length,
        contasImovel: contasImovel.filter(c => !c.pago).length,
      });
    } catch (error) {
      setLoadError('Ocorreu um erro ao carregar os indicadores do dashboard. Verifique sua conexão e tente novamente.');
      handleFirestoreError(error, OperationType.GET, 'dashboard_metrics');
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
  };

  const selectedMonthLabel =
    selectedMonth === 'all'
      ? `${selectedYear}`
      : (() => {
          const name = format(new Date(selectedYear, Number(selectedMonth) - 1), 'MMM/yyyy', { locale: ptBR }).replace('.', '');
          return name.charAt(0).toUpperCase() + name.slice(1);
        })();

  const formatCompactBRL = (value: number) => {
    const abs = Math.abs(value);
    if (abs >= 1000000) return `R$ ${(value / 1000000).toFixed(1).replace('.', ',')}M`;
    if (abs >= 1000) return `R$ ${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1).replace('.', ',')}k`;
    return `R$ ${Math.round(value)}`;
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="flex justify-between items-end">
          <div className="space-y-2">
            <div className="h-7 w-56 bg-gray-200 rounded-lg" />
            <div className="h-4 w-40 bg-gray-100 rounded" />
          </div>
          <div className="flex gap-2">
            <div className="h-9 w-32 bg-gray-200 rounded-lg" />
            <div className="h-9 w-24 bg-gray-200 rounded-lg" />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
              <div className="h-4 w-28 bg-gray-100 rounded" />
              <div className="h-7 w-32 bg-gray-200 rounded" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-gray-200 rounded-xl h-80" />
          <div className="bg-white border border-gray-200 rounded-xl h-80" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Gerencial"
        subtitle={`Visão geral do período ${selectedMonthLabel}`}
        actions={
          <div className="flex items-center gap-2">
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label="Selecionar mês"
              className="h-9 px-3 text-sm bg-white border border-gray-200 rounded-lg text-[#1E2732] outline-none focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 cursor-pointer"
            >
              <option value="all">Ano Inteiro</option>
              {Array.from({ length: 12 }).map((_, i) => {
                const month = (i + 1).toString().padStart(2, '0');
                const monthName = format(new Date(2000, i), 'MMMM', { locale: ptBR });
                return <option key={month} value={month}>{monthName.charAt(0).toUpperCase() + monthName.slice(1)}</option>;
              })}
            </select>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              aria-label="Selecionar ano"
              className="h-9 px-3 text-sm bg-white border border-gray-200 rounded-lg text-[#1E2732] tabular-nums outline-none focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 cursor-pointer"
            >
              {Array.from({ length: 5 }).map((_, i) => {
                const year = new Date().getFullYear() - i;
                return <option key={year} value={year}>{year}</option>;
              })}
            </select>
          </div>
        }
      />

      {loadError && <ErrorState message={loadError} onRetry={fetchDashboardData} />}

      {(alertSummary.reajustes > 0 ||
        alertSummary.vencimentos > 0 ||
        alertSummary.prestacoesPrep > 0 ||
        alertSummary.contasImovel > 0) && (
        <button
          type="button"
          onClick={() => navigate('/alertas')}
          className="w-full text-left bg-amber-50/60 border border-amber-200 p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-amber-50 transition-colors group"
        >
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="p-2.5 bg-amber-100 text-amber-800 rounded-lg shrink-0">
              <Bell size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#1E2732]">Alertas operacionais e contratuais</h3>
              <p className="text-xs sm:text-sm text-gray-700 mt-0.5 leading-relaxed">
                {[
                  alertSummary.prestacoesPrep > 0 && (
                    <span key="prep" className="font-semibold text-blue-800 tabular-nums">
                      {alertSummary.prestacoesPrep} prestação(ões) a preparar
                    </span>
                  ),
                  alertSummary.contasImovel > 0 && (
                    <span key="contas" className="font-semibold text-amber-800 tabular-nums">
                      {alertSummary.contasImovel} boleto(s) de Condomínio/IPTU
                    </span>
                  ),
                  alertSummary.reajustes > 0 && (
                    <span key="reaj" className="font-semibold text-orange-700 tabular-nums">
                      {alertSummary.reajustes} reajuste(s)
                    </span>
                  ),
                  alertSummary.vencimentos > 0 && (
                    <span key="venc" className="font-semibold text-red-700 tabular-nums">
                      {alertSummary.vencimentos} vencimento(s) de contrato
                    </span>
                  ),
                ]
                  .filter(Boolean)
                  .map((node, idx, arr) => (
                    <React.Fragment key={idx}>
                      {idx > 0 && (idx === arr.length - 1 ? ' e ' : ', ')}
                      {node}
                    </React.Fragment>
                  ))}{' '}
                aguardando tratativa.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-[#F47B20] font-semibold text-xs whitespace-nowrap shrink-0">
            Ver detalhes
            <ArrowRight size={15} className="group-hover:translate-x-0.5 transition-transform" />
          </div>
        </button>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricCard
          title={selectedMonth === 'all' ? 'Recebido no Ano' : 'Recebido no Mês'}
          value={formatCurrency(metrics.recebidoPeriodo)}
          icon={TrendingUp}
          color="text-emerald-700"
          bgColor="bg-emerald-50"
        />
        <MetricCard
          title={selectedMonth === 'all' ? 'Repassado no Ano' : 'Repassado no Mês'}
          value={formatCurrency(metrics.repassadoPeriodo)}
          icon={TrendingDown}
          color="text-blue-700"
          bgColor="bg-blue-50"
        />
        <MetricCard
          title="Inadimplência"
          value={formatCurrency(metrics.inadimplencia)}
          icon={AlertCircle}
          color="text-red-700"
          bgColor="bg-red-50"
        />
        <MetricCard
          title="Taxa de Administração"
          value={formatCurrency(metrics.receitaImobiliaria)}
          icon={DollarSign}
          color="text-[#C25A10]"
          bgColor="bg-orange-50"
        />
        <MetricCard
          title="Contratos Ativos"
          value={metrics.contratosAtivos.toString()}
          icon={FileText}
          color="text-[#1E2732]"
          bgColor="bg-gray-100"
        />
      </div>

      {/* Novo Painel: Indicadores-Chave de Locações, Vencimentos e Taxa de Inadimplência */}
      <section className="bg-white border border-gray-200 rounded-2xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
          <div>
            <h2 className="text-lg font-bold text-[#1E2732] tracking-tight">
              Indicadores-Chave da Carteira
            </h2>
            <p className="text-xs text-gray-500">
              Monitoramento de locações ativas, contratos com vencimento próximo e taxa de inadimplência mensal
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/contratos')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E2732] bg-gray-50 hover:bg-gray-100 border border-gray-200 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Gerenciar contratos
            <ArrowRight size={14} />
          </button>
        </div>

        {/* 3 KPIs Principais */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/40 flex flex-col justify-between gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Total de Locações Ativas
                </span>
                <p className="text-3xl font-bold text-[#1E2732] mt-1 tabular-nums">
                  {kpiCarteira.contratosAtivos}
                </p>
              </div>
              <div className="w-9 h-9 rounded-lg bg-[#1E2732] text-white flex items-center justify-center shrink-0">
                <Building2 size={18} />
              </div>
            </div>
            <div className="text-xs text-gray-600 flex items-center justify-between gap-2 pt-2 border-t border-gray-200/70">
              <span>Carteira mensal:</span>
              <strong className="font-semibold text-[#1E2732] tabular-nums">
                {formatCurrency(kpiCarteira.valorCarteiraMensal)}
              </strong>
            </div>
          </div>

          <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/40 flex flex-col justify-between gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Vencimento Próximo (60 dias)
                </span>
                <p
                  className={cn(
                    'text-3xl font-bold mt-1 tabular-nums',
                    kpiCarteira.vencimentosProximos60d > 0 ? 'text-[#D97706]' : 'text-[#16A34A]'
                  )}
                >
                  {kpiCarteira.vencimentosProximos60d}
                </p>
              </div>
              <div
                className={cn(
                  'w-9 h-9 rounded-lg flex items-center justify-center shrink-0',
                  kpiCarteira.vencimentosProximos60d > 0
                    ? 'bg-amber-100 text-[#D97706]'
                    : 'bg-emerald-100 text-[#16A34A]'
                )}
              >
                <CalendarClock size={18} />
              </div>
            </div>
            <div className="text-xs text-gray-600 flex items-center justify-between gap-2 pt-2 border-t border-gray-200/70">
              <span>Críticos (até 30 dias):</span>
              <button
                type="button"
                onClick={() => navigate('/alertas')}
                className="font-semibold text-[#D97706] hover:underline tabular-nums"
              >
                {kpiCarteira.vencimentosCriticos30d} contrato(s)
              </button>
            </div>
          </div>

          <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/40 flex flex-col justify-between gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Taxa de Inadimplência ({selectedMonthLabel})
                </span>
                <p
                  className={cn(
                    'text-3xl font-bold mt-1 tabular-nums',
                    kpiCarteira.taxaInadimplenciaPeriodo > 5
                      ? 'text-[#DC2626]'
                      : kpiCarteira.taxaInadimplenciaPeriodo > 0
                      ? 'text-[#D97706]'
                      : 'text-[#16A34A]'
                  )}
                >
                  {kpiCarteira.taxaInadimplenciaPeriodo.toFixed(1).replace('.', ',')}%
                </p>
              </div>
              <div
                className={cn(
                  'w-9 h-9 rounded-lg flex items-center justify-center shrink-0',
                  kpiCarteira.taxaInadimplenciaPeriodo > 5
                    ? 'bg-red-100 text-[#DC2626]'
                    : kpiCarteira.taxaInadimplenciaPeriodo > 0
                    ? 'bg-amber-100 text-[#D97706]'
                    : 'bg-emerald-100 text-[#16A34A]'
                )}
              >
                <Percent size={18} />
              </div>
            </div>
            <div className="text-xs text-gray-600 flex items-center justify-between gap-2 pt-2 border-t border-gray-200/70">
              <span className="tabular-nums">
                {kpiCarteira.cobrancasEmAtrasoPeriodo} em atraso
              </span>
              <strong className="font-semibold text-[#1E2732] tabular-nums">
                {formatCurrency(metrics.inadimplencia)} / {formatCurrency(kpiCarteira.totalFaturadoPeriodo)}
              </strong>
            </div>
          </div>
        </div>

        {/* 2 Gráficos de Barras */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="border border-gray-200 rounded-xl p-5">
            <div className="flex flex-col gap-2 mb-4">
              <div>
                <h3 className="text-sm font-bold text-[#1E2732]">
                  Taxa de Inadimplência Mensal ({selectedYear})
                </h3>
                <p className="text-xs text-gray-500">
                  Percentual do faturamento em atraso por mês (%)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#16A34A]" aria-hidden="true" />
                  Em dia (0%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#D97706]" aria-hidden="true" />
                  Atenção (0,1%–5%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#DC2626]" aria-hidden="true" />
                  Crítico (&gt;5%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#E2E8F0]" aria-hidden="true" />
                  Sem faturamento
                </span>
              </div>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height={288}>
                <BarChart data={inadimplenciaMensalData} margin={{ top: 20, right: 16, left: -4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#cbd5e1" />
                  <XAxis dataKey="name" axisLine={{ stroke: '#cbd5e1' }} tickLine={false} tick={{ fill: '#334155', fontSize: 12 }} />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#475569', fontSize: 11 }}
                    tickFormatter={(v) => `${v}%`}
                    domain={[0, (dataMax: number) => Math.max(5, Math.ceil(dataMax * 1.25))]}
                  />
                  <ReferenceLine y={0} stroke="#64748b" strokeWidth={1.5} />
                  <Tooltip
                    cursor={{ fill: '#f1f5f9' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const pt = payload[0].payload as InadimplenciaMensalPoint;
                      return (
                        <div className="bg-white border border-gray-200 rounded-lg shadow-lg p-3 text-xs space-y-1">
                          <p className="font-bold text-[#1E2732]">{pt.name} / {selectedYear}</p>
                          <p
                            className={cn(
                              'font-semibold tabular-nums',
                              pt.qtdTotal === 0
                                ? 'text-gray-500'
                                : pt.taxaInadimplencia > 5
                                ? 'text-[#DC2626]'
                                : pt.taxaInadimplencia > 0
                                ? 'text-[#B45309]'
                                : 'text-[#15803D]'
                            )}
                          >
                            {pt.qtdTotal === 0
                              ? 'Sem cobranças faturadas'
                              : `Taxa: ${pt.taxaInadimplencia.toFixed(1).replace('.', ',')}%`}
                          </p>
                          {pt.qtdTotal > 0 && (
                            <>
                              <p className="text-gray-700 tabular-nums">
                                Em atraso: {formatCurrency(pt.valorInadimplente)} ({pt.qtdAtrasados}/{pt.qtdTotal})
                              </p>
                              <p className="text-gray-500 tabular-nums">
                                Faturado: {formatCurrency(pt.totalFaturado)}
                              </p>
                            </>
                          )}
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="taxaInadimplencia"
                    name="Taxa de Inadimplência (%)"
                    radius={[4, 4, 0, 0]}
                    minPointSize={4}
                    maxBarSize={36}
                  >
                    {inadimplenciaMensalData.map((entry, idx) => (
                      <Cell
                        key={`inad-${idx}`}
                        fill={
                          entry.qtdTotal === 0
                            ? '#E2E8F0'
                            : entry.taxaInadimplencia > 5
                            ? '#DC2626'
                            : entry.taxaInadimplencia > 0
                            ? '#D97706'
                            : '#16A34A'
                        }
                      />
                    ))}
                    <LabelList
                      dataKey="taxaInadimplencia"
                      position="top"
                      formatter={(val: any, _name?: any, idx?: any) => {
                        const pt = typeof idx === 'number' ? inadimplenciaMensalData[idx] : undefined;
                        if (pt && pt.qtdTotal === 0) return '';
                        const num = Number(val || 0);
                        return num > 0 ? `${num.toFixed(1).replace('.', ',')}%` : '0%';
                      }}
                      style={{ fill: '#334155', fontSize: 10, fontWeight: 600 }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="border border-gray-200 rounded-xl p-5">
            <div className="flex items-baseline justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-bold text-[#1E2732]">
                  Locações Ativas e Vencimentos Próximos (12 meses)
                </h3>
                <p className="text-xs text-gray-500">
                  Contratos vigentes e encerramentos previstos por mês
                </p>
              </div>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height={288}>
                <BarChart data={locacoesVencimentosData} margin={{ top: 12, right: 8, left: -8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#cbd5e1" />
                  <XAxis dataKey="name" axisLine={{ stroke: '#cbd5e1' }} tickLine={false} tick={{ fill: '#334155', fontSize: 11 }} />
                  <YAxis
                    yAxisId="left"
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#1E2732', fontSize: 11 }}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#C25A10', fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ fill: '#f1f5f9' }}
                    contentStyle={{ borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: '#334155' }} />
                  <Bar
                    yAxisId="left"
                    dataKey="locacoesVigentes"
                    name="Locações Vigentes"
                    fill="#1E2732"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={24}
                  />
                  <Bar
                    yAxisId="right"
                    dataKey="vencimentosNoMes"
                    name="Vencimentos no Mês"
                    fill="#F47B20"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={24}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Lista rápida de contratos com vencimento próximo */}
        {contratosVencimentoProximo.length > 0 && (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[#1E2732]">
                Contratos com vencimento em até 60 dias ({contratosVencimentoProximo.length})
              </span>
              <button
                type="button"
                onClick={() => navigate('/alertas')}
                className="text-xs font-semibold text-[#F47B20] hover:underline"
              >
                Tratar em Gestão de Alertas
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-white border-b border-gray-100 text-[11px] uppercase tracking-wider text-gray-500">
                  <tr>
                    <th className="py-2.5 px-4">Contrato</th>
                    <th className="py-2.5 px-4">Imóvel</th>
                    <th className="py-2.5 px-4">Inquilino</th>
                    <th className="py-2.5 px-4 text-right">Aluguel</th>
                    <th className="py-2.5 px-4">Término</th>
                    <th className="py-2.5 px-4 text-right">Prazo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {contratosVencimentoProximo.slice(0, 6).map(item => (
                    <tr key={item.id} className="hover:bg-gray-50/70">
                      <td className="py-2 px-4 font-mono font-semibold text-[#1E2732] whitespace-nowrap">
                        {item.codigo}
                      </td>
                      <td className="py-2 px-4 text-gray-700 max-w-[220px] truncate" title={item.imovelEndereco}>
                        {item.imovelEndereco}
                      </td>
                      <td className="py-2 px-4 text-gray-700 max-w-[180px] truncate" title={item.inquilinoNome}>
                        {item.inquilinoNome}
                      </td>
                      <td className="py-2 px-4 text-right font-medium text-[#1E2732] tabular-nums whitespace-nowrap">
                        {formatCurrency(item.valorAluguel)}
                      </td>
                      <td className="py-2 px-4 text-gray-600 tabular-nums whitespace-nowrap">
                        {format(parseISO(item.dataTermino), 'dd/MM/yyyy')}
                      </td>
                      <td className="py-2 px-4 text-right whitespace-nowrap">
                        <span
                          className={cn(
                            'font-semibold tabular-nums text-xs',
                            item.diasRestantes <= 0
                              ? 'text-[#DC2626]'
                              : item.diasRestantes <= 30
                              ? 'text-[#B45309]'
                              : 'text-[#1E2732]'
                          )}
                        >
                          {item.diasRestantes < 0
                            ? `Vencido há ${Math.abs(item.diasRestantes)}d`
                            : item.diasRestantes === 0
                            ? 'Vence hoje'
                            : `Em ${item.diasRestantes}d`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-xl border border-gray-200">
          <div className="mb-4">
            <h2 className="text-base font-bold text-[#1E2732]">
              Inadimplência, Taxa Adm e Contratos Ativos ({selectedYear})
            </h2>
            <p className="text-xs text-gray-500">
              Valores financeiros em reais (eixo esquerdo) e quantidade de contratos ativos (eixo direito)
            </p>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#cbd5e1" />
                <XAxis dataKey="name" axisLine={{ stroke: '#cbd5e1' }} tickLine={false} tick={{ fill: '#334155', fontSize: 12 }} />
                <YAxis
                  yAxisId="money"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#475569', fontSize: 11 }}
                  tickFormatter={formatCompactBRL}
                />
                <YAxis
                  yAxisId="count"
                  orientation="right"
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#1E2732', fontSize: 11 }}
                />
                <ReferenceLine yAxisId="money" y={0} stroke="#64748b" strokeWidth={1} />
                <Tooltip
                  cursor={{ fill: '#f1f5f9' }}
                  contentStyle={{ borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                  formatter={(value: number, name: string) =>
                    name === 'Contratos Ativos'
                      ? [`${value} contrato${value === 1 ? '' : 's'}`, name]
                      : [formatCurrency(value), name]
                  }
                />
                <Legend wrapperStyle={{ fontSize: '12px', color: '#334155' }} />
                <Bar yAxisId="money" dataKey="inadimplencia" name="Inadimplência" fill="#DC2626" radius={[4, 4, 0, 0]} maxBarSize={22} />
                <Bar yAxisId="money" dataKey="receita" name="Taxa Adm" fill="#F47B20" radius={[4, 4, 0, 0]} maxBarSize={22} />
                <Bar yAxisId="count" dataKey="contratosAtivos" name="Contratos Ativos" fill="#1E2732" radius={[4, 4, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white p-6 rounded-xl border border-gray-200">
          <div className="mb-4">
            <h2 className="text-base font-bold text-[#1E2732]">
              Recebido vs Repassado ({selectedYear})
            </h2>
            <p className="text-xs text-gray-500">
              Comparativo mensal entre total recebido de inquilinos e valor líquido repassado a proprietários
            </p>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#cbd5e1" />
                <XAxis dataKey="name" axisLine={{ stroke: '#cbd5e1' }} tickLine={false} tick={{ fill: '#334155', fontSize: 12 }} />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#475569', fontSize: 11 }}
                  tickFormatter={formatCompactBRL}
                />
                <ReferenceLine y={0} stroke="#64748b" strokeWidth={1} />
                <Tooltip
                  cursor={{ fill: '#f1f5f9' }}
                  contentStyle={{ borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                  formatter={(value: number) => formatCurrency(value)}
                />
                <Legend wrapperStyle={{ fontSize: '12px', color: '#334155' }} />
                <Bar dataKey="recebido" name="Recebido" fill="#1E2732" radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Bar dataKey="repassado" name="Repassado" fill="#F47B20" radius={[4, 4, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}

function MetricCard({ title, value, icon: Icon, color, bgColor }: { title: string; value: string; icon: any; color: string; bgColor: string }) {
  return (
    <div className="bg-white p-5 rounded-xl border border-gray-200 flex flex-col justify-between gap-3">
      <div className="flex justify-between items-start gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h3>
        <div className={`p-2 rounded-lg shrink-0 ${bgColor}`}>
          <Icon size={16} className={color} />
        </div>
      </div>
      <p className="text-2xl font-bold text-[#1E2732] tabular-nums">{value}</p>
    </div>
  );
}
