import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, deleteField, where } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  Calendar,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle,
  CheckCircle2,
  Clock,
  Home,
  User,
  Check,
  Calculator,
  Download,
  X as XIcon,
  MessageCircle,
  FileText,
  Building2,
  Settings,
  Send,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  BellRing,
  Play,
  RefreshCw,
  Server,
} from 'lucide-react';
import {
  format,
  addDays,
  addMonths,
  isAfter,
  isBefore,
  differenceInDays,
  parseISO,
  addYears,
  subMonths,
  setYear,
  getYear,
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { IndicesService } from '../services/indicesService';
import { Document, Page, Text, View, StyleSheet, PDFDownloadLink, Image } from '@react-pdf/renderer';
import { LOGOS } from '../constants/images';
import extenso from 'extenso';
import {
  ADMIN_ALERT_CONFIG_DOC_ID,
  AdminAlertConfig,
  buildAdminWhatsAppAlertMessage,
  buildOperationalAlerts,
  ContaImovelAlert,
  DEFAULT_ADMIN_ALERT_CONFIG,
  dispatchAdminWhatsAppAlert,
  PrestacaoPrepAlert,
  syncBackendSchedulerWithData,
  syncBackendSchedulerFromFirestore,
} from '../lib/operationalAlerts';

const logo1Path = LOGOS.logo1;

// Estilos do PDF para a Carta de Reajuste
const pdfStyles = StyleSheet.create({
  page: { padding: 30, fontFamily: 'Helvetica', fontSize: 9.5, color: '#334155', lineHeight: 1.3 },
  header: { marginBottom: 12, borderBottom: '2px solid #F47B20', paddingBottom: 6, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  logo: { width: 80 },
  title: { fontSize: 14, fontWeight: 'bold', color: '#1E2732', textAlign: 'right' },
  section: { marginBottom: 10 },
  sectionTitle: { fontSize: 10, fontWeight: 'bold', color: '#1E2732', marginBottom: 6, backgroundColor: '#f8fafc', padding: 5, borderRadius: 4, textTransform: 'uppercase' },
  row: { flexDirection: 'row', marginBottom: 3 },
  label: { width: 140, fontWeight: 'bold', color: '#64748b' },
  value: { flex: 1, color: '#1E2732' },
  text: { marginBottom: 6, textAlign: 'justify', lineHeight: 1.4 },
  footer: { marginTop: 20, borderTop: '1px solid #e2e8f0', paddingTop: 10, textAlign: 'center', fontSize: 7, color: '#94a3b8' },
  signature: { marginTop: 20, alignItems: 'center' },
  signatureLine: { width: 220, borderTop: '1px solid #334155', marginTop: 20, textAlign: 'center', fontSize: 8 },
  highlight: { backgroundColor: '#f1f5f9', border: '1px solid #e2e8f0', color: '#1E2732', padding: 10, borderRadius: 8, marginTop: 8, textAlign: 'center', fontWeight: 'bold', fontSize: 11 },
  bold: { fontWeight: 'bold', color: '#1E2732' }
});

const CartaReajustePDF = ({ alerta, valorPercentual, novoValor }: { alerta: ItemAlerta, valorPercentual: number, novoValor: number }) => {
  const dataRef = new Date();
  
  // Lógica de Vigência: 
  // O mês de aniversário é o mês de uso que sofre o reajuste. O pagamento ocorre no mês seguinte (mês vencido).
  const dataUso = alerta.dataAlerta;
  const dataPagamento = addMonths(alerta.dataAlerta, 1);
  
  const mesUsoDesc = format(dataUso, "MMMM/yyyy", { locale: ptBR });
  const mesPagamentoDesc = format(dataPagamento, "MMMM/yyyy", { locale: ptBR });

  const periodoCalculo = (() => {
    const alvo = alerta.dataAlerta;
    const inicio = subMonths(alvo, 12);
    const fim = subMonths(alvo, 1);
    return `${format(inicio, "MMMM/yyyy", { locale: ptBR })} a ${format(fim, "MMMM/yyyy", { locale: ptBR })}`;
  })();

  const valorBaseAntigo = alerta.valorAnterior || (alerta.ultimoAjusteData ? novoValor / (1 + (valorPercentual / 100)) : (alerta.valorAtual || 0));

  const valorExtensoNovo = extenso(novoValor.toFixed(2).replace('.', ','), { mode: 'currency', currency: { type: 'BRL' } });
  const valorExtensoCorr = extenso(Math.max(0, novoValor - valorBaseAntigo).toFixed(2).replace('.', ','), { mode: 'currency', currency: { type: 'BRL' } });

  const formatAddress = (obj: any) => {
    if (!obj) return 'N/A';
    const parts = [];
    if (obj.endereco) parts.push(`${obj.endereco}${obj.numero ? `, ${obj.numero}` : ''}`);
    if (obj.complemento) parts.push(obj.complemento);
    if (obj.bairro) parts.push(obj.bairro);
    if (obj.cidade || obj.estado) parts.push(`${obj.cidade || ''}${obj.cidade && obj.estado ? ' - ' : ''}${obj.estado || ''}`);
    return parts.filter(Boolean).join(' - ');
  };

  return (
    <Document>
      <Page size="A4" style={pdfStyles.page}>
        <View style={pdfStyles.header}>
          <Image src={logo1Path} style={pdfStyles.logo} />
          <View>
            <Text style={pdfStyles.title}>COMUNICAÇÃO DE</Text>
            <Text style={[pdfStyles.title, { color: '#F47B20' }]}>REAJUSTE DE ALUGUEL</Text>
          </View>
        </View>

        <View style={{ textAlign: 'right', marginBottom: 10 }}>
          <Text>São Paulo, {format(dataRef, "dd 'de' MMMM 'de' yyyy", { locale: ptBR })}</Text>
        </View>

        <View style={pdfStyles.section}>
          <Text style={pdfStyles.bold}>À atenção do(a) Locatário(a):</Text>
          <Text style={{ fontSize: 11 }}>{alerta.inquilino?.nome || 'Inquilino'}</Text>
        </View>

        <View style={pdfStyles.section}>
          <Text style={pdfStyles.text}>
            Eu, <Text style={pdfStyles.bold}>{alerta.proprietario?.nome}</Text>, inscrito no CPF/CNPJ sob o nº <Text style={pdfStyles.bold}>{alerta.proprietario?.documento || '---'}</Text>, com endereço na {formatAddress(alerta.proprietario)}, por seu representante legal <Text style={pdfStyles.bold}>MORADA URBANA CONSULTORIA DE IMÓVEIS SLU LTDA</Text>, inscrita no CNPJ/ME 52.098.528/0001-49, venho por meio desta lhe <Text style={pdfStyles.bold}>NOTIFICAR</Text> que conforme dispõe o Contrato de Locação firmado em <Text style={pdfStyles.bold}>{alerta.dataInicioContrato ? format(parseISO(alerta.dataInicioContrato), 'dd/MM/yyyy') : '---'}</Text>, referente ao imóvel localizado no endereço <Text style={pdfStyles.bold}>{alerta.imovelEndereco}</Text>, a partir da competência <Text style={pdfStyles.bold}>{mesUsoDesc}</Text> o valor do aluguel mensal passará a ser de <Text style={pdfStyles.bold}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(novoValor)} ({valorExtensoNovo})</Text>.
          </Text>
        </View>

        <View style={pdfStyles.section}>
          <Text style={pdfStyles.text}>
            O índice aplicado no reajuste foi o <Text style={pdfStyles.bold}>{alerta.indiceTipo}</Text>, conforme previsto em contrato e abaixo demonstrado:
          </Text>
        </View>

        <View style={pdfStyles.section}>
          <Text style={pdfStyles.sectionTitle}>MEMORIAL DE CÁLCULO</Text>
          <View style={pdfStyles.row}>
            <Text style={pdfStyles.label}>Valor Anterior:</Text>
            <Text style={pdfStyles.value}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorBaseAntigo)}</Text>
          </View>
          <View style={pdfStyles.row}>
            <Text style={pdfStyles.label}>Período de Apuração:</Text>
            <Text style={pdfStyles.value}>{periodoCalculo}</Text>
          </View>
          <View style={pdfStyles.row}>
            <Text style={pdfStyles.label}>Variação do Índice:</Text>
            <Text style={pdfStyles.value}>{valorPercentual.toFixed(2)}%</Text>
          </View>
          <View style={pdfStyles.row}>
            <Text style={pdfStyles.label}>Valor da Correção:</Text>
            <Text style={pdfStyles.value}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(novoValor - valorBaseAntigo)} ({valorExtensoCorr})</Text>
          </View>
        </View>

        <View style={pdfStyles.highlight}>
          <Text>NOVO VALOR DO ALUGUEL: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(novoValor)}</Text>
        </View>

        <View style={[pdfStyles.section, { marginTop: 8 }]}>
          <Text style={pdfStyles.text}>
            O novo valor será aplicado ao aluguel referente ao mês de uso de <Text style={pdfStyles.bold}>{mesUsoDesc}</Text>, com o primeiro pagamento reajustado ocorrendo no boleto com vencimento em <Text style={pdfStyles.bold}>{mesPagamentoDesc}</Text>.
          </Text>
          <Text style={pdfStyles.text}>
            Permanecemos à disposição para quaisquer esclarecimentos através de nossos canais de atendimento.
          </Text>
        </View>

        <View style={pdfStyles.signature}>
          <View style={pdfStyles.signatureLine}>
            <Text>Morada Urbana Consultoria Imobiliária</Text>
            <Text style={{ fontSize: 7 }}>Administradora do Imóvel</Text>
          </View>
        </View>

        <View style={pdfStyles.footer}>
          <Text>Morada Urbana Consultoria Imobiliária - CNPJ: 52.098.528/0001-49</Text>
          <Text>Rua General Alencastro Guimarães, 253 – São Paulo – SP | www.moradaurbana.com.br</Text>
        </View>
      </Page>
    </Document>
  );
};

