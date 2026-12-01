import { addDays, differenceInDays, format, getDaysInMonth, startOfDay, subDays } from 'date-fns';
import { addDoc, collection, doc, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';

export interface AdminAlertConfig {
  adminNome: string;
  adminWhatsapp: string;
  antecedenciaPreparoPrestacaoDias: number;
  antecedenciaEnvioInquilinoDias: number;
  antecedenciaContasDias: number;
  autoDisparoAoAcessar: boolean;
  agendadorAtivo?: boolean;
  horarioDisparoDiario?: string;
  antecedenciaBackendDias?: number;
  ultimoDisparoData?: string;
  ultimoDisparoEm?: string;
  updatedAt?: string;
}

export const ADMIN_ALERT_CONFIG_DOC_ID = 'alertas_admin';

export const DEFAULT_ADMIN_ALERT_CONFIG: AdminAlertConfig = {
  adminNome: 'Administrador',
  adminWhatsapp: '',
  antecedenciaPreparoPrestacaoDias: 6,
  antecedenciaEnvioInquilinoDias: 5,
  antecedenciaContasDias: 6,
  autoDisparoAoAcessar: false,
  agendadorAtivo: true,
  horarioDisparoDiario: '08:00',
  antecedenciaBackendDias: 5,
};

export interface PrestacaoPrepAlert {
  id: string;
  contratoId: string;
  contratoCodigo: string;
  imovelId: string;
  imovelEndereco: string;
  imovelCondominio?: string;
  inquilinoId: string;
  inquilinoNome: string;
  proprietarioNome: string;
  diaVencimento: number;
  dataVencimento: Date;
  dataLimiteEnvio: Date;
  diasParaVencimento: number;
  diasParaEnvioLimite: number;
  mesReferencia: string;
  cobrancaId?: string;
  cobrancaStatus: 'nao_gerada' | 'aguardando_boleto' | 'pronta_para_envio' | 'enviada';
  valorAluguel: number;
  concluido: boolean;
}

export interface ContaImovelAlert {
  id: string;
  tipoConta: 'Condomínio' | 'IPTU';
  imovelId: string;
  imovelCodigo: string;
  imovelEndereco: string;
  imovelCondominio?: string;
  contratoId?: string;
  contratoCodigo?: string;
  proprietarioId: string;
  proprietarioNome: string;
  diaVencimento: number;
  dataVencimento: Date;
  diasParaVencimento: number;
  mesReferencia: string;
  valor: number;
  parcelaInfo?: string;
  pago: boolean;
  fechamentoDocId: string;
  fechamentoField: 'passo5_condominio_pago' | 'passo5_iptu_pago';
}

export function getRelevantMonthlyDueDate(
  baseDate: Date,
  targetDay: number,
  maxLookaheadDays: number,
  maxPastDays = 3
): Date | null {
  const dayInt = Number(targetDay);
  if (!Number.isFinite(dayInt) || dayInt < 1 || dayInt > 31) return null;

  const today = startOfDay(baseDate);
  const candidates = [-1, 0, 1].map(offset => {
    const refMonth = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    const daysInMonth = getDaysInMonth(refMonth);
    const clamped = Math.min(Math.max(1, Math.round(dayInt)), daysInMonth);
    return new Date(refMonth.getFullYear(), refMonth.getMonth(), clamped);
  });

  for (const candidate of candidates) {
    const diff = differenceInDays(candidate, today);
    if (diff >= -maxPastDays && diff <= maxLookaheadDays) {
      return candidate;
    }
  }

  return null;
}

function isMonthInIptuSchedule(
  targetMonth1to12: number,
  mesInicioRaw?: number,
  numParcelasRaw?: number
): { active: boolean; parcelaNum: number; totalParcelas: number } {
  const mesInicio = Math.min(12, Math.max(1, Number(mesInicioRaw) || 2));
  const totalParcelas = Math.min(12, Math.max(1, Number(numParcelasRaw) || 10));

  for (let i = 0; i < totalParcelas; i++) {
    const m = ((mesInicio - 1 + i) % 12) + 1;
    if (m === targetMonth1to12) {
      return { active: true, parcelaNum: i + 1, totalParcelas };
    }
  }

  return { active: false, parcelaNum: 0, totalParcelas };
}

export interface BuildOperationalAlertsInput {
  contratos: any[];
  imoveis: any[];
  proprietarios: any[];
  inquilinos: any[];
  cobrancas: any[];
  fechamentos: any[];
  config?: Partial<AdminAlertConfig>;
  referenceDate?: Date;
}

export function buildOperationalAlerts({
  contratos,
  imoveis,
  proprietarios,
  inquilinos,
  cobrancas,
  fechamentos,
  config,
  referenceDate,
}: BuildOperationalAlertsInput): {
  prestacoesPrep: PrestacaoPrepAlert[];
  contasImovel: ContaImovelAlert[];
} {
  const today = startOfDay(referenceDate || new Date());
  const antecedenciaPrep = Math.max(1, Number(config?.antecedenciaPreparoPrestacaoDias ?? 6));
  const antecedenciaEnvio = Math.max(1, Number(config?.antecedenciaEnvioInquilinoDias ?? 5));
  const antecedenciaContas = Math.max(1, Number(config?.antecedenciaContasDias ?? 6));

  const imoveisById: Record<string, any> = {};
  imoveis.forEach(im => {
    imoveisById[im.id] = im;
  });

  const proprietariosById: Record<string, any> = {};
  proprietarios.forEach(p => {
    proprietariosById[p.id] = p;
  });

  const inquilinosById: Record<string, any> = {};
  inquilinos.forEach(inq => {
    inquilinosById[inq.id] = inq;
  });

  const cobrancaByContratoMes: Record<string, any> = {};
  cobrancas.forEach(c => {
    const key = `${c.contratoId}__${c.mesReferencia}`;
    if (!cobrancaByContratoMes[key] || (!c.isComplementar && cobrancaByContratoMes[key].isComplementar)) {
      cobrancaByContratoMes[key] = c;
    }
  });

  const fechamentoById: Record<string, any> = {};
  fechamentos.forEach(f => {
    if (f.id) fechamentoById[f.id] = f;
  });

  const contratosAtivos = contratos.filter(c => c.status === 'Ativo');
  const contratoAtivoPorImovel: Record<string, any> = {};
  contratosAtivos.forEach(c => {
    if (c.imovelId && !contratoAtivoPorImovel[c.imovelId]) {
      contratoAtivoPorImovel[c.imovelId] = c;
    }
  });

  // 1. Lembretes de Preparo de Prestação de Contas (Inquilinos)
  const prestacoesPrep: PrestacaoPrepAlert[] = [];

  contratosAtivos.forEach(contrato => {
    const diaVenc = Number(contrato.diaVencimento) || 5;
    const dueDate = getRelevantMonthlyDueDate(today, diaVenc, antecedenciaPrep, 2);
    if (!dueDate) return;

    const mesReferencia = format(dueDate, 'MM/yyyy');
    const dataLimiteEnvio = subDays(dueDate, antecedenciaEnvio);
    const diasParaVencimento = differenceInDays(dueDate, today);
    const diasParaEnvioLimite = differenceInDays(dataLimiteEnvio, today);

    const cobranca = cobrancaByContratoMes[`${contrato.id}__${mesReferencia}`];
    let cobrancaStatus: PrestacaoPrepAlert['cobrancaStatus'] = 'nao_gerada';
    if (cobranca) {
      if (cobranca.whatsappEnviado || cobranca.status === 'Pago') {
        cobrancaStatus = 'enviada';
      } else if (cobranca.boletoAnexadoNome) {
        cobrancaStatus = 'pronta_para_envio';
      } else {
        cobrancaStatus = 'aguardando_boleto';
      }
    }

    const imovel = imoveisById[contrato.imovelId];
    const inquilino = inquilinosById[contrato.inquilinoId];
    const proprietario = proprietariosById[contrato.proprietarioId];

    prestacoesPrep.push({
      id: `prep_${contrato.id}_${mesReferencia}`,
      contratoId: contrato.id,
      contratoCodigo: contrato.codigo || '—',
      imovelId: contrato.imovelId,
      imovelEndereco: imovel?.endereco || 'Imóvel não encontrado',
      imovelCondominio: imovel?.nomeCondominio || imovel?.condominio,
      inquilinoId: contrato.inquilinoId,
      inquilinoNome: inquilino?.nome || 'Inquilino não encontrado',
      proprietarioNome: proprietario?.nome || 'Proprietário',
      diaVencimento: diaVenc,
      dataVencimento: dueDate,
      dataLimiteEnvio,
      diasParaVencimento,
      diasParaEnvioLimite,
      mesReferencia,
      cobrancaId: cobranca?.id,
      cobrancaStatus,
      valorAluguel: Number(contrato.valorAluguel) || 0,
      concluido: cobrancaStatus === 'enviada',
    });
  });

  prestacoesPrep.sort((a, b) => {
    if (a.concluido !== b.concluido) return a.concluido ? 1 : -1;
    return a.diasParaVencimento - b.diasParaVencimento;
  });

  // 2. Alertas de Pagamento de Condomínio e IPTU (Imóvel / Proprietário)
  const contasImovel: ContaImovelAlert[] = [];

  imoveis.forEach(imovel => {
    if (imovel.status === 'Inativo') return;
    const contrato = contratoAtivoPorImovel[imovel.id];
    const proprietario = proprietariosById[imovel.proprietarioId];

    // Condomínio pago pela administração
    if (imovel.condominioPagoPelaAdm && Number(imovel.diaVencimentoCondominio) >= 1) {
      const dueDate = getRelevantMonthlyDueDate(
        today,
        Number(imovel.diaVencimentoCondominio),
        antecedenciaContas,
        3
      );
      if (dueDate) {
        const mesStr = String(dueDate.getMonth() + 1).padStart(2, '0');
        const anoNum = dueDate.getFullYear();
        const mesReferencia = `${mesStr}/${anoNum}`;
        const fechamentoDocId = contrato
          ? `${contrato.id}_${mesStr}_${anoNum}`
          : `imovel_${imovel.id}_${mesStr}_${anoNum}`;
        const fechamento = fechamentoById[fechamentoDocId];
        const pago = Boolean(
          fechamento?.passo5_condominio_pago ?? fechamento?.passo5_pagar_condominio_iptu
        );

        contasImovel.push({
          id: `cond_${imovel.id}_${mesReferencia}`,
          tipoConta: 'Condomínio',
          imovelId: imovel.id,
          imovelCodigo: imovel.codigo || '—',
          imovelEndereco: imovel.endereco || 'Endereço não cadastrado',
          imovelCondominio: imovel.nomeCondominio || imovel.condominio,
          contratoId: contrato?.id,
          contratoCodigo: contrato?.codigo,
          proprietarioId: imovel.proprietarioId,
          proprietarioNome: proprietario?.nome || 'Proprietário',
          diaVencimento: Number(imovel.diaVencimentoCondominio),
          dataVencimento: dueDate,
          diasParaVencimento: differenceInDays(dueDate, today),
          mesReferencia,
          valor: Number(imovel.valorCondominio) || 0,
          pago,
          fechamentoDocId,
          fechamentoField: 'passo5_condominio_pago',
        });
      }
    }

    // IPTU pago pela administração
    if (imovel.iptuPagoPelaAdm && Number(imovel.diaVencimentoIptu) >= 1) {
      const dueDate = getRelevantMonthlyDueDate(
        today,
        Number(imovel.diaVencimentoIptu),
        antecedenciaContas,
        3
      );
      if (dueDate) {
        const targetMonth = dueDate.getMonth() + 1;
        const schedule = isMonthInIptuSchedule(
          targetMonth,
          imovel.iptuMesInicio,
          imovel.iptuNumParcelas
        );
        if (schedule.active) {
          const mesStr = String(targetMonth).padStart(2, '0');
          const anoNum = dueDate.getFullYear();
          const mesReferencia = `${mesStr}/${anoNum}`;
          const fechamentoDocId = contrato
            ? `${contrato.id}_${mesStr}_${anoNum}`
            : `imovel_${imovel.id}_${mesStr}_${anoNum}`;
          const fechamento = fechamentoById[fechamentoDocId];
          const pago = Boolean(
            fechamento?.passo5_iptu_pago ?? fechamento?.passo5_pagar_condominio_iptu
          );

          contasImovel.push({
            id: `iptu_${imovel.id}_${mesReferencia}`,
            tipoConta: 'IPTU',
            imovelId: imovel.id,
            imovelCodigo: imovel.codigo || '—',
            imovelEndereco: imovel.endereco || 'Endereço não cadastrado',
            imovelCondominio: imovel.nomeCondominio || imovel.condominio,
            contratoId: contrato?.id,
            contratoCodigo: contrato?.codigo,
            proprietarioId: imovel.proprietarioId,
            proprietarioNome: proprietario?.nome || 'Proprietário',
            diaVencimento: Number(imovel.diaVencimentoIptu),
            dataVencimento: dueDate,
            diasParaVencimento: differenceInDays(dueDate, today),
            mesReferencia,
            valor: Number(imovel.valorIptu) || 0,
            parcelaInfo: `Parcela ${schedule.parcelaNum}/${schedule.totalParcelas}`,
            pago,
            fechamentoDocId,
            fechamentoField: 'passo5_iptu_pago',
          });
        }
      }
    }
  });

  contasImovel.sort((a, b) => {
    if (a.pago !== b.pago) return a.pago ? 1 : -1;
    return a.diasParaVencimento - b.diasParaVencimento;
  });

  return { prestacoesPrep, contasImovel };
}

export function getGreetingByHour(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
}

export function buildAdminWhatsAppAlertMessage(params: {
  adminNome: string;
  prestacoesPendentes: PrestacaoPrepAlert[];
  contasPendentes: ContaImovelAlert[];
  antecedenciaEnvioDias?: number;
}): string {
  const greeting = getGreetingByHour();
  const nome = (params.adminNome || 'Administrador').trim();
  const envDias = params.antecedenciaEnvioDias ?? 5;

  const lines: string[] = [
    `${greeting}, ${nome}! 👋`,
    '',
    `Segue o *Resumo Operacional de Alertas* da Morada Urbana (${format(new Date(), 'dd/MM/yyyy')}):`,
  ];

  if (params.prestacoesPendentes.length > 0) {
    lines.push('');
    lines.push(`📄 *PRESTAÇÃO DE CONTAS — INQUILINOS (${params.prestacoesPendentes.length})*`);
    lines.push(`_(Lembrete de preparo para envio com ${envDias} dias de antecedência)_`);

    params.prestacoesPendentes.forEach(item => {
      const statusTexto =
        item.cobrancaStatus === 'nao_gerada'
          ? 'Cobrança não gerada'
          : item.cobrancaStatus === 'aguardando_boleto'
          ? 'Aguardando boleto'
          : 'Pronta para envio';

      const prazoTexto =
        item.diasParaEnvioLimite < 0
          ? `ATRASADO (${Math.abs(item.diasParaEnvioLimite)}d do prazo)`
          : item.diasParaEnvioLimite === 0
          ? 'ENVIAR HOJE'
          : `Enviar em ${format(item.dataLimiteEnvio, 'dd/MM')}`;

      lines.push(
        `• *${item.contratoCodigo}* — ${item.inquilinoNome}\n` +
          `  🏠 ${item.imovelEndereco}\n` +
          `  📅 Venc. aluguel: ${format(item.dataVencimento, 'dd/MM/yyyy')} • ⏰ ${prazoTexto} • _${statusTexto}_`
      );
    });
  }

  if (params.contasPendentes.length > 0) {
    lines.push('');
    lines.push(`🏢 *CONTAS A PAGAR — CONDOMÍNIO E IPTU (${params.contasPendentes.length})*`);

    params.contasPendentes.forEach(item => {
      const urgencia =
        item.diasParaVencimento < 0
          ? `VENCIDO há ${Math.abs(item.diasParaVencimento)}d`
          : item.diasParaVencimento === 0
          ? 'VENCE HOJE'
          : `Vence em ${item.diasParaVencimento}d`;

      const valorTxt = item.valor > 0 ? ` • ${formatBRL(item.valor)}` : '';
      const parcelaTxt = item.parcelaInfo ? ` (${item.parcelaInfo})` : '';

      lines.push(
        `• *${item.tipoConta}*${parcelaTxt}${valorTxt}\n` +
          `  🏠 ${item.imovelEndereco} (Prop.: ${item.proprietarioNome})\n` +
          `  📅 Vencimento: ${format(item.dataVencimento, 'dd/MM/yyyy')} (${urgencia})`
      );
    });
  }

  lines.push('');
  lines.push('Acesse a aba *Gestão de Alertas* ou *Financeiro* para concluir as pendências. 🤝');

  return lines.join('\n');
}

export async function dispatchAdminWhatsAppAlert(params: {
  adminNome: string;
  adminWhatsapp: string;
  message: string;
  resumoItens: string[];
  markDailySent?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    return { success: false, error: 'Sessão não autenticada.' };
  }

  const nowIso = new Date().toISOString();
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const operadorEmail = auth.currentUser?.email || 'sistema';

  try {
    const response = await fetch('/api/whatsapp/send-admin-alert', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        phone: params.adminWhatsapp,
        message: params.message,
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const errorMsg = data?.error || `Falha HTTP ${response.status} ao enviar lembrete.`;
      await addDoc(collection(db, 'notificacoes_enviadas'), {
        tipo: 'whatsapp_alerta_admin',
        status: 'erro',
        mesReferencia: format(new Date(), 'MM/yyyy'),
        destinatarioNome: params.adminNome || 'Administrador',
        destinatarioNumero: params.adminWhatsapp,
        arquivosEnviados: params.resumoItens,
        erroMensagem: errorMsg,
        enviadoEm: nowIso,
        enviadoPor: operadorEmail,
      }).catch(() => {});
      return { success: false, error: errorMsg };
    }

    await addDoc(collection(db, 'notificacoes_enviadas'), {
      tipo: 'whatsapp_alerta_admin',
      status: 'sucesso',
      mesReferencia: format(new Date(), 'MM/yyyy'),
      destinatarioNome: params.adminNome || 'Administrador',
      destinatarioNumero: data?.phone || params.adminWhatsapp,
      arquivosEnviados: params.resumoItens,
      enviadoEm: nowIso,
      enviadoPor: operadorEmail,
    }).catch(() => {});

    if (params.markDailySent) {
      await setDoc(
        doc(db, 'configuracoes_sistema', ADMIN_ALERT_CONFIG_DOC_ID),
        {
          ultimoDisparoData: todayStr,
          ultimoDisparoEm: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    }

    return { success: true };
  } catch (err: any) {
    const msg = err?.message || 'Erro de comunicação ao enviar alerta via WhatsApp.';
    return { success: false, error: msg };
  }
}

export async function triggerAutoDailyAdminAlertsIfDue(): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const { getDoc, getDocs, query: fsQuery, where: fsWhere } = await import('firebase/firestore');
    const cfgSnap = await getDoc(doc(db, 'configuracoes_sistema', ADMIN_ALERT_CONFIG_DOC_ID));
    if (!cfgSnap.exists()) return;

    const cfg = { ...DEFAULT_ADMIN_ALERT_CONFIG, ...(cfgSnap.data() as Partial<AdminAlertConfig>) };
    if (!cfg.autoDisparoAoAcessar || !cfg.adminWhatsapp.trim()) return;

    const todayStr = format(new Date(), 'yyyy-MM-dd');
    if (cfg.ultimoDisparoData === todayStr) return;

    const [contratosSnap, imoveisSnap, propsSnap, inqsSnap, cobrancasSnap, fechamentosSnap] =
      await Promise.all([
        getDocs(fsQuery(collection(db, 'contratos'), fsWhere('status', '==', 'Ativo'))),
        getDocs(collection(db, 'imoveis')),
        getDocs(collection(db, 'proprietarios')),
        getDocs(collection(db, 'inquilinos')),
        getDocs(collection(db, 'cobrancas')),
        getDocs(collection(db, 'fechamentos_mensais')),
      ]);

    const { prestacoesPrep, contasImovel } = buildOperationalAlerts({
      contratos: contratosSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      imoveis: imoveisSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      proprietarios: propsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      inquilinos: inqsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      cobrancas: cobrancasSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      fechamentos: fechamentosSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      config: cfg,
    });

    const prestacoesPendentes = prestacoesPrep.filter(p => !p.concluido);
    const contasPendentes = contasImovel.filter(c => !c.pago);

    if (prestacoesPendentes.length === 0 && contasPendentes.length === 0) {
      return;
    }

    const message = buildAdminWhatsAppAlertMessage({
      adminNome: cfg.adminNome,
      prestacoesPendentes,
      contasPendentes,
      antecedenciaEnvioDias: cfg.antecedenciaEnvioInquilinoDias,
    });

    const resumoItens = [
      ...prestacoesPendentes.map(p => `Prestação ${p.contratoCodigo} (Venc. ${format(p.dataVencimento, 'dd/MM')})`),
      ...contasPendentes.map(c => `${c.tipoConta} ${c.imovelCodigo} (Venc. ${format(c.dataVencimento, 'dd/MM')})`),
    ];

    await dispatchAdminWhatsAppAlert({
      adminNome: cfg.adminNome,
      adminWhatsapp: cfg.adminWhatsapp,
      message,
      resumoItens,
      markDailySent: true,
    });
  } catch (err) {
    console.warn('Falha silenciosa na checagem automática de alertas diários:', err);
  }
}

export async function syncBackendSchedulerWithData(params: {
  contratos: any[];
  imoveis: any[];
  proprietarios: any[];
  inquilinos: any[];
  fechamentos: any[];
  adminConfig?: Partial<AdminAlertConfig>;
}) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return null;

  const imoveisById: Record<string, any> = {};
  params.imoveis.forEach(im => {
    imoveisById[im.id] = im;
  });

  const propsById: Record<string, any> = {};
  params.proprietarios.forEach(p => {
    propsById[p.id] = p;
  });

  const inqsById: Record<string, any> = {};
  params.inquilinos.forEach(i => {
    inqsById[i.id] = i;
  });

  const contratosAtivos = params.contratos.filter(c => c.status === 'Ativo');
  const contratoPorImovel: Record<string, any> = {};
  contratosAtivos.forEach(c => {
    if (c.imovelId && !contratoPorImovel[c.imovelId]) {
      contratoPorImovel[c.imovelId] = c;
    }
  });

  const syncedContratos = contratosAtivos.map(c => ({
    id: c.id,
    codigo: c.codigo || '—',
    imovelId: c.imovelId || '',
    imovelEndereco: imoveisById[c.imovelId]?.endereco || 'Imóvel não informado',
    proprietarioNome: propsById[c.proprietarioId]?.nome || 'Proprietário',
    inquilinoNome: inqsById[c.inquilinoId]?.nome || 'Inquilino',
    dataTermino: c.dataTermino || '',
    diaVencimento: Number(c.diaVencimento) || 5,
    valorAluguel: Number(c.valorAluguel) || 0,
  }));

  const syncedImoveis = params.imoveis
    .filter(im => im.status !== 'Inativo')
    .map(im => ({
      id: im.id,
      codigo: im.codigo || '—',
      endereco: im.endereco || 'Endereço não informado',
      proprietarioNome: propsById[im.proprietarioId]?.nome || 'Proprietário',
      valorCondominio: Number(im.valorCondominio) || 0,
      condominioPagoPelaAdm: Boolean(im.condominioPagoPelaAdm),
      diaVencimentoCondominio: im.diaVencimentoCondominio ? Number(im.diaVencimentoCondominio) : null,
      valorIptu: Number(im.valorIptu) || 0,
      iptuPagoPelaAdm: Boolean(im.iptuPagoPelaAdm),
      diaVencimentoIptu: im.diaVencimentoIptu ? Number(im.diaVencimentoIptu) : null,
      iptuMesInicio: Number(im.iptuMesInicio) || 2,
      iptuNumParcelas: Number(im.iptuNumParcelas) || 10,
    }));

  const paidBillKeys: string[] = [];
  const fechamentosById: Record<string, any> = {};
  params.fechamentos.forEach(f => {
    if (f.id) fechamentosById[f.id] = f;
  });

  // Extrai todas as contas marcadas como pagas em fechamentos_mensais
  params.fechamentos.forEach(f => {
    const mesRef = f.mesReferencia;
    if (!mesRef) return;

    if (f.imovelId) {
      if (f.passo5_condominio_pago ?? f.passo5_pagar_condominio_iptu) {
        paidBillKeys.push(`cond_${f.imovelId}_${mesRef}`);
      }
      if (f.passo5_iptu_pago ?? f.passo5_pagar_condominio_iptu) {
        paidBillKeys.push(`iptu_${f.imovelId}_${mesRef}`);
      }
    } else if (f.contratoId) {
      const contrato = params.contratos.find(c => c.id === f.contratoId);
      if (contrato?.imovelId) {
        if (f.passo5_condominio_pago ?? f.passo5_pagar_condominio_iptu) {
          paidBillKeys.push(`cond_${contrato.imovelId}_${mesRef}`);
        }
        if (f.passo5_iptu_pago ?? f.passo5_pagar_condominio_iptu) {
          paidBillKeys.push(`iptu_${contrato.imovelId}_${mesRef}`);
        }
      }
    }
  });

  const resp = await fetch('/api/scheduler/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      contratos: syncedContratos,
      imoveis: syncedImoveis,
      paidBillKeys: Array.from(new Set(paidBillKeys)),
      adminConfig: params.adminConfig
        ? {
            agendadorAtivo: params.adminConfig.agendadorAtivo,
            horarioDisparoDiario: params.adminConfig.horarioDisparoDiario,
            antecedenciaDias: params.adminConfig.antecedenciaBackendDias ?? 5,
            adminNome: params.adminConfig.adminNome,
            adminWhatsapp: params.adminConfig.adminWhatsapp,
          }
        : undefined,
    }),
  });

  if (!resp.ok) return null;
  return await resp.json().catch(() => null);
}

