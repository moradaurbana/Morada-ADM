import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Firestore } from 'firebase-admin/firestore';
import type { Transporter } from 'nodemailer';
import { z } from 'zod';
import {
  DEFAULT_ONBOARDING_CHECKLISTS,
  ONBOARDING_ROUTE_REGISTRY,
  type ArquivoAnexado,
  type CreatedTokenResponseItem,
  type DocumentoRecebido,
  type OnboardingChecklistItem,
  type OnboardingTokenStatus,
  type OnboardingTokenView,
  type ParticipanteOnboarding,
  type PreCadastroDoc,
  type TipoFichaOnboarding,
} from '../src/types/onboarding';

const COLLECTION_TOKENS = 'onboarding_tokens';
const COLLECTION_CHECKLISTS = 'onboarding_checklists';
const COLLECTION_PRE_CADASTROS = 'pre_cadastros';

const ALLOWED_TIPOS: TipoFichaOnboarding[] = [
  'venda_comprador',
  'venda_vendedor',
  'locacao_locatario',
  'locacao_fiador',
  'locacao_proprietario',
];

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function getOnboardingConfig() {
  const cleanUrl = (v?: string) => (v || '').trim().replace(/\/+$/, '');
  const maxFileMb = Math.max(1, Math.min(25, Number(process.env.ONBOARDING_MAX_FILE_MB) || 10));
  const maxTotalMb = Math.max(maxFileMb, Math.min(60, Number(process.env.ONBOARDING_MAX_TOTAL_MB) || 30));
  const maxEmailAttachMb = Math.max(1, Math.min(25, Number(process.env.ONBOARDING_MAX_EMAIL_ATTACH_MB) || 12));
  const defaultTtlDays = Math.max(1, Math.min(90, Number(process.env.ONBOARDING_DEFAULT_TTL_DAYS) || 7));
  const uploadDir = path.resolve(
    (process.env.ONBOARDING_UPLOAD_DIR || '').trim() ||
      path.join(process.cwd(), 'data', 'onboarding-uploads')
  );

  return {
    publicBaseUrl: cleanUrl(process.env.PUBLIC_ONBOARDING_BASE_URL) || 'https://cadastro.moradaurbana.com.br',
    adminBaseUrl:
      cleanUrl(process.env.ADMIN_PANEL_URL) ||
      cleanUrl(process.env.APP_URL) ||
      'https://gestao.moradaurbana.com.br',
    emailTo:
      (process.env.ONBOARDING_EMAIL_TO || '').trim() ||
      (process.env.NOTIFICATION_EMAIL || '').trim() ||
      'contato@moradaurbana.com.br',
    uploadDir,
    maxFileBytes: maxFileMb * 1024 * 1024,
    maxTotalBytes: maxTotalMb * 1024 * 1024,
    maxEmailAttachBytes: maxEmailAttachMb * 1024 * 1024,
    maxFileMb,
    maxTotalMb,
    maxEmailAttachMb,
    defaultTtlDays,
  };
}

export function hashOnboardingToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateRawToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function isValidSafeId(id: string): boolean {
  return SAFE_ID_REGEX.test(id);
}