interface Contrato {
  id: string;
  codigo: string;
  imovelId: string;
  proprietarioId: string;
  inquilinoId: string;
  dataInicio: string;
  dataTermino: string;
  valorAluguel: number;
  status: 'Ativo' | 'Encerrado' | 'Inadimplente';
  indiceReajuste: 'IGP-M' | 'IPCA' | 'INPC' | 'Outro';
  lastAdjustmentDate?: string;
  lastAdjustmentCycle?: string;
  valorAnteriorReajuste?: number;
}

interface Imovel {
  id: string;
  endereco: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
}

interface Pessoa {
  id: string;
  nome: string;
  documento?: string;
  endereco?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
}

interface ItemAlerta {
  contratoId: string;
  contratoCodigo: string;
  tipo: 'Reajuste' | 'Vencimento';
  dataAlerta: Date;
  diasRestantes: number;
  nivel: 'urgente' | 'atencao' | 'ok';
  pessoaInteresse: string;
  imovelEndereco: string;
  detalhe: string;
  valorAtual?: number;
  indiceTipo?: string;
  dataInicioContrato?: string;
  dataTerminoContrato?: string;
  proprietario?: Pessoa;
  inquilino?: Pessoa;
  ultimoAjusteData?: string;
  ultimoAjusteIndice?: number;
  valorAnterior?: number;
}