export async function syncBackendSchedulerFromFirestore(): Promise<any | null> {
  if (!auth.currentUser) return null;
  try {
    const { getDoc, getDocs, query: fsQuery, where: fsWhere } = await import('firebase/firestore');
    const [contratosSnap, imoveisSnap, propsSnap, inqsSnap, fechamentosSnap, cfgSnap] =
      await Promise.all([
        getDocs(fsQuery(collection(db, 'contratos'), fsWhere('status', '==', 'Ativo'))),
        getDocs(collection(db, 'imoveis')),
        getDocs(collection(db, 'proprietarios')),
        getDocs(collection(db, 'inquilinos')),
        getDocs(collection(db, 'fechamentos_mensais')),
        getDoc(doc(db, 'configuracoes_sistema', ADMIN_ALERT_CONFIG_DOC_ID)),
      ]);

    const adminConfig = cfgSnap.exists()
      ? { ...DEFAULT_ADMIN_ALERT_CONFIG, ...(cfgSnap.data() as Partial<AdminAlertConfig>) }
      : undefined;

    return await syncBackendSchedulerWithData({
      contratos: contratosSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      imoveis: imoveisSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      proprietarios: propsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      inquilinos: inqsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      fechamentos: fechamentosSnap.docs.map(d => ({ id: d.id, ...d.data() })),
      adminConfig,
    });
  } catch (err) {
    console.warn('Aviso ao sincronizar agendador backend:', err);
    return null;
  }
}

