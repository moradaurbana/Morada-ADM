import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { BackendSchedulerService } from './server/schedulerService';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Inicializa Firebase Admin apenas para verificação de ID Token (não requer IAM)
try {
  const firebaseConfigPath = path.join(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(firebaseConfigPath)) {
    const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
    if (firebaseConfig?.projectId && firebaseConfig.projectId !== 'remixed-project-id') {
      if (!getApps().length) {
        initializeApp({ projectId: firebaseConfig.projectId });
      } else {
        getApp();
      }
    }
  }
} catch (err) {
  console.error('Aviso ao inicializar Firebase Admin para auth:', err);
}

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT) || 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const requireFirebaseAuth = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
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
    (req as any).user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
  }
};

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
  const PORT = 3000;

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
  app.get('/api/whatsapp/status', requireFirebaseAuth, async (req, res) => {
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
  app.post('/api/whatsapp/reconnect', requireFirebaseAuth, async (req, res) => {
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
  app.post('/api/whatsapp/send-cobranca', requireFirebaseAuth, async (req, res) => {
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
  app.post('/api/whatsapp/send-repasse', requireFirebaseAuth, async (req, res) => {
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
  app.post('/api/whatsapp/send-admin-alert', requireFirebaseAuth, async (req, res) => {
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

  // Rota para envio de e-mails
  app.post('/api/send-email', requireFirebaseAuth, async (req, res) => {
    try {
      const { to, subject, text } = req.body;
      
      if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
        return res.status(500).json({ error: 'Configurações de SMTP ausentes.' });
      }

      await transporter.sendMail({
        from: `"Sistema Morada Urbana" <${process.env.SMTP_USER}>`,
        to,
        subject,
        text,
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Erro ao enviar email:', error);
      res.status(500).json({ error: 'Falha ao enviar email' });
    }
  });

  // =========================================================================
  // Agendador Diário no Backend, Web Push e Notificações na Plataforma
  // =========================================================================
  app.get('/api/scheduler/status', requireFirebaseAuth, (req, res) => {
    res.json(schedulerService.getStatus());
  });

  app.post('/api/scheduler/sync', requireFirebaseAuth, (req, res) => {
    try {
      const userEmail = String((req as any).user?.email || 'operador');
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

  app.post('/api/scheduler/config', requireFirebaseAuth, (req, res) => {
    try {
      schedulerService.applyConfigUpdate(req.body || {});
      return res.json(schedulerService.getStatus());
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao salvar configuração do agendador.' });
    }
  });

  app.post('/api/scheduler/run-now', requireFirebaseAuth, async (req, res) => {
    try {
      const force = Boolean(req.body?.force);
      const log = await schedulerService.runVerification('manual', force);
      return res.json({ log, status: schedulerService.getStatus() });
    } catch (error: any) {
      return res.status(409).json({ error: error?.message || 'Falha ao executar verificação.' });
    }
  });

  app.get('/api/push/vapid-public-key', requireFirebaseAuth, (req, res) => {
    res.json({ publicKey: schedulerService.getVapidPublicKey() });
  });

  app.post('/api/push/subscribe', requireFirebaseAuth, (req, res) => {
    try {
      const userEmail = String((req as any).user?.email || 'operador');
      const result = schedulerService.subscribePush(req.body?.subscription || req.body, userEmail);
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Falha ao registrar assinatura push.' });
    }
  });

  app.post('/api/push/unsubscribe', requireFirebaseAuth, (req, res) => {
    try {
      const endpoint = String(req.body?.endpoint || '');
      const result = schedulerService.unsubscribePush(endpoint);
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Falha ao cancelar assinatura push.' });
    }
  });

  app.get('/api/notifications', requireFirebaseAuth, (req, res) => {
    const userEmail = String((req as any).user?.email || 'operador');
    res.json({ notifications: schedulerService.getNotifications(userEmail) });
  });

  app.get('/api/notifications/stream', requireFirebaseAuth, (req, res) => {
    const userEmail = String((req as any).user?.email || 'operador');
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const unregister = schedulerService.registerSseClient(userEmail, (chunk) => {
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
    const userEmail = String((req as any).user?.email || 'operador');
    schedulerService.markNotificationRead(req.params.id, userEmail);
    res.json({ success: true });
  });

  app.post('/api/notifications/read-all', requireFirebaseAuth, (req, res) => {
    const userEmail = String((req as any).user?.email || 'operador');
    schedulerService.markAllNotificationsRead(userEmail);
    res.json({ success: true });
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