export default function Alertas() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [alertas, setAlertas] = useState<ItemAlerta[]>([]);
  const [concluidos, setConcluidos] = useState<ItemAlerta[]>([]);
  const [resumo, setResumo] = useState({ reajustes: 0, vencimentos: 0 });

  // Alertas operacionais (Prestação 6 dias antes + Condomínio/IPTU)
  const [prestacoesPrep, setPrestacoesPrep] = useState<PrestacaoPrepAlert[]>([]);
  const [contasImovel, setContasImovel] = useState<ContaImovelAlert[]>([]);
  const [showConcluidosOperacionais, setShowConcluidosOperacionais] = useState(false);

  // Configurações e disparo WhatsApp do Administrador
  const [adminConfig, setAdminConfig] = useState<AdminAlertConfig>(DEFAULT_ADMIN_ALERT_CONFIG);
  const [showConfigPanel, setShowConfigPanel] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [sendingWhatsApp, setSendingWhatsApp] = useState(false);
  const [isWhatsAppPreviewOpen, setIsWhatsAppPreviewOpen] = useState(false);
  const [whatsAppMessageDraft, setWhatsAppMessageDraft] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [updatingContaId, setUpdatingContaId] = useState<string | null>(null);
  const [schedulerStatus, setSchedulerStatus] = useState<any | null>(null);
  const [runningSchedulerNow, setRunningSchedulerNow] = useState(false);
  const [showSchedulerLogs, setShowSchedulerLogs] = useState(false);
  
  // Estados para o Modal de Reajuste
  const [isAdjustmentModalOpen, setIsAdjustmentModalOpen] = useState(false);
  const [selectedAlerta, setSelectedAlerta] = useState<ItemAlerta | null>(null);
  const [indexValue, setIndexValue] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [newValue, setNewValue] = useState<number>(0);
  const [successAdjustment, setSuccessAdjustment] = useState(false);

  useEffect(() => {
    fetchAlertas();
  }, []);

  const openAdjustmentModal = async (alerta: ItemAlerta) => {
    setSelectedAlerta(alerta);
    setIsAdjustmentModalOpen(true);
    setSuccessAdjustment(false);
    
    // Iniciar com busca do índice
    try {
      let valor = 0;
      if (alerta.indiceTipo === 'IPCA') {
        valor = await IndicesService.getUltimoIPCA12Meses();
      } else if (alerta.indiceTipo === 'IGP-M') {
        valor = await IndicesService.getUltimoIGPM12Meses();
      } else {
        valor = 4.5; // Default para 'Outro'
      }
      setIndexValue(valor);
      
      const calculo = (alerta.valorAtual || 0) * (1 + valor / 100);
      setNewValue(calculo);
    } catch (e) {
      setIndexValue(0);
    }
  };

  const handleIndexChange = (val: string) => {
    const num = parseFloat(val) || 0;
    setIndexValue(num);
    const calculo = (selectedAlerta?.valorAtual || 0) * (1 + num / 100);
    setNewValue(calculo);
  };

  const approveAdjustment = async () => {
    if (!selectedAlerta) return;
    try {
      setIsProcessing(true);
      const contratoRef = doc(db, 'contratos', selectedAlerta.contratoId);
      
      const roundedNewValue = Number(newValue.toFixed(2));
      const targetCycle = format(selectedAlerta.dataAlerta, 'MM/yyyy');
      
      // Salvar valor atual como anterior para permitir estorno
      await updateDoc(contratoRef, {
        valorAluguel: roundedNewValue,
        valorAnteriorReajuste: selectedAlerta.valorAtual || 0,
        lastAdjustmentDate: new Date().toISOString(),
        lastAdjustmentCycle: targetCycle,
        lastAdjustmentIndex: indexValue
      });
      
      setIsAdjustmentModalOpen(false);
      setSuccessAdjustment(true); // Mostrar sucesso e opção de PDF
      fetchAlertas(); // Recarregar
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `contratos/${selectedAlerta.contratoId}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const fetchAlertas = async () => {
    try {
      setLoading(true);
      const [
        contratosSnap,
        imoveisSnap,
        propsSnap,
        inqsSnap,
        cobrancasSnap,
        fechamentosSnap,
        configSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'contratos'), where('status', '==', 'Ativo'))),
        getDocs(collection(db, 'imoveis')),
        getDocs(collection(db, 'proprietarios')),
        getDocs(collection(db, 'inquilinos')),
        getDocs(collection(db, 'cobrancas')),
        getDocs(collection(db, 'fechamentos_mensais')),
        getDoc(doc(db, 'configuracoes_sistema', ADMIN_ALERT_CONFIG_DOC_ID)),
      ]);

      const loadedConfig: AdminAlertConfig = configSnap.exists()
        ? { ...DEFAULT_ADMIN_ALERT_CONFIG, ...(configSnap.data() as Partial<AdminAlertConfig>) }
        : DEFAULT_ADMIN_ALERT_CONFIG;
      setAdminConfig(loadedConfig);

      const contratosDocs = contratosSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const imoveisDocs = imoveisSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const propsDocs = propsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const inqsDocs = inqsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const cobrancasDocs = cobrancasSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const fechamentosDocs = fechamentosSnap.docs.map(d => ({ id: d.id, ...d.data() }));

      const { prestacoesPrep: prepList, contasImovel: contasList } = buildOperationalAlerts({
        contratos: contratosDocs,
        imoveis: imoveisDocs,
        proprietarios: propsDocs,
        inquilinos: inqsDocs,
        cobrancas: cobrancasDocs,
        fechamentos: fechamentosDocs,
        config: loadedConfig,
      });
      setPrestacoesPrep(prepList);
      setContasImovel(contasList);

      // Sincroniza dados mais recentes com o agendador diário no backend
      syncBackendSchedulerWithData({
        contratos: contratosDocs,
        imoveis: imoveisDocs,
        proprietarios: propsDocs,
        inquilinos: inqsDocs,
        fechamentos: fechamentosDocs,
        adminConfig: loadedConfig,
      })
        .then(status => {
          if (status) setSchedulerStatus(status);
        })
        .catch(() => {});

      const imoveis = imoveisDocs as Imovel[];
      const proprietarios = propsDocs as Pessoa[];
      const inquilinos = inqsDocs as Pessoa[];

      const hoje = new Date();
      const limiteAlerta = addDays(hoje, 40);

      const novosAlertas: ItemAlerta[] = [];
      const concluidosTemp: ItemAlerta[] = [];
      let countReajuste = 0;
      let countVencimento = 0;

      contratosSnap.forEach(docSnap => {
        const contrato = { id: docSnap.id, ...docSnap.data() } as Contrato & { lastAdjustmentDate?: string, lastAdjustmentIndex?: number, valorAnteriorReajuste?: number };
        const imovel = imoveis.find(i => i.id === contrato.imovelId);
        const proprietario = proprietarios.find(p => p.id === contrato.proprietarioId);
        const inquilino = inquilinos.find(i => i.id === contrato.inquilinoId);

        // ... existing Vencimento logic ...
        const dataTermino = parseISO(contrato.dataTermino);
        const diasTermino = differenceInDays(dataTermino, hoje);

        if (diasTermino <= 40 && diasTermino >= -30) {
          countVencimento++;
          novosAlertas.push({
            contratoId: contrato.id,
            contratoCodigo: contrato.codigo,
            tipo: 'Vencimento',
            dataAlerta: dataTermino,
            diasRestantes: diasTermino,
            nivel: diasTermino <= 15 ? 'urgente' : 'atencao',
            pessoaInteresse: `${proprietario?.nome || 'Proprietário'} / ${inquilino?.nome || 'Inquilino'}`,
            imovelEndereco: imovel?.endereco || 'Endereço não encontrado',
            detalhe: diasTermino < 0 ? `Vencido há ${Math.abs(diasTermino)} dias` : `Vence em ${diasTermino} dias`
          });
        }

        // 2. Verificar Reajuste Anual
        const dataInicio = parseISO(contrato.dataInicio);
        let proximoAniversario = setYear(dataInicio, getYear(hoje));
        
        if (isBefore(proximoAniversario, hoje) && differenceInDays(hoje, proximoAniversario) > 30) {
          proximoAniversario = addYears(proximoAniversario, 1);
        }

        const diasReajuste = differenceInDays(proximoAniversario, hoje);

        let jaAjustado = false;
        if (contrato.lastAdjustmentDate) {
          const ultimaData = parseISO(contrato.lastAdjustmentDate);
          if (getYear(ultimaData) === getYear(proximoAniversario) || isAfter(ultimaData, subMonths(proximoAniversario, 1))) {
            jaAjustado = true;
          }
        }

        const mesesDesdeInicio = Math.floor(differenceInDays(hoje, dataInicio) / 30);

        const alertaObj: ItemAlerta = {
          contratoId: contrato.id,
          contratoCodigo: contrato.codigo,
          tipo: 'Reajuste',
          dataAlerta: proximoAniversario,
          diasRestantes: diasReajuste,
          nivel: diasReajuste <= 15 ? 'urgente' : 'atencao',
          pessoaInteresse: proprietario?.nome || 'Proprietário',
          imovelEndereco: imovel?.endereco || 'Endereço não encontrado',
          detalhe: diasReajuste < 0 ? `Atrasado ${Math.abs(diasReajuste)} dias` : `Em ${diasReajuste} dias`,
          valorAtual: contrato.valorAluguel,
          indiceTipo: contrato.indiceReajuste,
          dataInicioContrato: contrato.dataInicio,
          dataTerminoContrato: contrato.dataTermino,
          proprietario,
          inquilino,
          // Adicionar info de conclusão
          ultimoAjusteData: contrato.lastAdjustmentDate,
          ultimoAjusteIndice: contrato.lastAdjustmentIndex,
          valorAnterior: contrato.valorAnteriorReajuste
        };

        if (jaAjustado) {
          concluidosTemp.push(alertaObj);
        } else if (mesesDesdeInicio >= 11 && diasReajuste <= 40 && diasReajuste >= -30) {
          countReajuste++;
          novosAlertas.push(alertaObj);
        }
      });

      novosAlertas.sort((a, b) => a.diasRestantes - b.diasRestantes);
      concluidosTemp.sort((a, b) => (b.ultimoAjusteData ? parseISO(b.ultimoAjusteData).getTime() : 0) - (a.ultimoAjusteData ? parseISO(a.ultimoAjusteData).getTime() : 0));

      setAlertas(novosAlertas);
      setConcluidos(concluidosTemp);
      setResumo({ reajustes: countReajuste, vencimentos: countVencimento });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'alertas_gestao');
    } finally {
      setLoading(false);
    }
  };

  const resetAdjustment = async (contratoId: string) => {
    try {
      setIsProcessing(true);
      const contratoRef = doc(db, 'contratos', contratoId);
      const contratoSnap = await getDoc(contratoRef);
      
      const updateData: any = {
        lastAdjustmentDate: deleteField(),
        lastAdjustmentCycle: deleteField(),
        lastAdjustmentIndex: deleteField()
      };

      // Se houver valor anterior registrado, restaurar
      if (contratoSnap.exists()) {
        const data = contratoSnap.data();
        if (data.valorAnteriorReajuste !== undefined) {
          updateData.valorAluguel = data.valorAnteriorReajuste;
          updateData.valorAnteriorReajuste = deleteField();
        }
      }

      await updateDoc(contratoRef, updateData);
      fetchAlertas();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `contratos/${contratoId}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const prestacoesPendentes = useMemo(
    () => prestacoesPrep.filter(p => !p.concluido),
    [prestacoesPrep]
  );

  const contasPendentes = useMemo(
    () => contasImovel.filter(c => !c.pago),
    [contasImovel]
  );

  const handleSaveAdminConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingConfig(true);
      setFeedbackBanner(null);
      const payload: AdminAlertConfig = {
        ...adminConfig,
        adminNome: adminConfig.adminNome.trim() || 'Administrador',
        adminWhatsapp: adminConfig.adminWhatsapp.trim(),
        antecedenciaPreparoPrestacaoDias: Math.max(1, Number(adminConfig.antecedenciaPreparoPrestacaoDias) || 6),
        antecedenciaEnvioInquilinoDias: Math.max(1, Number(adminConfig.antecedenciaEnvioInquilinoDias) || 5),
        antecedenciaContasDias: Math.max(1, Number(adminConfig.antecedenciaContasDias) || 6),
        agendadorAtivo: adminConfig.agendadorAtivo !== false,
        horarioDisparoDiario: /^\d{2}:\d{2}$/.test(String(adminConfig.horarioDisparoDiario || ''))
          ? String(adminConfig.horarioDisparoDiario)
          : '08:00',
        antecedenciaBackendDias: Math.min(30, Math.max(1, Number(adminConfig.antecedenciaBackendDias) || 5)),
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'configuracoes_sistema', ADMIN_ALERT_CONFIG_DOC_ID), payload, { merge: true });
      setAdminConfig(payload);
      setFeedbackBanner({ type: 'success', text: 'Configurações de alertas e WhatsApp salvas com sucesso.' });
      await fetchAlertas();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'configuracoes_sistema');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleContaPaga = async (conta: ContaImovelAlert) => {
    try {
      setUpdatingContaId(conta.id);
      const newVal = !conta.pago;
      const nowIso = new Date().toISOString();

      const updatePayload: Record<string, any> = {
        mesReferencia: conta.mesReferencia,
        [conta.fechamentoField]: newVal,
        updatedAt: nowIso,
      };
      if (conta.contratoId) {
        updatePayload.contratoId = conta.contratoId;
      } else {
        updatePayload.imovelId = conta.imovelId;
      }

      // Verifica se todas as contas daquele imóvel/mês estão pagas para sincronizar passo5_pagar_condominio_iptu
      const irmas = contasImovel.filter(
        c => c.fechamentoDocId === conta.fechamentoDocId && c.id !== conta.id
      );
      const todasPagas = newVal && irmas.every(c => c.pago);
      updatePayload.passo5_pagar_condominio_iptu = todasPagas;

      await setDoc(doc(db, 'fechamentos_mensais', conta.fechamentoDocId), updatePayload, { merge: true });
      setContasImovel(prev =>
        prev.map(item => (item.id === conta.id ? { ...item, pago: newVal } : item))
      );
      void syncBackendSchedulerFromFirestore().then(st => {
        if (st) setSchedulerStatus(st);
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'fechamentos_mensais');
    } finally {
      setUpdatingContaId(null);
    }
  };

  const handleRunSchedulerNow = async () => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    setRunningSchedulerNow(true);
    setFeedbackBanner(null);

    try {
      // Garante sincronização antes de disparar
      await syncBackendSchedulerFromFirestore();

      const resp = await fetch('/api/scheduler/run-now', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ force: true }),
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setFeedbackBanner({
          type: 'error',
          text: data?.error || 'Falha ao executar verificação do agendador.',
        });
        return;
      }

      if (data?.status) setSchedulerStatus(data.status);

      const log = data?.log;
      if (log?.status === 'sem_pendencias') {
        setFeedbackBanner({
          type: 'success',
          text: `Verificação concluída: ${log.message}`,
        });
      } else {
        const resumoChannels = [
          log?.inAppCreatedCount > 0 ? `${log.inAppCreatedCount} notificação(ões) na plataforma` : '',
          log?.pushSentCount > 0 ? `${log.pushSentCount} push no navegador` : '',
          log?.whatsappSent
            ? 'WhatsApp enviado ao administrador'
            : log?.whatsappError
            ? `WhatsApp não enviado (${log.whatsappError})`
            : '',
        ]
          .filter(Boolean)
          .join(' • ');

        setFeedbackBanner({
          type: log?.status === 'erro' ? 'error' : 'success',
          text: `${log?.message || 'Verificação executada.'} ${resumoChannels ? `(${resumoChannels})` : ''}`,
        });
      }
    } catch (err: any) {
      setFeedbackBanner({
        type: 'error',
        text: err?.message || 'Erro ao comunicar com o agendador backend.',
      });
    } finally {
      setRunningSchedulerNow(false);
    }
  };

  const openWhatsAppPreview = () => {
    if (!adminConfig.adminWhatsapp.trim()) {
      setShowConfigPanel(true);
      setFeedbackBanner({
        type: 'error',
        text: 'Informe e salve o número de WhatsApp do administrador antes de enviar o lembrete.',
      });
      return;
    }

    const msg = buildAdminWhatsAppAlertMessage({
      adminNome: adminConfig.adminNome,
      prestacoesPendentes,
      contasPendentes,
      antecedenciaEnvioDias: adminConfig.antecedenciaEnvioInquilinoDias,
    });
    setWhatsAppMessageDraft(msg);
    setIsWhatsAppPreviewOpen(true);
  };

  const handleSendWhatsAppAdminNow = async () => {
    if (!adminConfig.adminWhatsapp.trim() || !whatsAppMessageDraft.trim()) return;
    setSendingWhatsApp(true);
    setFeedbackBanner(null);

    const resumoItens = [
      ...prestacoesPendentes.map(p => `Prestação ${p.contratoCodigo} (Venc. ${format(p.dataVencimento, 'dd/MM')})`),
      ...contasPendentes.map(c => `${c.tipoConta} ${c.imovelCodigo} (Venc. ${format(c.dataVencimento, 'dd/MM')})`),
    ];

    const res = await dispatchAdminWhatsAppAlert({
      adminNome: adminConfig.adminNome,
      adminWhatsapp: adminConfig.adminWhatsapp,
      message: whatsAppMessageDraft,
      resumoItens: resumoItens.length > 0 ? resumoItens : ['Resumo operacional'],
      markDailySent: false,
    });

    setSendingWhatsApp(false);
    if (res.success) {
      setIsWhatsAppPreviewOpen(false);
      setFeedbackBanner({
        type: 'success',
        text: `Lembrete enviado com sucesso para o WhatsApp de ${adminConfig.adminNome || 'Administrador'}!`,
      });
    } else {
      setFeedbackBanner({
        type: 'error',
        text: res.error || 'Falha ao enviar lembrete via WhatsApp.',
      });
    }
  };

  const formatBRL = (val: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-64 space-y-4">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#F47B20]"></div>
        <p className="text-gray-500 font-medium">Analisando prazos, cobranças e contas...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1E2732]">Gestão de Alertas</h1>
          <p className="text-gray-500">
            Lembretes operacionais ({adminConfig.antecedenciaPreparoPrestacaoDias}d preparo de prestação /{' '}
            {adminConfig.antecedenciaContasDias}d contas) e monitoramento contratual (40 dias)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShowConfigPanel(v => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-white border border-gray-200 text-[#1E2732] rounded-xl text-xs font-semibold hover:bg-gray-50 transition-colors"
          >
            <Settings size={15} className="text-gray-600" />
            <span>Configurar WhatsApp Admin</span>
            {showConfigPanel ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>

          <button
            type="button"
            onClick={openWhatsAppPreview}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 transition-colors shadow-xs"
          >
            <MessageCircle size={15} />
            <span>Enviar Lembrete WhatsApp</span>
          </button>
        </div>
      </div>

      {/* Cards de Resumo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white px-4 py-3 rounded-xl shadow-xs border border-gray-100 flex items-center gap-3">
          <div className="p-2.5 bg-blue-50 text-blue-600 rounded-lg">
            <FileText size={18} />
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Prestações a Preparar</p>
            <p className="text-xl font-bold text-[#1E2732] tabular-nums">{prestacoesPendentes.length}</p>
          </div>
        </div>

        <div className="bg-white px-4 py-3 rounded-xl shadow-xs border border-gray-100 flex items-center gap-3">
          <div className="p-2.5 bg-amber-50 text-amber-600 rounded-lg">
            <Building2 size={18} />
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Condomínio / IPTU</p>
            <p className="text-xl font-bold text-[#1E2732] tabular-nums">{contasPendentes.length}</p>
          </div>
        </div>

        <div className="bg-white px-4 py-3 rounded-xl shadow-xs border border-gray-100 flex items-center gap-3">
          <div className="p-2.5 bg-orange-50 text-orange-600 rounded-lg">
            <ArrowUpRight size={18} />
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Reajustes (40d)</p>
            <p className="text-xl font-bold text-[#1E2732] tabular-nums">{resumo.reajustes}</p>
          </div>
        </div>

        <div className="bg-white px-4 py-3 rounded-xl shadow-xs border border-gray-100 flex items-center gap-3">
          <div className="p-2.5 bg-red-50 text-red-600 rounded-lg">
            <Calendar size={18} />
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Vencimentos (40d)</p>
            <p className="text-xl font-bold text-[#1E2732] tabular-nums">{resumo.vencimentos}</p>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedbackBanner && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between gap-3 text-sm ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {feedbackBanner.type === 'success' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
            <span>{feedbackBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Painel de Configuração de Alertas WhatsApp do Administrador */}
      {showConfigPanel && (
        <form
          onSubmit={handleSaveAdminConfig}
          className="bg-white border border-gray-200 rounded-2xl p-6 space-y-5 shadow-xs"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-[#1E2732]">
                Configuração de Avisos ao Responsável pela Administração
              </h2>
              <p className="text-xs text-gray-500">
                Defina o destinatário dos alertas no WhatsApp e os prazos de antecedência dos lembretes
              </p>
            </div>
            {adminConfig.ultimoDisparoEm && (
              <span className="text-[11px] text-gray-500 font-mono">
                Último disparo auto: {format(new Date(adminConfig.ultimoDisparoEm), 'dd/MM/yyyy HH:mm')}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="space-y-1 lg:col-span-2">
              <label className="text-xs font-semibold text-gray-700">Nome do Responsável</label>
              <input
                type="text"
                value={adminConfig.adminNome}
                onChange={e => setAdminConfig(prev => ({ ...prev, adminNome: e.target.value }))}
                placeholder="Ex: Jeferson Bernardes"
                className="w-full p-2.5 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none"
              />
            </div>

            <div className="space-y-1 lg:col-span-1">
              <label className="text-xs font-semibold text-gray-700">WhatsApp (com DDD) *</label>
              <input
                type="text"
                value={adminConfig.adminWhatsapp}
                onChange={e => setAdminConfig(prev => ({ ...prev, adminWhatsapp: e.target.value }))}
                placeholder="11999999999"
                className="w-full p-2.5 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-700">Preparo Prestação (dias antes)</label>
              <input
                type="number"
                min={1}
                max={20}
                value={adminConfig.antecedenciaPreparoPrestacaoDias}
                onChange={e =>
                  setAdminConfig(prev => ({
                    ...prev,
                    antecedenciaPreparoPrestacaoDias: Number(e.target.value) || 6,
                  }))
                }
                className="w-full p-2.5 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-700">Contas Cond./IPTU (dias antes)</label>
              <input
                type="number"
                min={1}
                max={20}
                value={adminConfig.antecedenciaContasDias}
                onChange={e =>
                  setAdminConfig(prev => ({
                    ...prev,
                    antecedenciaContasDias: Number(e.target.value) || 6,
                  }))
                }
                className="w-full p-2.5 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center pt-1">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="space-y-1 w-full sm:w-52">
                <label className="text-xs font-semibold text-gray-700">
                  Prazo envio ao inquilino (dias antes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={adminConfig.antecedenciaEnvioInquilinoDias}
                  onChange={e =>
                    setAdminConfig(prev => ({
                      ...prev,
                      antecedenciaEnvioInquilinoDias: Number(e.target.value) || 5,
                    }))
                  }
                  className="w-full p-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs font-medium text-[#1E2732] cursor-pointer pt-4 sm:pt-5">
                <input
                  type="checkbox"
                  checked={adminConfig.autoDisparoAoAcessar}
                  onChange={e =>
                    setAdminConfig(prev => ({ ...prev, autoDisparoAoAcessar: e.target.checked }))
                  }
                  className="w-4 h-4 text-[#F47B20] border-gray-300 rounded focus:ring-[#F47B20]"
                />
                <span>Disparar alerta diário automaticamente via WhatsApp ao abrir o sistema</span>
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowConfigPanel(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
              >
                Fechar
              </button>
              <button
                type="submit"
                disabled={savingConfig}
                className="px-4 py-2 text-xs font-bold bg-[#1E2732] text-white rounded-lg hover:bg-gray-800 transition-colors disabled:opacity-50"
              >
                {savingConfig ? 'Salvando...' : 'Salvar Configurações'}
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-gray-100 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <label className="flex items-center gap-2.5 text-xs font-semibold text-[#1E2732] cursor-pointer pb-2">
              <input
                type="checkbox"
                checked={adminConfig.agendadorAtivo ?? true}
                onChange={e =>
                  setAdminConfig(prev => ({ ...prev, agendadorAtivo: e.target.checked }))
                }
                className="w-4 h-4 text-[#F47B20] border-gray-300 rounded focus:ring-[#F47B20]"
              />
              <span>Agendador Diário Automático no Backend (Cron)</span>
            </label>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-700">
                Horário da Verificação Diária (Brasília)
              </label>
              <input
                type="time"
                value={adminConfig.horarioDisparoDiario || '08:00'}
                onChange={e =>
                  setAdminConfig(prev => ({ ...prev, horarioDisparoDiario: e.target.value || '08:00' }))
                }
                className="w-full p-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-700">
                Antecedência do Agendador (dias antes)
              </label>
              <input
                type="number"
                min={1}
                max={30}
                value={adminConfig.antecedenciaBackendDias ?? 5}
                onChange={e =>
                  setAdminConfig(prev => ({
                    ...prev,
                    antecedenciaBackendDias: Number(e.target.value) || 5,
                  }))
                }
                className="w-full p-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none"
              />
            </div>
          </div>
        </form>
      )}

      {/* Painel do Agendador Automático no Backend (Cron Diário + Push + Evolution API) */}
      <section className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1E2732] text-white flex items-center justify-center shrink-0">
              <Server size={18} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#1E2732]">
                  Agendador Diário do Backend (Push + Evolution API)
                </h2>
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                    schedulerStatus?.config?.enabled ?? true
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-gray-100 text-gray-600 border-gray-200'
                  }`}
                >
                  {schedulerStatus?.config?.enabled ?? true ? 'Ativo' : 'Pausado'}
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Verifica diariamente às{' '}
                <strong className="text-[#1E2732]">
                  {schedulerStatus?.config?.horarioDisparoDiario || adminConfig.horarioDisparoDiario || '08:00'}
                </strong>{' '}
                os vencimentos de contratos, condomínios e IPTU com{' '}
                <strong className="text-[#1E2732]">
                  {schedulerStatus?.config?.antecedenciaDias ?? adminConfig.antecedenciaBackendDias ?? 5} dias
                </strong>{' '}
                de antecedência.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowSchedulerLogs(v => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-gray-50 border border-gray-200 text-[#1E2732] rounded-lg hover:bg-gray-100 transition-colors"
            >
              <Clock size={14} />
              <span>Histórico ({schedulerStatus?.executionLogs?.length || 0})</span>
            </button>

            <button
              type="button"
              disabled={runningSchedulerNow}
              onClick={handleRunSchedulerNow}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#1E2732] text-white rounded-lg hover:bg-gray-800 transition-colors disabled:opacity-50"
            >
              {runningSchedulerNow ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} />}
              <span>{runningSchedulerNow ? 'Verificando...' : 'Executar Verificação Agora'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-gray-100 text-xs">
          <div className="bg-gray-50 rounded-xl px-3.5 py-2.5">
            <span className="text-[10px] uppercase font-bold text-gray-400 block">Base Sincronizada</span>
            <strong className="text-[#1E2732] tabular-nums">
              {schedulerStatus?.snapshot?.contratosCount ?? 0} contratos •{' '}
              {schedulerStatus?.snapshot?.imoveisCount ?? 0} imóveis
            </strong>
          </div>

          <div className="bg-gray-50 rounded-xl px-3.5 py-2.5">
            <span className="text-[10px] uppercase font-bold text-gray-400 block">Alertas na Janela (5d)</span>
            <strong className="text-[#F47B20] tabular-nums">
              {schedulerStatus?.upcomingDueItems?.length ?? 0} pendente(s)
            </strong>
          </div>

          <div className="bg-gray-50 rounded-xl px-3.5 py-2.5">
            <span className="text-[10px] uppercase font-bold text-gray-400 block">Push Web Inscritos</span>
            <strong className="text-[#1E2732] inline-flex items-center gap-1 tabular-nums">
              <BellRing size={13} className="text-blue-600" />
              {schedulerStatus?.pushSubscriptionsCount ?? 0} dispositivo(s)
            </strong>
          </div>

          <div className="bg-gray-50 rounded-xl px-3.5 py-2.5">
            <span className="text-[10px] uppercase font-bold text-gray-400 block">Última Execução</span>
            <strong className="text-[#1E2732] tabular-nums">
              {schedulerStatus?.lastRunAt
                ? format(new Date(schedulerStatus.lastRunAt), 'dd/MM/yyyy HH:mm')
                : 'Ainda não executado'}
            </strong>
          </div>
        </div>

        {showSchedulerLogs && (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2 bg-gray-50 border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-500">
              Últimas Execuções do Agendador
            </div>
            {!schedulerStatus?.executionLogs?.length ? (
              <p className="p-4 text-xs text-gray-500 text-center">
                Nenhuma execução registrada até o momento. Clique em "Executar Verificação Agora" para testar.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-56 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-white border-b border-gray-100 text-[10px] uppercase text-gray-500">
                    <tr>
                      <th className="py-2 px-3">Data / Hora</th>
                      <th className="py-2 px-3">Origem</th>
                      <th className="py-2 px-3">Encontrados</th>
                      <th className="py-2 px-3">Push</th>
                      <th className="py-2 px-3">WhatsApp</th>
                      <th className="py-2 px-3">Resumo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {schedulerStatus.executionLogs.map((log: any) => (
                      <tr key={log.id} className="hover:bg-gray-50/70">
                        <td className="py-2 px-3 tabular-nums whitespace-nowrap">
                          {format(new Date(log.executedAt), 'dd/MM/yyyy HH:mm:ss')}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded bg-gray-100 text-[#1E2732] font-semibold text-[10px]">
                            {log.origin === 'cron_diario' ? 'Cron Diário' : 'Manual'}
                          </span>
                        </td>
                        <td className="py-2 px-3 tabular-nums whitespace-nowrap">
                          {log.contratosCount} CT • {log.condominiosCount} Cond • {log.iptusCount} IPTU
                        </td>
                        <td className="py-2 px-3 tabular-nums whitespace-nowrap">
                          {log.inAppCreatedCount} plat. / {log.pushSentCount} web
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {log.whatsappSent ? (
                            <span className="text-emerald-700 font-semibold">Enviado</span>
                          ) : log.whatsappError ? (
                            <span className="text-red-600" title={log.whatsappError}>
                              Erro
                            </span>
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-gray-600 max-w-xs truncate" title={log.message || log.whatsappError}>
                          {log.message}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Novos Painéis Operacionais: Preparo de Prestações (Inquilinos) & Pagamento de Condomínio/IPTU */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Coluna 1: Lembrete de Preparar Prestação de Contas (6 dias antes p/ envio 5 dias antes) */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-blue-100 text-blue-700 rounded-md">
                <FileText size={20} />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#1E2732]">
                  Preparo de Prestações (Inquilinos)
                </h2>
                <p className="text-xs text-gray-500">
                  Aviso com {adminConfig.antecedenciaPreparoPrestacaoDias}d de antecedência p/ envio{' '}
                  {adminConfig.antecedenciaEnvioInquilinoDias}d antes do vencimento
                </p>
              </div>
            </div>
            {(prestacoesPrep.some(p => p.concluido) || contasImovel.some(c => c.pago)) && (
              <button
                type="button"
                onClick={() => setShowConcluidosOperacionais(v => !v)}
                className="text-xs font-semibold text-gray-500 hover:text-[#1E2732] whitespace-nowrap"
              >
                {showConcluidosOperacionais ? 'Ocultar concluídos' : 'Ver concluídos'}
              </button>
            )}
          </div>

          <div className="space-y-3">
            {prestacoesPrep.filter(p => showConcluidosOperacionais || !p.concluido).length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-dashed border-gray-200 text-center">
                <CheckCircle size={32} className="mx-auto text-green-400 mb-2" />
                <p className="text-gray-500 text-sm">
                  Nenhuma prestação pendente dentro da janela de {adminConfig.antecedenciaPreparoPrestacaoDias} dias.
                </p>
              </div>
            ) : (
              prestacoesPrep
                .filter(p => showConcluidosOperacionais || !p.concluido)
                .map(item => {
                  const statusBadge =
                    item.cobrancaStatus === 'enviada'
                      ? { label: 'Enviada ao inquilino', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                      : item.cobrancaStatus === 'pronta_para_envio'
                      ? { label: 'Boleto anexado • Enviar', cls: 'bg-blue-50 text-blue-700 border-blue-200' }
                      : item.cobrancaStatus === 'aguardando_boleto'
                      ? { label: 'Aguardando boleto', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
                      : { label: 'Cobrança não gerada', cls: 'bg-red-50 text-red-700 border-red-200' };

                  const prazoBadge = item.concluido
                    ? 'Concluído'
                    : item.diasParaEnvioLimite < 0
                    ? `Prazo envio atrasado (${Math.abs(item.diasParaEnvioLimite)}d)`
                    : item.diasParaEnvioLimite === 0
                    ? 'Enviar HOJE (5d antes)'
                    : item.diasParaEnvioLimite === 1
                    ? 'Preparar HOJE • Enviar amanhã'
                    : `Enviar em ${format(item.dataLimiteEnvio, 'dd/MM')}`;

                  return (
                    <div
                      key={item.id}
                      className={`bg-white p-4 rounded-2xl border transition-all ${
                        item.concluido
                          ? 'border-emerald-200 bg-emerald-50/20 opacity-80'
                          : item.diasParaEnvioLimite <= 0
                          ? 'border-red-200 shadow-xs'
                          : 'border-gray-200 hover:border-blue-300 shadow-xs'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-[#1E2732] text-white">
                            {item.contratoCodigo}
                          </span>
                          <span className="text-xs font-semibold text-gray-500">
                            Comp. {item.mesReferencia}
                          </span>
                        </div>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                            item.concluido
                              ? 'bg-emerald-100 text-emerald-700'
                              : item.diasParaEnvioLimite <= 0
                              ? 'bg-red-100 text-red-700'
                              : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {prazoBadge}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-start gap-2 text-sm font-semibold text-[#1E2732]">
                          <Home size={15} className="shrink-0 mt-0.5 text-gray-400" />
                          <span className="line-clamp-1">{item.imovelEndereco}</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-gray-600">
                          <User size={14} className="shrink-0 text-gray-400" />
                          <span>
                            Inquilino: <strong className="text-[#1E2732]">{item.inquilinoNome}</strong>
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
                          <span>
                            Venc. aluguel:{' '}
                            <strong className="text-[#1E2732]">
                              {format(item.dataVencimento, 'dd/MM/yyyy')}
                            </strong>
                          </span>
                          <span>•</span>
                          <span className={`font-semibold px-2 py-0.5 rounded border ${statusBadge.cls}`}>
                            {statusBadge.label}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => navigate('/financeiro')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold bg-[#F47B20] text-white rounded-lg hover:bg-[#d96a1b] transition-colors"
                        >
                          <span>Abrir Financeiro</span>
                          <ExternalLink size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>

        {/* Coluna 2: Alertas de Pagamento de Condomínio e IPTU (Imóvel / Proprietário) */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <div className="p-1.5 bg-amber-100 text-amber-700 rounded-md">
                <Building2 size={20} />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#1E2732]">
                  Pagamentos Condomínio e IPTU (Adm)
                </h2>
                <p className="text-xs text-gray-500">
                  Boletos pagos pela administração com vencimento em até {adminConfig.antecedenciaContasDias} dias
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate('/imoveis')}
              className="text-xs font-semibold text-[#F47B20] hover:underline whitespace-nowrap"
            >
              Cadastrar vencimentos
            </button>
          </div>

          <div className="space-y-3">
            {contasImovel.filter(c => showConcluidosOperacionais || !c.pago).length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-dashed border-gray-200 text-center space-y-1.5">
                <CheckCircle size={32} className="mx-auto text-green-400 mb-1" />
                <p className="text-gray-500 text-sm">
                  Nenhum boleto de Condomínio ou IPTU vencendo nos próximos {adminConfig.antecedenciaContasDias} dias.
                </p>
                <p className="text-[11px] text-gray-400">
                  Para monitorar boletos, marque "pago pela administração" e o dia de vencimento no cadastro do imóvel.
                </p>
              </div>
            ) : (
              contasImovel
                .filter(c => showConcluidosOperacionais || !c.pago)
                .map(conta => {
                  const urgenciaTxt = conta.pago
                    ? 'Pago'
                    : conta.diasParaVencimento < 0
                    ? `Vencido há ${Math.abs(conta.diasParaVencimento)}d`
                    : conta.diasParaVencimento === 0
                    ? 'Vence HOJE'
                    : `Vence em ${conta.diasParaVencimento}d`;

                  return (
                    <div
                      key={conta.id}
                      className={`bg-white p-4 rounded-2xl border transition-all ${
                        conta.pago
                          ? 'border-emerald-200 bg-emerald-50/20 opacity-80'
                          : conta.diasParaVencimento <= 1
                          ? 'border-red-200 shadow-xs'
                          : 'border-gray-200 hover:border-amber-300 shadow-xs'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full uppercase ${
                              conta.tipoConta === 'Condomínio'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                          >
                            {conta.tipoConta}
                          </span>
                          <span className="text-[11px] font-mono font-bold text-gray-500">
                            {conta.imovelCodigo}
                            {conta.contratoCodigo ? ` • ${conta.contratoCodigo}` : ''}
                          </span>
                          {conta.parcelaInfo && (
                            <span className="text-[11px] text-gray-500">({conta.parcelaInfo})</span>
                          )}
                        </div>

                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                            conta.pago
                              ? 'bg-emerald-100 text-emerald-700'
                              : conta.diasParaVencimento <= 0
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {urgenciaTxt}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-start gap-2 text-sm font-semibold text-[#1E2732]">
                          <Home size={15} className="shrink-0 mt-0.5 text-gray-400" />
                          <span className="line-clamp-1">{conta.imovelEndereco}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs text-gray-600">
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <User size={14} className="shrink-0 text-gray-400" />
                            <span>
                              Proprietário: <strong className="text-[#1E2732]">{conta.proprietarioNome}</strong>
                            </span>
                          </span>
                          {conta.valor > 0 && (
                            <strong className="font-bold text-[#1E2732] tabular-nums shrink-0">
                              {formatBRL(conta.valor)}
                            </strong>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 pt-3 border-t border-gray-100 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-gray-500">
                          Vencimento:{' '}
                          <strong className="text-[#1E2732]">
                            {format(conta.dataVencimento, 'dd/MM/yyyy')}
                          </strong>
                        </span>

                        <button
                          type="button"
                          disabled={updatingContaId === conta.id}
                          onClick={() => handleToggleContaPaga(conta)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold rounded-lg transition-colors disabled:opacity-50 ${
                            conta.pago
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              : 'bg-[#1E2732] text-white hover:bg-gray-800'
                          }`}
                        >
                          <Check size={13} />
                          <span>{conta.pago ? 'Pago (Desfazer)' : 'Marcar como Pago'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>
      </div>

      {/* Alerta de Sucesso com Botão de PDF */}
      {successAdjustment && selectedAlerta && (
        <div className="bg-green-50 border border-green-200 p-6 rounded-3xl flex flex-col md:flex-row items-center justify-between gap-6 animate-in fade-in slide-in-from-top-4 duration-500">
          <div className="flex items-center gap-4 text-green-700">
            <div className="p-3 bg-green-100 rounded-full">
              <Check size={24} />
            </div>
            <div>
              <h3 className="font-bold">Reajuste processado com sucesso!</h3>
              <p className="text-sm opacity-90">O contrato <strong>{selectedAlerta.contratoCodigo}</strong> foi atualizado para o valor de <strong>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(newValue)}</strong>.</p>
            </div>
          </div>
          <div className="flex items-center gap-3 w-full md:w-auto">
            <PDFDownloadLink 
              document={<CartaReajustePDF alerta={selectedAlerta} valorPercentual={indexValue} novoValor={newValue} />} 
              fileName={`Carta_Reajuste_${selectedAlerta.contratoCodigo}.pdf`}
              className="flex-1 md:flex-none flex items-center justify-center gap-2 px-6 py-3 bg-green-600 text-white rounded-2xl font-bold hover:bg-green-700 transition-all shadow-lg"
            >
              {({ loading }) => (
                <>
                  <Download size={18} />
                  {loading ? 'Gerando...' : 'Baixar Comunicado (PDF)'}
                </>
              )}
            </PDFDownloadLink>
            <button 
              onClick={() => setSuccessAdjustment(false)}
              className="px-4 py-3 text-green-700 font-bold hover:bg-green-100 rounded-2xl transition-all"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Coluna de Reajustes */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="p-1.5 bg-[#F47B20]/10 text-[#F47B20] rounded-md">
              <ArrowUpRight size={20} />
            </div>
            <h2 className="text-lg font-bold text-[#1E2732]">Próximos Reajustes</h2>
          </div>
          
          <div className="space-y-3">
            {alertas.filter(a => a.tipo === 'Reajuste').length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-dashed border-gray-200 text-center">
                <CheckCircle size={32} className="mx-auto text-green-400 mb-2" />
                <p className="text-gray-500">Nenhum reajuste previsto para os próximos 40 dias.</p>
              </div>
            ) : (
              alertas.filter(a => a.tipo === 'Reajuste').map((alerta, idx) => (
                <div key={`reajuste-${idx}`}>
                  <AlertaCard alerta={alerta} onProcess={() => openAdjustmentModal(alerta)} />
                </div>
              ))
            )}
          </div>
        </div>

        {/* Coluna de Vencimentos */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="p-1.5 bg-red-100 text-red-600 rounded-md">
              <Calendar size={20} />
            </div>
            <h2 className="text-lg font-bold text-[#1E2732]">Vencimentos de Contrato</h2>
          </div>

          <div className="space-y-3">
            {alertas.filter(a => a.tipo === 'Vencimento').length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-dashed border-gray-200 text-center">
                <CheckCircle size={32} className="mx-auto text-green-400 mb-2" />
                <p className="text-gray-500">Nenhum vencimento previsto para os próximos 40 dias.</p>
              </div>
            ) : (
              alertas.filter(a => a.tipo === 'Vencimento').map((alerta, idx) => (
                <div key={`vencimento-${idx}`}>
                  <AlertaCard alerta={alerta} />
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Histórico de Reajustes Concluídos */}
      {concluidos.length > 0 && (
        <div className="space-y-4 pt-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="p-1.5 bg-green-100 text-green-600 rounded-md">
              <CheckCircle size={20} />
            </div>
            <h2 className="text-lg font-bold text-[#1E2732]">Reajustes Concluídos (Recentes)</h2>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {concluidos.map((alerta, idx) => (
              <div key={`concluido-${idx}`} className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex justify-between items-start mb-3">
                    <span className="text-[10px] font-mono text-gray-400 font-bold">{alerta.contratoCodigo}</span>
                    <span className="text-[10px] bg-green-100 text-green-600 font-bold px-2 py-0.5 rounded-full uppercase">Concluído</span>
                  </div>
                  <h4 className="font-bold text-[#1E2732] line-clamp-1 mb-1">{alerta.imovelEndereco}</h4>
                  <p className="text-xs text-gray-500 mb-4">Ajustado em: {alerta.ultimoAjusteData ? format(parseISO(alerta.ultimoAjusteData), 'dd/MM/yyyy') : '-'}</p>
                </div>
                
                <div className="flex items-center gap-2">
                  <PDFDownloadLink 
                    document={<CartaReajustePDF alerta={alerta} valorPercentual={alerta.ultimoAjusteIndice || 0} novoValor={alerta.valorAtual || 0} />} 
                    fileName={`Carta_Reajuste_${alerta.contratoCodigo}.pdf`}
                    className="flex-1 flex items-center justify-center gap-2 text-[10px] font-bold py-2 bg-gray-50 text-gray-600 rounded-lg hover:bg-gray-100 transition-colors"
                  >
                    <Download size={14} />
                    PDF
                  </PDFDownloadLink>
                  <button 
                    onClick={() => resetAdjustment(alerta.contratoId)}
                    title="Estornar reajuste (para testes)"
                    className="p-2 text-gray-300 hover:text-red-500 transition-colors"
                  >
                    <Clock size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal de Processamento de Reajuste */}
      {isAdjustmentModalOpen && selectedAlerta && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg border border-gray-100 flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-gray-50 flex justify-between items-center bg-gray-50/50 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-orange-100 text-orange-600 rounded-xl">
                  <Calculator size={20} />
                </div>
                <h2 className="text-xl font-bold text-[#1E2732]">Aplicar Reajuste Anual</h2>
              </div>
              <button 
                onClick={() => setIsAdjustmentModalOpen(false)} 
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
              >
                <XIcon size={20} />
              </button>
            </div>

            <div className="p-8 space-y-6 overflow-y-auto flex-1 custom-scrollbar">
              <div className="space-y-4">
                <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest border-b pb-2">Dados Informados</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-3 bg-gray-50 rounded-xl">
                    <p className="text-[10px] uppercase font-bold text-gray-400">Data Inicial</p>
                    <p className="font-bold text-[#1E2732]">
                      {selectedAlerta.dataInicioContrato ? format(parseISO(selectedAlerta.dataInicioContrato), 'dd/MM/yyyy') : '-'}
                    </p>
                  </div>
                  <div className="p-3 bg-gray-50 rounded-xl">
                    <p className="text-[10px] uppercase font-bold text-gray-400">Data Final (Contrato)</p>
                    <p className="font-bold text-[#1E2732]">
                      {selectedAlerta.dataTerminoContrato ? format(parseISO(selectedAlerta.dataTerminoContrato), 'dd/MM/yyyy') : '-'}
                    </p>
                  </div>
                </div>
                <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 flex justify-between items-center">
                  <div>
                    <p className="text-[10px] uppercase font-bold text-gray-400">Valor Nominal (Atual)</p>
                    <p className="text-xl font-black text-[#1E2732]">
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(selectedAlerta.valorAtual || 0)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase font-bold text-gray-400">Índice</p>
                    <p className="font-bold text-[#F47B20]">{selectedAlerta.indiceTipo}</p>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest border-b pb-2">Informações do Reajuste</h3>
                
                <div className="bg-[#1E2732] p-5 rounded-3xl text-white shadow-xl">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <p className="text-[10px] uppercase font-bold text-gray-400 mb-1">Período utilizado para o cálculo</p>
                      <p className="font-bold text-lg">
                        {(() => {
                          const alvo = selectedAlerta.dataAlerta;
                          const inicio = subMonths(alvo, 12);
                          const fim = subMonths(alvo, 1);
                          return `${format(inicio, "MMMM/yyyy", { locale: ptBR })} a ${format(fim, "MMMM/yyyy", { locale: ptBR })}`;
                        })()}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold text-gray-400 mb-1">Índice de correção no período</p>
                      <p className="font-bold text-lg text-[#F47B20]">{selectedAlerta.indiceTipo}</p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-gray-400 uppercase">Valor percentual correspondente (%)</label>
                    <div className="relative">
                      <input 
                        type="number" 
                        step="0.01"
                        value={indexValue}
                        onChange={(e) => handleIndexChange(e.target.value)}
                        className="w-full p-4 bg-white border-2 border-orange-100 rounded-2xl focus:border-[#F47B20] outline-none font-black text-xl text-[#F47B20] transition-colors pl-4"
                      />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-orange-300">%</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-gray-400 uppercase">Acréscimo calculado (em R$)</label>
                    <div className="w-full p-4 bg-gray-50 border-2 border-transparent rounded-2xl font-bold text-xl text-gray-500">
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(newValue - (selectedAlerta.valorAtual || 0))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest border-b pb-2">Resumo do Novo Valor</h3>
                
                <div className="p-6 bg-green-50 rounded-3xl border border-green-100 flex items-center justify-between shadow-inner">
                  <div>
                    <p className="text-[10px] uppercase font-bold text-green-600">Valor Corrigido na Data Final</p>
                    <p className="text-3xl font-black text-green-700">
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(newValue)}
                    </p>
                  </div>
                  <div className="p-3 bg-green-600 text-white rounded-2xl shadow-lg">
                    <Check size={24} />
                  </div>
                </div>
              </div>
            </div>

            <div className="p-6 border-t border-gray-100 bg-gray-50/30 flex gap-3 shrink-0">
              <button 
                type="button" 
                onClick={() => setIsAdjustmentModalOpen(false)} 
                className="flex-1 px-4 py-4 text-gray-500 font-bold hover:bg-gray-100 rounded-2xl transition-all"
              >
                Descartar
              </button>
              <button 
                type="button" 
                disabled={isProcessing || indexValue === 0}
                onClick={approveAdjustment}
                className="flex-[2] px-4 py-4 bg-[#1E2732] text-white rounded-2xl hover:bg-[#F47B20] font-bold shadow-lg shadow-gray-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isProcessing ? 'Gravando...' : 'Aprovar e Atualizar Contrato'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Pré-visualização e Envio de Lembrete WhatsApp ao Administrador */}
      {isWhatsAppPreviewOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-gray-200 flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-gray-50/70">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                  <MessageCircle size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#1E2732]">
                    Enviar Lembrete via WhatsApp para o Administrador
                  </h3>
                  <p className="text-xs text-gray-500">
                    Destinatário: {adminConfig.adminNome} ({adminConfig.adminWhatsapp})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsWhatsAppPreviewOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg"
              >
                <XIcon size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wide text-gray-500">
                  Mensagem que será enviada (você pode ajustar antes de confirmar)
                </label>
                <textarea
                  rows={12}
                  value={whatsAppMessageDraft}
                  onChange={e => setWhatsAppMessageDraft(e.target.value)}
                  className="w-full p-3.5 text-sm border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-600 outline-none font-sans leading-relaxed"
                />
              </div>
              {prestacoesPendentes.length === 0 && contasPendentes.length === 0 && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  Não há pendências operacionais no momento, mas você ainda pode enviar um aviso de teste/conferência.
                </p>
              )}
            </div>

            <div className="px-6 py-4 border-t border-gray-200 bg-gray-50/60 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsWhatsAppPreviewOpen(false)}
                className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-200/70 rounded-lg transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={sendingWhatsApp || !whatsAppMessageDraft.trim()}
                onClick={handleSendWhatsAppAdminNow}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-bold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors disabled:opacity-50"
              >
                <Send size={15} />
                <span>{sendingWhatsApp ? 'Enviando...' : 'Confirmar e Enviar'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AlertaCard({ alerta, onProcess }: { alerta: ItemAlerta, onProcess?: () => void }) {
  const isUrgente = alerta.nivel === 'urgente';
  const isVencido = alerta.diasRestantes < 0;

  return (
    <div className={`group bg-white p-4 rounded-2xl border transition-all ${
      isUrgente ? 'border-red-100 hover:border-red-200 shadow-sm shadow-red-50' : 'border-gray-100 hover:border-orange-200 shadow-sm shadow-gray-50'
    }`}>
      <div className="flex justify-between items-start mb-3">
        <div className="flex items-center gap-2">
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${
            alerta.tipo === 'Reajuste' ? 'bg-orange-100 text-orange-600' : 'bg-red-100 text-red-600'
          }`}>
            {alerta.tipo}
          </span>
          <span className="text-[10px] font-mono text-gray-400 font-bold">{alerta.contratoCodigo}</span>
        </div>
        <div className={`flex items-center gap-1.5 text-xs font-bold ${
          isVencido ? 'text-red-600' : isUrgente ? 'text-red-500' : 'text-orange-500'
        }`}>
          {isVencido ? <AlertTriangle size={14} /> : <Clock size={14} />}
          {alerta.detalhe}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-start gap-2 text-sm text-[#1E2732] font-semibold">
          <Home size={16} className="shrink-0 mt-0.5 text-gray-400" />
          <p className="line-clamp-1">{alerta.imovelEndereco}</p>
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-500 font-medium">
          <User size={14} className="shrink-0 text-gray-300" />
          <p className="truncate">{alerta.pessoaInteresse}</p>
        </div>
      </div>

      <div className="mt-4 pt-4 border-t border-gray-50 flex justify-between items-center text-[10px] text-gray-400">
        <p>Data Alvo: <span className="font-bold text-gray-600">{format(alerta.dataAlerta, 'dd/MM/yyyy')}</span></p>
        {alerta.tipo === 'Reajuste' ? (
          <button 
            onClick={(e) => {
              e.stopPropagation();
              onProcess?.();
            }}
            className="px-3 py-1.5 bg-[#F47B20] text-white rounded-lg font-bold hover:bg-[#d96a1b] transition-colors"
          >
            Processar Reajuste
          </button>
        ) : (
          <span className="opacity-0 group-hover:opacity-100 transition-opacity font-bold text-[#F47B20]">Iniciar Tratativa &rarr;</span>
        )}
      </div>
    </div>
  );
}

