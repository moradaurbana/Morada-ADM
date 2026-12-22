import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AlertTriangle,
  ArrowUp,
  Building,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  DollarSign,
  FileSignature,
  FileText,
  History,
  Home,
  LayoutGrid,
  List,
  Mail,
  MessageCircle,
  RefreshCw,
  Search,
  User,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { cn } from '../lib/utils';
import type { Cobranca, Repasse } from './Financeiro';
import { PageHeader, EmptyState, useDebouncedValue } from '../components/ui';

interface PassoDef {
  id: string;
  label: string;
  shortDesc: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

interface StageGroup {
  id: string;
  title: string;
  subtitle: string;
  colSpanClass: string;
  gridClass: string;
  passos: PassoDef[];
}

const STAGE_GROUPS: StageGroup[] = [
  {
    id: 'inquilino',
    title: '1. Ciclo do Inquilino',
    subtitle: 'Prestação, boleto, envio e baixa',
    colSpanClass: 'lg:col-span-6',
    gridClass: 'grid-cols-2 sm:grid-cols-4',
    passos: [
      {
        id: 'passo1_prestacao_inquilino',
        label: 'Prestação Gerada',
        shortDesc: 'Demonstrativo',
        icon: FileText,
      },
      {
        id: 'passo2_boleto_inquilino',
        label: 'Boleto Emitido',
        shortDesc: 'Anexado',
        icon: FileSignature,
      },
      {
        id: 'passo3_enviar_whats_inquilino',
        label: 'WhatsApp Inquilino',
        shortDesc: 'Disparo enviado',
        icon: MessageCircle,
      },
      {
        id: 'passo4_identificar_pagamento',
        label: 'Pagamento Baixado',
        shortDesc: 'Recebido',
        icon: DollarSign,
      },
    ],
  },
  {
    id: 'despesas',
    title: '2. Imóvel',
    subtitle: 'Encargos quitados',
    colSpanClass: 'lg:col-span-2',
    gridClass: 'grid-cols-1',
    passos: [
      {
        id: 'passo5_pagar_condominio_iptu',
        label: 'Condomínio / IPTU',
        shortDesc: 'Contas pagas',
        icon: Building,
      },
    ],
  },
  {
    id: 'proprietario',
    title: '3. Ciclo do Proprietário',
    subtitle: 'Demonstrativo, repasse e envio',
    colSpanClass: 'lg:col-span-4',
    gridClass: 'grid-cols-1 sm:grid-cols-3',
    passos: [
      {
        id: 'passo7_prestacao_proprietario',
        label: 'Prestação Prop.',
        shortDesc: 'Demonstrativo',
        icon: FileText,
      },
      {
        id: 'passo8_repasse_proprietario',
        label: 'Repasse Pago',
        shortDesc: 'Transferência',
        icon: Wallet,
      },
      {
        id: 'passo9_enviar_whats_proprietario',
        label: 'WhatsApp Prop.',
        shortDesc: 'Comprovantes',
        icon: MessageCircle,
      },
    ],
  },
];

const ALL_PASSOS = STAGE_GROUPS.flatMap(g => g.passos);

const MESES_LABEL: Record<string, string> = {
  '01': 'Janeiro',
  '02': 'Fevereiro',
  '03': 'Março',
  '04': 'Abril',
  '05': 'Maio',
  '06': 'Junho',
  '07': 'Julho',
  '08': 'Agosto',
  '09': 'Setembro',
  '10': 'Outubro',
  '11': 'Novembro',
  '12': 'Dezembro',
};

type StatusFilter = 'todos' | 'nao_iniciados' | 'em_andamento' | 'concluidos';
type StageFilter =
  | 'todos'
  | 'atrasados'
  | 'aguardando_inquilino'
  | 'aguardando_despesas'
  | 'aguardando_proprietario';
type SortOption = 'codigo' | 'menor_progresso' | 'maior_progresso' | 'atrasados_primeiro';
type ViewMode = 'cards' | 'tabela';
type MainTab = 'rotina' | 'logs';
type LogScope = 'competencia' | 'todos';
type LogStatusFilter = 'todos' | 'sucesso' | 'falha';
type LogTipoFilter = 'todos' | 'inquilino' | 'proprietario' | 'admin';
type LogCanalFilter = 'todos' | 'whatsapp' | 'email';

const PASSO_SHORT_HEADER: Record<string, string> = {
  passo1_prestacao_inquilino: 'Pr.',
  passo2_boleto_inquilino: 'Bol.',
  passo3_enviar_whats_inquilino: 'Env.',
  passo4_identificar_pagamento: 'Pgto',
  passo5_pagar_condominio_iptu: 'C/I',
  passo7_prestacao_proprietario: 'Pr.',
  passo8_repasse_proprietario: 'Rep.',
  passo9_enviar_whats_proprietario: 'Env.',
};

const VIEW_MODE_STORAGE_KEY = 'rotina_financeira_view_mode';

interface WhatsappAuditLog {
  id: string;
  tipo:
    | 'whatsapp_cobranca_inquilino'
    | 'whatsapp_repasse_proprietario'
    | 'whatsapp_alerta_admin'
    | 'email_cobranca_inquilino'
    | 'email_repasse_proprietario'
    | string;
  canal?: 'whatsapp' | 'email' | string;
  status?: 'sucesso' | 'parcial' | 'erro';
  contratoId?: string;
  contratoCodigo?: string;
  mesReferencia?: string;
  destinatarioNome?: string;
  destinatarioNumero?: string;
  destinatarioEmail?: string;
  arquivosEnviados?: string[];
  erroMensagem?: string;
  enviadoEm?: string;
  enviadoPor?: string;
}

export default function RotinaFinanceira() {
  const [contratos, setContratos] = useState<any[]>([]);
  const [imoveis, setImoveis] = useState<Record<string, any>>({});
  const [inquilinos, setInquilinos] = useState<Record<string, any>>({});
  const [proprietarios, setProprietarios] = useState<Record<string, any>>({});
  const [fechamentos, setFechamentos] = useState<Record<string, any>>({});
  const [cobrancasPorContrato, setCobrancasPorContrato] = useState<Record<string, Cobranca>>({});
  const [repassesPorContrato, setRepassesPorContrato] = useState<Record<string, Repasse>>({});
  const [whatsappLogs, setWhatsappLogs] = useState<WhatsappAuditLog[]>([]);

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const currentDate = new Date();
  const [mesGeracao, setMesGeracao] = useState(String(currentDate.getMonth() + 1).padStart(2, '0'));
  const [anoGeracao, setAnoGeracao] = useState(currentDate.getFullYear());

  const [activeTab, setActiveTab] = useState<MainTab>('rotina');
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todos');
  const [stageFilter, setStageFilter] = useState<StageFilter>('todos');
  const [sortBy, setSortBy] = useState<SortOption>('codigo');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      return saved === 'tabela' ? 'tabela' : 'cards';
    } catch {
      return 'cards';
    }
  });
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [showBackToTop, setShowBackToTop] = useState(false);

  const [logScope, setLogScope] = useState<LogScope>('competencia');
  const [logStatusFilter, setLogStatusFilter] = useState<LogStatusFilter>('todos');
  const [logTipoFilter, setLogTipoFilter] = useState<LogTipoFilter>('todos');
  const [logCanalFilter, setLogCanalFilter] = useState<LogCanalFilter>('todos');
  const [logSearch, setLogSearch] = useState('');
  const logSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignora erro de armazenamento local
    }
  }, [viewMode]);

  useEffect(() => {
    const container = document.getElementById('main-scroll-container');
    if (!container) return;

    const onScroll = () => {
      setShowBackToTop(container.scrollTop > 320);
    };

    onScroll();
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => container.removeEventListener('scroll', onScroll);
  }, []);

  const scrollToTop = () => {
    const container = document.getElementById('main-scroll-container');
    if (container) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const toggleExpandRow = (contratoId: string) => {
    setExpandedRows(prev => ({
      ...prev,
      [contratoId]: !prev[contratoId],
    }));
  };

  useEffect(() => {
    fetchData();
  }, [mesGeracao, anoGeracao]);

  const computeAutoStepsForContract = (cob?: Cobranca, rep?: Repasse) => {
    const auto: Record<string, boolean> = {};

    if (cob) {
      if (cob.status === 'Pago') {
        auto.passo1_prestacao_inquilino = true;
        auto.passo4_identificar_pagamento = true;
      }
      if (cob.boletoAnexadoNome) {
        auto.passo2_boleto_inquilino = true;
      }
      if (cob.whatsappEnviado || cob.emailEnviado) {
        auto.passo1_prestacao_inquilino = true;
        auto.passo3_enviar_whats_inquilino = true;
        if (cob.boletoAnexadoNome) {
          auto.passo2_boleto_inquilino = true;
        }
      }
    }

    if (rep) {
      if (rep.status === 'Pago') {
        auto.passo7_prestacao_proprietario = true;
        auto.passo8_repasse_proprietario = true;
      }
      if (rep.whatsappEnviado || rep.emailEnviado) {
        auto.passo1_prestacao_inquilino = true;
        auto.passo4_identificar_pagamento = true;
        auto.passo5_pagar_condominio_iptu = true;
        auto.passo7_prestacao_proprietario = true;
        auto.passo8_repasse_proprietario = true;
        auto.passo9_enviar_whats_proprietario = true;
      }
    }

    return auto;
  };

  const fetchData = async () => {
    try {
      setLoading(true);
      const mesRef = `${mesGeracao}/${anoGeracao}`;

      const [
        imoveisSnap,
        inquilinosSnap,
        proprietariosSnap,
        contratosSnap,
        fechamentosSnap,
        cobrancasSnap,
        repassesSnap,
      ] = await Promise.all([
        getDocs(collection(db, 'imoveis')),
        getDocs(collection(db, 'inquilinos')),
        getDocs(collection(db, 'proprietarios')),
        getDocs(collection(db, 'contratos')),
        getDocs(query(collection(db, 'fechamentos_mensais'), where('mesReferencia', '==', mesRef))),
        getDocs(query(collection(db, 'cobrancas'), where('mesReferencia', '==', mesRef))),
        getDocs(query(collection(db, 'repasses'), where('mesReferencia', '==', mesRef))),
      ]);

      const imoveisData: Record<string, any> = {};
      imoveisSnap.forEach(d => {
        imoveisData[d.id] = { id: d.id, ...d.data() };
      });
      setImoveis(imoveisData);

      const inquilinosData: Record<string, any> = {};
      inquilinosSnap.forEach(d => {
        inquilinosData[d.id] = { id: d.id, ...d.data() };
      });
      setInquilinos(inquilinosData);

      const proprietariosData: Record<string, any> = {};
      proprietariosSnap.forEach(d => {
        proprietariosData[d.id] = { id: d.id, ...d.data() };
      });
      setProprietarios(proprietariosData);

      const contratosData: any[] = [];
      contratosSnap.forEach(d => {
        if (d.data().status === 'Ativo') {
          contratosData.push({ id: d.id, ...d.data() });
        }
      });
      contratosData.sort((a, b) => String(a.codigo || '').localeCompare(String(b.codigo || '')));
      setContratos(contratosData);

      const fechamentosData: Record<string, any> = {};
      fechamentosSnap.forEach(d => {
        fechamentosData[d.data().contratoId] = { id: d.id, ...d.data() };
      });

      const cobMap: Record<string, Cobranca> = {};
      cobrancasSnap.forEach(d => {
        const cob = { id: d.id, ...d.data() } as Cobranca;
        if (!cobMap[cob.contratoId] || (!cob.isComplementar && cobMap[cob.contratoId].isComplementar)) {
          cobMap[cob.contratoId] = cob;
        }
      });
      setCobrancasPorContrato(cobMap);

      const repMap: Record<string, Repasse> = {};
      repassesSnap.forEach(d => {
        const rep = { id: d.id, ...d.data() } as Repasse;
        if (!rep.isDevolucaoInquilino) {
          if (!repMap[rep.contratoId] || (!rep.isComplementar && repMap[rep.contratoId].isComplementar)) {
            repMap[rep.contratoId] = rep;
          }
        }
      });
      setRepassesPorContrato(repMap);

      // Sincroniza automaticamente etapas concluídas no Financeiro com fechamentos_mensais
      const batch = writeBatch(db);
      let pendingWrites = 0;
      const nowIso = new Date().toISOString();

      contratosData.forEach(contrato => {
        const cob = cobMap[contrato.id];
        const rep = repMap[contrato.id];
        const autoSteps = computeAutoStepsForContract(cob, rep);
        const existing = fechamentosData[contrato.id] || {
          contratoId: contrato.id,
          mesReferencia: mesRef,
        };

        const patch: Record<string, any> = {};
        Object.entries(autoSteps).forEach(([key, val]) => {
          if (val && !existing[key]) {
            patch[key] = true;
          }
        });

        if (Object.keys(patch).length > 0) {
          const docId = `${contrato.id}_${mesGeracao}_${anoGeracao}`;
          const merged = {
            ...existing,
            ...patch,
            contratoId: contrato.id,
            mesReferencia: mesRef,
            updatedAt: nowIso,
          };
          fechamentosData[contrato.id] = merged;
          batch.set(
            doc(db, 'fechamentos_mensais', docId),
            {
              contratoId: contrato.id,
              mesReferencia: mesRef,
              ...patch,
              updatedAt: nowIso,
            },
            { merge: true }
          );
          pendingWrites++;
        }
      });

      setFechamentos(fechamentosData);

      if (pendingWrites > 0) {
        await batch.commit();
      }

      try {
        const logsSnap = await getDocs(
          query(collection(db, 'notificacoes_enviadas'), orderBy('enviadoEm', 'desc'), limit(250))
        );
        const logsData: WhatsappAuditLog[] = logsSnap.docs
          .map(d => ({ id: d.id, ...d.data() } as WhatsappAuditLog))
          .filter(
            item =>
              item.tipo === 'whatsapp_cobranca_inquilino' ||
              item.tipo === 'whatsapp_repasse_proprietario' ||
              item.tipo === 'whatsapp_alerta_admin' ||
              item.tipo === 'email_cobranca_inquilino' ||
              item.tipo === 'email_repasse_proprietario'
          );
        setWhatsappLogs(logsData);
      } catch (logErr) {
        handleFirestoreError(logErr, OperationType.LIST, 'notificacoes_enviadas');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'fechamentos_mensais');
    } finally {
      setLoading(false);
    }
  };

  const handleManualRefresh = async () => {
    setSyncing(true);
    await fetchData();
    setSyncing(false);
  };

  const handleMesChange = (delta: number) => {
    let newMes = parseInt(mesGeracao, 10) + delta;
    let newAno = anoGeracao;

    if (newMes > 12) {
      newMes = 1;
      newAno++;
    } else if (newMes < 1) {
      newMes = 12;
      newAno--;
    }

    setMesGeracao(String(newMes).padStart(2, '0'));
    setAnoGeracao(newAno);
  };

  const togglePasso = async (contratoId: string, passoId: string, currentValue: boolean) => {
    try {
      const docId = `${contratoId}_${mesGeracao}_${anoGeracao}`;
      const newValue = !currentValue;

      const fechamentoAtual = fechamentos[contratoId] || {
        contratoId,
        mesReferencia: `${mesGeracao}/${anoGeracao}`,
      };

      const updatedFechamento = {
        ...fechamentoAtual,
        [passoId]: newValue,
        updatedAt: new Date().toISOString(),
      };

      setFechamentos(prev => ({
        ...prev,
        [contratoId]: updatedFechamento,
      }));

      await setDoc(doc(db, 'fechamentos_mensais', docId), updatedFechamento, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'fechamentos_mensais');
    }
  };

  const getCompletedCount = (fechamento: any) => {
    if (!fechamento) return 0;
    return ALL_PASSOS.filter(p => !!fechamento[p.id]).length;
  };

  const getProgress = (fechamento: any) => {
    if (!fechamento) return 0;
    return Math.round((getCompletedCount(fechamento) / ALL_PASSOS.length) * 100);
  };

  const isStageGroupComplete = (fechamento: any, groupId: string) => {
    const group = STAGE_GROUPS.find(g => g.id === groupId);
    if (!group) return true;
    return group.passos.every(p => !!fechamento?.[p.id]);
  };

  const summaryStats = useMemo(() => {
    const total = contratos.length;
    if (total === 0) {
      return {
        total: 0,
        naoIniciados: 0,
        emAndamento: 0,
        concluidos: 0,
        atrasados: 0,
        aguardandoInquilino: 0,
        aguardandoDespesas: 0,
        aguardandoProprietario: 0,
        mediaPercentual: 0,
      };
    }

    let naoIniciados = 0;
    let emAndamento = 0;
    let concluidos = 0;
    let atrasados = 0;
    let aguardandoInquilino = 0;
    let aguardandoDespesas = 0;
    let aguardandoProprietario = 0;
    let somaPercentual = 0;

    contratos.forEach(c => {
      const f = fechamentos[c.id];
      const cob = cobrancasPorContrato[c.id];
      const done = getCompletedCount(f);
      const pct = getProgress(f);
      somaPercentual += pct;

      if (done === 0) naoIniciados++;
      else if (done === ALL_PASSOS.length) concluidos++;
      else emAndamento++;

      if (cob?.status === 'Atrasado') atrasados++;
      if (!isStageGroupComplete(f, 'inquilino')) aguardandoInquilino++;
      if (!isStageGroupComplete(f, 'despesas')) aguardandoDespesas++;
      if (!isStageGroupComplete(f, 'proprietario')) aguardandoProprietario++;
    });

    return {
      total,
      naoIniciados,
      emAndamento,
      concluidos,
      atrasados,
      aguardandoInquilino,
      aguardandoDespesas,
      aguardandoProprietario,
      mediaPercentual: Math.round(somaPercentual / total),
    };
  }, [contratos, fechamentos, cobrancasPorContrato]);

  const hasActiveFilters =
    searchTerm.trim() !== '' || statusFilter !== 'todos' || stageFilter !== 'todos';

  const resetAllFilters = () => {
    setSearchTerm('');
    setStatusFilter('todos');
    setStageFilter('todos');
  };

  const filteredContratos = useMemo(() => {
    const list = contratos.filter(c => {
      const imovel = imoveis[c.imovelId];
      const inquilino = inquilinos[c.inquilinoId];
      const proprietario = proprietarios[c.proprietarioId];
      const fechamento = fechamentos[c.id];
      const cobranca = cobrancasPorContrato[c.id];
      const completed = getCompletedCount(fechamento);

      if (statusFilter === 'nao_iniciados' && completed !== 0) return false;
      if (
        statusFilter === 'em_andamento' &&
        (completed === 0 || completed === ALL_PASSOS.length)
      ) {
        return false;
      }
      if (statusFilter === 'concluidos' && completed !== ALL_PASSOS.length) return false;

      if (stageFilter === 'atrasados' && cobranca?.status !== 'Atrasado') return false;
      if (stageFilter === 'aguardando_inquilino' && isStageGroupComplete(fechamento, 'inquilino')) {
        return false;
      }
      if (stageFilter === 'aguardando_despesas' && isStageGroupComplete(fechamento, 'despesas')) {
        return false;
      }
      if (
        stageFilter === 'aguardando_proprietario' &&
        isStageGroupComplete(fechamento, 'proprietario')
      ) {
        return false;
      }

      if (!debouncedSearch.trim()) return true;
      const searchStr = `${c.codigo || ''} ${imovel?.endereco || ''} ${imovel?.condominio || ''} ${inquilino?.nome || ''} ${proprietario?.nome || ''}`.toLowerCase();
      return searchStr.includes(debouncedSearch.toLowerCase());
    });

    if (sortBy === 'codigo') {
      return list;
    }

    return [...list].sort((a, b) => {
      if (sortBy === 'atrasados_primeiro') {
        const aLate = cobrancasPorContrato[a.id]?.status === 'Atrasado' ? 0 : 1;
        const bLate = cobrancasPorContrato[b.id]?.status === 'Atrasado' ? 0 : 1;
        if (aLate !== bLate) return aLate - bLate;
        const diff = getProgress(fechamentos[a.id]) - getProgress(fechamentos[b.id]);
        if (diff !== 0) return diff;
        return String(a.codigo || '').localeCompare(String(b.codigo || ''));
      }

      if (sortBy === 'menor_progresso') {
        const diff = getProgress(fechamentos[a.id]) - getProgress(fechamentos[b.id]);
        if (diff !== 0) return diff;
        return String(a.codigo || '').localeCompare(String(b.codigo || ''));
      }

      if (sortBy === 'maior_progresso') {
        const diff = getProgress(fechamentos[b.id]) - getProgress(fechamentos[a.id]);
        if (diff !== 0) return diff;
        return String(a.codigo || '').localeCompare(String(b.codigo || ''));
      }

      return 0;
    });
  }, [
    contratos,
    imoveis,
    inquilinos,
    proprietarios,
    fechamentos,
    cobrancasPorContrato,
    debouncedSearch,
    statusFilter,
    stageFilter,
    sortBy,
  ]);

  const getFinanceiroStatusLabel = (cob?: Cobranca, rep?: Repasse) => {
    const cobStatus = !cob
      ? { text: 'Cobrança não gerada', color: 'text-slate-500' }
      : cob.status === 'Pago'
      ? { text: 'Cobrança paga', color: 'text-emerald-700' }
      : cob.status === 'Atrasado'
      ? { text: 'Cobrança atrasada', color: 'text-red-600' }
      : { text: 'Cobrança pendente', color: 'text-amber-700' };

    const repStatus = !rep
      ? { text: 'Repasse pendente', color: 'text-slate-500' }
      : rep.status === 'Pago'
      ? { text: 'Repasse pago', color: 'text-emerald-700' }
      : { text: 'Repasse gerado', color: 'text-blue-700' };

    return { cobStatus, repStatus };
  };

  const contratosById = useMemo(() => {
    const map: Record<string, any> = {};
    contratos.forEach(c => {
      map[c.id] = c;
    });
    return map;
  }, [contratos]);

  const currentMesRef = `${mesGeracao}/${anoGeracao}`;

  const logsCompetenciaCount = useMemo(
    () => whatsappLogs.filter(l => l.mesReferencia === currentMesRef).length,
    [whatsappLogs, currentMesRef]
  );

  const filteredLogs = useMemo(() => {
    return whatsappLogs.filter(log => {
      if (logScope === 'competencia' && log.mesReferencia !== currentMesRef) {
        return false;
      }

      const resolvedCanal: 'whatsapp' | 'email' =
        log.canal === 'email' || log.tipo.startsWith('email_') ? 'email' : 'whatsapp';
      if (logCanalFilter !== 'todos' && resolvedCanal !== logCanalFilter) {
        return false;
      }

      const resolvedStatus = log.status || 'sucesso';
      if (logStatusFilter === 'sucesso' && resolvedStatus !== 'sucesso') return false;
      if (logStatusFilter === 'falha' && resolvedStatus === 'sucesso') return false;

      if (
        logTipoFilter === 'inquilino' &&
        log.tipo !== 'whatsapp_cobranca_inquilino' &&
        log.tipo !== 'email_cobranca_inquilino'
      ) {
        return false;
      }
      if (
        logTipoFilter === 'proprietario' &&
        log.tipo !== 'whatsapp_repasse_proprietario' &&
        log.tipo !== 'email_repasse_proprietario'
      ) {
        return false;
      }
      if (logTipoFilter === 'admin' && log.tipo !== 'whatsapp_alerta_admin') {
        return false;
      }

      if (!logSearch.trim()) return true;
      const codigo =
        log.contratoCodigo ||
        (log.contratoId ? contratosById[log.contratoId]?.codigo : '') ||
        '';
      const haystack = `${resolvedCanal} ${log.destinatarioNome || ''} ${log.destinatarioNumero || ''} ${log.destinatarioEmail || ''} ${codigo} ${log.mesReferencia || ''} ${(log.arquivosEnviados || []).join(' ')} ${log.enviadoPor || ''} ${log.erroMensagem || ''}`.toLowerCase();
      return haystack.includes(logSearch.toLowerCase());
    });
  }, [
    whatsappLogs,
    logScope,
    currentMesRef,
    logCanalFilter,
    logStatusFilter,
    logTipoFilter,
    logSearch,
    contratosById,
  ]);

  const formatLogDateTime = (iso?: string) => {
    if (!iso) return { data: '—', hora: '—' };
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return { data: '—', hora: '—' };
    return {
      data: parsed.toLocaleDateString('pt-BR'),
      hora: parsed.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    };
  };

  const formatWhatsAppPhone = (raw?: string) => {
    const digits = String(raw || '').replace(/\D/g, '');
    if (!digits) return '—';
    const local = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
    if (local.length === 11) {
      return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
    }
    if (local.length === 10) {
      return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
    }
    return raw || digits;
  };

  const renderStageGroupsGrid = (contratoId: string, fechamento: any, autoMap: Record<string, boolean>) => (
    <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
      {STAGE_GROUPS.map(group => (
        <div
          key={group.id}
          className={cn(
            'rounded-lg border border-gray-200 bg-gray-50/40 p-3 flex flex-col gap-2.5',
            group.colSpanClass
          )}
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-gray-200/70 pb-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#1E2732]">
              {group.title}
            </h3>
            <span className="text-[11px] text-gray-500 hidden sm:inline">
              {group.subtitle}
            </span>
          </div>

          <div className={cn('grid gap-2', group.gridClass)}>
            {group.passos.map(passo => {
              const done = !!fechamento[passo.id];
              const isAutoSynced = !!autoMap[passo.id] && done;
              const Icon = passo.icon;

              return (
                <button
                  key={passo.id}
                  type="button"
                  onClick={() => togglePasso(contratoId, passo.id, done)}
                  title={
                    isAutoSynced
                      ? `${passo.label} — marcado automaticamente pelo Financeiro (clique para alterar)`
                      : `${passo.label} — clique para marcar/desmarcar`
                  }
                  className={cn(
                    'text-left p-2.5 rounded-lg border transition-colors flex flex-col justify-between gap-2 min-h-[68px]',
                    done
                      ? 'bg-emerald-50/80 border-emerald-200 hover:bg-emerald-50'
                      : 'bg-white border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5 w-full">
                    <Icon
                      size={14}
                      className={done ? 'text-emerald-700' : 'text-gray-400'}
                    />
                    <span
                      className={cn(
                        'w-5 h-5 rounded-full flex items-center justify-center shrink-0',
                        done
                          ? 'bg-[#16A34A] text-white'
                          : 'border border-gray-300 text-transparent'
                      )}
                    >
                      {done ? <Check size={12} strokeWidth={3} /> : <Circle size={12} />}
                    </span>
                  </div>

                  <div>
                    <p
                      className={cn(
                        'text-xs font-semibold leading-tight',
                        done ? 'text-emerald-900' : 'text-[#1E2732]'
                      )}
                    >
                      {passo.label}
                    </p>
                    <p className="text-[10px] text-gray-500 mt-0.5 flex items-center justify-between gap-1">
                      <span className="truncate">{passo.shortDesc}</span>
                      {isAutoSynced && (
                        <span className="font-mono text-[9px] font-semibold text-emerald-700 shrink-0">
                          AUTO
                        </span>
                      )}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-4 flex-1 flex flex-col min-w-0">
      <PageHeader
        title="Rotina Financeira"
        subtitle="Acompanhamento automático de status das etapas mensais por contrato"
        count={summaryStats.total}
        countLabel="contratos"
        className="shrink-0"
        actions={
          <>
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={loading || syncing}
              className="h-9 inline-flex items-center gap-2 px-3.5 text-xs font-semibold bg-white border border-gray-200 text-[#1E2732] hover:bg-gray-50 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw size={14} className={syncing || loading ? 'animate-spin' : ''} />
              Atualizar com Financeiro
            </button>
          </>
        }
      />

      {/* Abas internas: separa Rotina e Log WhatsApp para aproveitar toda a altura da tela */}
      <div className="flex items-center justify-between gap-3 border-b border-gray-200 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('rotina')}
            className={cn(
              'px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-2',
              activeTab === 'rotina'
                ? 'border-[#F47B20] text-[#1E2732]'
                : 'border-transparent text-gray-500 hover:text-[#1E2732]'
            )}
          >
            <span>Etapas da Rotina</span>
            <span className="font-mono text-[11px] text-gray-500 tabular-nums">
              {filteredContratos.length}/{summaryStats.total}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={cn(
              'px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-2',
              activeTab === 'logs'
                ? 'border-[#F47B20] text-[#1E2732]'
                : 'border-transparent text-gray-500 hover:text-[#1E2732]'
            )}
          >
            <History size={13} className={activeTab === 'logs' ? 'text-[#F47B20]' : 'text-gray-400'} />
            <span>Log de Envios</span>
            <span className="font-mono text-[11px] text-gray-500 tabular-nums">
              {logsCompetenciaCount}
            </span>
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2 pb-1.5 text-[11px] text-gray-500">
          <span className="font-mono tabular-nums font-semibold text-[#1E2732]">
            {MESES_LABEL[mesGeracao] || mesGeracao} / {anoGeracao}
          </span>
        </div>
      </div>

      {activeTab === 'rotina' ? (
        <>
          {/* Faixa compacta de KPIs clicáveis (alinhados aos filtros) */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('todos');
                setStageFilter('todos');
              }}
              className={cn(
                'text-left bg-white border rounded-xl px-3.5 py-2.5 transition-colors hover:border-gray-300',
                statusFilter === 'todos' && stageFilter === 'todos'
                  ? 'border-[#1E2732] ring-1 ring-[#1E2732]/15'
                  : 'border-gray-200'
              )}
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                Contratos Ativos
              </p>
              <p className="text-xl font-bold text-[#1E2732] mt-0.5 tabular-nums leading-tight">
                {summaryStats.total}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('nao_iniciados')}
              className={cn(
                'text-left bg-white border rounded-xl px-3.5 py-2.5 transition-colors hover:border-gray-300',
                statusFilter === 'nao_iniciados'
                  ? 'border-slate-600 ring-1 ring-slate-600/15'
                  : 'border-gray-200'
              )}
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                Não Iniciados
              </p>
              <p className="text-xl font-bold text-slate-600 mt-0.5 tabular-nums leading-tight">
                {summaryStats.naoIniciados}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('em_andamento')}
              className={cn(
                'text-left bg-white border rounded-xl px-3.5 py-2.5 transition-colors hover:border-gray-300',
                statusFilter === 'em_andamento'
                  ? 'border-[#D97706] ring-1 ring-[#D97706]/20'
                  : 'border-gray-200'
              )}
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                Em Andamento
              </p>
              <p className="text-xl font-bold text-[#D97706] mt-0.5 tabular-nums leading-tight">
                {summaryStats.emAndamento}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('concluidos')}
              className={cn(
                'text-left bg-white border rounded-xl px-3.5 py-2.5 transition-colors hover:border-gray-300',
                statusFilter === 'concluidos'
                  ? 'border-[#16A34A] ring-1 ring-[#16A34A]/20'
                  : 'border-gray-200'
              )}
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                Concluídos (100%)
              </p>
              <p className="text-xl font-bold text-[#16A34A] mt-0.5 tabular-nums leading-tight">
                {summaryStats.concluidos}
              </p>
            </button>

            <div className="col-span-2 md:col-span-2 xl:col-span-1 bg-white border border-gray-200 rounded-xl px-3.5 py-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                  Progresso Geral
                </p>
                <span className="text-sm font-bold text-[#1E2732] tabular-nums">
                  {summaryStats.mediaPercentual}%
                </span>
              </div>
              <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden my-1.5">
                <div
                  className={cn(
                    'h-full transition-all duration-300',
                    summaryStats.mediaPercentual === 100 ? 'bg-[#16A34A]' : 'bg-[#F47B20]'
                  )}
                  style={{ width: `${summaryStats.mediaPercentual}%` }}
                />
              </div>
              {summaryStats.atrasados > 0 ? (
                <button
                  type="button"
                  onClick={() => setStageFilter(prev => (prev === 'atrasados' ? 'todos' : 'atrasados'))}
                  className="text-[10px] font-semibold text-red-600 hover:underline text-left tabular-nums"
                >
                  {summaryStats.atrasados} cobrança{summaryStats.atrasados > 1 ? 's' : ''} atrasada{summaryStats.atrasados > 1 ? 's' : ''}
                </button>
              ) : (
                <span className="text-[10px] text-gray-400">Sem atrasos</span>
              )}
            </div>
          </div>

          {/* Barra fixa (sticky) de Competência, Filtros, Ordenação, Busca e Alternador Cards/Tabela */}
          <div className="sticky -top-4 lg:-top-8 z-20 -mx-4 lg:-mx-8 px-4 lg:px-8 pt-2 pb-2 bg-[#f5f5f5]/95 backdrop-blur-xs">
            <div className="bg-white px-3.5 py-3 rounded-xl border border-gray-200 shadow-xs space-y-2.5">
              {/* Linha 1: Competência + Filtro de Status + Alternador Cards/Tabela */}
              <div className="flex flex-col xl:flex-row gap-2.5 justify-between items-stretch xl:items-center">
                <div className="flex items-center justify-between sm:justify-start gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMesChange(-1)}
                    className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors text-gray-600"
                    aria-label="Mês anterior"
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <div className="min-w-[148px] text-center">
                    <span className="text-xs font-bold text-[#1E2732] block leading-tight">
                      {MESES_LABEL[mesGeracao] || mesGeracao} / {anoGeracao}
                    </span>
                    <span className="text-[10px] font-mono text-gray-500 tabular-nums">
                      Competência {mesGeracao}/{anoGeracao}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleMesChange(1)}
                    className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors text-gray-600"
                    aria-label="Próximo mês"
                  >
                    <ChevronRight size={17} />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between xl:justify-end gap-2">
                  <div className="inline-flex bg-gray-100 p-0.5 rounded-lg border border-gray-200 overflow-x-auto max-w-full">
                    {[
                      { id: 'todos' as StatusFilter, label: 'Todos', count: summaryStats.total },
                      {
                        id: 'nao_iniciados' as StatusFilter,
                        label: 'Não iniciados',
                        count: summaryStats.naoIniciados,
                      },
                      {
                        id: 'em_andamento' as StatusFilter,
                        label: 'Em andamento',
                        count: summaryStats.emAndamento,
                      },
                      {
                        id: 'concluidos' as StatusFilter,
                        label: 'Concluídos',
                        count: summaryStats.concluidos,
                      },
                    ].map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStatusFilter(tab.id)}
                        className={cn(
                          'px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1',
                          statusFilter === tab.id
                            ? 'bg-white text-[#1E2732] shadow-xs'
                            : 'text-gray-600 hover:text-[#1E2732]'
                        )}
                      >
                        <span>{tab.label}</span>
                        <span className="font-mono text-[10px] text-gray-400 tabular-nums">
                          {tab.count}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Seletor Cards | Tabela */}
                  <div
                    className="inline-flex bg-gray-100 p-0.5 rounded-lg border border-gray-200 shrink-0"
                    role="group"
                    aria-label="Modo de visualização"
                  >
                    <button
                      type="button"
                      onClick={() => setViewMode('cards')}
                      title="Visualização em cards"
                      className={cn(
                        'px-2.5 py-1 text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1.5',
                        viewMode === 'cards'
                          ? 'bg-[#1E2732] text-white'
                          : 'text-gray-600 hover:text-[#1E2732]'
                      )}
                    >
                      <LayoutGrid size={13} />
                      <span>Cards</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('tabela')}
                      title="Visualização em tabela compacta"
                      className={cn(
                        'px-2.5 py-1 text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1.5',
                        viewMode === 'tabela'
                          ? 'bg-[#1E2732] text-white'
                          : 'text-gray-600 hover:text-[#1E2732]'
                      )}
                    >
                      <List size={13} />
                      <span>Tabela</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Linha 2: Busca + Filtro de Etapa/Gargalo + Ordenação */}
              <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2 pt-2 border-t border-gray-100">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                    size={15}
                  />
                  <input
                    type="text"
                    placeholder="Buscar contrato, imóvel, inquilino, proprietário..."
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="w-full h-8 pl-9 pr-8 text-xs bg-gray-50 border border-gray-200 rounded-lg focus:bg-white focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15 outline-none transition-colors"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      aria-label="Limpar busca"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-gray-400 hover:text-gray-700 rounded"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                  <select
                    value={stageFilter}
                    onChange={e => setStageFilter(e.target.value as StageFilter)}
                    aria-label="Filtrar por etapa pendente ou situação"
                    className="h-8 px-2.5 text-xs font-medium bg-gray-50 border border-gray-200 rounded-lg text-[#1E2732] outline-none focus:bg-white focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15"
                  >
                    <option value="todos">Todas as etapas</option>
                    <option value="atrasados">
                      Cobrança atrasada ({summaryStats.atrasados})
                    </option>
                    <option value="aguardando_inquilino">
                      Aguard. ciclo do inquilino ({summaryStats.aguardandoInquilino})
                    </option>
                    <option value="aguardando_despesas">
                      Aguard. condomínio / IPTU ({summaryStats.aguardandoDespesas})
                    </option>
                    <option value="aguardando_proprietario">
                      Aguard. ciclo do proprietário ({summaryStats.aguardandoProprietario})
                    </option>
                  </select>

                  <select
                    value={sortBy}
                    onChange={e => setSortBy(e.target.value as SortOption)}
                    aria-label="Ordenar contratos"
                    className="h-8 px-2.5 text-xs font-medium bg-gray-50 border border-gray-200 rounded-lg text-[#1E2732] outline-none focus:bg-white focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15"
                  >
                    <option value="codigo">Ordenar: Código</option>
                    <option value="menor_progresso">Ordenar: Menor progresso</option>
                    <option value="maior_progresso">Ordenar: Maior progresso</option>
                    <option value="atrasados_primeiro">Ordenar: Atrasados primeiro</option>
                  </select>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="h-8 px-2.5 text-xs font-semibold text-gray-600 hover:text-[#1E2732] hover:bg-gray-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Limpar filtros
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Lista de Contratos e Etapas (Cards ou Tabela) */}
          {loading ? (
            <div className="space-y-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-white border border-gray-200 rounded-xl p-5 space-y-4 animate-pulse"
                >
                  <div className="flex justify-between items-center">
                    <div className="h-5 w-64 bg-gray-200 rounded" />
                    <div className="h-5 w-24 bg-gray-200 rounded" />
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2.5">
                    {Array.from({ length: 8 }).map((__, i) => (
                      <div key={i} className="h-14 bg-gray-100 rounded-lg" />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : filteredContratos.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 size={20} />}
              title="Nenhum contrato encontrado para os filtros atuais"
              description={`Ajuste a busca ou altere os filtros para visualizar os contratos ativos de ${mesGeracao}/${anoGeracao}.`}
              actionLabel={hasActiveFilters ? 'Limpar filtros' : undefined}
              onAction={hasActiveFilters ? resetAllFilters : undefined}
            />
          ) : viewMode === 'cards' ? (
            <div className="space-y-4 pb-10">
              {filteredContratos.map(contrato => {
                const imovel = imoveis[contrato.imovelId];
                const inquilino = inquilinos[contrato.inquilinoId];
                const proprietario = proprietarios[contrato.proprietarioId];
                const fechamento = fechamentos[contrato.id] || {};
                const cobranca = cobrancasPorContrato[contrato.id];
                const repasse = repassesPorContrato[contrato.id];
                const completedCount = getCompletedCount(fechamento);
                const progress = getProgress(fechamento);
                const isComplete = completedCount === ALL_PASSOS.length;
                const isNotStarted = completedCount === 0;
                const autoMap = computeAutoStepsForContract(cobranca, repasse);
                const { cobStatus, repStatus } = getFinanceiroStatusLabel(cobranca, repasse);

                return (
                  <div
                    key={contrato.id}
                    className="bg-white border border-gray-200 rounded-xl overflow-hidden"
                  >
                    {/* Faixa superior do contrato */}
                    <div className="px-5 py-3.5 border-b border-gray-100 bg-gray-50/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#1E2732] text-white tabular-nums">
                            {contrato.codigo}
                          </span>
                          <span
                            className={cn(
                              'text-[10px] font-semibold px-1.5 py-0.5 rounded border',
                              isComplete
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : isNotStarted
                                ? 'bg-slate-50 text-slate-600 border-slate-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                            )}
                          >
                            {isComplete
                              ? 'Concluído'
                              : isNotStarted
                              ? 'Não iniciado'
                              : 'Em andamento'}
                          </span>
                          <span className="text-sm font-semibold text-[#1E2732] flex items-center gap-1.5 truncate">
                            <Home size={14} className="text-gray-400 shrink-0" />
                            <span className="truncate">
                              {imovel?.endereco || 'Imóvel sem endereço'}
                              {imovel?.condominio ? ` • ${imovel.condominio}` : ''}
                            </span>
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
                          <span className="inline-flex items-center gap-1">
                            <User size={12} className="text-gray-400" />
                            <span>Inquilino:</span>
                            <strong className="font-medium text-[#1E2732]">
                              {inquilino?.nome || '—'}
                            </strong>
                            <span className={cn('ml-1 font-medium', cobStatus.color)}>
                              ({cobStatus.text})
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <User size={12} className="text-gray-400" />
                            <span>Proprietário:</span>
                            <strong className="font-medium text-[#1E2732]">
                              {proprietario?.nome || '—'}
                            </strong>
                            <span className={cn('ml-1 font-medium', repStatus.color)}>
                              ({repStatus.text})
                            </span>
                          </span>
                        </div>
                      </div>

                      {/* Percentual de conclusão */}
                      <div className="flex items-center gap-3 md:min-w-[190px] shrink-0">
                        <div className="flex-1">
                          <div className="flex items-baseline justify-between text-xs mb-1">
                            <span className="text-gray-500 font-medium tabular-nums">
                              {completedCount}/{ALL_PASSOS.length} fases
                            </span>
                            <span
                              className={cn(
                                'text-base font-bold tabular-nums',
                                isComplete
                                  ? 'text-[#16A34A]'
                                  : isNotStarted
                                  ? 'text-slate-500'
                                  : 'text-[#F47B20]'
                              )}
                            >
                              {progress}%
                            </span>
                          </div>
                          <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                            <div
                              className={cn(
                                'h-full transition-all duration-300',
                                isComplete
                                  ? 'bg-[#16A34A]'
                                  : isNotStarted
                                  ? 'bg-slate-400'
                                  : 'bg-[#F47B20]'
                              )}
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Grade das 3 etapas do processo */}
                    {renderStageGroupsGrid(contrato.id, fechamento, autoMap)}
                  </div>
                );
              })}
            </div>
          ) : (
            /* Visão de Tabela Compacta (com expansão inline sob demanda) */
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden mb-10">
              <div className="overflow-x-auto max-h-[calc(100vh-280px)] min-h-[320px] overflow-y-auto custom-scrollbar">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-gray-50 border-b border-gray-200 sticky top-0 z-10">
                    <tr className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                      <th
                        rowSpan={2}
                        className="py-2 px-3 bg-gray-50 sticky left-0 z-20 border-r border-gray-200 min-w-[200px]"
                      >
                        Contrato / Imóvel
                      </th>
                      <th rowSpan={2} className="py-2 px-3 min-w-[210px] border-r border-gray-200">
                        Inquilino / Proprietário
                      </th>
                      {STAGE_GROUPS.map(group => (
                        <th
                          key={group.id}
                          colSpan={group.passos.length}
                          className="py-1.5 px-2 text-center border-b border-r border-gray-200 whitespace-nowrap text-[#1E2732]"
                        >
                          {group.id === 'inquilino'
                            ? '1. Inquilino'
                            : group.id === 'despesas'
                            ? '2. Imóvel'
                            : '3. Proprietário'}
                        </th>
                      ))}
                      <th rowSpan={2} className="py-2 px-3 min-w-[115px] text-right">
                        Progresso
                      </th>
                    </tr>
                    <tr className="text-[10px] font-semibold text-gray-500 bg-gray-50">
                      {ALL_PASSOS.map((passo, idx) => (
                        <th
                          key={passo.id}
                          title={`${passo.label} (${passo.shortDesc})`}
                          className={cn(
                            'py-1.5 px-1.5 text-center whitespace-nowrap w-11',
                            idx === 3 || idx === 4 || idx === 7 ? 'border-r border-gray-200' : ''
                          )}
                        >
                          {PASSO_SHORT_HEADER[passo.id] || passo.label.slice(0, 3)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 text-xs">
                    {filteredContratos.map(contrato => {
                      const imovel = imoveis[contrato.imovelId];
                      const inquilino = inquilinos[contrato.inquilinoId];
                      const proprietario = proprietarios[contrato.proprietarioId];
                      const fechamento = fechamentos[contrato.id] || {};
                      const cobranca = cobrancasPorContrato[contrato.id];
                      const repasse = repassesPorContrato[contrato.id];
                      const completedCount = getCompletedCount(fechamento);
                      const progress = getProgress(fechamento);
                      const isComplete = completedCount === ALL_PASSOS.length;
                      const isNotStarted = completedCount === 0;
                      const autoMap = computeAutoStepsForContract(cobranca, repasse);
                      const { cobStatus, repStatus } = getFinanceiroStatusLabel(cobranca, repasse);
                      const isExpanded = !!expandedRows[contrato.id];

                      return (
                        <React.Fragment key={contrato.id}>
                          <tr className="group hover:bg-gray-50/90 transition-colors">
                            <td className="py-2.5 px-3 bg-white group-hover:bg-gray-50 sticky left-0 z-10 border-r border-gray-100 align-middle">
                              <button
                                type="button"
                                onClick={() => toggleExpandRow(contrato.id)}
                                className="w-full text-left flex items-start gap-2"
                                title="Clique para expandir/recolher os detalhes das etapas"
                              >
                                <ChevronDown
                                  size={14}
                                  className={cn(
                                    'text-gray-400 shrink-0 mt-0.5 transition-transform',
                                    isExpanded ? 'rotate-180 text-[#F47B20]' : ''
                                  )}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#1E2732] text-white tabular-nums">
                                      {contrato.codigo}
                                    </span>
                                    {cobranca?.status === 'Atrasado' && (
                                      <span className="text-[10px] font-semibold text-red-600">
                                        Atrasado
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-gray-600 truncate max-w-[200px] mt-0.5">
                                    {imovel?.endereco || 'Imóvel sem endereço'}
                                  </p>
                                </div>
                              </button>
                            </td>

                            <td className="py-2.5 px-3 border-r border-gray-100 align-middle">
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-medium text-[#1E2732] truncate max-w-[140px]">
                                    {inquilino?.nome || '—'}
                                  </span>
                                  <span
                                    className={cn(
                                      'text-[10px] font-medium whitespace-nowrap',
                                      cobStatus.color
                                    )}
                                  >
                                    {!cobranca
                                      ? 'S/ cob.'
                                      : cobranca.status === 'Pago'
                                      ? 'Pago'
                                      : cobranca.status === 'Atrasado'
                                      ? 'Atrasado'
                                      : 'Pendente'}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] text-gray-600 truncate max-w-[140px]">
                                    {proprietario?.nome || '—'}
                                  </span>
                                  <span
                                    className={cn(
                                      'text-[10px] font-medium whitespace-nowrap',
                                      repStatus.color
                                    )}
                                  >
                                    {!repasse
                                      ? 'Rep. pend.'
                                      : repasse.status === 'Pago'
                                      ? 'Rep. pago'
                                      : 'Rep. ger.'}
                                  </span>
                                </div>
                              </div>
                            </td>

                            {ALL_PASSOS.map((passo, idx) => {
                              const done = !!fechamento[passo.id];
                              const isAutoSynced = !!autoMap[passo.id] && done;
                              return (
                                <td
                                  key={passo.id}
                                  className={cn(
                                    'py-2 px-1 text-center align-middle',
                                    idx === 3 || idx === 4 || idx === 7
                                      ? 'border-r border-gray-100'
                                      : ''
                                  )}
                                >
                                  <button
                                    type="button"
                                    onClick={() => togglePasso(contrato.id, passo.id, done)}
                                    aria-label={`${passo.label} - ${contrato.codigo}`}
                                    title={
                                      isAutoSynced
                                        ? `${passo.label} — AUTO pelo Financeiro (clique para alterar)`
                                        : `${passo.label} — clique para marcar/desmarcar`
                                    }
                                    className={cn(
                                      'relative mx-auto w-7 h-7 rounded-lg border flex items-center justify-center transition-colors',
                                      done
                                        ? 'bg-emerald-50 border-emerald-200 text-[#16A34A] hover:bg-emerald-100'
                                        : 'bg-white border-gray-200 text-gray-300 hover:border-gray-400 hover:text-gray-500'
                                    )}
                                  >
                                    {done ? (
                                      <Check size={14} strokeWidth={3} />
                                    ) : (
                                      <Circle size={12} />
                                    )}
                                    {isAutoSynced && (
                                      <span
                                        className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-emerald-600"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </button>
                                </td>
                              );
                            })}

                            <td className="py-2.5 px-3 align-middle">
                              <div className="flex flex-col items-end gap-1">
                                <div className="flex items-baseline gap-1.5 tabular-nums">
                                  <span className="text-[10px] text-gray-500">
                                    {completedCount}/{ALL_PASSOS.length}
                                  </span>
                                  <span
                                    className={cn(
                                      'text-xs font-bold',
                                      isComplete
                                        ? 'text-[#16A34A]'
                                        : isNotStarted
                                        ? 'text-slate-500'
                                        : 'text-[#F47B20]'
                                    )}
                                  >
                                    {progress}%
                                  </span>
                                </div>
                                <div className="w-20 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                                  <div
                                    className={cn(
                                      'h-full transition-all duration-300',
                                      isComplete
                                        ? 'bg-[#16A34A]'
                                        : isNotStarted
                                        ? 'bg-slate-400'
                                        : 'bg-[#F47B20]'
                                    )}
                                    style={{ width: `${progress}%` }}
                                  />
                                </div>
                              </div>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-gray-50/40">
                              <td colSpan={ALL_PASSOS.length + 3} className="p-0 border-b border-gray-200">
                                {renderStageGroupsGrid(contrato.id, fechamento, autoMap)}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-4 py-2 border-t border-gray-100 bg-gray-50/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
                <span>
                  Clique na seta ou no código do contrato para expandir todos os detalhes das etapas.
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-600 inline-block" />
                  <span>Marcado automaticamente pelo Financeiro</span>
                </span>
              </div>
            </div>
          )}
        </>
      ) : (
        /* Aba dedicada: Histórico de Envios via WhatsApp (Auditoria) */
        <section
          id="whatsapp-audit-log"
          ref={logSectionRef}
          className="bg-white border border-gray-200 rounded-xl overflow-hidden flex-1 flex flex-col min-h-[420px]"
        >
          <div className="px-5 py-3.5 border-b border-gray-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-gray-50/70 shrink-0">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#1E2732] text-white flex items-center justify-center shrink-0">
                <History size={18} />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#1E2732]">
                  Histórico de Envios (WhatsApp e E-mail — Log de Auditoria)
                </h2>
                <p className="text-xs text-gray-500">
                  Registro cronológico de envios para inquilinos e proprietários com canal, data, hora, destinatário e status
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex bg-white p-0.5 rounded-lg border border-gray-200">
                <button
                  type="button"
                  onClick={() => setLogScope('competencia')}
                  className={cn(
                    'px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap',
                    logScope === 'competencia'
                      ? 'bg-[#1E2732] text-white'
                      : 'text-gray-600 hover:text-[#1E2732]'
                  )}
                >
                  Competência {currentMesRef}
                </button>
                <button
                  type="button"
                  onClick={() => setLogScope('todos')}
                  className={cn(
                    'px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap',
                    logScope === 'todos'
                      ? 'bg-[#1E2732] text-white'
                      : 'text-gray-600 hover:text-[#1E2732]'
                  )}
                >
                  Todo o Histórico ({whatsappLogs.length})
                </button>
              </div>

              <select
                value={logCanalFilter}
                onChange={e => setLogCanalFilter(e.target.value as LogCanalFilter)}
                aria-label="Filtrar por canal de envio"
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg text-[#1E2732] outline-none focus:ring-2 focus:ring-[#F47B20]"
              >
                <option value="todos">Todos os canais</option>
                <option value="whatsapp">Somente WhatsApp</option>
                <option value="email">Somente E-mail</option>
              </select>

              <select
                value={logTipoFilter}
                onChange={e => setLogTipoFilter(e.target.value as LogTipoFilter)}
                aria-label="Filtrar por perfil do destinatário"
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg text-[#1E2732] outline-none focus:ring-2 focus:ring-[#F47B20]"
              >
                <option value="todos">Todos os perfis</option>
                <option value="inquilino">Somente Inquilinos</option>
                <option value="proprietario">Somente Proprietários</option>
                <option value="admin">Somente Alertas Admin</option>
              </select>

              <select
                value={logStatusFilter}
                onChange={e => setLogStatusFilter(e.target.value as LogStatusFilter)}
                aria-label="Filtrar por status do envio"
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg text-[#1E2732] outline-none focus:ring-2 focus:ring-[#F47B20]"
              >
                <option value="todos">Todos os status</option>
                <option value="sucesso">Sucesso</option>
                <option value="falha">Falha / Parcial</option>
              </select>

              <div className="relative w-full sm:w-56">
                <Search
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400"
                  size={14}
                />
                <input
                  type="text"
                  placeholder="Filtrar destinatário, contrato..."
                  value={logSearch}
                  onChange={e => setLogSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#F47B20] focus:border-transparent outline-none"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[calc(100vh-300px)] min-h-[340px] overflow-y-auto custom-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead className="bg-gray-50 border-b border-gray-200 sticky top-0 z-10">
                <tr className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                <th className="py-3 px-4 whitespace-nowrap">Data / Hora</th>
                <th className="py-3 px-4 whitespace-nowrap">Destinatário</th>
                <th className="py-3 px-4 whitespace-nowrap">Contrato / Comp.</th>
                <th className="py-3 px-4">Documentos / Detalhes</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 whitespace-nowrap">Operador</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs">
              {loading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="py-3 px-4"><div className="h-4 w-24 bg-gray-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-36 bg-gray-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-20 bg-gray-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-48 bg-gray-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-16 bg-gray-200 rounded" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-28 bg-gray-200 rounded" /></td>
                  </tr>
                ))
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center">
                    <div className="flex flex-col items-center gap-1.5 text-gray-500">
                      <MessageCircle size={26} className="text-gray-300" />
                      <p className="font-semibold text-[#1E2732] text-sm">
                        Nenhum registro de envio encontrado
                      </p>
                      <p className="text-xs text-gray-500">
                        {logScope === 'competencia'
                          ? `Não há envios registrados na competência ${currentMesRef} para os filtros selecionados.`
                          : 'Os envios realizados pelo Financeiro aparecerão aqui automaticamente.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredLogs.map(log => {
                  const { data, hora } = formatLogDateTime(log.enviadoEm);
                  const resolvedStatus = log.status || 'sucesso';
                  const isEmail = log.canal === 'email' || log.tipo.startsWith('email_');
                  const isInquilino =
                    log.tipo === 'whatsapp_cobranca_inquilino' ||
                    log.tipo === 'email_cobranca_inquilino';
                  const isAdmin = log.tipo === 'whatsapp_alerta_admin';
                  const codigoContrato =
                    log.contratoCodigo ||
                    (log.contratoId ? contratosById[log.contratoId]?.codigo : '') ||
                    (isAdmin ? 'Alerta Adm.' : '—');

                  return (
                    <tr key={log.id} className="hover:bg-gray-50/80 transition-colors align-top">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-[#1E2732] tabular-nums">{data}</div>
                        <div className="text-[11px] text-gray-500 font-mono tabular-nums inline-flex items-center gap-1 mt-0.5">
                          <Clock size={11} className="text-gray-400" />
                          {hora}
                        </div>
                      </td>

                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-[#1E2732]">
                            {log.destinatarioNome || '—'}
                          </span>
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border',
                              isEmail
                                ? 'bg-sky-50 text-sky-700 border-sky-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            )}
                          >
                            {isEmail ? <Mail size={10} /> : <MessageCircle size={10} />}
                            {isEmail ? 'E-mail' : 'WhatsApp'}
                          </span>
                          <span
                            className={cn(
                              'text-[10px] font-semibold px-1.5 py-0.5 rounded border',
                              isInquilino
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : isAdmin
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-purple-50 text-purple-700 border-purple-200'
                            )}
                          >
                            {isInquilino ? 'Inquilino' : isAdmin ? 'Admin' : 'Proprietário'}
                          </span>
                        </div>
                        <div className="text-[11px] text-gray-500 font-mono tabular-nums mt-0.5">
                          {isEmail
                            ? log.destinatarioEmail || '—'
                            : formatWhatsAppPhone(log.destinatarioNumero)}
                        </div>
                      </td>

                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-mono font-semibold text-[#1E2732] tabular-nums block">
                          {codigoContrato}
                        </span>
                        <span className="text-[11px] text-gray-500 tabular-nums">
                          {log.mesReferencia || '—'}
                        </span>
                      </td>

                      <td className="py-2.5 px-4 max-w-xs">
                        {log.arquivosEnviados && log.arquivosEnviados.length > 0 ? (
                          <ul className="space-y-0.5">
                            {log.arquivosEnviados.map((fileName, idx) => (
                              <li
                                key={idx}
                                className="text-[11px] text-gray-700 flex items-center gap-1 truncate"
                                title={fileName}
                              >
                                <FileText size={11} className="text-gray-400 shrink-0" />
                                <span className="truncate">{fileName}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-[11px] text-gray-400">
                            {resolvedStatus === 'erro' ? 'Nenhum anexo enviado' : 'Mensagem de texto'}
                          </span>
                        )}
                        {log.erroMensagem && (
                          <p className="text-[11px] text-red-600 mt-1 leading-snug">
                            {log.erroMensagem}
                          </p>
                        )}
                      </td>

                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {resolvedStatus === 'sucesso' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#16A34A] bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                            <CheckCircle2 size={12} />
                            Sucesso
                          </span>
                        ) : resolvedStatus === 'parcial' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D97706] bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                            <AlertTriangle size={12} />
                            Parcial
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626] bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                            <XCircle size={12} />
                            Falha
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-4 whitespace-nowrap text-[11px] text-gray-600">
                        {log.enviadoPor || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </div>
        </section>
      )}

      {showBackToTop && (
        <button
          type="button"
          onClick={scrollToTop}
          aria-label="Voltar ao topo"
          title="Voltar ao topo"
          className="fixed bottom-6 right-6 z-30 w-10 h-10 rounded-full bg-[#1E2732] text-white shadow-lg hover:bg-[#F47B20] transition-colors flex items-center justify-center"
        >
          <ArrowUp size={18} />
        </button>
      )}
    </div>
  );
}
