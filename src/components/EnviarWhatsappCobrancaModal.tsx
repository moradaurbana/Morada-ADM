import React, { useEffect, useRef, useState } from 'react';
import { pdf } from '@react-pdf/renderer';
import { addDoc, collection, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  Mail,
  MessageCircle,
  Paperclip,
  RefreshCw,
  Send,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { InquilinoPDF } from './PrestacaoContasPDF';
import PdfCanvasPreview from './PdfCanvasPreview';
import type { Cobranca } from '../pages/Financeiro';

interface EnviarWhatsappCobrancaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  cobranca: Cobranca | null;
  contrato: any;
  inquilino: any;
  imovel: any;
  initialBoletoFile?: File | null;
}

interface EvolutionStatus {
  loading: boolean;
  configured: boolean;
  connected: boolean;
  state: string;
  instance?: string;
  message?: string;
}

interface EmailStatus {
  loading: boolean;
  configured: boolean;
  user?: string;
  allowedDomainsRestricted?: boolean;
  message?: string;
}

type SendChannel = 'whatsapp' | 'email' | 'ambos';

const MESES_PT: Record<string, string> = {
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

const MAX_BOLETO_BYTES = 15 * 1024 * 1024;

function formatMesAnoExtenso(mesReferencia?: string): string {
  if (!mesReferencia) return '';
  const [mes, ano] = mesReferencia.split('/');
  const nomeMes = MESES_PT[mes?.padStart(2, '0')] || mes || '';
  const anoCurto = ano && ano.length === 4 ? ano.slice(2) : ano || '';
  return nomeMes && anoCurto ? `${nomeMes}/${anoCurto}` : mesReferencia;
}

function getSaudacaoPorHorario(): string {
  const hora = new Date().getHours();
  if (hora >= 5 && hora < 12) return 'Bom dia';
  if (hora >= 12 && hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

function buildDefaultMessage(saudacao: string, mesReferencia?: string, incluirBoleto = true): string {
  const nome = (saudacao || 'Cliente').trim();
  const cumprimento = getSaudacaoPorHorario();
  const mesFormatado = formatMesAnoExtenso(mesReferencia);

  if (incluirBoleto) {
    return (
      `${cumprimento}, ${nome}! Tudo bem? 👋\n` +
      `Compartilho os documentos referentes à prestação de contas e ao boleto deste mês, da locação da competência ${mesFormatado}:\n` +
      `📄 Prestação de contas\n` +
      `🧾 Boleto bancário para pagamento\n` +
      `Caso tenha qualquer dúvida sobre os lançamentos ou valores, estou à disposição. 🤝`
    );
  }

  return (
    `${cumprimento}, ${nome}! Tudo bem? 👋\n` +
    `Compartilho o documento referente à prestação de contas deste mês, da locação da competência ${mesFormatado}:\n` +
    `📄 Prestação de contas\n` +
    `Caso tenha qualquer dúvida sobre os lançamentos ou valores, estou à disposição. 🤝`
  );
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf('base64,');
      resolve(idx !== -1 ? result.slice(idx + 7) : result);
    };
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo PDF.'));
    reader.readAsDataURL(blob);
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function EnviarWhatsappCobrancaModal({
  isOpen,
  onClose,
  onSuccess,
  cobranca,
  contrato,
  inquilino,
  imovel,
  initialBoletoFile,
}: EnviarWhatsappCobrancaModalProps) {
  const [evoStatus, setEvoStatus] = useState<EvolutionStatus>({
    loading: false,
    configured: false,
    connected: false,
    state: 'unknown',
  });
  const [emailStatus, setEmailStatus] = useState<EmailStatus>({
    loading: false,
    configured: false,
  });

  const [sendChannel, setSendChannel] = useState<SendChannel>('whatsapp');
  const [destinatarioNome, setDestinatarioNome] = useState('');
  const [destinatarioNumero, setDestinatarioNumero] = useState('');
  const [destinatarioEmail, setDestinatarioEmail] = useState('');
  const [emailAssunto, setEmailAssunto] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [mensagemEditadaManualmente, setMensagemEditadaManualmente] = useState(false);

  const [gerandoPrestacao, setGerandoPrestacao] = useState(false);
  const [prestacaoBase64, setPrestacaoBase64] = useState('');
  const [prestacaoFileName, setPrestacaoFileName] = useState('');
  const [prestacaoSize, setPrestacaoSize] = useState(0);

  const [boletoFile, setBoletoFile] = useState<File | null>(null);
  const [boletoBase64, setBoletoBase64] = useState('');
  const [enviarSemBoleto, setEnviarSemBoleto] = useState(false);

  const [previewTab, setPreviewTab] = useState<'none' | 'prestacao' | 'boleto'>('none');
  const [syncRotina, setSyncRotina] = useState(true);

  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    filesSent: string[];
    destinations: string[];
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (previewTab !== 'none') {
      setTimeout(() => {
        previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    }
  }, [previewTab]);

  const checkEvolutionStatus = async () => {
    setEvoStatus(prev => ({ ...prev, loading: true }));
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setEvoStatus({
          loading: false,
          configured: false,
          connected: false,
          state: 'unauthenticated',
          message: 'Usuário não autenticado.',
        });
        return;
      }

      const resp = await fetch('/api/whatsapp/status', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const rawText = await resp.text();
      let data: any = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      if (!resp.ok || !data) {
        setEvoStatus({
          loading: false,
          configured: false,
          connected: false,
          state: `http_${resp.status}`,
          message: data?.error || `Falha ao consultar o servidor (HTTP ${resp.status}).`,
        });
        return;
      }

      setEvoStatus({
        loading: false,
        configured: !!data.configured,
        connected: !!data.connected,
        state: data.state || 'unknown',
        instance: data.instance,
        message: data.message,
      });
    } catch {
      setEvoStatus({
        loading: false,
        configured: false,
        connected: false,
        state: 'error',
        message: 'Não foi possível verificar o status do WhatsApp no servidor.',
      });
    }
  };

  const checkEmailStatus = async () => {
    setEmailStatus(prev => ({ ...prev, loading: true }));
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setEmailStatus({
          loading: false,
          configured: false,
          message: 'Usuário não autenticado.',
        });
        return;
      }

      const resp = await fetch('/api/email/status', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const rawText = await resp.text();
      let data: any = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      if (!resp.ok || !data) {
        setEmailStatus({
          loading: false,
          configured: false,
          message: data?.error || `Falha ao consultar o servidor de e-mail (HTTP ${resp.status}).`,
        });
        return;
      }

      setEmailStatus({
        loading: false,
        configured: !!data.configured,
        user: data.user,
        allowedDomainsRestricted: !!data.allowedDomainsRestricted,
        message: data.message,
      });
    } catch {
      setEmailStatus({
        loading: false,
        configured: false,
        message: 'Não foi possível verificar o status do e-mail (SMTP) no servidor.',
      });
    }
  };

  const handleSelectBoletoFile = async (file: File | null) => {
    setErrorMsg(null);
    if (!file) {
      setBoletoFile(null);
      setBoletoBase64('');
      if (previewTab === 'boleto') setPreviewTab('none');
      return;
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setErrorMsg('O boleto precisa estar no formato PDF (.pdf).');
      return;
    }

    if (file.size > MAX_BOLETO_BYTES) {
      setErrorMsg('O arquivo do boleto excede o limite de 15 MB.');
      return;
    }

    try {
      const b64 = await blobToBase64(file);
      setBoletoFile(file);
      setBoletoBase64(b64);
      setEnviarSemBoleto(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao ler o arquivo do boleto.');
    }
  };

  useEffect(() => {
    if (!isOpen || !cobranca) return;

    let cancelled = false;

    const nomePadrao = (inquilino?.nomeFinanceiro || inquilino?.nome || '').trim();
    const numeroPadrao = (inquilino?.whatsappGrupo || inquilino?.whatsappFinanceiro || inquilino?.telefone || '').trim();
    const emailPadrao = (inquilino?.emailFinanceiro || inquilino?.email || '').trim();
    const mesExtenso = formatMesAnoExtenso(cobranca.mesReferencia);
    const codLabel = contrato?.codigo ? ` (${contrato.codigo})` : '';

    setSendChannel('whatsapp');
    setDestinatarioNome(nomePadrao);
    setDestinatarioNumero(numeroPadrao);
    setDestinatarioEmail(emailPadrao);
    setEmailAssunto(`Prestação de Contas e Boleto — ${mesExtenso || cobranca.mesReferencia}${codLabel}`);
    setMensagemEditadaManualmente(false);
    setMensagem(buildDefaultMessage(nomePadrao, cobranca.mesReferencia, true));
    setEnviarSemBoleto(false);
    setSyncRotina(true);
    setPreviewTab('none');
    setErrorMsg(null);
    setSuccessInfo(null);

    if (initialBoletoFile) {
      handleSelectBoletoFile(initialBoletoFile);
    } else {
      setBoletoFile(null);
      setBoletoBase64('');
    }

    checkEvolutionStatus();
    checkEmailStatus();

    const gerarPdfPrestacao = async () => {
      setGerandoPrestacao(true);
      try {
        const blob = await pdf(
          <InquilinoPDF
            cobranca={cobranca}
            contrato={contrato}
            inquilino={inquilino}
            imovel={imovel}
            isComplementar={cobranca.isComplementar}
          />
        ).toBlob();

        if (cancelled) return;

        const b64 = await blobToBase64(blob);
        if (cancelled) return;

        const safeNome = (inquilino?.nome || 'Inquilino').replace(/[\\/:*?"<>|]/g, '_');
        const fileName = `Prestacao_Contas_${safeNome}_${cobranca.mesReferencia.replace('/', '-')}.pdf`;

        setPrestacaoBase64(b64);
        setPrestacaoFileName(fileName);
        setPrestacaoSize(blob.size);
      } catch (err) {
        if (!cancelled) {
          console.error('Erro ao gerar PDF da prestação:', err);
          setErrorMsg('Não foi possível gerar o PDF da Prestação de Contas.');
        }
      } finally {
        if (!cancelled) setGerandoPrestacao(false);
      }
    };

    gerarPdfPrestacao();

    return () => {
      cancelled = true;
    };
  }, [isOpen, cobranca?.id, initialBoletoFile]);

  useEffect(() => {
    if (!isOpen || !cobranca || mensagemEditadaManualmente) return;
    setMensagem(buildDefaultMessage(destinatarioNome, cobranca.mesReferencia, !enviarSemBoleto));
  }, [isOpen, cobranca?.id, destinatarioNome, enviarSemBoleto, mensagemEditadaManualmente]);

  if (!isOpen || !cobranca) return null;

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

  const sendViaWhatsApp = sendChannel === 'whatsapp' || sendChannel === 'ambos';
  const sendViaEmail = sendChannel === 'email' || sendChannel === 'ambos';
  const emailValido = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(destinatarioEmail.trim());

  const canSend =
    !sending &&
    !gerandoPrestacao &&
    !!prestacaoBase64 &&
    !!mensagem.trim() &&
    (!!boletoFile || enviarSemBoleto) &&
    (!sendViaWhatsApp || !!destinatarioNumero.trim()) &&
    (!sendViaEmail || (emailValido && !!emailAssunto.trim()));

  const handleConfirmSend = async () => {
    setErrorMsg(null);

    if (sendViaWhatsApp && !destinatarioNumero.trim()) {
      setErrorMsg('Informe o número de WhatsApp do destinatário.');
      return;
    }
    if (sendViaEmail && !emailValido) {
      setErrorMsg('Informe um endereço de e-mail válido para o destinatário.');
      return;
    }
    if (sendViaEmail && !emailAssunto.trim()) {
      setErrorMsg('Informe o assunto do e-mail.');
      return;
    }
    if (!boletoFile && !enviarSemBoleto) {
      setErrorMsg('Anexe o PDF do boleto bancário ou marque a opção para enviar sem boleto.');
      return;
    }
    if (!prestacaoBase64) {
      setErrorMsg('Aguarde a geração do PDF da Prestação de Contas.');
      return;
    }

    const recordAuditLog = async (
      canal: 'whatsapp' | 'email',
      status: 'sucesso' | 'parcial' | 'erro',
      opts?: { sentAt?: string; phone?: string; email?: string; filesSent?: string[]; erroMensagem?: string }
    ) => {
      try {
        await addDoc(collection(db, 'notificacoes_enviadas'), {
          tipo: canal === 'whatsapp' ? 'whatsapp_cobranca_inquilino' : 'email_cobranca_inquilino',
          canal,
          status,
          cobrancaId: cobranca.id,
          contratoId: cobranca.contratoId,
          contratoCodigo: contrato?.codigo || '',
          inquilinoId: cobranca.inquilinoId,
          mesReferencia: cobranca.mesReferencia,
          destinatarioNome: destinatarioNome.trim() || inquilino?.nome || '',
          destinatarioNumero: canal === 'whatsapp' ? opts?.phone || destinatarioNumero.trim() : '',
          ...(canal === 'email' ? { destinatarioEmail: opts?.email || destinatarioEmail.trim() } : {}),
          arquivosEnviados: opts?.filesSent || [],
          ...(opts?.erroMensagem ? { erroMensagem: opts.erroMensagem } : {}),
          enviadoEm: opts?.sentAt || new Date().toISOString(),
          enviadoPor: auth.currentUser?.email || auth.currentUser?.uid || 'sistema',
        });
      } catch (logErr) {
        console.error(`Aviso ao gravar log de envio (${canal}):`, logErr);
      }
    };

    try {
      setSending(true);
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setErrorMsg('Sua sessão expirou. Faça login novamente.');
        return;
      }

      const nowIsoFallback = new Date().toISOString();
      let sentAtFinal = nowIsoFallback;
      let waOk = false;
      let emailOk = false;
      let waPhone = destinatarioNumero.trim();
      let emailDest = destinatarioEmail.trim();
      const destinations: string[] = [];
      const errors: string[] = [];
      const filesSentSet = new Set<string>();

      // 1) Envio via WhatsApp (Evolution API)
      if (sendViaWhatsApp) {
        try {
          const response = await fetch('/api/whatsapp/send-cobranca', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              phone: destinatarioNumero,
              message: mensagem,
              prestacaoPdfBase64: prestacaoBase64,
              prestacaoFileName,
              boletoPdfBase64: !enviarSemBoleto && boletoBase64 ? boletoBase64 : undefined,
              boletoFileName: !enviarSemBoleto && boletoFile ? boletoFile.name : undefined,
            }),
          });

          const rawText = await response.text();
          let data: any = null;
          try {
            data = JSON.parse(rawText);
          } catch {
            data = null;
          }

          if (!response.ok || !data) {
            const msg =
              data?.error ||
              (response.ok
                ? 'Resposta inesperada do servidor ao enviar pelo WhatsApp.'
                : `O servidor retornou erro HTTP ${response.status} ao enviar pelo WhatsApp.`);
            await recordAuditLog('whatsapp', data?.partialSuccess ? 'parcial' : 'erro', {
              filesSent: Array.isArray(data?.filesSent) ? data.filesSent : [],
              erroMensagem: msg,
            });
            errors.push(`WhatsApp: ${msg}`);
          } else {
            waOk = true;
            sentAtFinal = data.sentAt || sentAtFinal;
            waPhone = data.phone || destinatarioNumero.trim();
            destinations.push(`WhatsApp (${waPhone})`);
            (Array.isArray(data.filesSent) ? data.filesSent : [prestacaoFileName]).forEach((f: string) =>
              filesSentSet.add(f)
            );
            await recordAuditLog('whatsapp', 'sucesso', {
              sentAt: sentAtFinal,
              phone: waPhone,
              filesSent: data.filesSent || [prestacaoFileName],
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Erro de comunicação ao tentar enviar pelo WhatsApp.';
          await recordAuditLog('whatsapp', 'erro', { erroMensagem: msg });
          errors.push(`WhatsApp: ${msg}`);
        }
      }

      // 2) Envio via E-mail (SMTP)
      if (sendViaEmail) {
        const emailAttachments: Array<{
          id: string;
          fileName: string;
          mimeType: string;
          base64: string;
        }> = [
          {
            id: 'prestacao',
            fileName: prestacaoFileName,
            mimeType: 'application/pdf',
            base64: prestacaoBase64,
          },
        ];
        if (!enviarSemBoleto && boletoBase64 && boletoFile) {
          emailAttachments.push({
            id: 'boleto',
            fileName: boletoFile.name,
            mimeType: 'application/pdf',
            base64: boletoBase64,
          });
        }

        try {
          const response = await fetch('/api/email/send-documentos', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              to: destinatarioEmail.trim(),
              subject: emailAssunto.trim(),
              message: mensagem,
              attachments: emailAttachments,
            }),
          });

          const rawText = await response.text();
          let data: any = null;
          try {
            data = JSON.parse(rawText);
          } catch {
            data = null;
          }

          if (!response.ok || !data) {
            const msg =
              data?.error ||
              (response.ok
                ? 'Resposta inesperada do servidor ao enviar por e-mail.'
                : `O servidor retornou erro HTTP ${response.status} ao enviar por e-mail.`);
            await recordAuditLog('email', 'erro', { erroMensagem: msg });
            errors.push(`E-mail: ${msg}`);
          } else {
            emailOk = true;
            sentAtFinal = data.sentAt || sentAtFinal;
            emailDest = data.to || destinatarioEmail.trim();
            destinations.push(`E-mail (${emailDest})`);
            (Array.isArray(data.filesSent) ? data.filesSent : emailAttachments.map(a => a.fileName)).forEach(
              (f: string) => filesSentSet.add(f)
            );
            await recordAuditLog('email', 'sucesso', {
              sentAt: sentAtFinal,
              email: emailDest,
              filesSent: data.filesSent || emailAttachments.map(a => a.fileName),
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Erro de comunicação ao tentar enviar por e-mail.';
          await recordAuditLog('email', 'erro', { erroMensagem: msg });
          errors.push(`E-mail: ${msg}`);
        }
      }

      if (waOk || emailOk) {
        const cobrancaUpdate: Record<string, any> = {};
        if (waOk) {
          cobrancaUpdate.whatsappEnviado = true;
          cobrancaUpdate.whatsappEnviadoEm = sentAtFinal;
          cobrancaUpdate.whatsappDestinatarioNome = destinatarioNome.trim() || inquilino?.nome || '';
          cobrancaUpdate.whatsappDestinatarioNumero = waPhone;
        }
        if (emailOk) {
          cobrancaUpdate.emailEnviado = true;
          cobrancaUpdate.emailEnviadoEm = sentAtFinal;
          cobrancaUpdate.emailDestinatario = emailDest;
        }
        if (!enviarSemBoleto && boletoFile) {
          cobrancaUpdate.boletoAnexadoNome = boletoFile.name;
          cobrancaUpdate.boletoAnexadoEm = sentAtFinal;
        }
        await updateDoc(doc(db, 'cobrancas', cobranca.id), cobrancaUpdate);

        if (syncRotina && cobranca.mesReferencia && cobranca.mesReferencia.includes('/')) {
          const [mes, ano] = cobranca.mesReferencia.split('/');
          const fechamentoDocId = `${cobranca.contratoId}_${mes.padStart(2, '0')}_${ano}`;
          const rotinaUpdate: Record<string, any> = {
            contratoId: cobranca.contratoId,
            mesReferencia: cobranca.mesReferencia,
            passo1_prestacao_inquilino: true,
            passo3_enviar_whats_inquilino: true,
            updatedAt: sentAtFinal,
          };
          if (!enviarSemBoleto && boletoFile) {
            rotinaUpdate.passo2_boleto_inquilino = true;
          }
          if (cobranca.status === 'Pago') {
            rotinaUpdate.passo4_identificar_pagamento = true;
          }
          await setDoc(doc(db, 'fechamentos_mensais', fechamentoDocId), rotinaUpdate, { merge: true });
        }
      }

      if (errors.length > 0 && !waOk && !emailOk) {
        setErrorMsg(errors.join(' | '));
        return;
      }

      setSuccessInfo({
        filesSent: Array.from(filesSentSet),
        destinations,
      });

      if (errors.length > 0) {
        setErrorMsg(`Enviado parcialmente. Falha em: ${errors.join(' | ')}`);
        return;
      }

      setTimeout(() => {
        onSuccess();
      }, 900);
    } catch (err) {
      console.error('Erro no envio de cobrança:', err);
      setErrorMsg('Erro de comunicação ao tentar enviar os documentos.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/55 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-[#1E2732] text-white shrink-0">
          <div className="flex items-center gap-3">
            <div
              className={`p-2 rounded-xl ${
                sendChannel === 'email'
                  ? 'bg-blue-500/20 text-blue-300'
                  : sendChannel === 'ambos'
                  ? 'bg-orange-500/20 text-[#F47B20]'
                  : 'bg-green-500/20 text-green-400'
              }`}
            >
              {sendChannel === 'email' ? <Mail size={22} /> : <MessageCircle size={22} />}
            </div>
            <div>
              <h2 className="text-lg font-bold">
                {sendChannel === 'email'
                  ? 'Conferência para Envio via E-mail'
                  : sendChannel === 'ambos'
                  ? 'Conferência para Envio (WhatsApp + E-mail)'
                  : 'Conferência para Envio via WhatsApp'}
              </h2>
              <p className="text-xs text-gray-300">
                {contrato?.codigo ? `${contrato.codigo} • ` : ''}
                {inquilino?.nome || 'Inquilino'} • Competência {cobranca.mesReferencia} • {formatCurrency(cobranca.valorTotal)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-gray-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Canal de Envio + Status Bar */}
        <div className="px-6 py-2.5 bg-gray-50 border-b border-gray-100 space-y-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="inline-flex bg-white p-0.5 rounded-lg border border-gray-200"
              role="group"
              aria-label="Canal de envio"
            >
              {[
                { id: 'whatsapp' as SendChannel, label: 'WhatsApp', icon: MessageCircle },
                { id: 'email' as SendChannel, label: 'E-mail', icon: Mail },
                { id: 'ambos' as SendChannel, label: 'Ambos', icon: Send },
              ].map(opt => {
                const Icon = opt.icon;
                const active = sendChannel === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSendChannel(opt.id)}
                    className={`px-3 py-1.5 rounded-md font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      active
                        ? opt.id === 'whatsapp'
                          ? 'bg-green-600 text-white'
                          : opt.id === 'email'
                          ? 'bg-blue-600 text-white'
                          : 'bg-[#1E2732] text-white'
                        : 'text-gray-600 hover:text-[#1E2732]'
                    }`}
                  >
                    <Icon size={13} />
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {sendViaWhatsApp && (
                evoStatus.loading ? (
                  <span className="inline-flex items-center gap-1.5 text-gray-600 font-medium">
                    <Loader2 size={13} className="animate-spin" />
                    WhatsApp...
                  </span>
                ) : evoStatus.connected ? (
                  <span className="inline-flex items-center gap-1 text-green-700 bg-green-100 px-2.5 py-1 rounded-full font-semibold">
                    <Wifi size={12} />
                    WhatsApp OK
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-red-700 bg-red-100 px-2.5 py-1 rounded-full font-semibold">
                    <WifiOff size={12} />
                    {!evoStatus.configured ? 'WhatsApp não config.' : `WhatsApp ${evoStatus.state}`}
                  </span>
                )
              )}

              {sendViaEmail && (
                emailStatus.loading ? (
                  <span className="inline-flex items-center gap-1.5 text-gray-600 font-medium">
                    <Loader2 size={13} className="animate-spin" />
                    SMTP...
                  </span>
                ) : emailStatus.configured ? (
                  <span
                    className="inline-flex items-center gap-1 text-blue-700 bg-blue-100 px-2.5 py-1 rounded-full font-semibold"
                    title={emailStatus.user ? `Remetente: ${emailStatus.user}` : undefined}
                  >
                    <Mail size={12} />
                    E-mail OK
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-100 px-2.5 py-1 rounded-full font-semibold">
                    <AlertCircle size={12} />
                    SMTP não configurado
                  </span>
                )
              )}

              <button
                type="button"
                onClick={() => {
                  checkEvolutionStatus();
                  checkEmailStatus();
                }}
                disabled={evoStatus.loading || emailStatus.loading}
                className="inline-flex items-center gap-1 text-gray-600 hover:text-[#1E2732] font-medium disabled:opacity-50"
              >
                <RefreshCw
                  size={13}
                  className={evoStatus.loading || emailStatus.loading ? 'animate-spin' : ''}
                />
                Atualizar
              </button>
            </div>
          </div>

          {sendViaWhatsApp && !evoStatus.loading && !evoStatus.connected && evoStatus.message && (
            <p className="text-[11px] text-red-700 bg-red-50/80 border border-red-100 rounded-lg px-2.5 py-1.5">
              WhatsApp: {evoStatus.message}
            </p>
          )}
          {sendViaEmail && !emailStatus.loading && !emailStatus.configured && emailStatus.message && (
            <p className="text-[11px] text-amber-800 bg-amber-50/80 border border-amber-200 rounded-lg px-2.5 py-1.5">
              E-mail (SMTP): {emailStatus.message}
            </p>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2.5">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successInfo && (
            <div className="p-4 rounded-xl bg-green-50 border border-green-200 text-green-800 text-sm flex items-start gap-2.5">
              <CheckCircle2 size={18} className="shrink-0 mt-0.5 text-green-600" />
              <div>
                <p className="font-bold">Envio realizado com sucesso!</p>
                <p className="text-xs mt-0.5">
                  Enviado via {successInfo.destinations.join(' e ')}: {successInfo.filesSent.join(', ')}.
                </p>
              </div>
            </div>
          )}

          {/* 1. Destinatário */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 uppercase">
                Responsável pelo Pagamento (Saudação)
              </label>
              <input
                type="text"
                value={destinatarioNome}
                onChange={(e) => setDestinatarioNome(e.target.value)}
                placeholder="Ex: Ana Lúcia"
                className="w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
              />
            </div>

            {sendViaWhatsApp && (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-600 uppercase">
                  Número do WhatsApp (com DDD) *
                </label>
                <input
                  type="text"
                  value={destinatarioNumero}
                  onChange={(e) => setDestinatarioNumero(e.target.value)}
                  placeholder="Ex: (11) 99999-9999"
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                />
              </div>
            )}

            {sendViaEmail && (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-600 uppercase">
                  E-mail do Inquilino *
                </label>
                <input
                  type="email"
                  value={destinatarioEmail}
                  onChange={(e) => setDestinatarioEmail(e.target.value)}
                  placeholder="Ex: inquilino@email.com"
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                />
              </div>
            )}

            {sendViaEmail && (
              <div className="md:col-span-2 space-y-1">
                <label className="text-xs font-semibold text-gray-600 uppercase">
                  Assunto do E-mail *
                </label>
                <input
                  type="text"
                  value={emailAssunto}
                  onChange={(e) => setEmailAssunto(e.target.value)}
                  placeholder="Prestação de Contas e Boleto"
                  maxLength={200}
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                />
              </div>
            )}
          </div>

          {/* 2. Anexos */}
          <div className="space-y-3">
            <label className="text-xs font-semibold text-gray-600 uppercase block">
              Documentos que serão enviados
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Anexo 1: Prestação de Contas */}
              <div className="p-3.5 rounded-xl border border-gray-200 bg-gray-50 flex flex-col justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <div className="p-2 rounded-lg bg-orange-100 text-[#F47B20] shrink-0">
                    <FileText size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#1E2732]">1. Prestação de Contas (Automático)</p>
                    {gerandoPrestacao ? (
                      <p className="text-xs text-gray-500 flex items-center gap-1 mt-1">
                        <Loader2 size={12} className="animate-spin" /> Gerando PDF...
                      </p>
                    ) : (
                      <p className="text-xs text-gray-600 truncate mt-0.5" title={prestacaoFileName}>
                        {prestacaoFileName} ({formatBytes(prestacaoSize)})
                      </p>
                    )}
                  </div>
                </div>
                {prestacaoBase64 && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setPreviewTab(previewTab === 'prestacao' ? 'none' : 'prestacao')}
                      className="text-xs font-medium text-[#1E2732] hover:text-[#F47B20] inline-flex items-center gap-1 bg-white border border-gray-200 px-2.5 py-1 rounded-md"
                    >
                      <Eye size={13} />
                      {previewTab === 'prestacao' ? 'Ocultar PDF' : 'Visualizar PDF'}
                    </button>
                  </div>
                )}
              </div>

              {/* Anexo 2: Boleto Bancário */}
              <div
                className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2 ${
                  boletoFile
                    ? 'border-green-200 bg-green-50/50'
                    : enviarSemBoleto
                    ? 'border-gray-200 bg-gray-50 opacity-75'
                    : 'border-dashed border-orange-300 bg-orange-50/30'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={`p-2 rounded-lg shrink-0 ${
                      boletoFile ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-600'
                    }`}
                  >
                    <Paperclip size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#1E2732]">2. Boleto Bancário (PDF)</p>
                    {boletoFile ? (
                      <p className="text-xs text-green-800 truncate mt-0.5" title={boletoFile.name}>
                        {boletoFile.name} ({formatBytes(boletoFile.size)})
                      </p>
                    ) : (
                      <p className="text-xs text-gray-500 mt-0.5">
                        {enviarSemBoleto
                          ? 'Envio sem boleto habilitado'
                          : 'Anexe o boleto gerado no banco'}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      if (f) handleSelectBoletoFile(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs font-medium text-[#F47B20] hover:bg-orange-100 inline-flex items-center gap-1 bg-white border border-orange-200 px-2.5 py-1 rounded-md"
                  >
                    <Upload size={13} />
                    {boletoFile ? 'Trocar Boleto' : 'Anexar Boleto PDF'}
                  </button>

                  {boletoBase64 && (
                    <button
                      type="button"
                      onClick={() => setPreviewTab(previewTab === 'boleto' ? 'none' : 'boleto')}
                      className="text-xs font-medium text-[#1E2732] hover:text-[#F47B20] inline-flex items-center gap-1 bg-white border border-gray-200 px-2.5 py-1 rounded-md"
                    >
                      <Eye size={13} />
                      {previewTab === 'boleto' ? 'Ocultar' : 'Visualizar'}
                    </button>
                  )}

                  {boletoFile && (
                    <button
                      type="button"
                      onClick={() => handleSelectBoletoFile(null)}
                      className="text-xs text-red-600 hover:underline ml-auto"
                    >
                      Remover
                    </button>
                  )}
                </div>
              </div>
            </div>

            {!boletoFile && (
              <label className="inline-flex items-center gap-2 text-xs text-gray-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enviarSemBoleto}
                  onChange={(e) => setEnviarSemBoleto(e.target.checked)}
                  className="rounded border-gray-300 text-[#F47B20] focus:ring-[#F47B20]"
                />
                Enviar apenas a Prestação de Contas (sem boleto anexo)
              </label>
            )}

            {/* Preview embutido em canvas (compatível com Firefox/Chrome em iframe) */}
            {previewTab !== 'none' && (
              <div ref={previewSectionRef} className="border border-gray-200 rounded-xl overflow-hidden bg-gray-100">
                <div className="px-3 py-2 bg-gray-200/70 flex items-center justify-between text-xs font-medium text-gray-700">
                  <span className="truncate pr-2">
                    Pré-visualização:{' '}
                    {previewTab === 'prestacao' ? prestacaoFileName : boletoFile?.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewTab('none')}
                    className="text-gray-600 hover:text-gray-900 shrink-0"
                  >
                    Fechar visualização
                  </button>
                </div>
                <PdfCanvasPreview
                  base64Data={previewTab === 'prestacao' ? prestacaoBase64 : boletoBase64}
                  fileName={previewTab === 'prestacao' ? prestacaoFileName : boletoFile?.name || 'Boleto.pdf'}
                />
              </div>
            )}
          </div>

          {/* 3. Mensagem */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-gray-600 uppercase">
                Mensagem de Envio (Editável)
              </label>
              <button
                type="button"
                onClick={() => {
                  setMensagemEditadaManualmente(false);
                  setMensagem(buildDefaultMessage(destinatarioNome, cobranca.mesReferencia, !enviarSemBoleto));
                }}
                className="text-xs text-[#F47B20] hover:underline font-medium"
              >
                Restaurar texto padrão
              </button>
            </div>
            <textarea
              rows={7}
              value={mensagem}
              onChange={(e) => {
                setMensagemEditadaManualmente(true);
                setMensagem(e.target.value);
              }}
              className="w-full p-3 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-[#F47B20] outline-none leading-relaxed"
            />
          </div>

          {/* 4. Rotina Financeira */}
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={syncRotina}
              onChange={(e) => setSyncRotina(e.target.checked)}
              className="rounded border-gray-300 text-[#F47B20] focus:ring-[#F47B20]"
            />
            <span>
              Atualizar automaticamente a <strong>Rotina Financeira</strong> deste contrato ({cobranca.mesReferencia}) como concluído após o envio.
            </span>
          </label>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            className="px-4 py-2 text-gray-600 hover:bg-gray-200 rounded-lg font-medium text-sm transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirmSend}
            disabled={!canSend}
            className={`px-5 py-2.5 text-white rounded-xl font-semibold text-sm transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm ${
              sendChannel === 'email'
                ? 'bg-blue-600 hover:bg-blue-700'
                : sendChannel === 'ambos'
                ? 'bg-[#1E2732] hover:bg-[#F47B20]'
                : 'bg-green-600 hover:bg-green-700'
            }`}
          >
            {sending ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                {sendChannel === 'email'
                  ? 'Enviando por E-mail...'
                  : sendChannel === 'ambos'
                  ? 'Enviando via WhatsApp e E-mail...'
                  : 'Enviando pelo WhatsApp...'}
              </>
            ) : (
              <>
                {sendChannel === 'email' ? <Mail size={16} /> : <Send size={16} />}
                {sendChannel === 'email'
                  ? 'Confirmar e Enviar por E-mail'
                  : sendChannel === 'ambos'
                  ? 'Confirmar e Enviar (WhatsApp + E-mail)'
                  : 'Confirmar e Enviar via WhatsApp'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
