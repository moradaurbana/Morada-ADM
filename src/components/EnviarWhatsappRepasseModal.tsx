import React, { useEffect, useRef, useState } from 'react';
import { pdf } from '@react-pdf/renderer';
import { addDoc, collection, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Eye,
  FileCode2,
  FileText,
  Landmark,
  Loader2,
  Mail,
  MessageCircle,
  Paperclip,
  Receipt,
  RefreshCw,
  Send,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { ProprietarioPDF } from './PrestacaoContasPDF';
import PdfCanvasPreview from './PdfCanvasPreview';
import type { Cobranca, Repasse } from '../pages/Financeiro';

interface EnviarWhatsappRepasseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  repasse: Repasse | null;
  cobranca?: Cobranca;
  contrato: any;
  proprietario: any;
  inquilino: any;
  imovel: any;
  initialRepasseFile?: File | null;
}

interface EvolutionStatus {
  loading: boolean;
  configured: boolean;
  connected: boolean;
  state: string;
  instance?: string;
  message?: string;
}

type SendChannel = 'whatsapp' | 'email' | 'ambos';

interface EmailStatus {
  loading: boolean;
  configured: boolean;
  user?: string;
  allowedDomainsRestricted?: boolean;
  message?: string;
}

interface AttachedComprovante {
  file: File;
  base64: string;
  mimeType: string;
  dataUrl: string;
}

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

const MAX_FILE_BYTES = 12 * 1024 * 1024;

function formatMesAnoExtenso(mesReferencia?: string): string {
  if (!mesReferencia) return '';
  const [mes, ano] = mesReferencia.split('/');
  const nomeMes = MESES_PT[mes?.padStart(2, '0')] || mes || '';
  const anoCurto = ano && ano.length === 4 ? ano.slice(2) : ano || '';
  return nomeMes && anoCurto ? `${nomeMes}/${anoCurto}` : mesReferencia;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsBase64(blob: Blob): Promise<{ base64: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const idx = dataUrl.indexOf('base64,');
      resolve({
        base64: idx !== -1 ? dataUrl.slice(idx + 7) : dataUrl,
        dataUrl,
      });
    };
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo selecionado.'));
    reader.readAsDataURL(blob);
  });
}