export function isTipoFicha(value: unknown): value is TipoFichaOnboarding {
  return typeof value === 'string' && ALLOWED_TIPOS.includes(value as TipoFichaOnboarding);
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeDownloadFilename(name: string, fallback: string): string {
  const cleaned = String(name || fallback)
    .replace(/[\r\n\\/:*?"<>|]/g, '_')
    .replace(/\.\./g, '_')
    .trim()
    .slice(0, 140);
  return cleaned || fallback;
}

export interface DetectedFileType {
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  ext: '.pdf' | '.jpg' | '.png' | '.webp';
}

export function detectFileTypeByMagicBytes(buffer: Buffer): DetectedFileType | null {
  if (!buffer || buffer.length < 12) return null;

  // PDF: %PDF-
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return { mimeType: 'application/pdf', ext: '.pdf' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: '.jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: '.png' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: '.webp' };
  }

  return null;
}

export function resolveSafeUploadPath(baseDir: string, preCadastroId: string, fileName: string): string | null {
  if (!isValidSafeId(preCadastroId)) return null;
  if (!/^[a-zA-Z0-9_-]{8,80}\.(pdf|jpg|png|webp)$/.test(fileName)) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, preCadastroId, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

// Rate limiter em memória (por IP e/ou chave)
export class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();

  check(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = this.hits.get(key) || [];
    const recent = prev.filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      this.hits.set(key, recent);
      return { allowed: false, retryAfterSec };
    }

    recent.push(now);
    this.hits.set(key, recent);

    if (this.hits.size > 5000) {
      for (const [k, list] of this.hits.entries()) {
        const filtered = list.filter((ts) => ts > cutoff);
        if (filtered.length === 0) this.hits.delete(k);
        else this.hits.set(k, filtered);
      }
    }

    return { allowed: true, retryAfterSec: 0 };
  }
}

function deriveTokenStatus(rawStatus: string, expiraEm: string): OnboardingTokenStatus {
  if (rawStatus === 'preenchido') return 'preenchido';
  if (rawStatus === 'revogado') return 'revogado';
  const expMs = Date.parse(expiraEm);
  if (!Number.isFinite(expMs) || Date.now() > expMs) return 'expirado';
  return 'pendente';
}

function onlyDigits(val: string): string {
  return String(val || '').replace(/\D/g, '');
}

function isValidCpfDigits(raw: string): boolean {
  const cpf = onlyDigits(raw);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(cpf[i]) * (10 - i);
  let r = (sum * 10) % 11;
  if (r === 10) r = 0;
  if (r !== Number(cpf[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(cpf[i]) * (11 - i);
  r = (sum * 10) % 11;
  if (r === 10) r = 0;
  return r === Number(cpf[10]);
}

const enderecoSchema = z.object({
  cep: z.string().trim().max(20).default(''),
  logradouro: z.string().trim().max(180).default(''),
  numero: z.string().trim().max(30).default(''),
  complemento: z.string().trim().max(120).default(''),
  bairro: z.string().trim().max(120).default(''),
  cidade: z.string().trim().max(120).default(''),
  estado: z.string().trim().max(2).default(''),
});

const dadosBancariosSchema = z
  .object({
    banco: z.string().trim().max(120).default(''),
    agencia: z.string().trim().max(40).default(''),
    conta: z.string().trim().max(60).default(''),
    tipoConta: z.string().trim().max(40).default(''),
    pix: z.string().trim().max(160).default(''),
  })
  .optional();

const participanteSchema = z.object({
  nomeCompleto: z.string().trim().min(3, 'Nome completo é obrigatório.').max(180),
  rg: z.string().trim().max(40).default(''),
  cpf: z
    .string()
    .trim()
    .refine((v) => isValidCpfDigits(v), 'CPF inválido.'),
  estadoCivil: z.string().trim().max(60).default(''),
  regimeCasamento: z.string().trim().max(100).default(''),
  profissao: z.string().trim().max(120).default(''),
  nacionalidade: z.string().trim().max(80).default('Brasileira'),
  telefoneResidencial: z.string().trim().max(30).default(''),
  telefoneComercial: z.string().trim().max(30).default(''),
  celularWhatsapp: z.string().trim().min(10, 'Celular/WhatsApp é obrigatório.').max(30),
  email: z.string().trim().email('E-mail inválido.').max(200),
  endereco: enderecoSchema,
  dadosBancarios: dadosBancariosSchema,
  usarMesmoEndereco: z.boolean().optional(),
});

const imovelInfoSchema = z
  .object({
    sqlIptu: z.string().trim().max(100).default(''),
    iptuExercicio: z.string().trim().max(20).default(''),
    matriculaNumero: z.string().trim().max(100).default(''),
    matriculaCartorio: z.string().trim().max(160).default(''),
  })
  .nullable()
  .optional();

const docTextoSchema = z.object({
  checklistItemId: z.string().trim().min(1).max(80),
  textoInformado: z.string().trim().max(500).default(''),
});

export const submitPayloadSchema = z.object({
  token: z.string().trim().min(20).max(128),
  tipoFicha: z.enum([
    'venda_comprador',
    'venda_vendedor',
    'locacao_locatario',
    'locacao_fiador',
    'locacao_proprietario',
  ]),
  website: z.string().max(200).optional(), // honeypot
  titular: participanteSchema,
  possuiSegundoParticipante: z.boolean().default(false),
  segundoParticipante: participanteSchema.nullable().optional(),
  imovelInfo: imovelInfoSchema,
  documentosTexto: z.array(docTextoSchema).max(40).default([]),
});

export const checklistItemSchema = z.object({
  id: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/),
  label: z.string().trim().min(2).max(160),
  placeholderTexto: z.string().trim().max(240).default(''),
  descricao: z.string().trim().max(320).default(''),
  obrigatorio: z.boolean(),
  ordem: z.number().int().min(0).max(999),
  ativo: z.boolean().default(true),
  exigeTexto: z.boolean().default(false),
  exigeArquivo: z.boolean().default(true),
});

export const createTokenSchema = z.object({
  modo: z.enum(['individual', 'par']).default('individual'),
  tipoFicha: z
    .enum([
      'venda_comprador',
      'venda_vendedor',
      'locacao_locatario',
      'locacao_fiador',
      'locacao_proprietario',
    ])
    .optional(),
  ttlDays: z.number().int().min(1).max(90).optional(),
  negocioId: z.string().trim().max(128).optional().nullable(),
  imovelId: z.string().trim().max(128).optional().nullable(),
  destinatarioNome: z.string().trim().max(160).optional().nullable(),
  destinatarioTelefone: z.string().trim().max(30).optional().nullable(),
  compradorNome: z.string().trim().max(160).optional().nullable(),
  compradorTelefone: z.string().trim().max(30).optional().nullable(),
  vendedorNome: z.string().trim().max(160).optional().nullable(),
  vendedorTelefone: z.string().trim().max(30).optional().nullable(),
  observacaoInterna: z.string().trim().max(500).optional().nullable(),
});

function formatEnderecoTexto(e: ParticipanteOnboarding['endereco']): string {
  return [
    [e.logradouro, e.numero].filter(Boolean).join(', '),
    e.complemento,
    e.bairro,
    [e.cidade, e.estado].filter(Boolean).join(' - '),
    e.cep ? `CEP ${e.cep}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

function formatDadosBancariosTexto(db?: ParticipanteOnboarding['dadosBancarios']): string {
  if (!db) return '';
  return [
    db.banco ? `Banco: ${db.banco}` : '',
    db.agencia ? `Ag: ${db.agencia}` : '',
    db.conta ? `Cc: ${db.conta}` : '',
    db.tipoConta ? `Tipo: ${db.tipoConta}` : '',
    db.pix ? `PIX: ${db.pix}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
}

function generateProtocolo(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `MU-${y}${m}${d}-${rand}`;
}

export class OnboardingService {
  constructor(
    private getDb: () => Firestore | null,
    private transporter: Transporter,
    private isSmtpConfigured: () => boolean
  ) {}

  private requireDb(): Firestore {
    const db = this.getDb();
    if (!db) {
      throw Object.assign(
        new Error('Banco de dados Firestore Admin não inicializado neste servidor.'),
        { status: 503 }
      );
    }
    return db;
  }

  async getChecklist(tipoFicha: TipoFichaOnboarding): Promise<OnboardingChecklistItem[]> {
    const db = this.requireDb();
    const docRef = db.collection(COLLECTION_CHECKLISTS).doc(tipoFicha);
    const snap = await docRef.get();

    if (!snap.exists) {
      const defaults = DEFAULT_ONBOARDING_CHECKLISTS[tipoFicha] || [];
      if (defaults.length > 0) {
        const nowIso = new Date().toISOString();
        await docRef.set({
          tipoFicha,
          itens: defaults,
          updatedAt: nowIso,
          updatedBy: 'system-seed',
        });
      }
      return defaults;
    }

    const data = snap.data() || {};
    const itens = Array.isArray(data.itens) ? (data.itens as OnboardingChecklistItem[]) : [];
    return itens.slice().sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
  }

  async listChecklists(): Promise<Record<TipoFichaOnboarding, OnboardingChecklistItem[]>> {
    const entries = await Promise.all(
      ALLOWED_TIPOS.map(async (tipo) => {
        const itens = await this.getChecklist(tipo);
        return [tipo, itens] as const;
      })
    );
    return Object.fromEntries(entries) as Record<TipoFichaOnboarding, OnboardingChecklistItem[]>;
  }

  async saveChecklist(
    tipoFicha: TipoFichaOnboarding,
    rawItems: unknown,
    updatedBy: string
  ): Promise<OnboardingChecklistItem[]> {
    const parsed = z.array(checklistItemSchema).max(30).safeParse(rawItems);
    if (!parsed.success) {
      throw Object.assign(new Error('Itens do checklist inválidos.'), { status: 400 });
    }

    // Garante IDs únicos
    const seenIds = new Set<string>();
    const normalized: OnboardingChecklistItem[] = parsed.data.map((item, idx) => {
      let id = item.id;
      if (seenIds.has(id)) {
        id = `${id}_${idx + 1}`;
      }
      seenIds.add(id);
      return { ...item, id, ordem: idx + 1 };
    });

    const db = this.requireDb();
    await db.collection(COLLECTION_CHECKLISTS).doc(tipoFicha).set({
      tipoFicha,
      itens: normalized,
      updatedAt: new Date().toISOString(),
      updatedBy,
    });
    return normalized;
  }

  async createTokens(
    rawBody: unknown,
    criadoPor: string
  ): Promise<{ tokens: CreatedTokenResponseItem[]; grupoVinculoId: string | null }> {
    const parsed = createTokenSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw Object.assign(new Error('Dados inválidos para gerar convite.'), { status: 400 });
    }

    const input = parsed.data;
    const cfg = getOnboardingConfig();
    const ttlDays = input.ttlDays || cfg.defaultTtlDays;
    const now = new Date();
    const expiraEm = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
    const negocioId = input.negocioId && isValidSafeId(input.negocioId) ? input.negocioId : null;
    const imovelId = input.imovelId && isValidSafeId(input.imovelId) ? input.imovelId : null;

    const db = this.requireDb();
    const created: CreatedTokenResponseItem[] = [];

    const createOne = async (params: {
      tipoFicha: TipoFichaOnboarding;
      grupoVinculoId: string | null;
      destinatarioNome: string | null;
      destinatarioTelefone: string | null;
    }) => {
      const route = ONBOARDING_ROUTE_REGISTRY[params.tipoFicha];
      if (!route || !route.ativo) {
        throw Object.assign(
          new Error(`O tipo de ficha "${params.tipoFicha}" ainda não está habilitado.`),
          { status: 400 }
        );
      }

      const rawToken = generateRawToken();
      const tokenHash = hashOnboardingToken(rawToken);
      const docRef = db.collection(COLLECTION_TOKENS).doc();

      await docRef.set({
        tokenHash,
        tipoFicha: params.tipoFicha,
        grupoVinculoId: params.grupoVinculoId,
        negocioId,
        imovelId,
        destinatarioNome: params.destinatarioNome || null,
        destinatarioTelefone: params.destinatarioTelefone || null,
        observacaoInterna: input.observacaoInterna || null,
        status: 'pendente',
        criadoPor,
        criadoEm: now.toISOString(),
        expiraEm,
        preenchidoEm: null,
        preCadastroId: null,
      });

      const url = `${cfg.publicBaseUrl}${route.path}?t=${encodeURIComponent(rawToken)}`;
      created.push({
        id: docRef.id,
        tipoFicha: params.tipoFicha,
        url,
        expiraEm,
        grupoVinculoId: params.grupoVinculoId,
        destinatarioNome: params.destinatarioNome || null,
        destinatarioTelefone: params.destinatarioTelefone || null,
      });
    };

    if (input.modo === 'par') {
      const grupoVinculoId = `grp_${crypto.randomBytes(6).toString('hex')}`;
      await createOne({
        tipoFicha: 'venda_comprador',
        grupoVinculoId,
        destinatarioNome: input.compradorNome || null,
        destinatarioTelefone: input.compradorTelefone || null,
      });
      await createOne({
        tipoFicha: 'venda_vendedor',
        grupoVinculoId,
        destinatarioNome: input.vendedorNome || null,
        destinatarioTelefone: input.vendedorTelefone || null,
      });
      return { tokens: created, grupoVinculoId };
    }

    if (!input.tipoFicha) {
      throw Object.assign(new Error('Selecione o tipo de ficha para gerar o link.'), { status: 400 });
    }

    await createOne({
      tipoFicha: input.tipoFicha,
      grupoVinculoId: null,
      destinatarioNome: input.destinatarioNome || null,
      destinatarioTelefone: input.destinatarioTelefone || null,
    });
    return { tokens: created, grupoVinculoId: null };
  }

  async listTokens(): Promise<OnboardingTokenView[]> {
    const db = this.requireDb();
    const snap = await db
      .collection(COLLECTION_TOKENS)
      .orderBy('criadoEm', 'desc')
      .limit(200)
      .get();

    return snap.docs.map((doc) => {
      const d = doc.data() || {};
      const rawStatus = (d.status || 'pendente') as 'pendente' | 'preenchido' | 'revogado';
      return {
        id: doc.id,
        tipoFicha: d.tipoFicha as TipoFichaOnboarding,
        grupoVinculoId: d.grupoVinculoId || null,
        negocioId: d.negocioId || null,
        imovelId: d.imovelId || null,
        destinatarioNome: d.destinatarioNome || null,
        destinatarioTelefone: d.destinatarioTelefone || null,
        observacaoInterna: d.observacaoInterna || null,
        rawStatus,
        status: deriveTokenStatus(rawStatus, String(d.expiraEm || '')),
        criadoPor: String(d.criadoPor || ''),
        criadoEm: String(d.criadoEm || ''),
        expiraEm: String(d.expiraEm || ''),
        preenchidoEm: d.preenchidoEm || null,
        preCadastroId: d.preCadastroId || null,
      };
    });
  }

  async revokeToken(tokenId: string, updatedBy: string): Promise<void> {
    if (!isValidSafeId(tokenId)) {
      throw Object.assign(new Error('ID de token inválido.'), { status: 400 });
    }
    const db = this.requireDb();
    const ref = db.collection(COLLECTION_TOKENS).doc(tokenId);
    const snap = await ref.get();
    if (!snap.exists) {
      throw Object.assign(new Error('Convite não encontrado.'), { status: 404 });
    }
    const data = snap.data() || {};
    if (data.status === 'preenchido') {
      throw Object.assign(new Error('Não é possível revogar um link já preenchido.'), { status: 409 });
    }
    await ref.update({
      status: 'revogado',
      revogadoEm: new Date().toISOString(),
      revogadoPor: updatedBy,
    });
  }

  async validatePublicToken(rawToken: string, expectedTipo?: string) {
    const token = String(rawToken || '').trim();
    if (token.length < 20 || token.length > 128) {
      return { valid: false as const, reason: 'invalid', message: 'Link inválido ou incompleto.' };
    }

    const db = this.requireDb();
    const tokenHash = hashOnboardingToken(token);
    const snap = await db
      .collection(COLLECTION_TOKENS)
      .where('tokenHash', '==', tokenHash)
      .limit(1)
      .get();

    if (snap.empty) {
      return { valid: false as const, reason: 'not_found', message: 'Link não encontrado ou inválido.' };
    }

    const doc = snap.docs[0];
    const data = doc.data() || {};
    const status = deriveTokenStatus(String(data.status || 'pendente'), String(data.expiraEm || ''));

    if (expectedTipo && data.tipoFicha !== expectedTipo) {
      return {
        valid: false as const,
        reason: 'type_mismatch',
        message: 'Este link não corresponde a este formulário.',
      };
    }

    const route = ONBOARDING_ROUTE_REGISTRY[data.tipoFicha as TipoFichaOnboarding];
    if (!route || !route.ativo) {
      return {
        valid: false as const,
        reason: 'inactive_type',
        message: 'Este tipo de ficha ainda não está disponível.',
      };
    }

    if (status === 'preenchido') {
      return {
        valid: false as const,
        reason: 'already_used',
        message: 'Esta ficha já foi preenchida e enviada. Caso precise atualizar algo, fale com nossa equipe.',
      };
    }
    if (status === 'revogado') {
      return {
        valid: false as const,
        reason: 'revoked',
        message: 'Este link foi desativado. Solicite um novo convite à Morada Urbana.',
      };
    }
    if (status === 'expirado') {
      return {
        valid: false as const,
        reason: 'expired',
        message: 'Este link expirou. Solicite um novo link pelo WhatsApp com a Morada Urbana.',
      };
    }

    const checklist = (await this.getChecklist(data.tipoFicha as TipoFichaOnboarding)).filter(
      (i) => i.ativo !== false
    );

    const cfg = getOnboardingConfig();
    return {
      valid: true as const,
      tipoFicha: data.tipoFicha as TipoFichaOnboarding,
      destinatarioNome: data.destinatarioNome ? String(data.destinatarioNome) : null,
      expiraEm: String(data.expiraEm || ''),
      checklist,
      limits: {
        maxFileMb: cfg.maxFileMb,
        maxTotalMb: cfg.maxTotalMb,
      },
    };
  }

  async submitPublicOnboarding(params: {
    rawPayloadJson: string;
    files: Express.Multer.File[];
  }): Promise<{ protocolo: string; recebidoEm: string; emailEnviado: boolean }> {
    const cfg = getOnboardingConfig();

    let rawObj: unknown;
    try {
      rawObj = JSON.parse(params.rawPayloadJson || '{}');
    } catch {
      throw Object.assign(new Error('Dados do formulário em formato inválido.'), { status: 400 });
    }

    const parsed = submitPayloadSchema.safeParse(rawObj);
    if (!parsed.success) {
      const firstErr = parsed.error.issues[0]?.message || 'Verifique os campos obrigatórios.';
      throw Object.assign(new Error(firstErr), { status: 400 });
    }

    const payload = parsed.data;

    // Honeypot anti-bot
    if (payload.website && payload.website.trim().length > 0) {
      throw Object.assign(new Error('Envio bloqueado.'), { status: 400 });
    }

    const route = ONBOARDING_ROUTE_REGISTRY[payload.tipoFicha];
    if (!route || !route.ativo) {
      throw Object.assign(new Error('Tipo de ficha indisponível.'), { status: 400 });
    }

    if (payload.possuiSegundoParticipante && !payload.segundoParticipante) {
      throw Object.assign(
        new Error(`Preencha os dados do ${route.papelSegundoParticipante}.`),
        { status: 400 }
      );
    }

    // Validação de arquivos (tamanho total + magic bytes)
    const files = params.files || [];
    if (files.length > 25) {
      throw Object.assign(new Error('Número máximo de arquivos excedido (25).'), { status: 400 });
    }

    let totalBytes = 0;
    const validatedFiles: Array<{
      file: Express.Multer.File;
      detected: DetectedFileType;
    }> = [];

    for (const file of files) {
      totalBytes += file.size;
      if (file.size <= 0) {
        throw Object.assign(new Error(`Arquivo vazio: ${file.originalname}`), { status: 400 });
      }
      if (file.size > cfg.maxFileBytes) {
        throw Object.assign(
          new Error(`O arquivo "${file.originalname}" excede o limite de ${cfg.maxFileMb} MB.`),
          { status: 400 }
        );
      }
      const detected = detectFileTypeByMagicBytes(file.buffer);
      if (!detected) {
        throw Object.assign(
          new Error(
            `Formato não suportado para "${file.originalname}". Envie apenas PDF, JPG, PNG ou WEBP.`
          ),
          { status: 400 }
        );
      }
      validatedFiles.push({ file, detected });
    }

    if (totalBytes > cfg.maxTotalBytes) {
      throw Object.assign(
        new Error(`O tamanho total dos anexos excede ${cfg.maxTotalMb} MB.`),
        { status: 400 }
      );
    }

    const db = this.requireDb();
    const tokenHash = hashOnboardingToken(payload.token);
    const tokenQuery = await db
      .collection(COLLECTION_TOKENS)
      .where('tokenHash', '==', tokenHash)
      .limit(1)
      .get();

    if (tokenQuery.empty) {
      throw Object.assign(new Error('Link inválido ou não encontrado.'), { status: 404 });
    }

    const tokenDocRef = tokenQuery.docs[0].ref;
    const checklist = (await this.getChecklist(payload.tipoFicha)).filter((i) => i.ativo !== false);

    // Mapeia textos e arquivos enviados
    const textoMap = new Map<string, string>();
    for (const item of payload.documentosTexto) {
      textoMap.set(item.checklistItemId, item.textoInformado);
    }

    const filesByField = new Map<string, typeof validatedFiles>();
    for (const entry of validatedFiles) {
      const list = filesByField.get(entry.file.fieldname) || [];
      list.push(entry);
      filesByField.set(entry.file.fieldname, list);
    }

    // Valida obrigatoriedade do checklist no servidor
    for (const item of checklist) {
      if (!item.obrigatorio) continue;
      const docFiles = filesByField.get(`doc_${item.id}`) || [];
      const docText = (textoMap.get(item.id) || '').trim();
      if (item.exigeArquivo && docFiles.length === 0) {
        throw Object.assign(
          new Error(`Anexe o documento obrigatório: ${item.label}.`),
          { status: 400 }
        );
      }
      if (item.exigeTexto && !docText) {
        throw Object.assign(
          new Error(`Preencha as informações obrigatórias de: ${item.label}.`),
          { status: 400 }
        );
      }
    }

    const preCadastroRef = db.collection(COLLECTION_PRE_CADASTROS).doc();
    const preCadastroId = preCadastroRef.id;
    const protocolo = generateProtocolo();
    const recebidoEm = new Date().toISOString();

    const targetDir = path.resolve(cfg.uploadDir, preCadastroId);
    if (!targetDir.startsWith(path.resolve(cfg.uploadDir) + path.sep)) {
      throw Object.assign(new Error('Erro ao preparar diretório de upload.'), { status: 500 });
    }

    const writtenPaths: string[] = [];
    const emailAttachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];

    const persistFile = (entry: { file: Express.Multer.File; detected: DetectedFileType }): ArquivoAnexado => {
      const fileId = `f_${crypto.randomBytes(8).toString('hex')}`;
      const storageKey = `${fileId}${entry.detected.ext}`;
      const fullPath = resolveSafeUploadPath(cfg.uploadDir, preCadastroId, storageKey);
      if (!fullPath) {
        throw Object.assign(new Error('Caminho de arquivo inválido.'), { status: 500 });
      }
      fs.mkdirSync(targetDir, { recursive: true, mode: 0o750 });
      fs.writeFileSync(fullPath, entry.file.buffer, { mode: 0o640 });
      writtenPaths.push(fullPath);

      const safeOriginal = sanitizeDownloadFilename(
        entry.file.originalname,
        `documento${entry.detected.ext}`
      );
      emailAttachments.push({
        filename: safeOriginal,
        content: entry.file.buffer,
        contentType: entry.detected.mimeType,
      });

      return {
        fileId,
        originalName: safeOriginal,
        mimeType: entry.detected.mimeType,
        sizeBytes: entry.file.size,
        storageKey,
      };
    };

    try {
      const documentos: DocumentoRecebido[] = checklist.map((item) => {
        const docFiles = (filesByField.get(`doc_${item.id}`) || []).map(persistFile);
        return {
          checklistItemId: item.id,
          label: item.label,
          textoInformado: (textoMap.get(item.id) || '').trim(),
          obrigatorio: item.obrigatorio,
          arquivos: docFiles,
        };
      });

      const outrosDocumentos: ArquivoAnexado[] = (filesByField.get('outros_documentos') || []).map(
        persistFile
      );

      let segundoParticipante: ParticipanteOnboarding | null = null;
      if (payload.possuiSegundoParticipante && payload.segundoParticipante) {
        segundoParticipante = {
          ...payload.segundoParticipante,
          endereco: payload.segundoParticipante.usarMesmoEndereco
            ? { ...payload.titular.endereco }
            : payload.segundoParticipante.endereco,
        };
      }

      // Transação atômica para evitar duplo envio com o mesmo token
      await db.runTransaction(async (tx) => {
        const freshTokenSnap = await tx.get(tokenDocRef);
        if (!freshTokenSnap.exists) {
          throw Object.assign(new Error('Convite não encontrado.'), { status: 404 });
        }
        const td = freshTokenSnap.data() || {};
        if (td.tipoFicha !== payload.tipoFicha) {
          throw Object.assign(new Error('Link incompatível com este formulário.'), { status: 400 });
        }
        const currentStatus = deriveTokenStatus(
          String(td.status || 'pendente'),
          String(td.expiraEm || '')
        );
        if (currentStatus !== 'pendente') {
          const msg =
            currentStatus === 'preenchido'
              ? 'Esta ficha já foi enviada anteriormente.'
              : currentStatus === 'revogado'
              ? 'Este link foi desativado.'
              : 'Este link expirou.';
          throw Object.assign(new Error(msg), { status: 409 });
        }

        const preCadastroData: Omit<PreCadastroDoc, 'id'> = {
          protocolo,
          tokenId: tokenDocRef.id,
          tipoFicha: payload.tipoFicha,
          grupoVinculoId: td.grupoVinculoId || null,
          negocioId: td.negocioId || null,
          imovelId: td.imovelId || null,
          status: 'novo',
          titular: payload.titular,
          possuiSegundoParticipante: Boolean(payload.possuiSegundoParticipante && segundoParticipante),
          segundoParticipante,
          imovelInfo: route.incluiImovel && payload.imovelInfo ? payload.imovelInfo : null,
          documentos,
          outrosDocumentos,
          emailNotificacao: { enviado: false },
          recebidoEm,
          revisadoEm: null,
          revisadoPor: null,
          motivoRejeicao: null,
        };

        tx.set(preCadastroRef, preCadastroData);
        tx.update(tokenDocRef, {
          status: 'preenchido',
          preenchidoEm: recebidoEm,
          preCadastroId,
        });
      });
    } catch (err) {
      // Remove arquivos gravados caso a transação falhe (sem lixo/PII órfã em disco)
      for (const p of writtenPaths) {
        try {
          fs.unlinkSync(p);
        } catch {
          // ignore
        }
      }
      try {
        if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length === 0) {
          fs.rmdirSync(targetDir);
        }
      } catch {
        // ignore
      }
      throw err;
    }

    // Disparo de e-mail para contato@moradaurbana.com.br (falha não desfaz o pré-cadastro)
    let emailEnviado = false;
    let emailModo: 'anexos' | 'links' = 'links';
    let emailErro: string | undefined;

    if (this.isSmtpConfigured()) {
      try {
        const shouldAttach = totalBytes > 0 && totalBytes <= cfg.maxEmailAttachBytes;
        emailModo = shouldAttach ? 'anexos' : 'links';

        const panelUrl = `${cfg.adminBaseUrl}/#/onboarding`;
        const dataFmt = new Date(recebidoEm).toLocaleString('pt-BR', {
          timeZone: 'America/Sao_Paulo',
        });

        const docsRows = [
          ...payload.documentosTexto.map((d) => {
            const label = checklist.find((i) => i.id === d.checklistItemId)?.label || d.checklistItemId;
            return `<li><strong>${escapeHtml(label)}</strong>${
              d.textoInformado ? `: ${escapeHtml(d.textoInformado)}` : ''
            }</li>`;
          }),
        ].join('');

        const bankText = formatDadosBancariosTexto(payload.titular.dadosBancarios);
        const imovelBlock =
          route.incluiImovel && payload.imovelInfo
            ? `<h3 style="color:#1E2732;margin:16px 0 6px">Dados do Imóvel</h3>
               <p style="margin:0;font-size:14px;color:#334155">
                 SQL/IPTU: ${escapeHtml(payload.imovelInfo.sqlIptu || '—')} (Exercício: ${escapeHtml(payload.imovelInfo.iptuExercicio || '—')})<br/>
                 Matrícula: ${escapeHtml(payload.imovelInfo.matriculaNumero || '—')} — Cartório: ${escapeHtml(payload.imovelInfo.matriculaCartorio || '—')}
               </p>`
            : '';

        const secondBlock = payload.possuiSegundoParticipante && payload.segundoParticipante
          ? `<h3 style="color:#1E2732;margin:16px 0 6px">${escapeHtml(route.papelSegundoParticipante)}</h3>
             <p style="margin:0;font-size:14px;color:#334155">
               Nome: ${escapeHtml(payload.segundoParticipante.nomeCompleto)}<br/>
               CPF: ${escapeHtml(payload.segundoParticipante.cpf)} · RG: ${escapeHtml(payload.segundoParticipante.rg || '—')}<br/>
               Celular/WhatsApp: ${escapeHtml(payload.segundoParticipante.celularWhatsapp)} · E-mail: ${escapeHtml(payload.segundoParticipante.email)}
             </p>`
          : '';

        const attachNotice =
          files.length === 0
            ? '<p style="color:#64748b;font-size:13px">Nenhum arquivo anexado.</p>'
            : shouldAttach
            ? `<p style="color:#15803d;font-size:13px"><strong>${files.length} arquivo(s)</strong> anexado(s) diretamente neste e-mail (${(totalBytes / (1024 * 1024)).toFixed(2)} MB).</p>`
            : `<p style="color:#b45309;font-size:13px">Os <strong>${files.length} arquivo(s)</strong> totalizam ${(totalBytes / (1024 * 1024)).toFixed(2)} MB (acima do limite de ${cfg.maxEmailAttachMb} MB para anexo direto). Baixe todos com segurança no painel interno.</p>`;

        const html = `
          <div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;color:#1E2732">
            <div style="background:#1E2732;color:#fff;padding:18px 22px;border-radius:10px 10px 0 0">
              <strong style="font-size:16px">Morada Urbana — Novo Pré-cadastro Recebido</strong>
              <div style="font-size:13px;color:#F47B20;margin-top:4px">${escapeHtml(route.label)} · Protocolo ${escapeHtml(protocolo)}</div>
            </div>
            <div style="border:1px solid #D3D7DE;border-top:0;padding:20px 22px;border-radius:0 0 10px 10px;background:#fff">
              <p style="margin:0 0 12px;font-size:13px;color:#7B8491">Recebido em ${escapeHtml(dataFmt)}</p>
              <h3 style="color:#1E2732;margin:8px 0 6px">Titular</h3>
              <p style="margin:0;font-size:14px;color:#334155">
                <strong>${escapeHtml(payload.titular.nomeCompleto)}</strong><br/>
                CPF: ${escapeHtml(payload.titular.cpf)} · RG: ${escapeHtml(payload.titular.rg || '—')}<br/>
                Estado civil: ${escapeHtml(payload.titular.estadoCivil || '—')}${payload.titular.regimeCasamento ? ` (${escapeHtml(payload.titular.regimeCasamento)})` : ''}<br/>
                Profissão: ${escapeHtml(payload.titular.profissao || '—')} · Nacionalidade: ${escapeHtml(payload.titular.nacionalidade || '—')}<br/>
                Celular/WhatsApp: ${escapeHtml(payload.titular.celularWhatsapp)}<br/>
                E-mail: ${escapeHtml(payload.titular.email)}<br/>
                Endereço: ${escapeHtml(formatEnderecoTexto(payload.titular.endereco) || '—')}
                ${bankText ? `<br/>Dados bancários: ${escapeHtml(bankText)}` : ''}
              </p>
              ${secondBlock}
              ${imovelBlock}
              <h3 style="color:#1E2732;margin:16px 0 6px">Documentos / Informações</h3>
              <ul style="margin:0 0 12px;padding-left:18px;font-size:14px;color:#334155">${docsRows || '<li>Sem observações em texto.</li>'}</ul>
              ${attachNotice}
              <div style="margin-top:20px">
                <a href="${escapeHtml(panelUrl)}" style="display:inline-block;background:#F47B20;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;font-weight:bold">
                  Abrir no painel Morada Urbana
                </a>
              </div>
            </div>
          </div>
        `;

        const text = [
          `Novo Pré-cadastro — ${route.label}`,
          `Protocolo: ${protocolo}`,
          `Recebido em: ${dataFmt}`,
          `Titular: ${payload.titular.nomeCompleto} (CPF ${payload.titular.cpf})`,
          `Celular/WhatsApp: ${payload.titular.celularWhatsapp}`,
          `E-mail: ${payload.titular.email}`,
          `Arquivos recebidos: ${files.length} (${(totalBytes / (1024 * 1024)).toFixed(2)} MB)`,
          `Painel: ${panelUrl}`,
        ].join('\n');

        await this.transporter.sendMail({
          from: `"Morada Urbana Onboarding" <${process.env.SMTP_USER}>`,
          to: cfg.emailTo,
          subject: `[Onboarding] ${route.shortLabel} — ${payload.titular.nomeCompleto} (${protocolo})`,
          text,
          html,
          ...(shouldAttach ? { attachments: emailAttachments } : {}),
        });

        emailEnviado = true;
      } catch (mailErr) {
        emailErro = (mailErr as Error)?.message || 'Falha ao enviar e-mail SMTP.';
        console.error('Aviso ao enviar notificação de onboarding por e-mail:', mailErr);
      }
    } else {
      emailErro = 'SMTP não configurado no servidor.';
    }

    await preCadastroRef.update({
      emailNotificacao: {
        enviado: emailEnviado,
        ...(emailEnviado ? { enviadoEm: new Date().toISOString() } : {}),
        modo: emailModo,
        ...(emailErro ? { erro: emailErro } : {}),
      },
    });

    return { protocolo, recebidoEm, emailEnviado };
  }

  async listPreCadastros(): Promise<PreCadastroDoc[]> {
    const db = this.requireDb();
    const snap = await db
      .collection(COLLECTION_PRE_CADASTROS)
      .orderBy('recebidoEm', 'desc')
      .limit(200)
      .get();

    return snap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<PreCadastroDoc, 'id'>),
    }));
  }

  async getPreCadastro(id: string): Promise<PreCadastroDoc> {
    if (!isValidSafeId(id)) {
      throw Object.assign(new Error('ID de pré-cadastro inválido.'), { status: 400 });
    }
    const db = this.requireDb();
    const snap = await db.collection(COLLECTION_PRE_CADASTROS).doc(id).get();
    if (!snap.exists) {
      throw Object.assign(new Error('Pré-cadastro não encontrado.'), { status: 404 });
    }
    return { id: snap.id, ...(snap.data() as Omit<PreCadastroDoc, 'id'>) };
  }

  async getAttachmentForDownload(preCadastroId: string, fileId: string) {
    if (!isValidSafeId(preCadastroId) || !isValidSafeId(fileId)) {
      throw Object.assign(new Error('Identificador de arquivo inválido.'), { status: 400 });
    }

    const pre = await this.getPreCadastro(preCadastroId);
    const allFiles: ArquivoAnexado[] = [
      ...(pre.documentos || []).flatMap((d) => d.arquivos || []),
      ...(pre.outrosDocumentos || []),
    ];
    const meta = allFiles.find((f) => f.fileId === fileId);
    if (!meta) {
      throw Object.assign(new Error('Arquivo não encontrado neste pré-cadastro.'), { status: 404 });
    }

    const cfg = getOnboardingConfig();
    const fullPath = resolveSafeUploadPath(cfg.uploadDir, preCadastroId, meta.storageKey);
    if (!fullPath || !fs.existsSync(fullPath)) {
      throw Object.assign(new Error('Arquivo físico indisponível no volume do servidor.'), { status: 404 });
    }

    return {
      fullPath,
      mimeType: meta.mimeType,
      downloadName: sanitizeDownloadFilename(meta.originalName, meta.storageKey),
    };
  }

  async approvePreCadastro(
    preCadastroId: string,
    reviewedBy: string,
    options?: { negocioId?: string | null; imovelId?: string | null }
  ) {
    const db = this.requireDb();
    const preRef = db.collection(COLLECTION_PRE_CADASTROS).doc(preCadastroId);
    if (!isValidSafeId(preCadastroId)) {
      throw Object.assign(new Error('ID inválido.'), { status: 400 });
    }

    const snap = await preRef.get();
    if (!snap.exists) {
      throw Object.assign(new Error('Pré-cadastro não encontrado.'), { status: 404 });
    }

    const pre = snap.data() as Omit<PreCadastroDoc, 'id'>;
    if (pre.status === 'aprovado') {
      throw Object.assign(new Error('Este pré-cadastro já foi aprovado e importado.'), { status: 409 });
    }

    const nowIso = new Date().toISOString();
    const todayDate = nowIso.slice(0, 10);
    const targetNegocioId =
      options?.negocioId && isValidSafeId(options.negocioId)
        ? options.negocioId
        : pre.negocioId && isValidSafeId(pre.negocioId)
        ? pre.negocioId
        : null;
    const targetImovelId =
      options?.imovelId && isValidSafeId(options.imovelId)
        ? options.imovelId
        : pre.imovelId && isValidSafeId(pre.imovelId)
        ? pre.imovelId
        : null;

    const entidadesCriadasIds: NonNullable<PreCadastroDoc['entidadesCriadasIds']> = {};

    if (pre.tipoFicha === 'venda_comprador') {
      const clientePatch = {
        clienteOrigem: 'avulso' as const,
        clienteNome: pre.titular.nomeCompleto,
        clienteDocumento: pre.titular.cpf,
        clienteTipoPessoa: 'PF' as const,
        clienteTelefone: pre.titular.celularWhatsapp,
        clienteEmail: pre.titular.email,
        updatedAt: nowIso,
      };

      if (targetNegocioId) {
        const transRef = db.collection('transacoes_intermediacao').doc(targetNegocioId);
        const transSnap = await transRef.get();
        if (transSnap.exists) {
          await transRef.update(clientePatch);
          entidadesCriadasIds.transacaoIntermediacaoId = targetNegocioId;
        } else {
          const newRef = db.collection('transacoes_intermediacao').doc();
          await newRef.set({
            tipo: 'venda',
            estagio: 'em_negociacao',
            imovelOrigem: targetImovelId ? 'cadastrado' : 'avulso',
            ...(targetImovelId ? { imovelId: targetImovelId } : {}),
            imovelEndereco: '',
            proprietarioOrigem: 'avulso',
            proprietarioNome: '',
            proprietarioDocumento: '',
            ...clientePatch,
            dataTransacao: todayDate,
            valorOperacao: 0,
            valorComissaoTotal: 0,
            observacoes: `Importado do Onboarding (${pre.protocolo}).`,
            parcelas: [],
            repassesParceiros: [],
            createdAt: nowIso,
          });
          entidadesCriadasIds.transacaoIntermediacaoId = newRef.id;
        }
      } else {
        const newRef = db.collection('transacoes_intermediacao').doc();
        await newRef.set({
          tipo: 'venda',
          estagio: 'em_negociacao',
          imovelOrigem: targetImovelId ? 'cadastrado' : 'avulso',
          ...(targetImovelId ? { imovelId: targetImovelId } : {}),
          imovelEndereco: '',
          proprietarioOrigem: 'avulso',
          proprietarioNome: '',
          proprietarioDocumento: '',
          ...clientePatch,
          dataTransacao: todayDate,
          valorOperacao: 0,
          valorComissaoTotal: 0,
          observacoes: `Importado do Onboarding (${pre.protocolo}).`,
          parcelas: [],
          repassesParceiros: [],
          createdAt: nowIso,
        });
        entidadesCriadasIds.transacaoIntermediacaoId = newRef.id;
      }
    } else if (pre.tipoFicha === 'venda_vendedor') {
      // 1. Cria ou atualiza proprietário pelo CPF
      const cpfDigits = onlyDigits(pre.titular.cpf);
      const existingOwners = await db.collection('proprietarios').limit(500).get();
      const matchedOwner = existingOwners.docs.find(
        (d) => onlyDigits(String(d.data()?.documento || '')) === cpfDigits
      );

      const propPayload = {
        nome: pre.titular.nomeCompleto,
        documento: pre.titular.cpf,
        rgInscricao: pre.titular.rg || '',
        endereco: formatEnderecoTexto(pre.titular.endereco),
        telefone: pre.titular.celularWhatsapp,
        email: pre.titular.email,
        dadosBancarios: formatDadosBancariosTexto(pre.titular.dadosBancarios),
        tipoPessoa: 'PF' as const,
      };

      let proprietarioId: string;
      if (matchedOwner) {
        await matchedOwner.ref.update(propPayload);
        proprietarioId = matchedOwner.id;
      } else {
        const propRef = db.collection('proprietarios').doc();
        await propRef.set({ ...propPayload, createdAt: nowIso });
        proprietarioId = propRef.id;
      }
      entidadesCriadasIds.proprietarioId = proprietarioId;

      const matriculaResumo = [
        pre.imovelInfo?.matriculaNumero ? `Matrícula ${pre.imovelInfo.matriculaNumero}` : '',
        pre.imovelInfo?.matriculaCartorio || '',
        pre.imovelInfo?.sqlIptu ? `SQL ${pre.imovelInfo.sqlIptu}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      // 2. Vincula/atualiza transacoes_intermediacao
      const propTransPatch = {
        proprietarioOrigem: 'cadastrado' as const,
        proprietarioId,
        proprietarioNome: pre.titular.nomeCompleto,
        proprietarioDocumento: pre.titular.cpf,
        proprietarioTipoPessoa: 'PF' as const,
        proprietarioTelefone: pre.titular.celularWhatsapp,
        proprietarioEmail: pre.titular.email,
        ...(matriculaResumo ? { imovelMatriculaCib: matriculaResumo } : {}),
        updatedAt: nowIso,
      };

      if (targetNegocioId) {
        const transRef = db.collection('transacoes_intermediacao').doc(targetNegocioId);
        const transSnap = await transRef.get();
        if (transSnap.exists) {
          await transRef.update(propTransPatch);
          entidadesCriadasIds.transacaoIntermediacaoId = targetNegocioId;
        }
      }

      if (!entidadesCriadasIds.transacaoIntermediacaoId) {
        const newRef = db.collection('transacoes_intermediacao').doc();
        await newRef.set({
          tipo: 'venda',
          estagio: 'em_negociacao',
          imovelOrigem: targetImovelId ? 'cadastrado' : 'avulso',
          ...(targetImovelId ? { imovelId: targetImovelId } : {}),
          imovelEndereco: '',
          ...propTransPatch,
          clienteOrigem: 'avulso',
          clienteNome: '',
          clienteDocumento: '',
          dataTransacao: todayDate,
          valorOperacao: 0,
          valorComissaoTotal: 0,
          observacoes: `Importado do Onboarding (${pre.protocolo}).`,
          parcelas: [],
          repassesParceiros: [],
          createdAt: nowIso,
        });
        entidadesCriadasIds.transacaoIntermediacaoId = newRef.id;
      }

      if (targetImovelId) {
        entidadesCriadasIds.imovelId = targetImovelId;
      }
    } else {
      throw Object.assign(
        new Error('Importação automática disponível apenas para Venda (Comprador/Vendedor).'),
        { status: 400 }
      );
    }

    await preRef.update({
      status: 'aprovado',
      revisadoEm: nowIso,
      revisadoPor: reviewedBy,
      entidadesCriadasIds,
    });

    return {
      status: 'aprovado' as const,
      revisadoEm: nowIso,
      revisadoPor: reviewedBy,
      entidadesCriadasIds,
    };
  }

  async rejectPreCadastro(preCadastroId: string, reviewedBy: string, motivo?: string) {
    if (!isValidSafeId(preCadastroId)) {
      throw Object.assign(new Error('ID inválido.'), { status: 400 });
    }
    const db = this.requireDb();
    const ref = db.collection(COLLECTION_PRE_CADASTROS).doc(preCadastroId);
    const snap = await ref.get();
    if (!snap.exists) {
      throw Object.assign(new Error('Pré-cadastro não encontrado.'), { status: 404 });
    }
    const nowIso = new Date().toISOString();
    await ref.update({
      status: 'rejeitado',
      revisadoEm: nowIso,
      revisadoPor: reviewedBy,
      motivoRejeicao: String(motivo || '').trim().slice(0, 500) || null,
    });
    return { status: 'rejeitado' as const, revisadoEm: nowIso };
  }
}
