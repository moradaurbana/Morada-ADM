import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const cron = require('node-cron') as typeof import('node-cron');
const webpush = require('web-push') as typeof import('web-push');

export interface SyncedContrato {
  id: string;
  codigo: string;
  imovelId: string;
  imovelEndereco: string;
  proprietarioNome: string;
  inquilinoNome: string;
  dataTermino: string;
  diaVencimento: number;
  valorAluguel: number;
}

export interface SyncedImovel {
  id: string;
  codigo: string;
  endereco: string;
  proprietarioNome: string;
  valorCondominio: number;
  condominioPagoPelaAdm: boolean;
  diaVencimentoCondominio: number | null;
  valorIptu: number;
  iptuPagoPelaAdm: boolean;
  diaVencimentoIptu: number | null;
  iptuMesInicio: number;
  iptuNumParcelas: number;
}

export interface SchedulerConfig {
  enabled: boolean;
  cronHour: number;
  cronMinute: number;
  timezone: string;
  antecedenciaDias: number;
  adminNome: string;
  adminWhatsapp: string;
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  expirationTime: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  userEmail: string;
  createdAt: string;
}

export interface PlatformNotification {
  id: string;
  title: string;
  body: string;
  category: 'contrato' | 'condominio' | 'iptu' | 'resumo';
  severity: 'urgente' | 'aviso';
  dueDateStr: string;
  entityCode?: string;
  route: string;
  createdAt: string;
  readBy: string[];
}

export interface SchedulerDueItem {
  dedupKey: string;
  category: 'contrato' | 'condominio' | 'iptu';
  entityId: string;
  entityCode: string;
  title: string;
  imovelEndereco: string;
  responsavelNome: string;
  dueDateStr: string;
  dueDateBr: string;
  diasRestantes: number;
  valor?: number;
  detalheExtra?: string;
}

export interface SchedulerRunLog {
  id: string;
  executedAt: string;
  origin: 'cron_diario' | 'manual';
  status: 'sucesso' | 'sem_pendencias' | 'erro';
  contratosCount: number;
  condominiosCount: number;
  iptusCount: number;
  pushSentCount: number;
  inAppCreatedCount: number;
  whatsappSent: boolean;
  whatsappError?: string;
  message?: string;
}

interface PersistedSchedulerState {
  config: SchedulerConfig;
  snapshot: {
    syncedAt: string | null;
    syncedBy: string | null;
    contratos: SyncedContrato[];
    imoveis: SyncedImovel[];
    paidBillKeys: string[];
  };
  pushSubscriptions: PushSubscriptionRecord[];
  notifications: PlatformNotification[];
  dispatchedKeys: Record<string, string>;
  lastRunAt: string | null;
  lastRunDate: string | null;
  lastRunOrigin: 'cron_diario' | 'manual' | null;
  executionLogs: SchedulerRunLog[];
}

export interface EvolutionResolver {
  ():
    | {
        configured: true;
        baseUrl: string;
        parsedUrl: URL;
        apiKey: string;
        instance: string;
      }
    | {
        configured: false;
        error: string;
      };
}

const DATA_DIR = path.resolve(process.cwd(), '.scheduler-data');
const STATE_FILE = path.resolve(DATA_DIR, 'scheduler-state.json');

const DEFAULT_CONFIG: SchedulerConfig = {
  enabled: true,
  cronHour: 8,
  cronMinute: 0,
  timezone: 'America/Sao_Paulo',
  antecedenciaDias: 5,
  adminNome: 'Administrador',
  adminWhatsapp: '',
};

const DEFAULT_STATE: PersistedSchedulerState = {
  config: { ...DEFAULT_CONFIG },
  snapshot: {
    syncedAt: null,
    syncedBy: null,
    contratos: [],
    imoveis: [],
    paidBillKeys: [],
  },
  pushSubscriptions: [],
  notifications: [],
  dispatchedKeys: {},
  lastRunAt: null,
  lastRunDate: null,
  lastRunOrigin: null,
  executionLogs: [],
};