function normalizeMimeType(file: File): string | null {
  const t = (file.type || '').toLowerCase();
  const n = file.name.toLowerCase();
  if (t === 'application/pdf' || n.endsWith('.pdf')) return 'application/pdf';
  if (t === 'image/png' || n.endsWith('.png')) return 'image/png';
  if (t === 'image/jpeg' || t === 'image/jpg' || n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
  if (t === 'image/webp' || n.endsWith('.webp')) return 'image/webp';
  return null;
}

function normalizeXmlMimeType(file: File): string | null {
  const t = (file.type || '').toLowerCase();
  const n = file.name.toLowerCase();
  if (t === 'application/xml' || t === 'text/xml' || n.endsWith('.xml')) return 'application/xml';
  return null;
}

function getSaudacaoPorHorario(): string {
  const hora = new Date().getHours();
  if (hora >= 5 && hora < 12) return 'Bom dia';
  if (hora >= 12 && hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

function buildRepasseMessage(params: {
  saudacao: string;
  mesReferencia?: string;
  includePrestacao: boolean;
  includeRepasse: boolean;
  includeCondominio: boolean;
  includeIptu: boolean;
  includeNotaFiscal: boolean;
  hasNfPdf?: boolean;
  hasNfXml?: boolean;
}): string {
  const nome = (params.saudacao || 'Proprietário(a)').trim();
  const cumprimento = getSaudacaoPorHorario();
  const mesFormatado = formatMesAnoExtenso(params.mesReferencia);

  const itens: string[] = [];
  if (params.includePrestacao) itens.push('📄 Prestação de contas');
  if (params.includeRepasse) itens.push('🏦 Comprovante de transferência do repasse de aluguel');
  if (params.includeCondominio) itens.push('🏢 Comprovante de pagamento do condomínio');
  if (params.includeIptu) itens.push('🏛️ Comprovante de pagamento do IPTU');
  if (params.includeNotaFiscal) {
    if (params.hasNfPdf && params.hasNfXml) {
      itens.push('🧾 Nota fiscal (PDF e XML)');
    } else if (params.hasNfXml) {
      itens.push('🧾 Nota fiscal (XML)');
    } else if (params.hasNfPdf) {
      itens.push('🧾 Nota fiscal (PDF)');
    } else {
      itens.push('🧾 Nota fiscal');
    }
  }

  const lista = itens.length > 0 ? `\n\nDocumentos anexos:\n${itens.join('\n')}` : '';

  return (
    `${cumprimento}, ${nome}! Tudo bem? 👋\n\n` +
    `Compartilho os documentos referentes à prestação de contas deste mês, da locação da competência ${mesFormatado}:${lista}\n\n` +
    `Qualquer dúvida sobre os valores, fico à disposição! 🤝`
  );
}

export default function EnviarWhatsappRepasseModal({
  isOpen,
  onClose,
  onSuccess,
  repasse,
  cobranca,
  contrato,
  proprietario,
  inquilino,
  imovel,
  initialRepasseFile,
}: EnviarWhatsappRepasseModalProps) {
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

  // 1. Prestação de Contas do Proprietário (PDF gerado automaticamente)
  const [includePrestacao, setIncludePrestacao] = useState(true);
  const [gerandoPrestacao, setGerandoPrestacao] = useState(false);
  const [prestacaoBase64, setPrestacaoBase64] = useState('');
  const [prestacaoFileName, setPrestacaoFileName] = useState('');
  const [prestacaoSize, setPrestacaoSize] = useState(0);

  // 2. Comprovante de Transferência do Repasse (Principal)
  const [includeRepasse, setIncludeRepasse] = useState(true);
  const [repasseAnexo, setRepasseAnexo] = useState<AttachedComprovante | null>(null);

  // 3. Comprovante de Pagamento do Condomínio (Opcional)
  const [includeCondominio, setIncludeCondominio] = useState(false);
  const [condominioAnexo, setCondominioAnexo] = useState<AttachedComprovante | null>(null);

  // 4. Comprovante de Pagamento do IPTU (Opcional)
  const [includeIptu, setIncludeIptu] = useState(false);
  const [iptuAnexo, setIptuAnexo] = useState<AttachedComprovante | null>(null);

  // 5. Nota Fiscal — PDF e/ou XML (Opcional)
  const [includeNotaFiscal, setIncludeNotaFiscal] = useState(false);
  const [notaFiscalPdfAnexo, setNotaFiscalPdfAnexo] = useState<AttachedComprovante | null>(null);
  const [notaFiscalXmlAnexo, setNotaFiscalXmlAnexo] = useState<AttachedComprovante | null>(null);

  const [previewTarget, setPreviewTarget] = useState<'none' | 'prestacao' | 'repasse' | 'condominio' | 'iptu' | 'nf_pdf'>('none');
  const [syncRotina, setSyncRotina] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{ filesSent: string[]; summary: string } | null>(null);

  const repasseInputRef = useRef<HTMLInputElement | null>(null);
  const condominioInputRef = useRef<HTMLInputElement | null>(null);
  const iptuInputRef = useRef<HTMLInputElement | null>(null);
  const nfPdfInputRef = useRef<HTMLInputElement | null>(null);
  const nfXmlInputRef = useRef<HTMLInputElement | null>(null);
  const previewSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (previewTarget !== 'none') {
      setTimeout(() => {
        previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    }
  }, [previewTarget]);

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
        setEmailStatus({ loading: false, configured: false, message: 'Usuário não autenticado.' });
        return;
      }
      const resp = await fetch('/api/email/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) {
        setEmailStatus({
          loading: false,
          configured: false,
          message: data?.error || `Falha ao verificar SMTP (HTTP ${resp.status}).`,
        });
        return;
      }
      setEmailStatus({
        loading: false,
        configured: !!data.configured,
        user: data.user || '',
        allowedDomainsRestricted: !!data.allowedDomainsRestricted,
        message: data.message,
      });
    } catch {
      setEmailStatus({
        loading: false,
        configured: false,
        message: 'Não foi possível verificar o status do e-mail no servidor.',
      });
    }
  };

  const processReceiptFile = async (
    file: File | null,
    setter: React.Dispatch<React.SetStateAction<AttachedComprovante | null>>,
    toggleInclude: React.Dispatch<React.SetStateAction<boolean>>,
    targetName: 'repasse' | 'condominio' | 'iptu' | 'nf_pdf'
  ) => {
    setErrorMsg(null);
    if (!file) {
      setter(null);
      if (previewTarget === targetName) setPreviewTarget('none');
      return;
    }

    const mimeType = normalizeMimeType(file);
    if (!mimeType) {
      setErrorMsg('Formato inválido. Envie o arquivo em PDF, PNG, JPG ou WEBP.');
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setErrorMsg('O arquivo excede o limite de 12 MB.');
      return;
    }

    try {
      const { base64, dataUrl } = await readFileAsBase64(file);
      setter({ file, base64, mimeType, dataUrl });
      toggleInclude(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao ler o arquivo.');
    }
  };

  const processXmlFile = async (file: File | null) => {
    setErrorMsg(null);
    if (!file) {
      setNotaFiscalXmlAnexo(null);
      return;
    }

    const mimeType = normalizeXmlMimeType(file);
    if (!mimeType) {
      setErrorMsg('Formato inválido para XML. Envie um arquivo com extensão .xml.');
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setErrorMsg('O arquivo XML excede o limite de 12 MB.');
      return;
    }

    try {
      const { base64, dataUrl } = await readFileAsBase64(file);
      setNotaFiscalXmlAnexo({ file, base64, mimeType, dataUrl });
      setIncludeNotaFiscal(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao ler o arquivo XML.');
    }
  };

  useEffect(() => {
    if (!isOpen || !repasse) return;

    let cancelled = false;

    const nomePadrao = (proprietario?.nomeFinanceiro || proprietario?.nome || '').trim();
    const numeroPadrao = (proprietario?.whatsappFinanceiro || proprietario?.telefone || '').trim();
    const emailPadrao = (proprietario?.emailFinanceiro || proprietario?.email || '').trim();
    const mesExtenso = formatMesAnoExtenso(repasse.mesReferencia);

    // Sugere automaticamente Condomínio / IPTU se o repasse possui desconto administrado pela imobiliária
    const condPelaAdm =
      repasse.tipoCondominio === 'desconto' ||
      (Number(repasse.valorCondominio) > 0 && repasse.tipoCondominio !== 'repasse');
    const iptuPelaAdm =
      repasse.tipoIptu === 'desconto' ||
      (Number(repasse.valorIptu) > 0 && repasse.tipoIptu !== 'repasse');

    setSendChannel('whatsapp');
    setDestinatarioNome(nomePadrao);
    setDestinatarioNumero(numeroPadrao);
    setDestinatarioEmail(emailPadrao);
    setEmailAssunto(
      `Prestação de Contas e Repasse — ${mesExtenso || repasse.mesReferencia}${
        contrato?.codigo ? ` (${contrato.codigo})` : ''
      }`
    );
    setIncludePrestacao(true);
    setIncludeRepasse(true);
    setIncludeCondominio(condPelaAdm);
    setIncludeIptu(iptuPelaAdm);
    setIncludeNotaFiscal(false);
    setMensagemEditadaManualmente(false);
    setMensagem(
      buildRepasseMessage({
        saudacao: nomePadrao,
        mesReferencia: repasse.mesReferencia,
        includePrestacao: true,
        includeRepasse: true,
        includeCondominio: condPelaAdm,
        includeIptu: iptuPelaAdm,
        includeNotaFiscal: false,
      })
    );

    setCondominioAnexo(null);
    setIptuAnexo(null);
    setNotaFiscalPdfAnexo(null);
    setNotaFiscalXmlAnexo(null);
    setPreviewTarget('none');
    setSyncRotina(true);
    setErrorMsg(null);
    setSuccessInfo(null);

    if (initialRepasseFile) {
      processReceiptFile(initialRepasseFile, setRepasseAnexo, setIncludeRepasse, 'repasse');
    } else {
      setRepasseAnexo(null);
    }

    checkEvolutionStatus();
    checkEmailStatus();

    const gerarPdfProprietario = async () => {
      setGerandoPrestacao(true);
      try {
        const blob = await pdf(
          <ProprietarioPDF
            repasse={repasse}
            cobranca={cobranca}
            contrato={contrato}
            proprietario={proprietario}
            inquilino={inquilino}
            imovel={imovel}
            isComplementar={repasse.isComplementar}
          />
        ).toBlob();

        if (cancelled) return;

        const { base64 } = await readFileAsBase64(blob);
        if (cancelled) return;

        const safeNome = (proprietario?.nome || 'Proprietario').replace(/[\\/:*?"<>|]/g, '_');
        const fileName = `Prestacao_Repasse_${safeNome}_${repasse.mesReferencia.replace('/', '-')}.pdf`;

        setPrestacaoBase64(base64);
        setPrestacaoFileName(fileName);
        setPrestacaoSize(blob.size);
      } catch (err) {
        if (!cancelled) {
          console.error('Erro ao gerar PDF do proprietário:', err);
          setErrorMsg('Não foi possível gerar o PDF da Prestação de Contas do proprietário.');
        }
      } finally {
        if (!cancelled) setGerandoPrestacao(false);
      }
    };

    gerarPdfProprietario();

    return () => {
      cancelled = true;
    };
  }, [isOpen, repasse?.id, initialRepasseFile]);

  // Atualiza automaticamente a mensagem discriminada sempre que a seleção muda (enquanto não editada manualmente)
  useEffect(() => {
    if (!isOpen || !repasse || mensagemEditadaManualmente) return;
    setMensagem(
      buildRepasseMessage({
        saudacao: destinatarioNome,
        mesReferencia: repasse.mesReferencia,
        includePrestacao,
        includeRepasse,
        includeCondominio,
        includeIptu,
        includeNotaFiscal,
        hasNfPdf: !!notaFiscalPdfAnexo,
        hasNfXml: !!notaFiscalXmlAnexo,
      })
    );
  }, [
    isOpen,
    repasse?.id,
    destinatarioNome,
    includePrestacao,
    includeRepasse,
    includeCondominio,
    includeIptu,
    includeNotaFiscal,
    notaFiscalPdfAnexo,
    notaFiscalXmlAnexo,
    mensagemEditadaManualmente,
  ]);

  if (!isOpen || !repasse) return null;

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

  const sendViaWhatsApp = sendChannel === 'whatsapp' || sendChannel === 'ambos';
  const sendViaEmail = sendChannel === 'email' || sendChannel === 'ambos';

  const nfAttachmentsCount =
    includeNotaFiscal ? (notaFiscalPdfAnexo ? 1 : 0) + (notaFiscalXmlAnexo ? 1 : 0) : 0;

  const selectedCount =
    (includePrestacao ? 1 : 0) +
    (includeRepasse ? 1 : 0) +
    (includeCondominio ? 1 : 0) +
    (includeIptu ? 1 : 0) +
    nfAttachmentsCount;

  const missingFiles: string[] = [];
  if (includePrestacao && !prestacaoBase64) missingFiles.push('Prestação de Contas (PDF)');
  if (includeRepasse && !repasseAnexo) missingFiles.push('Comprovante de Transferência do Repasse');
  if (includeCondominio && !condominioAnexo) missingFiles.push('Comprovante do Condomínio');
  if (includeIptu && !iptuAnexo) missingFiles.push('Comprovante do IPTU');
  if (includeNotaFiscal && !notaFiscalPdfAnexo && !notaFiscalXmlAnexo) {
    missingFiles.push('Nota Fiscal (PDF ou XML)');
  }

  const emailValido = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/.test(destinatarioEmail.trim());

  const canSend =
    !sending &&
    !gerandoPrestacao &&
    selectedCount > 0 &&
    missingFiles.length === 0 &&
    (!sendViaWhatsApp || !!destinatarioNumero.trim()) &&
    (!sendViaEmail || (emailValido && !!emailAssunto.trim())) &&
    !!mensagem.trim();

  const comboLabelParts: string[] = [];
  if (includePrestacao) comboLabelParts.push('Prestação');
  if (includeRepasse) comboLabelParts.push('Comprovante de Repasse');
  if (includeCondominio) comboLabelParts.push('Condomínio');
  if (includeIptu) comboLabelParts.push('IPTU');
  if (includeNotaFiscal) {
    if (notaFiscalPdfAnexo && notaFiscalXmlAnexo) comboLabelParts.push('NF (PDF + XML)');
    else if (notaFiscalXmlAnexo) comboLabelParts.push('NF (XML)');
    else if (notaFiscalPdfAnexo) comboLabelParts.push('NF (PDF)');
    else comboLabelParts.push('Nota Fiscal');
  }
  const comboResumo =
    comboLabelParts.length > 0 ? comboLabelParts.join(' + ') : 'Nenhum documento selecionado';

  const handleConfirmSend = async () => {
    setErrorMsg(null);

    if (sendViaWhatsApp && !destinatarioNumero.trim()) {
      setErrorMsg('Informe o número de WhatsApp do proprietário.');
      return;
    }
    if (sendViaEmail && !emailValido) {
      setErrorMsg('Informe um endereço de e-mail válido para o proprietário.');
      return;
    }
    if (sendViaEmail && !emailAssunto.trim()) {
      setErrorMsg('Informe o assunto do e-mail.');
      return;
    }
    if (selectedCount === 0) {
      setErrorMsg('Marque pelo menos um documento ou comprovante para enviar.');
      return;
    }
    if (missingFiles.length > 0) {
      setErrorMsg(`Anexe o(s) arquivo(s) selecionado(s): ${missingFiles.join(', ')}.`);
      return;
    }

    const attachments: Array<{
      id: string;
      label: string;
      fileName: string;
      mimeType: string;
      base64: string;
    }> = [];

    if (includePrestacao && prestacaoBase64) {
      attachments.push({
        id: 'prestacao_proprietario',
        label: 'Prestação de contas / recibo de repasse',
        fileName: prestacaoFileName,
        mimeType: 'application/pdf',
        base64: prestacaoBase64,
      });
    }
    if (includeRepasse && repasseAnexo) {
      attachments.push({
        id: 'comprovante_repasse',
        label: 'Comprovante de transferência do repasse de aluguel',
        fileName: repasseAnexo.file.name,
        mimeType: repasseAnexo.mimeType,
        base64: repasseAnexo.base64,
      });
    }
    if (includeCondominio && condominioAnexo) {
      attachments.push({
        id: 'comprovante_condominio',
        label: 'Comprovante de pagamento do condomínio',
        fileName: condominioAnexo.file.name,
        mimeType: condominioAnexo.mimeType,
        base64: condominioAnexo.base64,
      });
    }
    if (includeIptu && iptuAnexo) {
      attachments.push({
        id: 'comprovante_iptu',
        label: 'Comprovante de pagamento do IPTU',
        fileName: iptuAnexo.file.name,
        mimeType: iptuAnexo.mimeType,
        base64: iptuAnexo.base64,
      });
    }
    if (includeNotaFiscal && notaFiscalPdfAnexo) {
      attachments.push({
        id: 'nota_fiscal_pdf',
        label: 'Nota fiscal (PDF)',
        fileName: notaFiscalPdfAnexo.file.name,
        mimeType: notaFiscalPdfAnexo.mimeType,
        base64: notaFiscalPdfAnexo.base64,
      });
    }
    if (includeNotaFiscal && notaFiscalXmlAnexo) {
      attachments.push({
        id: 'nota_fiscal_xml',
        label: 'Nota fiscal (XML)',
        fileName: notaFiscalXmlAnexo.file.name,
        mimeType: notaFiscalXmlAnexo.mimeType,
        base64: notaFiscalXmlAnexo.base64,
      });
    }

    const comprovantesIds = attachments.map(a => a.id);

    const recordAuditLog = async (
      canal: 'whatsapp' | 'email',
      status: 'sucesso' | 'parcial' | 'erro',
      opts?: {
        sentAt?: string;
        phone?: string;
        email?: string;
        filesSent?: string[];
        erroMensagem?: string;
      }
    ) => {
      try {
        await addDoc(collection(db, 'notificacoes_enviadas'), {
          tipo: canal === 'email' ? 'email_repasse_proprietario' : 'whatsapp_repasse_proprietario',
          canal,
          status,
          repasseId: repasse.id,
          contratoId: repasse.contratoId,
          contratoCodigo: contrato?.codigo || '',
          proprietarioId: repasse.proprietarioId,
          mesReferencia: repasse.mesReferencia,
          destinatarioNome: destinatarioNome.trim() || proprietario?.nome || '',
          ...(canal === 'whatsapp'
            ? { destinatarioNumero: opts?.phone || destinatarioNumero.trim() }
            : { destinatarioEmail: opts?.email || destinatarioEmail.trim() }),
          comprovantesIncluidos: comprovantesIds,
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

      const repasseUpdate: Record<string, any> = {};
      const succeededChannels: string[] = [];
      const failedMessages: string[] = [];
      let filesSentFinal: string[] = [];
      let latestSentAt = new Date().toISOString();

      if (sendViaWhatsApp) {
        try {
          const response = await fetch('/api/whatsapp/send-repasse', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              phone: destinatarioNumero,
              message: mensagem,
              attachments,
            }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok || !data) {
            const msg =
              data?.error ||
              `Falha no WhatsApp (HTTP ${response.status}).`;
            await recordAuditLog('whatsapp', data?.partialSuccess ? 'parcial' : 'erro', {
              filesSent: Array.isArray(data?.filesSent) ? data.filesSent : [],
              erroMensagem: msg,
            });
            failedMessages.push(`WhatsApp: ${msg}`);
          } else {
            const sentAt = data.sentAt || new Date().toISOString();
            latestSentAt = sentAt;
            repasseUpdate.whatsappEnviado = true;
            repasseUpdate.whatsappEnviadoEm = sentAt;
            repasseUpdate.whatsappDestinatarioNome = destinatarioNome.trim() || proprietario?.nome || '';
            repasseUpdate.whatsappDestinatarioNumero = data.phone || destinatarioNumero.trim();
            repasseUpdate.whatsappComprovantesEnviados = comprovantesIds;
            const sentList = Array.isArray(data.filesSent) ? data.filesSent : attachments.map(a => a.fileName);
            filesSentFinal = sentList;
            await recordAuditLog('whatsapp', 'sucesso', {
              sentAt,
              phone: data.phone || destinatarioNumero.trim(),
              filesSent: sentList,
            });
            succeededChannels.push(`WhatsApp (${data.phone || destinatarioNumero.trim()})`);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Erro de comunicação ao tentar enviar pelo WhatsApp.';
          await recordAuditLog('whatsapp', 'erro', { erroMensagem: msg });
          failedMessages.push(`WhatsApp: ${msg}`);
        }
      }

      if (sendViaEmail) {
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
              attachments,
            }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok || !data) {
            const msg = data?.error || `Falha no e-mail (HTTP ${response.status}).`;
            await recordAuditLog('email', 'erro', { erroMensagem: msg });
            failedMessages.push(`E-mail: ${msg}`);
          } else {
            const sentAt = data.sentAt || new Date().toISOString();
            latestSentAt = sentAt;
            repasseUpdate.emailEnviado = true;
            repasseUpdate.emailEnviadoEm = sentAt;
            repasseUpdate.emailDestinatario = data.email || destinatarioEmail.trim();
            repasseUpdate.emailComprovantesEnviados = comprovantesIds;
            const sentList = Array.isArray(data.filesSent) ? data.filesSent : attachments.map(a => a.fileName);
            filesSentFinal = sentList;
            await recordAuditLog('email', 'sucesso', {
              sentAt,
              email: data.email || destinatarioEmail.trim(),
              filesSent: sentList,
            });
            succeededChannels.push(`E-mail (${data.email || destinatarioEmail.trim()})`);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Erro de comunicação ao tentar enviar por e-mail.';
          await recordAuditLog('email', 'erro', { erroMensagem: msg });
          failedMessages.push(`E-mail: ${msg}`);
        }
      }

      if (Object.keys(repasseUpdate).length > 0) {
        await updateDoc(doc(db, 'repasses', repasse.id), repasseUpdate);
      }

      if (
        succeededChannels.length > 0 &&
        syncRotina &&
        repasse.mesReferencia &&
        repasse.mesReferencia.includes('/')
      ) {
        const [mes, ano] = repasse.mesReferencia.split('/');
        const fechamentoDocId = `${repasse.contratoId}_${mes.padStart(2, '0')}_${ano}`;
        const rotinaUpdate: Record<string, any> = {
          contratoId: repasse.contratoId,
          mesReferencia: repasse.mesReferencia,
          passo1_prestacao_inquilino: true,
          passo4_identificar_pagamento: true,
          passo5_pagar_condominio_iptu: true,
          passo7_prestacao_proprietario: true,
          passo8_repasse_proprietario: true,
          passo9_enviar_whats_proprietario: true,
          updatedAt: latestSentAt,
        };
        if (cobranca?.boletoAnexadoNome) rotinaUpdate.passo2_boleto_inquilino = true;
        if (cobranca?.whatsappEnviado || cobranca?.emailEnviado) {
          rotinaUpdate.passo3_enviar_whats_inquilino = true;
        }

        await setDoc(doc(db, 'fechamentos_mensais', fechamentoDocId), rotinaUpdate, { merge: true });
      }

      if (succeededChannels.length > 0) {
        setSuccessInfo({
          filesSent: filesSentFinal,
          summary: succeededChannels.join(' e '),
        });
      }
      if (failedMessages.length > 0) {
        setErrorMsg(failedMessages.join(' | '));
      } else if (succeededChannels.length > 0) {
        setTimeout(() => {
          onSuccess();
        }, 900);
      }
    } finally {
      setSending(false);
    }
  };

  const renderAttachmentPreview = () => {
    if (previewTarget === 'none') return null;

    if (previewTarget === 'prestacao' && prestacaoBase64) {
      return (
        <div ref={previewSectionRef} className="border border-gray-200 rounded-xl overflow-hidden bg-gray-100">
          <div className="px-3 py-2 bg-gray-200/70 flex items-center justify-between text-xs font-medium text-gray-700">
            <span className="truncate pr-2">Pré-visualização: {prestacaoFileName}</span>
            <button type="button" onClick={() => setPreviewTarget('none')} className="text-gray-600 hover:text-gray-900 shrink-0">
              Fechar visualização
            </button>
          </div>
          <PdfCanvasPreview base64Data={prestacaoBase64} fileName={prestacaoFileName} />
        </div>
      );
    }

    const activeAnexo =
      previewTarget === 'repasse'
        ? repasseAnexo
        : previewTarget === 'condominio'
        ? condominioAnexo
        : previewTarget === 'iptu'
        ? iptuAnexo
        : previewTarget === 'nf_pdf'
        ? notaFiscalPdfAnexo
        : null;

    if (!activeAnexo) return null;

    return (
      <div ref={previewSectionRef} className="border border-gray-200 rounded-xl overflow-hidden bg-gray-100">
        <div className="px-3 py-2 bg-gray-200/70 flex items-center justify-between text-xs font-medium text-gray-700">
          <span className="truncate pr-2">Pré-visualização: {activeAnexo.file.name}</span>
          <button type="button" onClick={() => setPreviewTarget('none')} className="text-gray-600 hover:text-gray-900 shrink-0">
            Fechar visualização
          </button>
        </div>
        {activeAnexo.mimeType === 'application/pdf' ? (
          <PdfCanvasPreview base64Data={activeAnexo.base64} fileName={activeAnexo.file.name} />
        ) : (
          <div className="p-3 bg-gray-100 flex justify-center max-h-80 overflow-y-auto">
            <img
              src={activeAnexo.dataUrl}
              alt={activeAnexo.file.name}
              className="max-w-full h-auto rounded border border-gray-200 bg-white shadow-sm object-contain"
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 bg-black/55 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-[#1E2732] text-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-green-500/20 text-green-400">
              <MessageCircle size={22} />
            </div>
            <div>
              <h2 className="text-lg font-bold">Conferência de Repasse — Proprietário</h2>
              <p className="text-xs text-gray-300">
                {contrato?.codigo ? `${contrato.codigo} • ` : ''}
                {proprietario?.nome || 'Proprietário'} • Competência {repasse.mesReferencia} • Líquido {formatCurrency(repasse.valorLiquido)}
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

        {/* Barra de Seleção de Canal + Status */}
        <div className="px-6 py-2.5 bg-gray-50 border-b border-gray-100 space-y-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="inline-flex bg-white p-0.5 rounded-lg border border-gray-200"
              role="group"
              aria-label="Canal de envio"
            >
              {(
                [
                  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
                  { id: 'email', label: 'E-mail', icon: Mail },
                  { id: 'ambos', label: 'Ambos', icon: Send },
                ] as const
              ).map(opt => {
                const Icon = opt.icon;
                const active = sendChannel === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSendChannel(opt.id)}
                    className={`px-3 py-1.5 rounded-md font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-[#1E2732] text-white'
                        : 'text-gray-600 hover:text-[#1E2732]'
                    }`}
                  >
                    <Icon size={13} />
                    <span>{opt.label}</span>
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
                  <span className="inline-flex items-center gap-1.5 text-green-700 bg-green-100 px-2.5 py-1 rounded-md font-semibold">
                    <Wifi size={12} />
                    WhatsApp OK ({evoStatus.instance})
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-red-700 bg-red-100 px-2.5 py-1 rounded-md font-semibold">
                    <WifiOff size={12} />
                    {!evoStatus.configured ? 'Evolution não config.' : `WhatsApp ${evoStatus.state}`}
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
                  <span className="inline-flex items-center gap-1.5 text-blue-700 bg-blue-100 px-2.5 py-1 rounded-md font-semibold">
                    <Mail size={12} />
                    E-mail pronto{emailStatus.user ? ` (${emailStatus.user})` : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-amber-800 bg-amber-100 px-2.5 py-1 rounded-md font-semibold">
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
                <RefreshCw size={12} className={evoStatus.loading || emailStatus.loading ? 'animate-spin' : ''} />
                Atualizar
              </button>
            </div>
          </div>

          {sendViaWhatsApp && !evoStatus.loading && !evoStatus.connected && evoStatus.message && (
            <p className="text-[11px] text-red-700 bg-red-50/80 border border-red-100 rounded-lg px-2.5 py-1.5">
              {evoStatus.message}
            </p>
          )}
          {sendViaEmail && !emailStatus.loading && !emailStatus.configured && emailStatus.message && (
            <p className="text-[11px] text-amber-800 bg-amber-50/80 border border-amber-200 rounded-lg px-2.5 py-1.5">
              {emailStatus.message}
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
                  Enviado via {successInfo.summary}: {successInfo.filesSent.join(', ')}.
                </p>
              </div>
            </div>
          )}

          {/* 1. Destinatário */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 uppercase">
                Proprietário / Responsável (Saudação)
              </label>
              <input
                type="text"
                value={destinatarioNome}
                onChange={(e) => setDestinatarioNome(e.target.value)}
                placeholder="Ex: Roberto"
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
                  E-mail do Proprietário *
                </label>
                <input
                  type="email"
                  value={destinatarioEmail}
                  onChange={(e) => setDestinatarioEmail(e.target.value)}
                  placeholder="Ex: proprietario@email.com"
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                />
              </div>
            )}

            {sendViaEmail && (
              <div className={sendChannel === 'ambos' ? 'md:col-span-2 space-y-1' : 'md:col-span-2 space-y-1'}>
                <label className="text-xs font-semibold text-gray-600 uppercase">
                  Assunto do E-mail *
                </label>
                <input
                  type="text"
                  value={emailAssunto}
                  onChange={(e) => setEmailAssunto(e.target.value)}
                  placeholder="Prestação de Contas e Repasse"
                  maxLength={200}
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                />
              </div>
            )}
          </div>

          {/* 2. Controle do que será enviado */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-gray-600 uppercase">
                Controle dos Comprovantes a Enviar
              </label>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#1E2732]/10 text-[#1E2732]">
                Selecionado: {comboResumo}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Card 1: Prestação de Contas do Proprietário */}
              <div
                className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2 transition-colors ${
                  includePrestacao ? 'border-orange-200 bg-orange-50/40' : 'border-gray-200 bg-gray-50 opacity-70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={includePrestacao}
                      onChange={(e) => setIncludePrestacao(e.target.checked)}
                      className="mt-1 rounded border-gray-300 text-[#F47B20] focus:ring-[#F47B20]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#1E2732] flex items-center gap-1.5">
                        <FileText size={14} className="text-[#F47B20] shrink-0" />
                        Prestação de Contas (Sistema)
                      </p>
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
                  </label>
                </div>
                {includePrestacao && prestacaoBase64 && (
                  <div className="flex items-center gap-2 pt-1 pl-6">
                    <button
                      type="button"
                      onClick={() => setPreviewTarget(previewTarget === 'prestacao' ? 'none' : 'prestacao')}
                      className="text-xs font-medium text-[#1E2732] hover:text-[#F47B20] inline-flex items-center gap-1 bg-white border border-gray-200 px-2.5 py-1 rounded-md"
                    >
                      <Eye size={13} />
                      {previewTarget === 'prestacao' ? 'Ocultar' : 'Visualizar'}
                    </button>
                  </div>
                )}
              </div>

              {/* Card 2: Comprovante de Transferência do Repasse (Principal) */}
              <div
                className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2 transition-colors ${
                  !includeRepasse
                    ? 'border-gray-200 bg-gray-50 opacity-70'
                    : repasseAnexo
                    ? 'border-green-200 bg-green-50/50'
                    : 'border-dashed border-orange-300 bg-orange-50/30'
                }`}
              >
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeRepasse}
                    onChange={(e) => setIncludeRepasse(e.target.checked)}
                    className="mt-1 rounded border-gray-300 text-[#F47B20] focus:ring-[#F47B20]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#1E2732] flex items-center gap-1.5">
                      <Landmark size={14} className="text-green-600 shrink-0" />
                      Comprovante do Repasse (Principal)
                    </p>
                    {repasseAnexo ? (
                      <p className="text-xs text-green-800 truncate mt-0.5" title={repasseAnexo.file.name}>
                        {repasseAnexo.file.name} ({formatBytes(repasseAnexo.file.size)})
                      </p>
                    ) : (
                      <p className="text-xs text-gray-500 mt-0.5">
                        PIX / TED da transferência do aluguel (PDF ou Imagem)
                      </p>
                    )}
                  </div>
                </label>

                <div className="flex flex-wrap items-center gap-2 pt-1 pl-6">
                  <input
                    ref={repasseInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      if (f) processReceiptFile(f, setRepasseAnexo, setIncludeRepasse, 'repasse');
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => repasseInputRef.current?.click()}
                    className="text-xs font-medium text-[#F47B20] hover:bg-orange-100 inline-flex items-center gap-1 bg-white border border-orange-200 px-2.5 py-1 rounded-md"
                  >
                    <Upload size={13} />
                    {repasseAnexo ? 'Trocar' : 'Anexar Comprovante'}
                  </button>
                  {repasseAnexo && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPreviewTarget(previewTarget === 'repasse' ? 'none' : 'repasse')}
                        className="text-xs font-medium text-[#1E2732] hover:text-[#F47B20] inline-flex items-center gap-1 bg-white border border-gray-200 px-2.5 py-1 rounded-md"
                      >
                        <Eye size={13} />
                        {previewTarget === 'repasse' ? 'Ocultar' : 'Visualizar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => processReceiptFile(null, setRepasseAnexo, setIncludeRepasse, 'repasse')}
                        className="text-xs text-red-600 hover:underline ml-auto"
                      >
                        Remover
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Card 3: Comprovante do Condomínio (Opcional) */}
              <div
                className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2 transition-colors ${
                  !includeCondominio
                    ? 'border-gray-200 bg-gray-50 opacity-75'
                    : condominioAnexo
                    ? 'border-green-200 bg-green-50/50'
                    : 'border-dashed border-blue-300 bg-blue-50/30'
                }`}
              >
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeCondominio}
                    onChange={(e) => setIncludeCondominio(e.target.checked)}
                    className="mt-1 rounded border-gray-300 text-[#F47B20] focus:ring-[#F47B20]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#1E2732] flex items-center gap-1.5">
                      <Building2 size={14} className="text-blue-600 shrink-0" />
                      Comprovante do Condomínio (Opcional)
                    </p>
                    {condominioAnexo ? (
                      <p className="text-xs text-green-800 truncate mt-0.5" title={condominioAnexo.file.name}>
                        {condominioAnexo.file.name} ({formatBytes(condominioAnexo.file.size)})
                      </p>
                    ) : (
                      <p className="text-xs text-gray-500 mt-0.5">
                        {includeCondominio
                          ? 'Anexe o comprovante de pagamento do condomínio'
                          : 'Marque caso a imobiliária tenha pago o condomínio'}
                      </p>
                    )}
                  </div>
                </label>

                <div className="flex flex-wrap items-center gap-2 pt-1 pl-6">
                  <input
                    ref={condominioInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      if (f) processReceiptFile(f, setCondominioAnexo, setIncludeCondominio, 'condominio');
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => condominioInputRef.current?.click()}
                    className="text-xs font-medium text-blue-700 hover:bg-blue-100 inline-flex items-center gap-1 bg-white border border-blue-200 px-2.5 py-1 rounded-md"
                  >
                    <Paperclip size={13} />
                    {condominioAnexo ? 'Trocar' : 'Anexar Condomínio'}
                  </button>
                  {condominioAnexo && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPreviewTarget(previewTarget === 'condominio' ? 'none' : 'condominio')}
                        className="text-xs font-medium text-[#1E2732] hover:text-[#F47B20] inline-flex items-center gap-1 bg-white border border-gray-200 px-2.5 py-1 rounded-md"
                      >
                        <Eye size={13} />
                        {previewTarget === 'condominio' ? 'Ocultar' : 'Visualizar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          processReceiptFile(null, setCondominioAnexo, setIncludeCondominio, 'condominio');
                          setIncludeCondominio(false);
                        }}
                        className="text-xs text-red-600 hover:underline ml-auto"
                      >
                        Remover
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Card 4: Comprovante do IPTU (Opcional) */}
              <div
                className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2 transition-colors ${
                  !includeIptu
                    ? 'border-gray-200 bg-gray-50 opacity-75'
                    : iptuAnexo
                    ? 'border-green-200 bg-green-50/50'
                    : 'border-dashed border-purple-300 bg-purple-50/30'
                }`}
              >
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeIptu}
                    onChange={(e) => setIncludeIptu(e.target.checked)}
                    className="mt-1 rounded border-gray-300 text-[#F47B20] focus:ring-[#F47B20]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#1E2732] flex items-center gap-1.5">
                      <Receipt size={14} className="text-purple-600 shrink-0" />
                      Comprovante do IPTU (Opcional)
                    </p>
                    {iptuAnexo ? (
                      <p className="text-xs text-green-800 truncate mt-0.5" title={iptuAnexo.file.name}>
                        {iptuAnexo.file.name} ({formatBytes(iptuAnexo.file.size)})
                      </p>
                    ) : (
                      <p className="text-xs text-gray-500 mt-0.5">
                        {includeIptu
                          ? 'Anexe o comprovante de pagamento do IPTU'
                          : 'Marque caso a imobiliária tenha pago o IPTU'}
                      </p>
                    )}
                  </div>
                </label>

                <div className="flex flex-wrap items-center gap-2 pt-1 pl-6">
                  <input
                    ref={iptuInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      if (f) processReceiptFile(f, setIptuAnexo, setIncludeIptu, 'iptu');
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => iptuInputRef.current?.click()}
                    className="text-xs font-medium text-purple-700 hover:bg-purple-100 inline-flex items-center gap-1 bg-white border border-purple-200 px-2.5 py-1 rounded-md"
                  >
                    <Paperclip size={13} />
                    {iptuAnexo ? 'Trocar' : 'Anexar IPTU'}
                  </button>
                  {iptuAnexo && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPreviewTarget(previewTarget === 'iptu' ? 'none' : 'iptu')}
                        className="text-xs font-medium text-[#1E2732] hover:text-[#F47B20] inline-flex items-center gap-1 bg-white border border-gray-200 px-2.5 py-1 rounded-md"
                      >
                        <Eye size={13} />
                        {previewTarget === 'iptu' ? 'Ocultar' : 'Visualizar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          processReceiptFile(null, setIptuAnexo, setIncludeIptu, 'iptu');
                          setIncludeIptu(false);
                        }}
                        className="text-xs text-red-600 hover:underline ml-auto"
                      >
                        Remover
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Card 5: Nota Fiscal — PDF e/ou XML (Opcional) */}
              <div
                className={`md:col-span-2 p-3.5 rounded-xl border flex flex-col gap-3 transition-colors ${
                  !includeNotaFiscal
                    ? 'border-gray-200 bg-gray-50 opacity-75'
                    : notaFiscalPdfAnexo || notaFiscalXmlAnexo
                    ? 'border-green-200 bg-green-50/50'
                    : 'border-dashed border-amber-300 bg-amber-50/30'
                }`}
              >
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeNotaFiscal}
                    onChange={(e) => setIncludeNotaFiscal(e.target.checked)}
                    className="mt-1 rounded border-gray-300 text-[#F47B20] focus:ring-[#F47B20]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#1E2732] flex items-center gap-1.5">
                      <FileText size={14} className="text-amber-600 shrink-0" />
                      Nota Fiscal (Opcional — PDF e/ou XML)
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Anexe apenas o PDF, apenas o XML ou os dois juntos. Só será citada na mensagem se estiver marcada.
                    </p>
                  </div>
                </label>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pl-6">
                  {/* Slot PDF da Nota Fiscal */}
                  <div className="p-2.5 rounded-lg bg-white border border-gray-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#1E2732] inline-flex items-center gap-1.5">
                        <FileText size={13} className="text-amber-600 shrink-0" />
                        Arquivo PDF (DANFSE)
                      </span>
                      {notaFiscalPdfAnexo && (
                        <button
                          type="button"
                          onClick={() => processReceiptFile(null, setNotaFiscalPdfAnexo, setIncludeNotaFiscal, 'nf_pdf')}
                          className="text-[11px] text-red-600 hover:underline"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                    {notaFiscalPdfAnexo && (
                      <p className="text-[11px] text-green-800 truncate" title={notaFiscalPdfAnexo.file.name}>
                        {notaFiscalPdfAnexo.file.name} ({formatBytes(notaFiscalPdfAnexo.file.size)})
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={nfPdfInputRef}
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0] || null;
                          if (f) processReceiptFile(f, setNotaFiscalPdfAnexo, setIncludeNotaFiscal, 'nf_pdf');
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => nfPdfInputRef.current?.click()}
                        className="text-[11px] font-medium text-amber-700 hover:bg-amber-50 inline-flex items-center gap-1 bg-white border border-amber-200 px-2.5 py-1 rounded-md"
                      >
                        <Upload size={12} />
                        {notaFiscalPdfAnexo ? 'Trocar PDF' : 'Anexar PDF'}
                      </button>
                      {notaFiscalPdfAnexo && (
                        <button
                          type="button"
                          onClick={() => setPreviewTarget(previewTarget === 'nf_pdf' ? 'none' : 'nf_pdf')}
                          className="text-[11px] font-medium text-[#1E2732] hover:text-[#F47B20] inline-flex items-center gap-1 bg-white border border-gray-200 px-2.5 py-1 rounded-md"
                        >
                          <Eye size={12} />
                          {previewTarget === 'nf_pdf' ? 'Ocultar' : 'Visualizar'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Slot XML da Nota Fiscal */}
                  <div className="p-2.5 rounded-lg bg-white border border-gray-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#1E2732] inline-flex items-center gap-1.5">
                        <FileCode2 size={13} className="text-indigo-600 shrink-0" />
                        Arquivo XML
                      </span>
                      {notaFiscalXmlAnexo && (
                        <button
                          type="button"
                          onClick={() => processXmlFile(null)}
                          className="text-[11px] text-red-600 hover:underline"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                    {notaFiscalXmlAnexo && (
                      <p className="text-[11px] text-green-800 truncate" title={notaFiscalXmlAnexo.file.name}>
                        {notaFiscalXmlAnexo.file.name} ({formatBytes(notaFiscalXmlAnexo.file.size)})
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={nfXmlInputRef}
                        type="file"
                        accept=".xml,application/xml,text/xml"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0] || null;
                          if (f) processXmlFile(f);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => nfXmlInputRef.current?.click()}
                        className="text-[11px] font-medium text-indigo-700 hover:bg-indigo-50 inline-flex items-center gap-1 bg-white border border-indigo-200 px-2.5 py-1 rounded-md"
                      >
                        <Upload size={12} />
                        {notaFiscalXmlAnexo ? 'Trocar XML' : 'Anexar XML'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {renderAttachmentPreview()}
          </div>

          {/* 3. Mensagem discriminada automaticamente */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-gray-600 uppercase">
                Mensagem de Envio (Discriminada conforme seleção)
              </label>
              <button
                type="button"
                onClick={() => {
                  setMensagemEditadaManualmente(false);
                  setMensagem(
                    buildRepasseMessage({
                      saudacao: destinatarioNome,
                      mesReferencia: repasse.mesReferencia,
                      includePrestacao,
                      includeRepasse,
                      includeCondominio,
                      includeIptu,
                      includeNotaFiscal,
                      hasNfPdf: !!notaFiscalPdfAnexo,
                      hasNfXml: !!notaFiscalXmlAnexo,
                    })
                  );
                }}
                className="text-xs text-[#F47B20] hover:underline font-medium"
              >
                Atualizar texto com itens selecionados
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
              Atualizar automaticamente a <strong>Rotina Financeira</strong> do proprietário ({repasse.mesReferencia}) após o envio.
            </span>
          </label>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-gray-500">
            {missingFiles.length > 0
              ? `Pendente anexar: ${missingFiles.join(', ')}`
              : `${selectedCount} ${selectedCount === 1 ? 'documento pronto' : 'documentos prontos'} para envio`}
          </p>
          <div className="flex items-center gap-3">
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
                  ? 'bg-[#1E2732] hover:bg-[#111827]'
                  : 'bg-green-600 hover:bg-green-700'
              }`}
            >
              {sending ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  {sendChannel === 'email'
                    ? 'Enviando por E-mail...'
                    : sendChannel === 'ambos'
                    ? 'Enviando (WhatsApp + E-mail)...'
                    : 'Enviando pelo WhatsApp...'}
                </>
              ) : (
                <>
                  <Send size={16} />
                  {sendChannel === 'email'
                    ? `Enviar por E-mail (${selectedCount})`
                    : sendChannel === 'ambos'
                    ? `Enviar nos 2 Canais (${selectedCount})`
                    : `Confirmar e Enviar (${selectedCount})`}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
