import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import multer from 'multer';
import { initializeApp, getApps, getApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { BackendSchedulerService } from './server/schedulerService';
import {
  OnboardingService,
  SlidingWindowRateLimiter,
  getOnboardingConfig,
  hashOnboardingToken,
  isTipoFicha,
} from './server/onboardingService';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type UserRole = 'admin' | 'operador' | 'leitor';
const VALID_ROLES = new Set<UserRole>(['admin', 'operador', 'leitor']);
const BOOTSTRAP_ADMIN_EMAIL = (process.env.BOOTSTRAP_ADMIN_EMAIL || 'jeferson.bernardes2024@gmail.com')
  .trim()
  .toLowerCase();

interface RequestAccessInfo {
  uid: string;
  email: string;
  role: UserRole;
  ativo: boolean;
}

// Inicializa Firebase Admin (usa Application Default Credentials em VPS/GCP)
let adminApp: App | null = null;
let adminDb: Firestore | null = null;
try {
  const firebaseConfigPath = path.join(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(firebaseConfigPath)) {
    const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
    if (firebaseConfig?.projectId && firebaseConfig.projectId !== 'remixed-project-id') {
      adminApp = getApps().length
        ? getApp()
        : initializeApp({ projectId: firebaseConfig.projectId });
      const dbId = typeof firebaseConfig.firestoreDatabaseId === 'string'
        ? firebaseConfig.firestoreDatabaseId.trim()
        : '';
      adminDb = dbId && dbId !== '(default)'
        ? getFirestore(adminApp, dbId)
        : getFirestore(adminApp);
    }
  }
} catch (err) {
  console.error('Aviso ao inicializar Firebase Admin:', err);
}

const smtpPort = Number(process.env.SMTP_PORT) || 587;
const smtpSecure = process.env.SMTP_SECURE
  ? process.env.SMTP_SECURE.trim().toLowerCase() === 'true'
  : smtpPort === 465;

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: smtpPort,
  secure: smtpSecure,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const EMAIL_SINGLE_REGEX = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;

function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getAllowedEmailDomains(): string[] {
  const raw = (process.env.SMTP_ALLOWED_RECIPIENT_DOMAINS || '').trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

function isValidRole(value: unknown): value is UserRole {
  return typeof value === 'string' && VALID_ROLES.has(value as UserRole);
}

async function resolveUserAccess(decoded: DecodedIdToken): Promise<RequestAccessInfo | null> {
  const email = String(decoded.email || '').trim().toLowerCase();
  const isBootstrapAdmin = Boolean(
    email && email === BOOTSTRAP_ADMIN_EMAIL && decoded.email_verified === true
  );

  // 1. Consulta documento autoritativo em usuarios/{uid} via Admin SDK (quando IAM disponível)
  if (adminDb) {
    try {
      const snap = await adminDb.collection('usuarios').doc(decoded.uid).get();
      if (snap.exists) {
        const data = snap.data() || {};
        const docStatus = String(data.status || '').toLowerCase();
        const isDisabled =
          data.ativo === false || docStatus === 'inativo' || docStatus === 'desativado';
        const isPending = docStatus === 'pendente' || data.role === 'pendente';

        if (isDisabled || isPending) {
          return null;
        }
        if (isValidRole(data.role)) {
          return { uid: decoded.uid, email, role: data.role, ativo: true };
        }
      }
    } catch (err) {
      // Não faz fallback permissivo; prossegue apenas para claims verificadas ou bootstrap admin
      console.warn('Aviso ao consultar perfil de usuário no Firestore via Admin SDK:', (err as Error)?.message || err);
    }
  }

  // 2. Fallback seguro para custom claims assinadas pelo servidor
  if ((decoded as any).ativo !== false && isValidRole((decoded as any).role)) {
    return {
      uid: decoded.uid,
      email,
      role: (decoded as any).role as UserRole,
      ativo: true,
    };
  }

  // 3. Bootstrap do administrador inicial verificado
  if (isBootstrapAdmin) {
    return { uid: decoded.uid, email, role: 'admin', ativo: true };
  }

  return null;
}

const requireFirebaseAuth = async (
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Token de autenticação ausente.' });
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
      return res.status(401).json({ error: 'Token de autenticação inválido.' });
    }
    const decoded = await getAuth().verifyIdToken(idToken);
    const access = await resolveUserAccess(decoded);
    if (!access) {
      return res.status(403).json({
        error: 'Acesso negado: conta pendente, inativa ou sem permissão atribuída.',
      });
    }
    (req as any).user = decoded;
    (req as any).access = access;
    next();
  } catch {
    return res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
  }
};

function requireRoles(allowedRoles: UserRole[]) {
  const allowed = new Set(allowedRoles);
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    void requireFirebaseAuth(req, res, () => {
      const access = (req as any).access as RequestAccessInfo | undefined;
      if (!access || !allowed.has(access.role)) {
        return res.status(403).json({
          error: 'Permissão insuficiente para executar esta operação.',
        });
      }
      next();
    });
  };
}

const requireOperadorOrAdmin = requireRoles(['admin', 'operador']);
const requireAdmin = requireRoles(['admin']);

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0') {
    return true;
  }
  if (/^10\.\d+\.\d+\.\d+$/.test(host)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(host)) return true;
  if (/^169\.254\.\d+\.\d+$/.test(host)) return true;
  const match172 = host.match(/^172\.(\d+)\.\d+\.\d+$/);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
  return false;
}