function sanitizeString(val: unknown, maxLen = 250): string {
  return String(val ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeWhatsAppNumber(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (trimmed.endsWith('@g.us')) {
    return trimmed;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;
  const withCountry = (digits.length === 10 || digits.length === 11) ? `55${digits}` : digits;
  if (withCountry.length < 12 || withCountry.length > 15) return null;
  return withCountry;
}

function getZonedDateParts(date: Date, timeZone = 'America/Sao_Paulo') {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const map: Record<string, string> = {};
  parts.forEach((p) => {
    map[p.type] = p.value;
  });
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour === '24' ? '0' : map.hour);
  const minute = Number(map.minute);
  return {
    year,
    month,
    day,
    hour,
    minute,
    dateStr: `${map.year}-${map.month}-${map.day}`,
  };
}

function toUtcDayIndex(year: number, month1to12: number, day: number): number {
  return Math.floor(Date.UTC(year, month1to12 - 1, day) / 86400000);
}

function daysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

function formatBrDate(year: number, month1to12: number, day: number): string {
  return `${String(day).padStart(2, '0')}/${String(month1to12).padStart(2, '0')}/${year}`;
}

function formatIsoDate(year: number, month1to12: number, day: number): string {
  return `${year}-${String(month1to12).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseIsoYmd(raw?: string): { year: number; month: number; day: number } | null {
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year >= 2000 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return null;
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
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

function findMatchingMonthlyDueDate(
  todayParts: { year: number; month: number; day: number },
  targetDay: number,
  antecedenciaDias: number,
  maxPastDays = 1
): { year: number; month: number; day: number; diffDays: number } | null {
  const dayInt = Number(targetDay);
  if (!Number.isFinite(dayInt) || dayInt < 1 || dayInt > 31) return null;
  const todayIdx = toUtcDayIndex(todayParts.year, todayParts.month, todayParts.day);

  for (const offset of [-1, 0, 1]) {
    const d = new Date(Date.UTC(todayParts.year, todayParts.month - 1 + offset, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const clampedDay = Math.min(Math.max(1, Math.round(dayInt)), daysInMonth(y, m));
    const diffDays = toUtcDayIndex(y, m, clampedDay) - todayIdx;
    if (diffDays >= -maxPastDays && diffDays <= antecedenciaDias) {
      return { year: y, month: m, day: clampedDay, diffDays };
    }
  }
  return null;
}

export class BackendSchedulerService {
  private state: PersistedSchedulerState;
  private vapidKeys: { publicKey: string; privateKey: string; subject: string };
  private sseClients = new Set<{ id: string; userEmail: string; write: (chunk: string) => void }>();
  private cronTask: ReturnType<typeof cron.schedule> | null = null;
  private isRunningJob = false;
  private getEvolutionConfig: EvolutionResolver;

  constructor(getEvolutionConfig: EvolutionResolver) {
    this.getEvolutionConfig = getEvolutionConfig;
    this.state = this.loadState();

    const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
    const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
    const envSubject = (process.env.VAPID_SUBJECT || '').trim() || 'mailto:contato@moradaurbana.com.br';

    if (envPublic && envPrivate) {
      this.vapidKeys = { publicKey: envPublic, privateKey: envPrivate, subject: envSubject };
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY são obrigatórias em produção para manter assinaturas Web Push persistentes. Configure-as no .env.'
      );
    } else {
      console.warn(
        'Aviso: VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY ausentes. Usando chaves efêmeras apenas em desenvolvimento.'
      );
      const generated = webpush.generateVAPIDKeys();
      this.vapidKeys = {
        publicKey: generated.publicKey,
        privateKey: generated.privateKey,
        subject: envSubject,
      };
    }

    webpush.setVapidDetails(this.vapidKeys.subject, this.vapidKeys.publicKey, this.vapidKeys.privateKey);
  }

  private loadState(): PersistedSchedulerState {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (!fs.existsSync(STATE_FILE)) {
        return structuredClone(DEFAULT_STATE);
      }
      const raw = fs.readFileSync(STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        config: { ...DEFAULT_CONFIG, ...(parsed?.config || {}) },
        snapshot: {
          syncedAt: parsed?.snapshot?.syncedAt || null,
          syncedBy: parsed?.snapshot?.syncedBy || null,
          contratos: Array.isArray(parsed?.snapshot?.contratos) ? parsed.snapshot.contratos : [],
          imoveis: Array.isArray(parsed?.snapshot?.imoveis) ? parsed.snapshot.imoveis : [],
          paidBillKeys: Array.isArray(parsed?.snapshot?.paidBillKeys) ? parsed.snapshot.paidBillKeys : [],
        },
        pushSubscriptions: Array.isArray(parsed?.pushSubscriptions) ? parsed.pushSubscriptions : [],
        notifications: Array.isArray(parsed?.notifications) ? parsed.notifications : [],
        dispatchedKeys: parsed?.dispatchedKeys && typeof parsed.dispatchedKeys === 'object' ? parsed.dispatchedKeys : {},
        lastRunAt: parsed?.lastRunAt || null,
        lastRunDate: parsed?.lastRunDate || null,
        lastRunOrigin: parsed?.lastRunOrigin || null,
        executionLogs: Array.isArray(parsed?.executionLogs) ? parsed.executionLogs : [],
      };
    } catch (err) {
      console.error('Aviso ao carregar estado do agendador:', err);
      return structuredClone(DEFAULT_STATE);
    }
  }

  private saveState() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tempFile = `${STATE_FILE}.tmp`;
      fs.writeFileSync(tempFile, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tempFile, STATE_FILE);
    } catch (err) {
      console.error('Erro ao salvar estado do agendador:', err);
    }
  }

  public startCron() {
    if (this.cronTask) return;
    // Verifica a cada minuto usando o fuso America/Sao_Paulo para suportar alteração dinâmica de horário
    this.cronTask = cron.schedule('* * * * *', () => {
      void this.tick();
    });
    console.log(
      `Agendador diário iniciado (${String(this.state.config.cronHour).padStart(2, '0')}:${String(
        this.state.config.cronMinute
      ).padStart(2, '0')} ${this.state.config.timezone}, antecedência ${this.state.config.antecedenciaDias} dias).`
    );
  }

  private async tick() {
    if (!this.state.config.enabled) return;
    if (!this.state.snapshot.syncedAt) return;
    if (this.isRunningJob) return;

    const nowParts = getZonedDateParts(new Date(), this.state.config.timezone || 'America/Sao_Paulo');
    if (this.state.lastRunDate === nowParts.dateStr) return;

    const nowMinutes = nowParts.hour * 60 + nowParts.minute;
    const targetMinutes = this.state.config.cronHour * 60 + this.state.config.cronMinute;

    if (nowMinutes >= targetMinutes) {
      await this.runVerification('cron_diario', false);
    }
  }

  public getVapidPublicKey(): string {
    return this.vapidKeys.publicKey;
  }

  public registerSseClient(userEmail: string, write: (chunk: string) => void): () => void {
    const client = {
      id: crypto.randomUUID(),
      userEmail,
      write,
    };
    this.sseClients.add(client);
    return () => {
      this.sseClients.delete(client);
    };
  }

  private broadcastNotification(notification: PlatformNotification) {
    const payload = `event: notification\ndata: ${JSON.stringify(notification)}\n\n`;
    for (const client of this.sseClients) {
      try {
        client.write(payload);
      } catch {
        this.sseClients.delete(client);
      }
    }
  }

  public subscribePush(subscription: any, userEmail: string) {
    const endpoint = sanitizeString(subscription?.endpoint, 1200);
    const p256dh = sanitizeString(subscription?.keys?.p256dh, 400);
    const authKey = sanitizeString(subscription?.keys?.auth, 400);

    if (!endpoint || !p256dh || !authKey || !endpoint.startsWith('https://')) {
      throw new Error('Assinatura Push inválida.');
    }

    let parsedEndpoint: URL;
    try {
      parsedEndpoint = new URL(endpoint);
    } catch {
      throw new Error('URL de assinatura Push inválida.');
    }
    const host = parsedEndpoint.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const match172 = host.match(/^172\.(\d+)\.\d+\.\d+$/);
    const isPrivate172 = Boolean(match172 && Number(match172[1]) >= 16 && Number(match172[1]) <= 31);
    const isPrivateIpv6 =
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:') ||
      host.startsWith('::ffff:');
    if (
      parsedEndpoint.protocol !== 'https:' ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      isPrivateIpv6 ||
      isPrivate172 ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      throw new Error('Endpoint Push não permitido.');
    }

    const existingIdx = this.state.pushSubscriptions.findIndex((s) => s.endpoint === endpoint);
    const record: PushSubscriptionRecord = {
      id: existingIdx >= 0 ? this.state.pushSubscriptions[existingIdx].id : crypto.randomUUID(),
      endpoint,
      expirationTime: typeof subscription?.expirationTime === 'number' ? subscription.expirationTime : null,
      keys: { p256dh, auth: authKey },
      userEmail,
      createdAt: new Date().toISOString(),
    };

    if (existingIdx >= 0) {
      this.state.pushSubscriptions[existingIdx] = record;
    } else {
      this.state.pushSubscriptions.push(record);
    }
    this.saveState();
    return { totalSubscriptions: this.state.pushSubscriptions.length };
  }

  public unsubscribePush(endpoint: string, userEmail?: string, isAdmin = false) {
    const clean = sanitizeString(endpoint, 1200);
    const normalizedEmail = (userEmail || '').trim().toLowerCase();
    this.state.pushSubscriptions = this.state.pushSubscriptions.filter((s) => {
      if (s.endpoint !== clean) return true;
      if (isAdmin) return false;
      if (!normalizedEmail) return true;
      return (s.userEmail || '').trim().toLowerCase() !== normalizedEmail;
    });
    this.saveState();
    return { totalSubscriptions: this.state.pushSubscriptions.length };
  }

  public syncSnapshot(input: {
    userEmail: string;
    contratos?: any[];
    imoveis?: any[];
    paidBillKeys?: string[];
    adminConfig?: Partial<SchedulerConfig> & { horarioDisparoDiario?: string; agendadorAtivo?: boolean };
  }) {
    const contratos: SyncedContrato[] = Array.isArray(input.contratos)
      ? input.contratos.slice(0, 1000).map((c) => ({
          id: sanitizeString(c.id, 120),
          codigo: sanitizeString(c.codigo || '—', 60),
          imovelId: sanitizeString(c.imovelId, 120),
          imovelEndereco: sanitizeString(c.imovelEndereco || 'Imóvel não informado', 250),
          proprietarioNome: sanitizeString(c.proprietarioNome || 'Proprietário', 160),
          inquilinoNome: sanitizeString(c.inquilinoNome || 'Inquilino', 160),
          dataTermino: sanitizeString(c.dataTermino, 40),
          diaVencimento: Math.min(31, Math.max(1, Number(c.diaVencimento) || 5)),
          valorAluguel: Number(c.valorAluguel) || 0,
        }))
      : this.state.snapshot.contratos;

    const imoveis: SyncedImovel[] = Array.isArray(input.imoveis)
      ? input.imoveis.slice(0, 1000).map((im) => ({
          id: sanitizeString(im.id, 120),
          codigo: sanitizeString(im.codigo || '—', 60),
          endereco: sanitizeString(im.endereco || 'Endereço não informado', 250),
          proprietarioNome: sanitizeString(im.proprietarioNome || 'Proprietário', 160),
          valorCondominio: Number(im.valorCondominio) || 0,
          condominioPagoPelaAdm: Boolean(im.condominioPagoPelaAdm),
          diaVencimentoCondominio:
            im.diaVencimentoCondominio && Number(im.diaVencimentoCondominio) >= 1
              ? Math.min(31, Math.round(Number(im.diaVencimentoCondominio)))
              : null,
          valorIptu: Number(im.valorIptu) || 0,
          iptuPagoPelaAdm: Boolean(im.iptuPagoPelaAdm),
          diaVencimentoIptu:
            im.diaVencimentoIptu && Number(im.diaVencimentoIptu) >= 1
              ? Math.min(31, Math.round(Number(im.diaVencimentoIptu)))
              : null,
          iptuMesInicio: Math.min(12, Math.max(1, Number(im.iptuMesInicio) || 2)),
          iptuNumParcelas: Math.min(12, Math.max(1, Number(im.iptuNumParcelas) || 10)),
        }))
      : this.state.snapshot.imoveis;

    const paidBillKeys = Array.isArray(input.paidBillKeys)
      ? input.paidBillKeys.slice(0, 3000).map((k) => sanitizeString(k, 160))
      : this.state.snapshot.paidBillKeys;

    this.state.snapshot = {
      syncedAt: new Date().toISOString(),
      syncedBy: input.userEmail,
      contratos,
      imoveis,
      paidBillKeys,
    };

    if (input.adminConfig) {
      this.applyConfigUpdate(input.adminConfig);
    }

    this.saveState();
    return this.getStatus();
  }

  public applyConfigUpdate(patch: Partial<SchedulerConfig> & { horarioDisparoDiario?: string; agendadorAtivo?: boolean }) {
    if (typeof patch.enabled === 'boolean') {
      this.state.config.enabled = patch.enabled;
    } else if (typeof patch.agendadorAtivo === 'boolean') {
      this.state.config.enabled = patch.agendadorAtivo;
    }

    if (typeof patch.horarioDisparoDiario === 'string' && /^\d{2}:\d{2}$/.test(patch.horarioDisparoDiario.trim())) {
      const [hh, mm] = patch.horarioDisparoDiario.trim().split(':').map(Number);
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        this.state.config.cronHour = hh;
        this.state.config.cronMinute = mm;
      }
    }

    if (typeof patch.cronHour === 'number' && patch.cronHour >= 0 && patch.cronHour <= 23) {
      this.state.config.cronHour = Math.round(patch.cronHour);
    }
    if (typeof patch.cronMinute === 'number' && patch.cronMinute >= 0 && patch.cronMinute <= 59) {
      this.state.config.cronMinute = Math.round(patch.cronMinute);
    }
    if (typeof patch.antecedenciaDias === 'number' && patch.antecedenciaDias >= 1 && patch.antecedenciaDias <= 30) {
      this.state.config.antecedenciaDias = Math.round(patch.antecedenciaDias);
    }
    if (typeof patch.adminNome === 'string' && patch.adminNome.trim()) {
      this.state.config.adminNome = sanitizeString(patch.adminNome, 120);
    }
    if (typeof patch.adminWhatsapp === 'string') {
      this.state.config.adminWhatsapp = sanitizeString(patch.adminWhatsapp, 40);
    }

    this.saveState();
  }

  public evaluateDueItems(referenceDate = new Date()): SchedulerDueItem[] {
    const todayParts = getZonedDateParts(referenceDate, this.state.config.timezone || 'America/Sao_Paulo');
    const todayIdx = toUtcDayIndex(todayParts.year, todayParts.month, todayParts.day);
    const antecedencia = Math.max(1, Number(this.state.config.antecedenciaDias) || 5);
    const paidSet = new Set(this.state.snapshot.paidBillKeys);

    const items: SchedulerDueItem[] = [];

    // 1. Vencimento de Contratos (dataTermino nos próximos 5 dias)
    for (const c of this.state.snapshot.contratos) {
      const parsedEnd = parseIsoYmd(c.dataTermino);
      if (!parsedEnd) continue;
      const diffDays = toUtcDayIndex(parsedEnd.year, parsedEnd.month, parsedEnd.day) - todayIdx;
      if (diffDays >= -2 && diffDays <= antecedencia) {
        const dueIso = formatIsoDate(parsedEnd.year, parsedEnd.month, parsedEnd.day);
        items.push({
          dedupKey: `contrato_${c.id}_${dueIso}`,
          category: 'contrato',
          entityId: c.id,
          entityCode: c.codigo,
          title: `Contrato ${c.codigo} próximo do término`,
          imovelEndereco: c.imovelEndereco,
          responsavelNome: `Inquilino: ${c.inquilinoNome} | Prop.: ${c.proprietarioNome}`,
          dueDateStr: dueIso,
          dueDateBr: formatBrDate(parsedEnd.year, parsedEnd.month, parsedEnd.day),
          diasRestantes: diffDays,
          valor: c.valorAluguel,
        });
      }
    }

    // 2. Vencimento de Condomínios e IPTU (5 dias antes do vencimento mensal)
    for (const im of this.state.snapshot.imoveis) {
      if (im.condominioPagoPelaAdm && im.diaVencimentoCondominio) {
        const match = findMatchingMonthlyDueDate(todayParts, im.diaVencimentoCondominio, antecedencia, 1);
        if (match) {
          const mesRef = `${String(match.month).padStart(2, '0')}/${match.year}`;
          if (!paidSet.has(`cond_${im.id}_${mesRef}`)) {
            const dueIso = formatIsoDate(match.year, match.month, match.day);
            items.push({
              dedupKey: `condominio_${im.id}_${dueIso}`,
              category: 'condominio',
              entityId: im.id,
              entityCode: im.codigo,
              title: `Condomínio ${im.codigo} a vencer`,
              imovelEndereco: im.endereco,
              responsavelNome: `Proprietário: ${im.proprietarioNome}`,
              dueDateStr: dueIso,
              dueDateBr: formatBrDate(match.year, match.month, match.day),
              diasRestantes: match.diffDays,
              valor: im.valorCondominio,
            });
          }
        }
      }

      if (im.iptuPagoPelaAdm && im.diaVencimentoIptu) {
        const match = findMatchingMonthlyDueDate(todayParts, im.diaVencimentoIptu, antecedencia, 1);
        if (match) {
          const schedule = isMonthInIptuSchedule(match.month, im.iptuMesInicio, im.iptuNumParcelas);
          const mesRef = `${String(match.month).padStart(2, '0')}/${match.year}`;
          if (schedule.active && !paidSet.has(`iptu_${im.id}_${mesRef}`)) {
            const dueIso = formatIsoDate(match.year, match.month, match.day);
            items.push({
              dedupKey: `iptu_${im.id}_${dueIso}`,
              category: 'iptu',
              entityId: im.id,
              entityCode: im.codigo,
              title: `IPTU ${im.codigo} a vencer`,
              imovelEndereco: im.endereco,
              responsavelNome: `Proprietário: ${im.proprietarioNome}`,
              dueDateStr: dueIso,
              dueDateBr: formatBrDate(match.year, match.month, match.day),
              diasRestantes: match.diffDays,
              valor: im.valorIptu,
              detalheExtra: `Parcela ${schedule.parcelaNum}/${schedule.totalParcelas}`,
            });
          }
        }
      }
    }

    items.sort((a, b) => a.diasRestantes - b.diasRestantes);
    return items;
  }

  private buildWhatsAppSummaryMessage(items: SchedulerDueItem[], todayBr: string): string {
    const nowParts = getZonedDateParts(new Date(), this.state.config.timezone || 'America/Sao_Paulo');
    const greeting =
      nowParts.hour >= 5 && nowParts.hour < 12
        ? 'Bom dia'
        : nowParts.hour >= 12 && nowParts.hour < 18
        ? 'Boa tarde'
        : 'Boa noite';

    const formatBRL = (v?: number) =>
      v && v > 0
        ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v)
        : '';

    const urgencia = (dias: number) =>
      dias < 0 ? `VENCIDO há ${Math.abs(dias)}d` : dias === 0 ? 'VENCE HOJE' : `vence em ${dias} dia(s)`;

    const contratos = items.filter((i) => i.category === 'contrato');
    const condominios = items.filter((i) => i.category === 'condominio');
    const iptus = items.filter((i) => i.category === 'iptu');

    const lines: string[] = [
      `${greeting}, ${this.state.config.adminNome || 'Administrador'}! 👋`,
      '',
      `Compartilho a listagem de *boletos e prestações de contas* com vencimento próximo (${todayBr}):`,
    ];

    if (condominios.length > 0) {
      lines.push('');
      lines.push(`🏢 *Condomínios a Vencer (${condominios.length})*`);
      condominios.forEach((c) => {
        const val = formatBRL(c.valor);
        lines.push(
          `• *${c.entityCode}* — ${c.imovelEndereco}${val ? ` — ${val}` : ''}\n` +
            `  📅 Vencimento: ${c.dueDateBr} (${urgencia(c.diasRestantes)})`
        );
      });
    }

    if (iptus.length > 0) {
      lines.push('');
      lines.push(`🏛️ *IPTU a Vencer (${iptus.length})*`);
      iptus.forEach((c) => {
        const val = formatBRL(c.valor);
        lines.push(
          `• *${c.entityCode}*${c.detalheExtra ? ` (${c.detalheExtra})` : ''} — ${c.imovelEndereco}${
            val ? ` — ${val}` : ''
          }\n` +
            `  📅 Vencimento: ${c.dueDateBr} (${urgencia(c.diasRestantes)})`
        );
      });
    }

    if (contratos.length > 0) {
      lines.push('');
      lines.push(`📄 *Prestações / Contratos Próximos (${contratos.length})*`);
      contratos.forEach((c) => {
        lines.push(
          `• *${c.entityCode}* — ${c.imovelEndereco}\n` +
            `  📅 Término/Prazo: ${c.dueDateBr} (${urgencia(c.diasRestantes)})`
        );
      });
    }

    lines.push('');
    lines.push('Qualquer dúvida sobre os lançamentos, estou à disposição! 🤝');
    return lines.join('\n');
  }

  public async runVerification(origin: 'cron_diario' | 'manual', forceDispatch = false): Promise<SchedulerRunLog> {
    if (this.isRunningJob) {
      throw new Error('Já existe uma verificação em andamento.');
    }
    this.isRunningJob = true;

    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const nowParts = getZonedDateParts(now, this.state.config.timezone || 'America/Sao_Paulo');
      const todayBr = formatBrDate(nowParts.year, nowParts.month, nowParts.day);

      const allDueItems = this.evaluateDueItems(now);
      const pendingItems = forceDispatch
        ? allDueItems
        : allDueItems.filter((item) => this.state.dispatchedKeys[item.dedupKey] !== nowParts.dateStr);

      const contratosCount = pendingItems.filter((i) => i.category === 'contrato').length;
      const condominiosCount = pendingItems.filter((i) => i.category === 'condominio').length;
      const iptusCount = pendingItems.filter((i) => i.category === 'iptu').length;

      if (pendingItems.length === 0) {
        const logEntry: SchedulerRunLog = {
          id: crypto.randomUUID(),
          executedAt: nowIso,
          origin,
          status: 'sem_pendencias',
          contratosCount: 0,
          condominiosCount: 0,
          iptusCount: 0,
          pushSentCount: 0,
          inAppCreatedCount: 0,
          whatsappSent: false,
          message:
            allDueItems.length > 0
              ? `${allDueItems.length} alerta(s) já notificado(s) hoje.`
              : `Nenhum vencimento nos próximos ${this.state.config.antecedenciaDias} dias.`,
        };

        this.state.lastRunAt = nowIso;
        this.state.lastRunDate = nowParts.dateStr;
        this.state.lastRunOrigin = origin;
        this.state.executionLogs = [logEntry, ...this.state.executionLogs].slice(0, 30);
        this.saveState();
        return logEntry;
      }

      // 1. Gerar Notificações na Plataforma (In-App + SSE + Web Push)
      const createdNotifications: PlatformNotification[] = pendingItems.map((item) => {
        const urgTxt =
          item.diasRestantes < 0
            ? `Vencido há ${Math.abs(item.diasRestantes)} dia(s)`
            : item.diasRestantes === 0
            ? 'Vence HOJE'
            : `Vence em ${item.diasRestantes} dia(s)`;

        const valorTxt =
          item.valor && item.valor > 0
            ? ` • ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.valor)}`
            : '';

        return {
          id: crypto.randomUUID(),
          title: `${item.title} (${urgTxt})`,
          body: `${item.imovelEndereco} • Vencimento: ${item.dueDateBr}${valorTxt}`,
          category: item.category,
          severity: item.diasRestantes <= 1 ? 'urgente' : 'aviso',
          dueDateStr: item.dueDateStr,
          entityCode: item.entityCode,
          route: '/alertas',
          createdAt: nowIso,
          readBy: [],
        };
      });

      this.state.notifications = [...createdNotifications, ...this.state.notifications].slice(0, 100);
      createdNotifications.forEach((n) => this.broadcastNotification(n));

      // 2. Disparar Web Push para dispositivos inscritos
      let pushSentCount = 0;
      const summaryPushPayload = JSON.stringify({
        title: `Morada Urbana: ${pendingItems.length} vencimento(s) próximo(s)`,
        body: [
          contratosCount > 0 ? `${contratosCount} contrato(s)` : '',
          condominiosCount > 0 ? `${condominiosCount} condomínio(s)` : '',
          iptusCount > 0 ? `${iptusCount} IPTU(s)` : '',
        ]
          .filter(Boolean)
          .join(', '),
        url: '/#/alertas',
        tag: `morada-daily-${nowParts.dateStr}`,
      });

      const validSubscriptions: PushSubscriptionRecord[] = [];
      for (const sub of this.state.pushSubscriptions) {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              expirationTime: sub.expirationTime,
              keys: sub.keys,
            },
            summaryPushPayload
          );
          pushSentCount++;
          validSubscriptions.push(sub);
        } catch (pushErr: any) {
          const statusCode = pushErr?.statusCode;
          if (statusCode !== 404 && statusCode !== 410) {
            validSubscriptions.push(sub);
          }
        }
      }
      this.state.pushSubscriptions = validSubscriptions;

      // 3. Disparar WhatsApp via Evolution API para o Administrador
      let whatsappSent = false;
      let whatsappError: string | undefined;

      const normalizedPhone = normalizeWhatsAppNumber(this.state.config.adminWhatsapp);
      if (!normalizedPhone) {
        whatsappError = 'WhatsApp do administrador não configurado.';
      } else {
        const evoCfg = this.getEvolutionConfig();
        if (evoCfg.configured === false || !('baseUrl' in evoCfg)) {
          whatsappError = 'error' in evoCfg ? evoCfg.error : 'Evolution API não configurada.';
        } else {
          const textMessage = this.buildWhatsAppSummaryMessage(pendingItems, todayBr);
          const sendTextUrl = `${evoCfg.baseUrl}/message/sendText/${encodeURIComponent(evoCfg.instance)}`;
          try {
            const resp = await fetch(sendTextUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                apikey: evoCfg.apiKey,
              },
              body: JSON.stringify({
                number: normalizedPhone,
                text: textMessage,
              }),
              signal: AbortSignal.timeout(25000),
            });

            if (resp.ok) {
              whatsappSent = true;
            } else {
              whatsappError = `Evolution API HTTP ${resp.status}`;
            }
          } catch (err: any) {
            whatsappError = err?.message || 'Erro de rede ao acessar Evolution API.';
          }
        }
      }

      // Marca deduplicação diária para os itens notificados
      pendingItems.forEach((item) => {
        this.state.dispatchedKeys[item.dedupKey] = nowParts.dateStr;
      });

      // Limpa chaves antigas (> 35 dias)
      const cutoffDate = formatIsoDate(nowParts.year, nowParts.month, Math.max(1, nowParts.day));
      for (const [k, dStr] of Object.entries(this.state.dispatchedKeys)) {
        if (dStr < cutoffDate && dStr.slice(0, 7) !== cutoffDate.slice(0, 7)) {
          // Mantém mês atual e anterior por segurança
          const [y, m] = dStr.split('-').map(Number);
          if (y && m && toUtcDayIndex(nowParts.year, nowParts.month, nowParts.day) - toUtcDayIndex(y, m, 1) > 45) {
            delete this.state.dispatchedKeys[k];
          }
        }
      }

      const logEntry: SchedulerRunLog = {
        id: crypto.randomUUID(),
        executedAt: nowIso,
        origin,
        status: whatsappError && !whatsappSent && pushSentCount === 0 ? 'erro' : 'sucesso',
        contratosCount,
        condominiosCount,
        iptusCount,
        pushSentCount,
        inAppCreatedCount: createdNotifications.length,
        whatsappSent,
        whatsappError,
        message: `${pendingItems.length} alerta(s) processado(s) (${contratosCount} contrato(s), ${condominiosCount} condomínio(s), ${iptusCount} IPTU).`,
      };

      this.state.lastRunAt = nowIso;
      this.state.lastRunDate = nowParts.dateStr;
      this.state.lastRunOrigin = origin;
      this.state.executionLogs = [logEntry, ...this.state.executionLogs].slice(0, 30);
      this.saveState();
      return logEntry;
    } finally {
      this.isRunningJob = false;
    }
  }

  public getNotifications(userEmail: string) {
    return this.state.notifications.map((n) => ({
      ...n,
      read: n.readBy.includes(userEmail),
    }));
  }

  public markNotificationRead(id: string, userEmail: string) {
    const item = this.state.notifications.find((n) => n.id === id);
    if (item && !item.readBy.includes(userEmail)) {
      item.readBy.push(userEmail);
      this.saveState();
    }
    return true;
  }

  public markAllNotificationsRead(userEmail: string) {
    let changed = false;
    this.state.notifications.forEach((n) => {
      if (!n.readBy.includes(userEmail)) {
        n.readBy.push(userEmail);
        changed = true;
      }
    });
    if (changed) this.saveState();
    return true;
  }

  public getStatus() {
    const upcomingDueItems = this.evaluateDueItems(new Date());
    return {
      config: {
        ...this.state.config,
        horarioDisparoDiario: `${String(this.state.config.cronHour).padStart(2, '0')}:${String(
          this.state.config.cronMinute
        ).padStart(2, '0')}`,
      },
      snapshot: {
        syncedAt: this.state.snapshot.syncedAt,
        syncedBy: this.state.snapshot.syncedBy,
        contratosCount: this.state.snapshot.contratos.length,
        imoveisCount: this.state.snapshot.imoveis.length,
      },
      pushSubscriptionsCount: this.state.pushSubscriptions.length,
      upcomingDueItems,
      lastRunAt: this.state.lastRunAt,
      lastRunDate: this.state.lastRunDate,
      lastRunOrigin: this.state.lastRunOrigin,
      executionLogs: this.state.executionLogs,
    };
  }
}