function getValidatedEvolutionConfig() {
  const cleanEnv = (val?: string) => (val || '').trim().replace(/^["']|["']$/g, '');
  const rawUrl = cleanEnv(process.env.EVOLUTION_API_URL).replace(/\/+$/, '');
  const apiKey = cleanEnv(process.env.EVOLUTION_API_KEY);
  const instance = cleanEnv(process.env.EVOLUTION_INSTANCE);

  if (!rawUrl || !apiKey || !instance) {
    return { configured: false as const, error: 'Evolution API não configurada no servidor (EVOLUTION_API_URL, EVOLUTION_API_KEY e EVOLUTION_INSTANCE).' };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return { configured: false as const, error: 'EVOLUTION_API_URL inválida. Informe uma URL completa com https:// (ex: https://evo.seudominio.com).' };
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return { configured: false as const, error: 'EVOLUTION_API_URL deve usar HTTP ou HTTPS.' };
  }

  if (isPrivateOrLoopbackHost(parsedUrl.hostname)) {
    return {
      configured: false as const,
      error: `O endereço "${parsedUrl.hostname}" é local/privado. Como o sistema roda na nuvem, a EVOLUTION_API_URL precisa ser um endereço público acessível pela internet (ex: https://evo.seudominio.com).`,
    };
  }

  // Caso o usuário tenha colado a URL do painel web (/manager/...), extrai apenas a base da API
  parsedUrl.pathname = parsedUrl.pathname.replace(/\/manager(\/.*)?$/i, '').replace(/\/+$/, '') || '/';
  parsedUrl.search = '';
  parsedUrl.hash = '';

  return {
    configured: true as const,
    baseUrl: parsedUrl.toString().replace(/\/+$/, ''),
    parsedUrl,
    apiKey,
    instance,
  };
}

function describeNetworkError(error: unknown, targetUrl: URL): string {
  const err = error as any;
  const cause = err?.cause || {};
  const code = String(cause?.code || err?.code || '');
  const name = String(err?.name || '');
  const msg = String(cause?.message || err?.message || '');

  if (name === 'TimeoutError' || name === 'AbortError' || code === 'UND_ERR_CONNECT_TIMEOUT') {
    return `Tempo esgotado ao conectar em ${targetUrl.origin}. Verifique se o servidor da Evolution API está online e sem bloqueio de firewall/porta para servidores em nuvem.`;
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return `Domínio "${targetUrl.hostname}" não encontrado no DNS. Confira a URL informada em EVOLUTION_API_URL.`;
  }
  if (code === 'ECONNREFUSED') {
    return `Conexão recusada por ${targetUrl.host}. Verifique se a Evolution API está rodando e se a porta está aberta publicamente.`;
  }
  if (
    code.includes('CERT') ||
    code.includes('TLS') ||
    code.includes('SSL') ||
    code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
    code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
    msg.toLowerCase().includes('certificate')
  ) {
    return `Erro de certificado SSL/HTTPS em ${targetUrl.hostname} (${code || 'certificado inválido/autoassinado'}).`;
  }
  return `Falha de rede ao acessar ${targetUrl.origin}${code ? ` (${code})` : ''}${msg ? `: ${msg}` : '.'}`;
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

function stripBase64Prefix(b64: string): string {
  const trimmed = String(b64 || '').trim();
  const idx = trimmed.indexOf('base64,');
  return idx !== -1 ? trimmed.slice(idx + 7) : trimmed;
}

function sanitizePdfFileName(name: string, fallback: string): string {
  const clean = String(name || fallback)
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\.\./g, '_')
    .trim();
  if (!clean) return fallback;
  return clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
}

const ALLOWED_ATTACHMENT_MIMES: Record<string, { mediatype: 'document' | 'image'; ext: string }> = {
  'application/pdf': { mediatype: 'document', ext: '.pdf' },
  'image/png': { mediatype: 'image', ext: '.png' },
  'image/jpeg': { mediatype: 'image', ext: '.jpg' },
  'image/jpg': { mediatype: 'image', ext: '.jpg' },
  'image/webp': { mediatype: 'image', ext: '.webp' },
};

function resolveAttachmentMeta(mimeType: string, fileName: string, fallbackBase: string) {
  const normalizedMime = String(mimeType || '').toLowerCase().trim();
  const mapped = ALLOWED_ATTACHMENT_MIMES[normalizedMime];
  if (!mapped) return null;

  const mimetype = normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime;
  const cleanName = String(fileName || `${fallbackBase}${mapped.ext}`)
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\.\./g, '_')
    .trim();
  const safeName = cleanName || `${fallbackBase}${mapped.ext}`;
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(safeName);

  return {
    mediatype: mapped.mediatype,
    mimetype,
    fileName: hasExt ? safeName : `${safeName}${mapped.ext}`,
  };
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Middleware para JSON (suporte a múltiplos comprovantes em base64 na conferência)
  app.use(express.json({ limit: '35mb' }));

  const schedulerService = new BackendSchedulerService(getValidatedEvolutionConfig);
  schedulerService.startCron();

  // Rota de saúde
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  async function queryEvolutionConnectionState(cfg: Extract<ReturnType<typeof getValidatedEvolutionConfig>, { configured: true }>) {
    const response = await fetch(`${cfg.baseUrl}/instance/connectionState/${encodeURIComponent(cfg.instance)}`, {
      method: 'GET',
      headers: {
        apikey: cfg.apiKey,
      },
      signal: AbortSignal.timeout(12000),
    });

    const rawText = await response.text();
    let data: any = null;
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      if (response.status === 401 || response.status === 403) {
        detail = `EVOLUTION_API_KEY rejeitada pela Evolution API (HTTP ${response.status}). Confira a chave da API nos Secrets.`;
      } else if (response.status === 404) {
        detail = `Instância "${cfg.instance}" ou rota não encontrada em ${cfg.baseUrl} (HTTP 404). Verifique o nome exato da instância e a URL base.`;
      } else if (data?.message) {
        detail = `${detail}: ${data.message}`;
      }
      return {
        configured: true,
        connected: false,
        state: `http_${response.status}`,
        instance: cfg.instance,
        message: detail,
      };
    }

    if (!data) {
      return {
        configured: true,
        connected: false,
        state: 'invalid_response',
        instance: cfg.instance,
        message: `O endereço ${cfg.baseUrl} respondeu com uma página HTML em vez da API JSON. Confira se EVOLUTION_API_URL aponta apenas para a raiz do servidor (ex: ${cfg.parsedUrl.origin}).`,
      };
    }

    const state = data?.instance?.state || data?.state || 'unknown';
    return {
      configured: true,
      connected: state === 'open',
      state,
      instance: cfg.instance,
      message: state === 'open' ? undefined : `Estado atual da instância: "${state}". Leia o QR Code na Evolution API para conectar.`,
    };
  }

  // Rota para verificar status da Evolution API (protegida)
  app.get('/api/whatsapp/status', requireOperadorOrAdmin, async (req, res) => {
    const cfg = getValidatedEvolutionConfig();
    if (!cfg.configured) {
      return res.json({
        configured: false,
        connected: false,
        state: 'unconfigured',
        message: cfg.error,
      });
    }

    try {
      const status = await queryEvolutionConnectionState(cfg);
      return res.json(status);
    } catch (error) {
      const detail = describeNetworkError(error, cfg.parsedUrl);
      console.error('Erro ao consultar status Evolution API:', detail);
      return res.json({
        configured: true,
        connected: false,
        state: 'unreachable',
        instance: cfg.instance,
        message: detail,
      });
    }
  });

  // Rota para sincronizar/reconectar instância da Evolution API (protegida)
  app.post('/api/whatsapp/reconnect', requireOperadorOrAdmin, async (req, res) => {
    const cfg = getValidatedEvolutionConfig();
    if (!cfg.configured) {
      return res.json({
        configured: false,
        connected: false,
        state: 'unconfigured',
        message: cfg.error,
      });
    }

    try {
      const initialStatus = await queryEvolutionConnectionState(cfg);
      if (initialStatus.connected) {
        return res.json({
          ...initialStatus,
          reconnected: true,
          message: `Instância "${cfg.instance}" conectada e sincronizada.`,
        });
      }

      // Tenta reiniciar a instância (PUT é padrão na v2; fallback para POST)
      const restartUrl = `${cfg.baseUrl}/instance/restart/${encodeURIComponent(cfg.instance)}`;
      let restartResp = await fetch(restartUrl, {
        method: 'PUT',
        headers: { apikey: cfg.apiKey },
        signal: AbortSignal.timeout(15000),
      }).catch(() => null);

      if (!restartResp || restartResp.status === 404 || restartResp.status === 405) {
        restartResp = await fetch(restartUrl, {
          method: 'POST',
          headers: { apikey: cfg.apiKey },
          signal: AbortSignal.timeout(15000),
        }).catch(() => null);
      }

      await new Promise(resolve => setTimeout(resolve, 1200));

      const afterRestart = await queryEvolutionConnectionState(cfg);
      if (afterRestart.connected) {
        return res.json({
          ...afterRestart,
          reconnected: true,
          message: `Instância "${cfg.instance}" reconectada com sucesso.`,
        });
      }

      // Se ainda não estiver aberta, tenta solicitar QR Code / pairingCode via /instance/connect
      let qrCodeBase64: string | undefined;
      let pairingCode: string | undefined;
      try {
        const connectResp = await fetch(`${cfg.baseUrl}/instance/connect/${encodeURIComponent(cfg.instance)}`, {
          method: 'GET',
          headers: { apikey: cfg.apiKey },
          signal: AbortSignal.timeout(15000),
        });
        if (connectResp.ok) {
          const connectData = await connectResp.json().catch(() => null);
          const rawB64 = connectData?.base64 || connectData?.qrcode?.base64;
          if (typeof rawB64 === 'string' && rawB64.trim()) {
            qrCodeBase64 = rawB64.startsWith('data:image') ? rawB64 : `data:image/png;base64,${rawB64}`;
          }
          if (typeof connectData?.pairingCode === 'string' && connectData.pairingCode.trim()) {
            pairingCode = connectData.pairingCode.trim();
          }
        }
      } catch {
        // Ignora erro secundário ao buscar QR Code
      }

      return res.json({
        ...afterRestart,
        reconnected: false,
        qrCodeBase64,
        pairingCode,
        message: qrCodeBase64
          ? `Escaneie o QR Code no WhatsApp para reconectar a instância "${cfg.instance}".`
          : afterRestart.message || `Instância "${cfg.instance}" permanece desconectada (${afterRestart.state}).`,
      });
    } catch (error) {
      const detail = describeNetworkError(error, cfg.parsedUrl);
      console.error('Erro ao reconectar Evolution API:', detail);
      return res.json({
        configured: true,
        connected: false,
        state: 'unreachable',
        instance: cfg.instance,
        message: detail,
      });
    }
  });

  // Rota para envio de Prestação de Contas + Boleto via Evolution API (protegida)
  app.post('/api/whatsapp/send-cobranca', requireOperadorOrAdmin, async (req, res) => {
    try {
      const cfg = getValidatedEvolutionConfig();
      if (!cfg.configured) {
        return res.status(503).json({
          error: cfg.error,
        });
      }

      const {
        phone,
        message,
        prestacaoPdfBase64,
        prestacaoFileName,
        boletoPdfBase64,
        boletoFileName,
      } = req.body || {};

      if (typeof phone !== 'string' || typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Telefone e mensagem são obrigatórios.' });
      }

      const normalizedPhone = normalizeWhatsAppNumber(phone);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Número de WhatsApp inválido. Informe DDD + número (ex: 11999999999).' });
      }

      if (typeof prestacaoPdfBase64 !== 'string' || !prestacaoPdfBase64.trim()) {
        return res.status(400).json({ error: 'PDF da Prestação de Contas não gerado.' });
      }

      const cleanPrestacao = stripBase64Prefix(prestacaoPdfBase64);
      const safePrestacaoName = sanitizePdfFileName(prestacaoFileName, 'Prestacao_Contas.pdf');

      const sendTextUrl = `${cfg.baseUrl}/message/sendText/${encodeURIComponent(cfg.instance)}`;
      const sendMediaUrl = `${cfg.baseUrl}/message/sendMedia/${encodeURIComponent(cfg.instance)}`;
      const filesSent: string[] = [];

      // 1. Enviar primeiro a mensagem de saudação e texto principal separada dos anexos
      let respText: Response;
      try {
        respText = await fetch(sendTextUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: cfg.apiKey,
          },
          body: JSON.stringify({
            number: normalizedPhone,
            text: message.trim(),
          }),
          signal: AbortSignal.timeout(25000),
        });
      } catch (fetchErrText) {
        const detail = describeNetworkError(fetchErrText, cfg.parsedUrl);
        console.error('Erro de rede Evolution API (Mensagem):', detail);
        return res.status(502).json({ error: detail });
      }

      if (!respText.ok) {
        const errBodyText = await respText.text().catch(() => '');
        console.error('Erro Evolution API (Mensagem):', respText.status, errBodyText);
        return res.status(502).json({
          error: `Falha ao enviar mensagem pela Evolution API (HTTP ${respText.status}). Verifique se a instância "${cfg.instance}" está conectada.`,
        });
      }

      await new Promise(resolve => setTimeout(resolve, 600));

      // 2. Enviar Prestação de Contas
      let resp1: Response;
      try {
        resp1 = await fetch(sendMediaUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: cfg.apiKey,
          },
          body: JSON.stringify({
            number: normalizedPhone,
            mediatype: 'document',
            mimetype: 'application/pdf',
            caption: '📄 Prestação de contas em anexo.',
            media: cleanPrestacao,
            fileName: safePrestacaoName,
          }),
          signal: AbortSignal.timeout(25000),
        });
      } catch (fetchErr1) {
        const detail = describeNetworkError(fetchErr1, cfg.parsedUrl);
        console.error('Erro de rede Evolution API (Prestação):', detail);
        return res.status(502).json({
          error: `A mensagem foi enviada, mas houve falha ao enviar a Prestação de Contas: ${detail}`,
          partialSuccess: true,
          filesSent,
        });
      }

      if (!resp1.ok) {
        const errBody = await resp1.text().catch(() => '');
        console.error('Erro Evolution API (Prestação):', resp1.status, errBody);
        return res.status(502).json({
          error: `A mensagem foi enviada, mas houve falha ao enviar a Prestação de Contas (HTTP ${resp1.status}).`,
          partialSuccess: true,
          filesSent,
        });
      }
      filesSent.push(safePrestacaoName);

      // 3. Se houver Boleto anexado, aguardar breve intervalo e enviar o Boleto em sequência
      if (typeof boletoPdfBase64 === 'string' && boletoPdfBase64.trim()) {
        await new Promise(resolve => setTimeout(resolve, 600));
        const cleanBoleto = stripBase64Prefix(boletoPdfBase64);
        const safeBoletoName = sanitizePdfFileName(boletoFileName, 'Boleto_Cobranca.pdf');

        let resp2: Response;
        try {
          resp2 = await fetch(sendMediaUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: cfg.apiKey,
            },
            body: JSON.stringify({
              number: normalizedPhone,
              mediatype: 'document',
              mimetype: 'application/pdf',
              caption: '🧾 Boleto bancário para pagamento em anexo.',
              media: cleanBoleto,
              fileName: safeBoletoName,
            }),
            signal: AbortSignal.timeout(25000),
          });
        } catch (fetchErr2) {
          const detail = describeNetworkError(fetchErr2, cfg.parsedUrl);
          console.error('Erro de rede Evolution API (Boleto):', detail);
          return res.status(502).json({
            error: `A Prestação de Contas foi enviada, mas houve falha ao enviar o Boleto: ${detail}`,
            partialSuccess: true,
            filesSent,
          });
        }

        if (!resp2.ok) {
          const errBody2 = await resp2.text().catch(() => '');
          console.error('Erro Evolution API (Boleto):', resp2.status, errBody2);
          return res.status(502).json({
            error: `A Prestação de Contas foi enviada, mas houve falha ao enviar o Boleto (HTTP ${resp2.status}).`,
            partialSuccess: true,
            filesSent,
          });
        }
        filesSent.push(safeBoletoName);
      }

      return res.json({
        success: true,
        phone: normalizedPhone,
        filesSent,
        sentAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Erro ao enviar WhatsApp via Evolution API:', error);
      return res.status(500).json({ error: 'Erro interno ao processar o envio pelo WhatsApp.' });
    }
  });

  // Rota para envio de Prestação + Comprovantes do Proprietário via Evolution API (protegida)
  app.post('/api/whatsapp/send-repasse', requireOperadorOrAdmin, async (req, res) => {
    try {
      const cfg = getValidatedEvolutionConfig();
      if (!cfg.configured) {
        return res.status(503).json({
          error: cfg.error,
        });
      }

      const { phone, message, attachments } = req.body || {};

      if (typeof phone !== 'string' || typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Telefone e mensagem são obrigatórios.' });
      }

      const normalizedPhone = normalizeWhatsAppNumber(phone);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Número de WhatsApp inválido. Informe DDD + número (ex: 11999999999).' });
      }

      if (!Array.isArray(attachments) || attachments.length === 0 || attachments.length > 4) {
        return res.status(400).json({ error: 'Selecione entre 1 e 4 documentos para enviar.' });
      }

      const preparedAttachments: Array<{
        id: string;
        label: string;
        mediatype: 'document' | 'image';
        mimetype: string;
        fileName: string;
        media: string;
      }> = [];

      for (let i = 0; i < attachments.length; i++) {
        const item = attachments[i];
        if (!item || typeof item.base64 !== 'string' || !item.base64.trim()) {
          return res.status(400).json({ error: `Arquivo ausente para "${item?.label || `Anexo ${i + 1}`}".` });
        }
        const meta = resolveAttachmentMeta(item.mimeType, item.fileName, `Comprovante_${i + 1}`);
        if (!meta) {
          return res.status(400).json({ error: `Formato não suportado em "${item.fileName || `Anexo ${i + 1}`}". Use PDF, PNG, JPG ou WEBP.` });
        }
        preparedAttachments.push({
          id: String(item.id || `anexo_${i + 1}`),
          label: String(item.label || meta.fileName).trim(),
          mediatype: meta.mediatype,
          mimetype: meta.mimetype,
          fileName: meta.fileName,
          media: stripBase64Prefix(item.base64),
        });
      }

      const sendTextUrl = `${cfg.baseUrl}/message/sendText/${encodeURIComponent(cfg.instance)}`;
      const sendMediaUrl = `${cfg.baseUrl}/message/sendMedia/${encodeURIComponent(cfg.instance)}`;
      const filesSent: string[] = [];
      const idsSent: string[] = [];

      // 1. Enviar primeiro a mensagem de texto principal separada dos arquivos
      let respText: Response;
      try {
        respText = await fetch(sendTextUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: cfg.apiKey,
          },
          body: JSON.stringify({
            number: normalizedPhone,
            text: message.trim(),
          }),
          signal: AbortSignal.timeout(25000),
        });
      } catch (fetchErrText) {
        const detail = describeNetworkError(fetchErrText, cfg.parsedUrl);
        console.error('Erro de rede Evolution API (Mensagem repasse):', detail);
        return res.status(502).json({ error: detail });
      }

      if (!respText.ok) {
        const errBodyText = await respText.text().catch(() => '');
        console.error('Erro Evolution API (Mensagem repasse):', respText.status, errBodyText);
        return res.status(502).json({
          error: `Falha ao enviar mensagem pela Evolution API (HTTP ${respText.status}). Verifique se a instância "${cfg.instance}" está conectada.`,
        });
      }

      const captionById: Record<string, string> = {
        prestacao_proprietario: '📄 Prestação de contas / recibo do repasse em anexo.',
        comprovante_repasse: '🏦 Comprovante de transferência do repasse em anexo.',
        comprovante_condominio: '🏢 Comprovante de pagamento do condomínio em anexo.',
        comprovante_iptu: '🏛️ Comprovante de pagamento do IPTU em anexo.',
      };

      // 2. Enviar cada anexo em sequência
      for (let i = 0; i < preparedAttachments.length; i++) {
        const att = preparedAttachments[i];
        await new Promise(resolve => setTimeout(resolve, 600));

        const caption = captionById[att.id] || `📎 ${att.label} em anexo.`;

        let resp: Response;
        try {
          resp = await fetch(sendMediaUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: cfg.apiKey,
            },
            body: JSON.stringify({
              number: normalizedPhone,
              mediatype: att.mediatype,
              mimetype: att.mimetype,
              caption,
              media: att.media,
              fileName: att.fileName,
            }),
            signal: AbortSignal.timeout(25000),
          });
        } catch (fetchErr) {
          const detail = describeNetworkError(fetchErr, cfg.parsedUrl);
          console.error(`Erro de rede Evolution API (${att.label}):`, detail);
          return res.status(502).json({
            error:
              filesSent.length > 0
                ? `Enviado(s): ${filesSent.join(', ')}. Falha ao enviar "${att.label}": ${detail}`
                : `A mensagem foi enviada, mas houve falha ao enviar "${att.label}": ${detail}`,
            partialSuccess: true,
            filesSent,
            idsSent,
          });
        }

        if (!resp.ok) {
          const errBody = await resp.text().catch(() => '');
          console.error(`Erro Evolution API (${att.label}):`, resp.status, errBody);
          return res.status(502).json({
            error:
              filesSent.length > 0
                ? `Enviado(s): ${filesSent.join(', ')}. Falha ao enviar "${att.label}" (HTTP ${resp.status}).`
                : `A mensagem foi enviada, mas houve falha ao enviar "${att.label}" pela Evolution API (HTTP ${resp.status}).`,
            partialSuccess: true,
            filesSent,
            idsSent,
          });
        }

        filesSent.push(att.fileName);
        idsSent.push(att.id);
      }

      return res.json({
        success: true,
        phone: normalizedPhone,
        filesSent,
        idsSent,
        sentAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Erro ao enviar repasse via Evolution API:', error);
      return res.status(500).json({ error: 'Erro interno ao processar o envio pelo WhatsApp.' });
    }
  });

  // Rota para envio de alertas operacionais ao administrador via Evolution API (protegida)
  app.post('/api/whatsapp/send-admin-alert', requireOperadorOrAdmin, async (req, res) => {
    try {
      const cfg = getValidatedEvolutionConfig();
      if (!cfg.configured) {
        return res.status(503).json({
          error: cfg.error,
        });
      }

      const { phone, message } = req.body || {};
      if (typeof phone !== 'string' || typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Telefone do administrador e mensagem são obrigatórios.' });
      }

      const normalizedPhone = normalizeWhatsAppNumber(phone);
      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Número de WhatsApp do administrador inválido. Informe DDD + número (ex: 11999999999).' });
      }

      const sendTextUrl = `${cfg.baseUrl}/message/sendText/${encodeURIComponent(cfg.instance)}`;
      let respText: Response;
      try {
        respText = await fetch(sendTextUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: cfg.apiKey,
          },
          body: JSON.stringify({
            number: normalizedPhone,
            text: message.trim(),
          }),
          signal: AbortSignal.timeout(25000),
        });
      } catch (fetchErr) {
        const detail = describeNetworkError(fetchErr, cfg.parsedUrl);
        console.error('Erro de rede Evolution API (Alerta Admin):', detail);
        return res.status(502).json({ error: detail });
      }

      if (!respText.ok) {
        const errBodyText = await respText.text().catch(() => '');
        console.error('Erro Evolution API (Alerta Admin):', respText.status, errBodyText);
        return res.status(502).json({
          error: `Falha ao enviar alerta via Evolution API (HTTP ${respText.status}). Verifique se a instância "${cfg.instance}" está conectada.`,
        });
      }

      return res.json({
        success: true,
        phone: normalizedPhone,
        sentAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Erro ao enviar alerta admin via Evolution API:', error);
      return res.status(500).json({ error: 'Erro interno ao processar o envio do alerta.' });
    }
  });

  // Rota para envio de e-mails (protegida por RBAC e validação estrita)
  app.post('/api/send-email', requireOperadorOrAdmin, async (req, res) => {
    try {
      const rawTo = req.body?.to;
      const rawSubject = req.body?.subject;
      const rawText = req.body?.text;

      if (typeof rawTo !== 'string' || typeof rawSubject !== 'string' || typeof rawText !== 'string') {
        return res.status(400).json({ error: 'Destinatário, assunto e mensagem são obrigatórios.' });
      }

      const to = rawTo.trim().toLowerCase();
      const subject = rawSubject.replace(/[\r\n]+/g, ' ').trim();
      const text = rawText.trim();

      if (to.length > 254 || !EMAIL_SINGLE_REGEX.test(to)) {
        return res.status(400).json({ error: 'Endereço de e-mail do destinatário inválido.' });
      }

      const allowedDomains = getAllowedEmailDomains();
      if (allowedDomains.length > 0) {
        const recipientDomain = to.split('@')[1] || '';
        if (!allowedDomains.includes(recipientDomain)) {
          return res.status(403).json({
            error: 'Domínio de destinatário não autorizado para envio SMTP.',
          });
        }
      }

      if (!subject || subject.length > 200) {
        return res.status(400).json({ error: 'Assunto inválido (máx. 200 caracteres).' });
      }
      if (!text || text.length > 20000) {
        return res.status(400).json({ error: 'Corpo do e-mail inválido (máx. 20.000 caracteres).' });
      }

      if (!isSmtpConfigured()) {
        return res.status(500).json({ error: 'Configurações de SMTP ausentes.' });
      }

      await transporter.sendMail({
        from: `"Sistema Morada Urbana" <${process.env.SMTP_USER}>`,
        to,
        subject,
        text,
      });

      return res.json({ success: true });
    } catch (error) {
      console.error('Erro ao enviar email:', error);
      return res.status(500).json({ error: 'Falha ao enviar email' });
    }
  });

  // =========================================================================
  // Gestão Administrativa de Usuários (Firebase Admin SDK — somente admin)
  // =========================================================================
  const mapAdminSdkError = (error: any, fallbackMessage: string): { status: number; error: string } => {
    const code = String(error?.code || '');
    const msg = String(error?.message || '');
    if (
      msg.includes('SERVICE_DISABLED') ||
      msg.includes('accessNotConfigured') ||
      msg.includes('identitytoolkit.googleapis.com')
    ) {
      return {
        status: 502,
        error:
          'Identity Toolkit API desabilitada ou sem permissão para a conta de serviço deste ambiente. No projeto Firebase de destino (ou na VPS com ADC), habilite a Identity Toolkit API e conceda roles/firebaseauth.admin e roles/datastore.user à conta de serviço do servidor.',
      };
    }
    if (
      code === 'auth/insufficient-permission' ||
      code === 'permission-denied' ||
      code === '7' ||
      msg.includes('PERMISSION_DENIED') ||
      msg.includes('Missing or insufficient permissions')
    ) {
      return {
        status: 502,
        error:
          'Permissão IAM insuficiente no servidor para acessar Firebase Auth/Firestore Admin (necessário roles/firebaseauth.admin e roles/datastore.user na conta de serviço do ambiente).',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        status: 400,
        error: 'O login por e-mail/senha não está habilitado no Firebase Authentication.',
      };
    }
    return { status: 500, error: fallbackMessage };
  };

  app.get('/api/admin/users', requireAdmin, async (_req, res) => {
    try {
      if (!adminDb) {
        return res.status(503).json({ error: 'Firestore Admin não está inicializado no servidor.' });
      }
      const [authList, docsSnap] = await Promise.all([
        getAuth().listUsers(1000),
        adminDb.collection('usuarios').get(),
      ]);

      const profileByUid = new Map<string, Record<string, any>>();
      docsSnap.forEach((d) => profileByUid.set(d.id, d.data() || {}));

      const users = authList.users.map((u) => {
        const profile = profileByUid.get(u.uid) || {};
        const docStatus = String(profile.status || '').toLowerCase();
        const ativo = !u.disabled && profile.ativo !== false && docStatus !== 'inativo';
        const role = isValidRole(profile.role)
          ? profile.role
          : isValidRole((u.customClaims as any)?.role)
          ? ((u.customClaims as any).role as UserRole)
          : (u.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL
          ? 'admin'
          : 'leitor';

        return {
          uid: u.uid,
          email: u.email || profile.email || '',
          nome: profile.nome || u.displayName || '',
          role,
          ativo,
          disabledInAuth: Boolean(u.disabled),
          emailVerified: Boolean(u.emailVerified),
          createdAt: profile.createdAt || u.metadata.creationTime || '',
          lastSignInTime: u.metadata.lastSignInTime || null,
        };
      });

      users.sort((a, b) => a.email.localeCompare(b.email));
      return res.json({ users });
    } catch (error: any) {
      console.error('Erro ao listar usuários:', error);
      const mapped = mapAdminSdkError(error, 'Falha ao listar usuários.');
      return res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/admin/users', requireAdmin, async (req, res) => {
    try {
      if (!adminDb) {
        return res.status(503).json({ error: 'Firestore Admin não está inicializado no servidor.' });
      }
      const actor = (req as any).access as RequestAccessInfo;
      const email = String(req.body?.email || '').trim().toLowerCase();
      const nome = String(req.body?.nome || '').trim().slice(0, 160);
      const password = String(req.body?.password || '');
      const role = req.body?.role;
      const ativo = req.body?.ativo !== false;

      if (!email || email.length > 254 || !EMAIL_SINGLE_REGEX.test(email)) {
        return res.status(400).json({ error: 'Informe um e-mail válido.' });
      }
      if (!nome || nome.length < 2) {
        return res.status(400).json({ error: 'Informe o nome do usuário.' });
      }
      if (password.length < 8 || password.length > 128) {
        return res.status(400).json({ error: 'A senha inicial deve ter entre 8 e 128 caracteres.' });
      }
      if (!isValidRole(role)) {
        return res.status(400).json({ error: 'Permissão inválida. Use admin, operador ou leitor.' });
      }

      const nowIso = new Date().toISOString();
      const created = await getAuth().createUser({
        email,
        password,
        displayName: nome,
        disabled: !ativo,
        emailVerified: false,
      });

      try {
        await getAuth().setCustomUserClaims(created.uid, { role, ativo });
        await adminDb.collection('usuarios').doc(created.uid).set({
          uid: created.uid,
          email,
          nome,
          role,
          ativo,
          status: ativo ? 'ativo' : 'inativo',
          createdAt: nowIso,
          updatedAt: nowIso,
          createdBy: actor.email || actor.uid,
          updatedBy: actor.email || actor.uid,
        });
      } catch (persistErr) {
        await getAuth().deleteUser(created.uid).catch(() => {});
        throw persistErr;
      }

      return res.status(201).json({
        user: {
          uid: created.uid,
          email,
          nome,
          role,
          ativo,
          disabledInAuth: !ativo,
          emailVerified: false,
          createdAt: nowIso,
          lastSignInTime: null,
        },
      });
    } catch (error: any) {
      const code = String(error?.code || '');
      if (code === 'auth/email-already-exists') {
        return res.status(409).json({ error: 'Já existe uma conta com este e-mail.' });
      }
      if (code === 'auth/invalid-password') {
        return res.status(400).json({ error: 'A senha informada não atende aos requisitos mínimos.' });
      }
      console.error('Erro ao criar usuário:', error);
      const mapped = mapAdminSdkError(error, 'Falha ao criar usuário.');
      return res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.patch('/api/admin/users/:uid', requireAdmin, async (req, res) => {
    try {
      if (!adminDb) {
        return res.status(503).json({ error: 'Firestore Admin não está inicializado no servidor.' });
      }
      const actor = (req as any).access as RequestAccessInfo;
      const targetUid = String(req.params.uid || '').trim();
      if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        return res.status(400).json({ error: 'UID de usuário inválido.' });
      }

      const authUser = await getAuth().getUser(targetUid);
      const docRef = adminDb.collection('usuarios').doc(targetUid);
      const docSnap = await docRef.get();
      const existing = docSnap.exists ? docSnap.data() || {} : {};

      const nextNome =
        req.body?.nome !== undefined
          ? String(req.body.nome || '').trim().slice(0, 160)
          : String(existing.nome || authUser.displayName || '');
      const nextRole = req.body?.role !== undefined ? req.body.role : existing.role;
      const nextAtivo =
        req.body?.ativo !== undefined ? Boolean(req.body.ativo) : existing.ativo !== false && !authUser.disabled;

      if (!isValidRole(nextRole)) {
        return res.status(400).json({ error: 'Permissão inválida. Use admin, operador ou leitor.' });
      }
      if (targetUid === actor.uid && (!nextAtivo || nextRole !== 'admin')) {
        return res.status(400).json({
          error: 'Você não pode desativar sua própria conta nem remover sua própria permissão de admin.',
        });
      }

      await getAuth().updateUser(targetUid, {
        disabled: !nextAtivo,
        displayName: nextNome || undefined,
      });
      await getAuth().setCustomUserClaims(targetUid, { role: nextRole, ativo: nextAtivo });

      if (!nextAtivo || nextRole !== existing.role) {
        await getAuth().revokeRefreshTokens(targetUid);
      }

      const nowIso = new Date().toISOString();
      const payload = {
        uid: targetUid,
        email: (authUser.email || existing.email || '').toLowerCase(),
        nome: nextNome,
        role: nextRole,
        ativo: nextAtivo,
        status: nextAtivo ? 'ativo' : 'inativo',
        createdAt: existing.createdAt || authUser.metadata.creationTime || nowIso,
        updatedAt: nowIso,
        createdBy: existing.createdBy || actor.email || actor.uid,
        updatedBy: actor.email || actor.uid,
      };
      await docRef.set(payload, { merge: true });

      return res.json({
        user: {
          ...payload,
          disabledInAuth: !nextAtivo,
          emailVerified: Boolean(authUser.emailVerified),
          lastSignInTime: authUser.metadata.lastSignInTime || null,
        },
      });
    } catch (error: any) {
      if (error?.code === 'auth/user-not-found') {
        return res.status(404).json({ error: 'Usuário não encontrado.' });
      }
      console.error('Erro ao atualizar usuário:', error);
      const mapped = mapAdminSdkError(error, 'Falha ao atualizar usuário.');
      return res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/admin/users/:uid/reset-password', requireAdmin, async (req, res) => {
    try {
      const targetUid = String(req.params.uid || '').trim();
      if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        return res.status(400).json({ error: 'UID de usuário inválido.' });
      }
      const authUser = await getAuth().getUser(targetUid);
      const email = (authUser.email || '').trim().toLowerCase();
      if (!email) {
        return res.status(400).json({ error: 'Este usuário não possui e-mail cadastrado.' });
      }

      const resetLink = await getAuth().generatePasswordResetLink(email);
      let emailSent = false;

      if (isSmtpConfigured()) {
        try {
          await transporter.sendMail({
            from: `"Sistema Morada Urbana" <${process.env.SMTP_USER}>`,
            to: email,
            subject: 'Redefinição de senha — Morada Urbana',
            text: `Olá${authUser.displayName ? `, ${authUser.displayName}` : ''},\n\nUm administrador solicitou a redefinição da sua senha de acesso ao sistema Morada Urbana.\n\nAcesse o link abaixo para definir uma nova senha:\n${resetLink}\n\nSe você não esperava este e-mail, contate o administrador.`,
          });
          emailSent = true;
        } catch (mailErr) {
          console.error('Aviso ao enviar link de redefinição por SMTP:', mailErr);
        }
      }

      return res.json({ success: true, email, emailSent, resetLink });
    } catch (error: any) {
      if (error?.code === 'auth/user-not-found') {
        return res.status(404).json({ error: 'Usuário não encontrado.' });
      }
      console.error('Erro ao gerar redefinição de senha:', error);
      const mapped = mapAdminSdkError(error, 'Falha ao gerar link de redefinição de senha.');
      return res.status(mapped.status).json({ error: mapped.error });
    }
  });

  // =========================================================================
  // Agendador Diário no Backend, Web Push e Notificações na Plataforma
  // =========================================================================
  app.get('/api/scheduler/status', requireOperadorOrAdmin, (_req, res) => {
    res.json(schedulerService.getStatus());
  });

  app.post('/api/scheduler/sync', requireOperadorOrAdmin, (req, res) => {
    try {
      const access = (req as any).access as RequestAccessInfo;
      const userEmail = access.email || 'operador';
      const { contratos, imoveis, paidBillKeys, adminConfig } = req.body || {};
      const status = schedulerService.syncSnapshot({
        userEmail,
        contratos,
        imoveis,
        paidBillKeys,
        adminConfig,
      });
      return res.json(status);
    } catch (error: any) {
      console.error('Erro ao sincronizar agendador:', error);
      return res.status(400).json({ error: error?.message || 'Dados inválidos para sincronização.' });
    }
  });

  app.post('/api/scheduler/config', requireAdmin, (req, res) => {
    try {
      schedulerService.applyConfigUpdate(req.body || {});
      return res.json(schedulerService.getStatus());
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao salvar configuração do agendador.' });
    }
  });

  app.post('/api/scheduler/run-now', requireOperadorOrAdmin, async (req, res) => {
    try {
      const force = Boolean(req.body?.force);
      const log = await schedulerService.runVerification('manual', force);
      return res.json({ log, status: schedulerService.getStatus() });
    } catch (error: any) {
      return res.status(409).json({ error: error?.message || 'Falha ao executar verificação.' });
    }
  });

  app.get('/api/push/vapid-public-key', requireOperadorOrAdmin, (_req, res) => {
    res.json({ publicKey: schedulerService.getVapidPublicKey() });
  });

  app.post('/api/push/subscribe', requireOperadorOrAdmin, (req, res) => {
    try {
      const access = (req as any).access as RequestAccessInfo;
      const userEmail = access.email || 'operador';
      const result = schedulerService.subscribePush(req.body?.subscription || req.body, userEmail);
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Falha ao registrar assinatura push.' });
    }
  });

  app.post('/api/push/unsubscribe', requireOperadorOrAdmin, (req, res) => {
    try {
      const access = (req as any).access as RequestAccessInfo;
      const endpoint = String(req.body?.endpoint || '');
      const result = schedulerService.unsubscribePush(
        endpoint,
        access.email,
        access.role === 'admin'
      );
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Falha ao cancelar assinatura push.' });
    }
  });

  app.get('/api/notifications', requireFirebaseAuth, (req, res) => {
    const access = (req as any).access as RequestAccessInfo;
    res.json({ notifications: schedulerService.getNotifications(access.email) });
  });

  app.get('/api/notifications/stream', requireFirebaseAuth, (req, res) => {
    const access = (req as any).access as RequestAccessInfo;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const unregister = schedulerService.registerSseClient(access.email, (chunk) => {
      res.write(chunk);
    });

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
        unregister();
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unregister();
    });
  });

  app.post('/api/notifications/:id/read', requireFirebaseAuth, (req, res) => {
    const access = (req as any).access as RequestAccessInfo;
    schedulerService.markNotificationRead(req.params.id, access.email);
    res.json({ success: true });
  });

  app.post('/api/notifications/read-all', requireFirebaseAuth, (req, res) => {
    const access = (req as any).access as RequestAccessInfo;
    schedulerService.markAllNotificationsRead(access.email);
    res.json({ success: true });
  });

  // =========================================================================
  // Módulo Onboarding (rotas públicas com token + rotas internas com RBAC)
  // =========================================================================
  const onboardingService = new OnboardingService(() => adminDb, transporter, isSmtpConfigured);
  const onboardingRateLimiter = new SlidingWindowRateLimiter();
  const onboardingCfg = getOnboardingConfig();

  const onboardingUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: onboardingCfg.maxFileBytes,
      files: 25,
      fieldSize: 512 * 1024, // JSON payload até 512 KB
      fields: 10,
    },
  });

  const getClientIp = (req: express.Request): string => {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
    return req.socket.remoteAddress || 'unknown';
  };

  // Público: valida token e retorna checklist ativo
  app.get('/api/public/onboarding/validate', async (req, res) => {
    const ip = getClientIp(req);
    const limit = onboardingRateLimiter.check(`onb_val:${ip}`, 40, 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      return res.status(429).json({ valid: false, message: 'Muitas tentativas. Aguarde um minuto.' });
    }

    try {
      const token = String(req.query.t || '');
      const tipo = req.query.tipo ? String(req.query.tipo) : undefined;
      const result = await onboardingService.validatePublicToken(token, tipo);
      return res.status(result.valid ? 200 : 400).json(result);
    } catch (err: any) {
      console.error('Erro ao validar token de onboarding:', err);
      const status = Number(err?.status) || 500;
      return res.status(status).json({
        valid: false,
        message: status === 503 ? err.message : 'Erro ao validar link. Tente novamente.',
      });
    }
  });

  // Público: submete formulário + arquivos (multer aplicado SOMENTE nesta rota)
  app.post('/api/public/onboarding/submit', (req, res) => {
    const ip = getClientIp(req);
    const ipLimit = onboardingRateLimiter.check(`onb_sub_ip:${ip}`, 10, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
      return res.status(429).json({
        error: 'Muitas tentativas de envio deste endereço. Tente novamente mais tarde.',
      });
    }

    onboardingUpload.any()(req, res, async (multerErr: any) => {
      if (multerErr) {
        if (multerErr.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: `Um dos arquivos ultrapassa o limite permitido de ${onboardingCfg.maxFileMb} MB.`,
          });
        }
        if (multerErr.code === 'LIMIT_FILE_COUNT') {
          return res.status(400).json({ error: 'Número máximo de arquivos excedido (25).' });
        }
        return res.status(400).json({ error: 'Falha ao processar arquivos enviados.' });
      }

      try {
        const rawPayload = String(req.body?.payload || '');
        const tokenPreviewMatch = rawPayload.match(/"token"\s*:\s*"([^"]{20,128})"/);
        if (tokenPreviewMatch) {
          const tHash = hashOnboardingToken(tokenPreviewMatch[1]);
          const tLimit = onboardingRateLimiter.check(`onb_sub_tok:${tHash}`, 6, 15 * 60 * 1000);
          if (!tLimit.allowed) {
            return res.status(429).json({ error: 'Limite de tentativas atingido para este link.' });
          }
        }

        const files = (Array.isArray(req.files) ? req.files : []) as Express.Multer.File[];
        const result = await onboardingService.submitPublicOnboarding({
          rawPayloadJson: rawPayload,
          files,
        });
        return res.status(201).json(result);
      } catch (err: any) {
        console.error('Erro ao submeter onboarding público:', err);
        const status = Number(err?.status) || 500;
        return res.status(status).json({
          error: status >= 500 ? 'Erro interno ao enviar cadastro. Tente novamente.' : err.message,
        });
      }
    });
  });

  // Interno: gestão de tokens e convites
  app.get('/api/onboarding/tokens', requireFirebaseAuth, async (_req, res) => {
    try {
      const tokens = await onboardingService.listTokens();
      return res.json({ tokens });
    } catch (err: any) {
      return res.status(Number(err?.status) || 500).json({ error: err?.message || 'Erro ao listar convites.' });
    }
  });

  app.post('/api/onboarding/tokens', requireOperadorOrAdmin, async (req, res) => {
    try {
      const access = (req as any).access as RequestAccessInfo;
      const result = await onboardingService.createTokens(req.body, access.email || access.uid);
      return res.status(201).json(result);
    } catch (err: any) {
      return res.status(Number(err?.status) || 500).json({ error: err?.message || 'Erro ao criar convite.' });
    }
  });

  app.post('/api/onboarding/tokens/:id/revoke', requireOperadorOrAdmin, async (req, res) => {
    try {
      const access = (req as any).access as RequestAccessInfo;
      await onboardingService.revokeToken(String(req.params.id || ''), access.email || access.uid);
      return res.json({ success: true });
    } catch (err: any) {
      return res.status(Number(err?.status) || 500).json({ error: err?.message || 'Erro ao revogar convite.' });
    }
  });

  // Interno: pré-cadastros e download autenticado de anexos (nunca servidos publicamente)
  app.get('/api/onboarding/pre-cadastros', requireFirebaseAuth, async (_req, res) => {
    try {
      const preCadastros = await onboardingService.listPreCadastros();
      return res.json({ preCadastros });
    } catch (err: any) {
      return res.status(Number(err?.status) || 500).json({ error: err?.message || 'Erro ao listar pré-cadastros.' });
    }
  });

  app.get('/api/onboarding/pre-cadastros/:id', requireFirebaseAuth, async (req, res) => {
    try {
      const preCadastro = await onboardingService.getPreCadastro(String(req.params.id || ''));
      return res.json({ preCadastro });
    } catch (err: any) {
      return res.status(Number(err?.status) || 500).json({ error: err?.message || 'Erro ao carregar pré-cadastro.' });
    }
  });

  app.get('/api/onboarding/files/:preCadastroId/:fileId', requireFirebaseAuth, async (req, res) => {
    try {
      const meta = await onboardingService.getAttachmentForDownload(
        String(req.params.preCadastroId || ''),
        String(req.params.fileId || '')
      );
      res.setHeader('Content-Type', meta.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${meta.downloadName.replace(/"/g, '_')}"`
      );
      return res.sendFile(meta.fullPath);
    } catch (err: any) {
      return res.status(Number(err?.status) || 500).json({ error: err?.message || 'Erro ao baixar anexo.' });
    }
  });

  app.post('/api/onboarding/pre-cadastros/:id/approve', requireOperadorOrAdmin, async (req, res) => {
    try {
      const access = (req as any).access as RequestAccessInfo;
      const result = await onboardingService.approvePreCadastro(
        String(req.params.id || ''),
        access.email || access.uid,
        {
          negocioId: req.body?.negocioId || null,
          imovelId: req.body?.imovelId || null,
        }
      );
      return res.json(result);
    } catch (err: any) {
      return res.status(Number(err?.status) || 500).json({ error: err?.message || 'Erro ao aprovar pré-cadastro.' });
    }
  });

  app.post('/api/onboarding/pre-cadastros/:id/reject', requireOperadorOrAdmin, async (req, res) => {
    try {
      const access = (req as any).access as RequestAccessInfo;
      const result = await onboardingService.rejectPreCadastro(
        String(req.params.id || ''),
        access.email || access.uid,
        req.body?.motivo
      );
      return res.json(result);
    } catch (err: any) {
      return res.status(Number(err?.status) || 500).json({ error: err?.message || 'Erro ao rejeitar pré-cadastro.' });
    }
  });

  // Interno: checklist dinâmico de documentos
  app.get('/api/onboarding/checklists', requireFirebaseAuth, async (_req, res) => {
    try {
      const checklists = await onboardingService.listChecklists();
      return res.json({ checklists });
    } catch (err: any) {
      return res.status(Number(err?.status) || 500).json({ error: err?.message || 'Erro ao carregar checklists.' });
    }
  });

  app.put('/api/onboarding/checklists/:tipoFicha', requireOperadorOrAdmin, async (req, res) => {
    try {
      const tipo = req.params.tipoFicha;
      if (!isTipoFicha(tipo)) {
        return res.status(400).json({ error: 'Tipo de ficha inválido.' });
      }
      const access = (req as any).access as RequestAccessInfo;
      const itens = await onboardingService.saveChecklist(
        tipo,
        req.body?.itens,
        access.email || access.uid
      );
      return res.json({ itens });
    } catch (err: any) {
      return res.status(Number(err?.status) || 500).json({ error: err?.message || 'Erro ao salvar checklist.' });
    }
  });

  // 404 JSON para qualquer rota /api/* inexistente (evita cair no fallback SPA)
  app.use('/api', (_req, res) => {
    return res.status(404).json({ error: 'Rota de API não encontrada.' });
  });

  const httpServer = http.createServer(app);

  // Configuração do Vite ou Arquivos Estáticos
  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(hmrDisabled ? { hmr: false, ws: false } : { hmr: { server: httpServer } }),
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', async (req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result) return next();
          const patched = result.code.replace(
            'await wsTransport.connect(handlers);',
            'return;'
          );
          res.type('application/javascript').send(patched);
        } catch {
          next();
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    console.log('Ambiente de produção detectado. Servindo arquivos estáticos de /dist');
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor rodando em http://localhost:${PORT}`);
    console.log('Pressione Ctrl+C para encerrar');
  });
}

startServer();
