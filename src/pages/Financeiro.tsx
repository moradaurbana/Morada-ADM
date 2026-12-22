import React, { useEffect, useState } from 'react';
import { collection, getDocs, updateDoc, setDoc, doc, query, where, writeBatch, deleteDoc, addDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { CheckCircle, Clock, AlertCircle, RefreshCw, Download, Edit2, Trash2, X, Plus, Search, MessageCircle, Paperclip } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { pdf } from '@react-pdf/renderer';
import { InquilinoPDF, ProprietarioPDF } from '../components/PrestacaoContasPDF';
import { ConfirmDialog, AlertDialog } from '../components/ConfirmDialog';
import FechamentoComplementarModal from '../components/FechamentoComplementarModal';
import EnviarWhatsappCobrancaModal from '../components/EnviarWhatsappCobrancaModal';
import EnviarWhatsappRepasseModal from '../components/EnviarWhatsappRepasseModal';
import { useForm } from 'react-hook-form';
import {
  PageHeader,
  FilterBar,
  ViewToggle,
  EmptyState,
  SkeletonTable,
  SkeletonCards,
  TruncatedText,
  useDebouncedValue,
  useViewPreferences,
  matchesMultiFieldSearch,
} from '../components/ui';
import { cn } from '../lib/utils';

export type NaturezaDimobItem = 'comissao' | 'irrf_retido' | 'rendimento_bruto' | 'encargo_neutro';

export interface ItemAdicional {
  id: string;
  descricao: string;
  valor: number;
  tipo: 'acrescimo' | 'desconto' | 'despesa_proprietario' | 'nenhum' | 'credito' | 'debito';
  fazParteCondominio?: boolean;
  natureza?: 'credito' | 'debito';
  paraDimob?: boolean;
  naturezaDimob?: NaturezaDimobItem;
}

export interface CompensacaoCaucao {
  ativo: boolean;
  valorCaucaoOriginal: number;
  rendimentoPoupanca: number;
  valorCaucaoAtualizada: number;
  valorMultaRescisoria: number;
  descricaoMulta?: string;
  saldoCaucaoAplicado: number;
}

export interface Cobranca {
  id: string;
  contratoId: string;
  inquilinoId: string;
  mesReferencia: string;
  dataVencimento: string;
  valorAluguel: number;
  valorCondominio: number;
  valorIptu: number;
  taxasExtras: number;
  condoProporcionalDesc?: string;
  condoProporcionalValor?: number;
  iptuProporcionalDesc?: string;
  iptuProporcionalValor?: number;
  itensAdicionais?: ItemAdicional[];
  valorTotal: number;
  status: 'Pendente' | 'Pago' | 'Atrasado';
  dataPagamento?: string;
  isComplementar?: boolean;
  complementarRepasseData?: any;
  compensacaoCaucao?: CompensacaoCaucao;
  boletoAnexadoNome?: string;
  boletoAnexadoEm?: string;
  whatsappEnviado?: boolean;
  whatsappEnviadoEm?: string;
  whatsappDestinatarioNome?: string;
  whatsappDestinatarioNumero?: string;
  emailEnviado?: boolean;
  emailEnviadoEm?: string;
  emailDestinatario?: string;
}

export interface Repasse {
  id: string;
  contratoId: string;
  proprietarioId: string;
  cobrancaId: string;
  mesReferencia: string;
  valorAluguel: number;
  valorRecebido: number;
  taxaAdministracao: number;
  valorCondominio?: number;
  tipoCondominio?: 'desconto' | 'repasse' | 'nenhum';
  valorIptu?: number;
  tipoIptu?: 'desconto' | 'repasse' | 'nenhum';
  condoProporcionalDesc?: string;
  condoProporcionalValor?: number;
  iptuProporcionalDesc?: string;
  iptuProporcionalValor?: number;
  itensAdicionais?: ItemAdicional[];
  valorLiquido: number;
  status: 'Pendente' | 'Pago';
  dataRepasse?: string;
  isComplementar?: boolean;
  isDevolucaoInquilino?: boolean;
  beneficiarioTipo?: 'proprietario' | 'inquilino';
  inquilinoId?: string;
  compensacaoCaucao?: CompensacaoCaucao;
  whatsappEnviado?: boolean;
  whatsappEnviadoEm?: string;
  whatsappDestinatarioNome?: string;
  whatsappDestinatarioNumero?: string;
  whatsappComprovantesEnviados?: string[];
  emailEnviado?: boolean;
  emailEnviadoEm?: string;
  emailDestinatario?: string;
}

export interface DespesaAvulsa {
  id: string;
  contratoId: string;
  proprietarioId: string;
  descricao: string;
  valor: number;
  dataRegistro: string;
  status: 'Pendente' | 'Descontado';
  repasseId?: string;
  mesReferenciaDesconto?: string;
}

export default function Financeiro() {
  const [activeTab, setActiveTab] = useState<'receber' | 'pagar' | 'despesas'>('receber');
  const [mesGeracao, setMesGeracao] = useState(format(new Date(), 'MM'));
  const [anoGeracao, setAnoGeracao] = useState(new Date().getFullYear().toString());
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), 'MM'));
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear().toString());
  const [cobrancas, setCobrancas] = useState<Cobranca[]>([]);
  const [repasses, setRepasses] = useState<Repasse[]>([]);
  const [loading, setLoading] = useState(true);
  const [gerando, setGerando] = useState(false);
  const [baixandoPdf, setBaixandoPdf] = useState<string | null>(null);
  const [isIndividualModalOpen, setIsIndividualModalOpen] = useState(false);
  const [isComplementarModalOpen, setIsComplementarModalOpen] = useState(false);
  const [searchTermIndividual, setSearchTermIndividual] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('Todos');
  const [sortBy, setSortBy] = useState<string>('nome_asc');
  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const { viewMode, setViewMode, density, toggleDensity, cellPadding, rowText } =
    useViewPreferences('financeiro', 'table');

  const [inquilinos, setInquilinos] = useState<Record<string, any>>({});
  const [proprietarios, setProprietarios] = useState<Record<string, any>>({});
  const [contratos, setContratos] = useState<Record<string, any>>({});
  const [imoveis, setImoveis] = useState<Record<string, any>>({});

  // Modals state
  const [confirmAction, setConfirmAction] = useState<{ title: string, message: string, onConfirm: () => void } | null>(null);
  const [alertMessage, setAlertMessage] = useState<{ title: string, message: string } | null>(null);
  const [whatsappTarget, setWhatsappTarget] = useState<{ cobranca: Cobranca; file?: File | null } | null>(null);
  const [whatsappRepasseTarget, setWhatsappRepasseTarget] = useState<{ repasse: Repasse; file?: File | null } | null>(null);
  
  // Edit Cobranca state
  const [editingCobranca, setEditingCobranca] = useState<Cobranca | null>(null);
  const [editingItens, setEditingItens] = useState<ItemAdicional[]>([]);
  const [compensarCaucao, setCompensarCaucao] = useState(false);
  const [caucaoOriginal, setCaucaoOriginal] = useState<number | string>('');
  const [rendimentoPoupanca, setRendimentoPoupanca] = useState<number | string>('');
  const [multaRescisoria, setMultaRescisoria] = useState<number | string>('');
  const [descricaoMulta, setDescricaoMulta] = useState('Multa Rescisória Contratual');
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Cobranca>();

  // Edit Repasse state
  const [editingRepasse, setEditingRepasse] = useState<Repasse | null>(null);
  const [editingItensRepasse, setEditingItensRepasse] = useState<ItemAdicional[]>([]);
  const { register: registerRepasse, handleSubmit: handleSubmitRepasse, reset: resetRepasse, setValue: setValueRepasse, watch: watchRepasse } = useForm<Repasse>();

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [cobSnap, repSnap, inqSnap, propSnap, contSnap, imovSnap] = await Promise.all([
        getDocs(collection(db, 'cobrancas')),
        getDocs(collection(db, 'repasses')),
        getDocs(collection(db, 'inquilinos')),
        getDocs(collection(db, 'proprietarios')),
        getDocs(collection(db, 'contratos')),
        getDocs(collection(db, 'imoveis'))
      ]);

      setCobrancas(cobSnap.docs.map(d => ({ id: d.id, ...d.data() } as Cobranca)));
      setRepasses(repSnap.docs.map(d => ({ id: d.id, ...d.data() } as Repasse)));

      const inqMap: Record<string, any> = {};
      inqSnap.forEach(d => { inqMap[d.id] = { id: d.id, ...d.data() }; });
      setInquilinos(inqMap);

      const propMap: Record<string, any> = {};
      propSnap.forEach(d => { propMap[d.id] = { id: d.id, ...d.data() }; });
      setProprietarios(propMap);

      const contMap: Record<string, any> = {};
      contSnap.forEach(d => { contMap[d.id] = { id: d.id, ...d.data() }; });
      setContratos(contMap);

      const imovMap: Record<string, any> = {};
      imovSnap.forEach(d => { imovMap[d.id] = { id: d.id, ...d.data() }; });
      setImoveis(imovMap);

    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'financeiro');
    } finally {
      setLoading(false);
    }
  };

  const cobrancasPeriodo = cobrancas.filter(cob => {
    const [mes, ano] = cob.mesReferencia.split('/');
    return mes === selectedMonth && ano === selectedYear;
  });

  const repassesPeriodo = repasses.filter(rep => {
    const [mes, ano] = rep.mesReferencia.split('/');
    return mes === selectedMonth && ano === selectedYear;
  });

  const filteredCobrancas = cobrancasPeriodo
    .filter(cob => {
      if (statusFilter !== 'Todos' && cob.status !== statusFilter) return false;
      const contrato = contratos[cob.contratoId];
      const imovel = contrato ? imoveis[contrato.imovelId] : undefined;
      return matchesMultiFieldSearch(debouncedSearch, [
        inquilinos[cob.inquilinoId]?.nome,
        contrato?.codigo,
        imovel?.codigo,
        imovel?.endereco,
        cob.mesReferencia,
        cob.boletoAnexadoNome,
      ]);
    })
    .sort((a, b) => {
      if (sortBy === 'valor_desc') return (b.valorTotal || 0) - (a.valorTotal || 0);
      if (sortBy === 'valor_asc') return (a.valorTotal || 0) - (b.valorTotal || 0);
      if (sortBy === 'vencimento_asc') return (a.dataVencimento || '').localeCompare(b.dataVencimento || '');
      const nomeA = inquilinos[a.inquilinoId]?.nome || '';
      const nomeB = inquilinos[b.inquilinoId]?.nome || '';
      return nomeA.localeCompare(nomeB, 'pt-BR');
    });

  const filteredRepasses = repassesPeriodo
    .filter(rep => {
      if (statusFilter !== 'Todos' && rep.status !== statusFilter) return false;
      const contrato = contratos[rep.contratoId];
      const imovel = contrato ? imoveis[contrato.imovelId] : undefined;
      const benefNome = rep.isDevolucaoInquilino
        ? inquilinos[rep.inquilinoId || '']?.nome
        : proprietarios[rep.proprietarioId]?.nome;
      return matchesMultiFieldSearch(debouncedSearch, [
        benefNome,
        contrato?.codigo,
        imovel?.codigo,
        imovel?.endereco,
        rep.mesReferencia,
      ]);
    })
    .sort((a, b) => {
      if (sortBy === 'valor_desc') return (b.valorLiquido || 0) - (a.valorLiquido || 0);
      if (sortBy === 'valor_asc') return (a.valorLiquido || 0) - (b.valorLiquido || 0);
      const nomeA = proprietarios[a.proprietarioId]?.nome || '';
      const nomeB = proprietarios[b.proprietarioId]?.nome || '';
      return nomeA.localeCompare(nomeB, 'pt-BR');
    });

  const confirmarGeracaoCobrancas = () => {
    setConfirmAction({
      title: 'Gerar Cobranças',
      message: `Deseja gerar as cobranças para todos os contratos ativos para o mês ${mesGeracao}/${anoGeracao}?`,
      onConfirm: () => {
        setConfirmAction(null);
        executarGeracaoCobrancas();
      }
    });
  };

  const executarGeracaoCobrancas = async () => {
    try {
      setGerando(true);
      const mesReferencia = `${mesGeracao}/${anoGeracao}`;
      
      const contratosAtivos = Object.entries(contratos).filter(([_, c]: [string, any]) => c.status === 'Ativo');
      
      if (contratosAtivos.length === 0) {
        setAlertMessage({ title: 'Aviso', message: 'Nenhum contrato ativo encontrado para gerar cobranças.' });
        return;
      }

      const batch = writeBatch(db);
      let geradas = 0;

      for (const [id, contrato] of contratosAtivos as [string, any][]) {
        // ... reuso da lógica por baixo
        const res = await calcularEGerarCobranca(id, contrato, mesReferencia, batch);
        if (res) geradas++;
      }

      if (geradas > 0) {
        await batch.commit();
        setAlertMessage({ title: 'Sucesso', message: `${geradas} cobrança(s) gerada(s) com sucesso para ${mesReferencia}!` });
        fetchData();
      } else {
        setAlertMessage({ title: 'Aviso', message: `Nenhuma nova cobrança para gerar em ${mesReferencia}. As cobranças deste mês já foram geradas.` });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'cobrancas_batch');
    } finally {
      setGerando(false);
    }
  };

  const calcularEGerarCobranca = async (id: string, contrato: any, mesReferencia: string, batch?: any) => {
    const q = query(
      collection(db, 'cobrancas'), 
      where('contratoId', '==', id),
      where('mesReferencia', '==', mesReferencia)
    );
    const exists = await getDocs(q);
    
    if (!exists.empty) return false;

    const cobrancaRef = doc(collection(db, 'cobrancas'));
    
    const [mes, ano] = mesReferencia.split('/').map(Number);
    const vencimento = new Date(ano, mes - 1, contrato.diaVencimento);

    const imovel = imoveis[contrato.imovelId];
    const valorCondominio = imovel?.valorCondominio || 0;
    
    let valorIptu = 0;
    if (imovel?.iptuAtivo) {
      const mesInicio = Number(imovel.iptuMesInicio) || 2;
      const numParcelas = Number(imovel.iptuNumParcelas) || 10;
      const [mesCob] = mesReferencia.split('/').map(Number);
      
      const mesFinal = mesInicio + numParcelas - 1;
      
      if (mesCob >= mesInicio && mesCob <= mesFinal) {
        valorIptu = imovel.valorIptu || 0;
      }
    }

    let valorAluguelContrato = contrato.valorAluguel;
    if (contrato.lastAdjustmentCycle && contrato.valorAnteriorReajuste !== undefined) {
      const [mesAniv, anoAniv] = contrato.lastAdjustmentCycle.split('/').map(Number);
      const [mesCobRef, anoCobRef] = mesReferencia.split('/').map(Number);
      const dataCompetencia = new Date(anoCobRef, mesCobRef - 1, 1);
      const dataVigenciaNova = new Date(anoAniv, mesAniv, 1);

      if (dataCompetencia < dataVigenciaNova) {
        valorAluguelContrato = contrato.valorAnteriorReajuste;
      }
    }

    const valorAluguelFinal = Number(valorAluguelContrato.toFixed(2));
    const valorTotal = Number((valorAluguelFinal + valorCondominio + valorIptu).toFixed(2));

    const cobrancaData = {
      contratoId: id,
      inquilinoId: contrato.inquilinoId,
      mesReferencia,
      dataVencimento: vencimento.toISOString(),
      valorAluguel: valorAluguelFinal,
      valorCondominio,
      valorIptu,
      taxasExtras: 0,
      valorTotal,
      status: 'Pendente',
      createdAt: new Date().toISOString()
    };

    if (batch) {
      batch.set(cobrancaRef, cobrancaData);
    } else {
      await addDoc(collection(db, 'cobrancas'), cobrancaData);
    }
    return true;
  };

  const gerarCobrancaIndividual = async (id: string) => {
    try {
      setGerando(true);
      const mesReferencia = `${mesGeracao}/${anoGeracao}`;
      const contrato = contratos[id];
      
      const sucesso = await calcularEGerarCobranca(id, contrato, mesReferencia);
      
      if (sucesso) {
        setAlertMessage({ title: 'Sucesso', message: `Cobrança gerada com sucesso para o contrato ${contrato.codigo} em ${mesReferencia}!` });
        fetchData();
      } else {
        setAlertMessage({ title: 'Aviso', message: `O contrato ${contrato.codigo} já possui uma cobrança para ${mesReferencia}.` });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'cobranca_individual');
    } finally {
      setGerando(false);
    }
  };

  const openEditCobranca = (cob: Cobranca) => {
    reset({
      ...cob,
      dataVencimento: cob.dataVencimento ? format(new Date(cob.dataVencimento), 'yyyy-MM-dd') : ''
    });
    setEditingItens(cob.itensAdicionais || []);
    
    const comp = cob.compensacaoCaucao;
    setCompensarCaucao(!!comp?.ativo);
    setCaucaoOriginal(comp?.valorCaucaoOriginal ?? '');
    setRendimentoPoupanca(comp?.rendimentoPoupanca ?? '');
    setMultaRescisoria(comp?.valorMultaRescisoria ?? '');
    setDescricaoMulta(comp?.descricaoMulta || 'Multa Rescisória Contratual');

    setEditingCobranca(cob);
  };

  const onSubmitEditCobranca = async (data: Cobranca) => {
    try {
      if (!editingCobranca) return;
      
      const valorAluguel = Number(Number(data.valorAluguel).toFixed(2)) || 0;
      const valorCondominio = Number(Number(data.valorCondominio).toFixed(2)) || 0;
      const valorIptu = Number(Number(data.valorIptu).toFixed(2)) || 0;
      const taxasExtras = Number(Number(data.taxasExtras).toFixed(2)) || 0;
      const condoProporcionalValor = Number(Number(data.condoProporcionalValor).toFixed(2)) || 0;
      const iptuProporcionalValor = Number(Number(data.iptuProporcionalValor).toFixed(2)) || 0;
      
      let valorTotal = valorAluguel + valorCondominio + valorIptu + taxasExtras + condoProporcionalValor + iptuProporcionalValor;
      
      editingItens.forEach(item => {
        if (item.tipo === 'acrescimo' || item.tipo === 'debito') valorTotal += item.valor;
        else if (item.tipo === 'desconto' || item.tipo === 'credito') valorTotal -= item.valor;
        // Itens do tipo 'despesa_proprietario' não subtraem do valor cobrado do inquilino
      });

      let compensacaoData: any = null;
      if (compensarCaucao) {
        const vCaucao = Number(Number(caucaoOriginal).toFixed(2)) || 0;
        const vRend = Number(Number(rendimentoPoupanca).toFixed(2)) || 0;
        const vTotalCaucao = Number((vCaucao + vRend).toFixed(2));
        const vMulta = Number(Number(multaRescisoria).toFixed(2)) || 0;
        const saldoCaucaoAplicado = Number((vTotalCaucao - vMulta).toFixed(2));
        
        valorTotal -= saldoCaucaoAplicado;

        compensacaoData = {
          ativo: true,
          valorCaucaoOriginal: vCaucao,
          rendimentoPoupanca: vRend,
          valorCaucaoAtualizada: vTotalCaucao,
          valorMultaRescisoria: vMulta,
          descricaoMulta: descricaoMulta || 'Multa Rescisória Contratual',
          saldoCaucaoAplicado
        };
      } else {
        compensacaoData = { ativo: false };
      }

      valorTotal = Number(valorTotal.toFixed(2));

      const cobRef = doc(db, 'cobrancas', editingCobranca.id);
      const [year, month, day] = data.dataVencimento.split('-').map(Number);
      await updateDoc(cobRef, {
        dataVencimento: new Date(year, month - 1, day).toISOString(),
        valorAluguel,
        valorCondominio,
        valorIptu,
        taxasExtras,
        condoProporcionalDesc: data.condoProporcionalDesc || '',
        condoProporcionalValor,
        iptuProporcionalDesc: data.iptuProporcionalDesc || '',
        iptuProporcionalValor,
        itensAdicionais: editingItens,
        valorTotal,
        compensacaoCaucao: compensacaoData
      });

      setEditingCobranca(null);
      setEditingItens([]);
      fetchData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'cobranca');
    }
  };

  const handleDeleteCobranca = (id: string) => {
    setConfirmAction({
      title: 'Excluir Cobrança',
      message: 'Tem certeza que deseja excluir esta cobrança? Esta ação não pode ser desfeita.',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'cobrancas', id));
          setConfirmAction(null);
          fetchData();
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `cobrancas/${id}`);
        }
      }
    });
  };

  const handleDeleteRepasse = (id: string) => {
    setConfirmAction({
      title: 'Excluir Repasse',
      message: 'Tem certeza que deseja excluir este repasse? Esta ação não pode ser desfeita.',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'repasses', id));
          setConfirmAction(null);
          fetchData();
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `repasses/${id}`);
        }
      }
    });
  };

  const marcarComoPago = async (cobranca: Cobranca) => {
    setConfirmAction({
      title: 'Confirmar Pagamento',
      message: 'Confirma o recebimento desta cobrança? Isso irá gerar automaticamente o repasse para o proprietário.',
      onConfirm: async () => {
        try {
          // Buscar a versão mais recente da cobrança para garantir que temos os itens adicionais
          const cobSnap = await getDocs(query(collection(db, 'cobrancas'), where('__name__', '==', cobranca.id)));
          if (cobSnap.empty) throw new Error("Cobrança não encontrada");
          const latestCobranca = { id: cobSnap.docs[0].id, ...cobSnap.docs[0].data() } as Cobranca;

          const contrato = contratos[latestCobranca.contratoId];
          if (!contrato) throw new Error("Contrato não encontrado");

          const batch = writeBatch(db);
          
          const cobRef = doc(db, 'cobrancas', latestCobranca.id);
          batch.update(cobRef, {
            status: 'Pago',
            dataPagamento: new Date().toISOString()
          });

          const repasseRef = doc(collection(db, 'repasses'));
          
          if (latestCobranca.isComplementar && latestCobranca.complementarRepasseData) {
            const repasseData = {
              ...latestCobranca.complementarRepasseData,
              cobrancaId: latestCobranca.id,
              contratoId: latestCobranca.contratoId,
              status: 'Pendente',
              isComplementar: true,
              createdAt: new Date().toISOString()
            };
            batch.set(repasseRef, repasseData);
          } else {
            const isCompensacao = !!latestCobranca.compensacaoCaucao?.ativo;
            const taxaAdmValor = isCompensacao ? 0 : Number(((latestCobranca.valorAluguel * contrato.taxaAdministracao) / 100).toFixed(2));
            
            // Copiar itens da cobrança para o repasse
            const itensAdicionaisRepasse = (latestCobranca.itensAdicionais || []).map(item => {
              if (item.fazParteCondominio) {
                return { ...item, tipo: 'nenhum' as const };
              }
              if (item.tipo === 'despesa_proprietario') {
                return { ...item, tipo: 'desconto' as const };
              }
              return { ...item, tipo: 'nenhum' as const };
            });

            // O valorRecebido (do inquilino) é o valor total apurado e pago da cobrança
            const valorRecebido = Number(latestCobranca.valorTotal.toFixed(2));

            // O boleto total pago pela ADM inclui a cota condominial + todos os itens que fazem parte do condomínio
            const valorCondominioTotalPagamento = Number((latestCobranca.valorCondominio || 0).toFixed(2)) + 
              (latestCobranca.itensAdicionais || []).filter(i => i.fazParteCondominio).reduce((sum, item) => sum + Number(item.valor), 0);
            
            const valorIptuTotal = Number((latestCobranca.valorIptu || 0).toFixed(2));
            
            let valorLiquido = valorRecebido;

            if (!isCompensacao) {
              // IPTU não é deduzido por padrão, a não ser que a ADM pague o boleto (pode ser ajustado na edição do repasse).
              valorLiquido = valorRecebido - taxaAdmValor - valorCondominioTotalPagamento;

              // Subtrair despesas do proprietário que não entraram no boleto do condomínio
              (latestCobranca.itensAdicionais || []).forEach(item => {
                if (item.tipo === 'despesa_proprietario' && !item.fazParteCondominio) {
                  valorLiquido -= Number(item.valor);
                }
              });
            } else {
              // Em compensação de caução, o locador já reteve a caução que cobre a multa rescisória e o abatimento das despesas.
              // O valor líquido a transferir em dinheiro é exatamente o saldo recebido do inquilino.
              valorLiquido = valorRecebido;
            }

            valorLiquido = Number(valorLiquido.toFixed(2));

            const repasseData = {
              contratoId: latestCobranca.contratoId,
              proprietarioId: contrato.proprietarioId,
              cobrancaId: latestCobranca.id,
              mesReferencia: latestCobranca.mesReferencia,
              valorAluguel: Number(latestCobranca.valorAluguel.toFixed(2)),
              valorRecebido: valorRecebido,
              taxaAdministracao: taxaAdmValor,
              valorCondominio: valorCondominioTotalPagamento,
              tipoCondominio: isCompensacao ? 'nenhum' : 'desconto', // Quando compensado, despesas foram abatidas da caução
              valorIptu: valorIptuTotal,
              tipoIptu: 'nenhum', // Pode ser marcado como 'desconto' se a ADM for pagar o IPTU
              condoProporcionalDesc: latestCobranca.condoProporcionalDesc || '',
              condoProporcionalValor: latestCobranca.condoProporcionalValor || 0,
              iptuProporcionalDesc: latestCobranca.iptuProporcionalDesc || '',
              iptuProporcionalValor: latestCobranca.iptuProporcionalValor || 0,
              itensAdicionais: itensAdicionaisRepasse,
              valorLiquido: valorLiquido,
              compensacaoCaucao: latestCobranca.compensacaoCaucao || null,
              status: 'Pendente',
              createdAt: new Date().toISOString()
            };

            console.log('Gerando repasse com itens:', itensAdicionaisRepasse);
            batch.set(repasseRef, repasseData);
          }

          if (latestCobranca.mesReferencia && latestCobranca.mesReferencia.includes('/')) {
            const [mesRefNum, anoRefNum] = latestCobranca.mesReferencia.split('/');
            const fechamentoId = `${latestCobranca.contratoId}_${mesRefNum.padStart(2, '0')}_${anoRefNum}`;
            batch.set(
              doc(db, 'fechamentos_mensais', fechamentoId),
              {
                contratoId: latestCobranca.contratoId,
                mesReferencia: latestCobranca.mesReferencia,
                passo1_prestacao_inquilino: true,
                passo4_identificar_pagamento: true,
                updatedAt: new Date().toISOString(),
              },
              { merge: true }
            );
          }

          await batch.commit();
          setConfirmAction(null);
          fetchData();
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, 'cobranca_pagamento');
        }
      }
    });
  };

  const marcarRepassePago = async (repasseId: string) => {
    setConfirmAction({
      title: 'Confirmar Repasse',
      message: 'Confirma que o repasse foi transferido para o proprietário?',
      onConfirm: async () => {
        try {
          const nowIso = new Date().toISOString();
          await updateDoc(doc(db, 'repasses', repasseId), {
            status: 'Pago',
            dataRepasse: nowIso
          });

          const targetRepasse = repasses.find(r => r.id === repasseId);
          if (targetRepasse?.contratoId && targetRepasse?.mesReferencia?.includes('/')) {
            const [mesRefNum, anoRefNum] = targetRepasse.mesReferencia.split('/');
            const fechamentoId = `${targetRepasse.contratoId}_${mesRefNum.padStart(2, '0')}_${anoRefNum}`;
            await setDoc(
              doc(db, 'fechamentos_mensais', fechamentoId),
              {
                contratoId: targetRepasse.contratoId,
                mesReferencia: targetRepasse.mesReferencia,
                passo7_prestacao_proprietario: true,
                passo8_repasse_proprietario: true,
                updatedAt: nowIso,
              },
              { merge: true }
            );
          }

          setConfirmAction(null);
          fetchData();
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, 'repasse_pagamento');
        }
      }
    });
  };

  const openEditRepasse = (rep: Repasse) => {
    const cobranca = cobrancas.find(c => c.id === rep.cobrancaId);
    const hasCompensacao = !!(rep.compensacaoCaucao?.ativo || cobranca?.compensacaoCaucao?.ativo);
    
    // Garantir que os valores venham da cobrança se não existirem no repasse (fallback robusto)
    const valorCondominio = rep.valorCondominio !== undefined && rep.valorCondominio !== null 
      ? rep.valorCondominio 
      : (cobranca?.valorCondominio || 0);
      
    const valorIptu = rep.valorIptu !== undefined && rep.valorIptu !== null 
      ? rep.valorIptu 
      : (cobranca?.valorIptu || 0);

    // Se houve compensação de caução e o repasse foi gerado antes com o valor inflado (ex: 10458.90),
    // sugerir o valor real recebido do inquilino (ex: 189.92)
    let valorRecebidoInicial = rep.valorRecebido;
    if (hasCompensacao && cobranca && (rep.valorRecebido >= 10000 || rep.valorRecebido > (cobranca.valorTotal + 100))) {
      valorRecebidoInicial = cobranca.valorTotal;
    } else if (rep.valorRecebido === undefined || rep.valorRecebido === null) {
      valorRecebidoInicial = cobranca?.valorTotal || 0;
    }

    resetRepasse({
      ...rep,
      valorAluguel: Number((rep.valorAluguel || (cobranca?.valorAluguel || 0)).toFixed(2)),
      valorRecebido: Number(valorRecebidoInicial.toFixed(2)),
      taxaAdministracao: hasCompensacao ? 0 : Number((rep.taxaAdministracao || 0).toFixed(2)),
      valorCondominio: Number(valorCondominio.toFixed(2)),
      tipoCondominio: hasCompensacao ? 'nenhum' : (rep.tipoCondominio || 'desconto'),
      valorIptu: Number(valorIptu.toFixed(2)),
      tipoIptu: rep.tipoIptu || 'nenhum',
      condoProporcionalDesc: rep.condoProporcionalDesc || (cobranca?.condoProporcionalDesc || ''),
      condoProporcionalValor: Number((rep.condoProporcionalValor || (cobranca?.condoProporcionalValor || 0)).toFixed(2)),
      iptuProporcionalDesc: rep.iptuProporcionalDesc || (cobranca?.iptuProporcionalDesc || ''),
      iptuProporcionalValor: Number((rep.iptuProporcionalValor || (cobranca?.iptuProporcionalValor || 0)).toFixed(2))
    });

    // Se houver compensação, evitar que itens adicionais de multa dupliquem o repasse
    // Garante id único para itens legados/complementares sem id (evita colisão em key/id/htmlFor no checkbox DIMOB)
    const itensLimpos = (rep.itensAdicionais || []).map((i, idx) => {
      const withId = i.id ? i : { ...i, id: `legacy_${rep.id}_${idx}` };
      if (hasCompensacao && withId.id.startsWith('multa_caucao_')) {
        return { ...withId, tipo: 'nenhum' as const };
      }
      return withId;
    });

    setEditingItensRepasse(itensLimpos);
    setEditingRepasse(rep);
  };

  const onSubmitEditRepasse = async (data: Repasse) => {
    try {
      if (!editingRepasse) return;
      
      const cobranca = cobrancas.find(c => c.id === editingRepasse.cobrancaId);
      const compensacaoCaucao = editingRepasse.compensacaoCaucao || cobranca?.compensacaoCaucao || null;
      
      const valorAluguel = Number(Number(data.valorAluguel).toFixed(2)) || 0;
      const valorRecebido = Number(Number(data.valorRecebido).toFixed(2)) || 0;
      const taxaAdministracao = Number(Number(data.taxaAdministracao).toFixed(2)) || 0;
      const valorCondominio = Number(Number(data.valorCondominio).toFixed(2)) || 0;
      const valorIptu = Number(Number(data.valorIptu).toFixed(2)) || 0;
      const tipoCondominio = data.tipoCondominio || 'nenhum';
      const tipoIptu = data.tipoIptu || 'nenhum';
      
      // Cálculo do valor líquido baseado no Valor Recebido (Total do Inquilino)
      let valorLiquido = valorRecebido - taxaAdministracao;
      
      if (tipoCondominio === 'desconto') {
        valorLiquido -= valorCondominio;
      }
      
      if (tipoIptu === 'desconto') {
        valorLiquido -= valorIptu;
      }
      
      editingItensRepasse.forEach(item => {
        if (item.tipo === 'acrescimo' || item.tipo === 'credito') valorLiquido += item.valor;
        else if (item.tipo === 'desconto' || item.tipo === 'debito') valorLiquido -= item.valor;
      });

      valorLiquido = Number(valorLiquido.toFixed(2));

      const repRef = doc(db, 'repasses', editingRepasse.id);
      await updateDoc(repRef, {
        valorAluguel,
        valorRecebido,
        taxaAdministracao,
        valorCondominio,
        tipoCondominio,
        valorIptu,
        tipoIptu,
        condoProporcionalDesc: data.condoProporcionalDesc || '',
        condoProporcionalValor: Number(Number(data.condoProporcionalValor).toFixed(2)) || 0,
        iptuProporcionalDesc: data.iptuProporcionalDesc || '',
        iptuProporcionalValor: Number(Number(data.iptuProporcionalValor).toFixed(2)) || 0,
        itensAdicionais: editingItensRepasse,
        valorLiquido,
        ...(compensacaoCaucao ? { compensacaoCaucao } : {})
      });

      setEditingRepasse(null);
      setEditingItensRepasse([]);
      fetchData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'repasse');
    }
  };

  const downloadInquilinoPDF = async (cobranca: Cobranca) => {
    try {
      setBaixandoPdf(cobranca.id);
      const contrato = contratos[cobranca.contratoId];
      const inquilino = inquilinos[cobranca.inquilinoId];
      const imovel = imoveis[contrato?.imovelId];

      const blob = await pdf(
        <InquilinoPDF 
          cobranca={cobranca} 
          contrato={contrato} 
          inquilino={inquilino} 
          imovel={imovel}
          isComplementar={cobranca.isComplementar}
        />
      ).toBlob();
      
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Prestacao_Contas_${inquilino?.nome}_${cobranca.mesReferencia.replace('/', '-')}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Erro ao gerar PDF:", error);
      setAlertMessage({ title: 'Erro', message: 'Erro ao gerar o PDF.' });
    } finally {
      setBaixandoPdf(null);
    }
  };

  const downloadProprietarioPDF = async (repasse: Repasse) => {
    try {
      setBaixandoPdf(repasse.id);
      const contrato = contratos[repasse.contratoId];
      const proprietario = proprietarios[repasse.proprietarioId];
      const inquilino = inquilinos[contrato?.inquilinoId];
      const imovel = imoveis[contrato?.imovelId];
      const cobranca = cobrancas.find(c => c.id === repasse.cobrancaId);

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
      
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Repasse_${proprietario?.nome}_${repasse.mesReferencia.replace('/', '-')}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Erro ao gerar PDF:", error);
      setAlertMessage({ title: 'Erro', message: 'Erro ao gerar o PDF.' });
    } finally {
      setBaixandoPdf(null);
    }
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'Pago':
        return (
          <span className="text-emerald-700 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap">
            <CheckCircle size={13} /> Pago
          </span>
        );
      case 'Pendente':
        return (
          <span className="text-amber-700 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap">
            <Clock size={13} /> Pendente
          </span>
        );
      case 'Atrasado':
        return (
          <span className="text-red-700 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap">
            <AlertCircle size={13} /> Atrasado
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Financeiro"
        subtitle={`Gestão de recebimentos e repasses — competência ${selectedMonth}/${selectedYear}`}
        count={activeTab === 'receber' ? cobrancasPeriodo.length : repassesPeriodo.length}
        countLabel={activeTab === 'receber' ? 'cobranças' : 'repasses'}
        actions={
          <button
            type="button"
            onClick={() => setIsComplementarModalOpen(true)}
            className="h-9 bg-white border border-[#F47B20] text-[#F47B20] px-3.5 rounded-lg text-xs font-semibold hover:bg-[#FFF5ED] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus size={15} />
            Fechamento Complementar
          </button>
        }
      />

      {/* Controles de Competência e Geração */}
      <div className="bg-white border border-gray-200 rounded-xl p-3 sm:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-gray-500">Período exibido:</span>
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Mês de exibição"
            className="h-9 px-2.5 text-xs font-medium bg-gray-50 border border-gray-200 rounded-lg text-[#1E2732] outline-none focus:border-[#F47B20] cursor-pointer"
          >
            {Array.from({ length: 12 }).map((_, i) => {
              const month = (i + 1).toString().padStart(2, '0');
              return <option key={month} value={month}>{format(new Date(2000, i), 'MMMM', { locale: ptBR })}</option>;
            })}
          </select>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            aria-label="Ano de exibição"
            className="h-9 px-2.5 text-xs font-medium tabular-nums bg-gray-50 border border-gray-200 rounded-lg text-[#1E2732] outline-none focus:border-[#F47B20] cursor-pointer"
          >
            {Array.from({ length: 5 }).map((_, i) => {
              const year = (new Date().getFullYear() - 2 + i).toString();
              return <option key={year} value={year}>{year}</option>;
            })}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 xl:pt-0 border-t xl:border-t-0 border-gray-100">
          <span className="text-xs font-semibold text-[#1E2732]">Gerar competência:</span>
          <select
            value={mesGeracao}
            onChange={(e) => setMesGeracao(e.target.value)}
            aria-label="Mês para geração"
            className="h-9 px-2.5 text-xs font-medium bg-white border border-gray-200 rounded-lg text-[#1E2732] outline-none focus:border-[#F47B20] cursor-pointer"
          >
            {Array.from({ length: 12 }).map((_, i) => {
              const month = (i + 1).toString().padStart(2, '0');
              return <option key={month} value={month}>{format(new Date(2000, i), 'MMMM', { locale: ptBR })}</option>;
            })}
          </select>
          <select
            value={anoGeracao}
            onChange={(e) => setAnoGeracao(e.target.value)}
            aria-label="Ano para geração"
            className="h-9 px-2.5 text-xs font-medium tabular-nums bg-white border border-gray-200 rounded-lg text-[#1E2732] outline-none focus:border-[#F47B20] cursor-pointer"
          >
            {Array.from({ length: 5 }).map((_, i) => {
              const year = (new Date().getFullYear() - 2 + i).toString();
              return <option key={year} value={year}>{year}</option>;
            })}
          </select>
          <button
            type="button"
            onClick={confirmarGeracaoCobrancas}
            disabled={gerando}
            className="h-9 bg-[#F47B20] text-white px-3.5 rounded-lg hover:bg-[#d96a1b] transition-colors inline-flex items-center gap-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw size={14} className={gerando ? 'animate-spin' : ''} />
            {gerando ? 'Gerando...' : 'Gerar em Lote'}
          </button>
          <button
            type="button"
            onClick={() => setIsIndividualModalOpen(true)}
            disabled={gerando}
            className="h-9 bg-white text-[#1E2732] border border-gray-200 px-3.5 rounded-lg hover:bg-gray-50 transition-colors inline-flex items-center gap-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus size={14} />
            Individual
          </button>
        </div>
      </div>

      {/* Abas Principais */}
      <div className="flex gap-6 border-b border-gray-200 overflow-x-auto">
        <button
          type="button"
          className={cn(
            'pb-3 text-sm font-semibold transition-colors border-b-2 whitespace-nowrap shrink-0',
            activeTab === 'receber'
              ? 'border-[#F47B20] text-[#1E2732]'
              : 'border-transparent text-gray-500 hover:text-[#1E2732]'
          )}
          onClick={() => {
            setActiveTab('receber');
            setStatusFilter('Todos');
          }}
        >
          Contas a Receber (Inquilinos)
          <span className="ml-2 text-xs tabular-nums text-gray-400">{cobrancasPeriodo.length}</span>
        </button>
        <button
          type="button"
          className={cn(
            'pb-3 text-sm font-semibold transition-colors border-b-2 whitespace-nowrap shrink-0',
            activeTab === 'pagar'
              ? 'border-[#F47B20] text-[#1E2732]'
              : 'border-transparent text-gray-500 hover:text-[#1E2732]'
          )}
          onClick={() => {
            setActiveTab('pagar');
            setStatusFilter('Todos');
          }}
        >
          Contas a Pagar (Repasses)
          <span className="ml-2 text-xs tabular-nums text-gray-400">{repassesPeriodo.length}</span>
        </button>
      </div>

      <FilterBar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder={
          activeTab === 'receber'
            ? 'Buscar por inquilino, contrato, imóvel ou boleto...'
            : 'Buscar por proprietário, beneficiário, contrato ou imóvel...'
        }
        filters={
          activeTab === 'receber'
            ? [
                { value: 'Todos', label: 'Todos', count: cobrancasPeriodo.length },
                { value: 'Pago', label: 'Pago', count: cobrancasPeriodo.filter(c => c.status === 'Pago').length },
                { value: 'Pendente', label: 'Pendente', count: cobrancasPeriodo.filter(c => c.status === 'Pendente').length },
                { value: 'Atrasado', label: 'Atrasado', count: cobrancasPeriodo.filter(c => c.status === 'Atrasado').length },
              ]
            : [
                { value: 'Todos', label: 'Todos', count: repassesPeriodo.length },
                { value: 'Pago', label: 'Pago', count: repassesPeriodo.filter(r => r.status === 'Pago').length },
                { value: 'Pendente', label: 'Pendente', count: repassesPeriodo.filter(r => r.status === 'Pendente').length },
              ]
        }
        activeFilter={statusFilter}
        onFilterChange={setStatusFilter}
        sortOptions={
          activeTab === 'receber'
            ? [
                { value: 'nome_asc', label: 'Nome (A–Z)' },
                { value: 'vencimento_asc', label: 'Vencimento' },
                { value: 'valor_desc', label: 'Maior valor' },
                { value: 'valor_asc', label: 'Menor valor' },
              ]
            : [
                { value: 'nome_asc', label: 'Nome (A–Z)' },
                { value: 'valor_desc', label: 'Maior líquido' },
                { value: 'valor_asc', label: 'Menor líquido' },
              ]
        }
        sortValue={sortBy}
        onSortChange={setSortBy}
        resultCount={activeTab === 'receber' ? filteredCobrancas.length : filteredRepasses.length}
        totalCount={activeTab === 'receber' ? cobrancasPeriodo.length : repassesPeriodo.length}
        hasActiveFilters={Boolean(searchTerm.trim() || statusFilter !== 'Todos')}
        onClearFilters={() => {
          setSearchTerm('');
          setStatusFilter('Todos');
        }}
        rightSlot={
          <ViewToggle
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            density={density}
            onToggleDensity={toggleDensity}
          />
        }
      />

      {loading ? (
        viewMode === 'table' ? <SkeletonTable rows={6} cols={6} /> : <SkeletonCards count={6} />
      ) : activeTab === 'receber' ? (
        filteredCobrancas.length === 0 ? (
          <EmptyState
            title="Nenhuma cobrança encontrada"
            description={`Não há cobranças para ${selectedMonth}/${selectedYear} com os filtros aplicados.`}
            actionLabel={searchTerm || statusFilter !== 'Todos' ? 'Limpar filtros' : undefined}
            onAction={
              searchTerm || statusFilter !== 'Todos'
                ? () => {
                    setSearchTerm('');
                    setStatusFilter('Todos');
                  }
                : undefined
            }
          />
        ) : viewMode === 'cards' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredCobrancas.map(cob => (
              <div key={cob.id} className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      {getStatusBadge(cob.status)}
                      <span className="text-gray-300">·</span>
                      <span className="font-mono text-gray-500 tabular-nums">
                        {contratos[cob.contratoId]?.codigo || '—'}
                      </span>
                    </div>
                    <TruncatedText
                      text={inquilinos[cob.inquilinoId]?.nome || 'Desconhecido'}
                      className="font-semibold text-[#1E2732] text-sm mt-1"
                    />
                  </div>
                  <span className="text-sm font-bold text-[#1E2732] tabular-nums whitespace-nowrap">
                    {formatCurrency(cob.valorTotal)}
                  </span>
                </div>
                <div className="text-xs text-gray-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="tabular-nums">Ref: {cob.mesReferencia}</span>
                  <span>·</span>
                  <span className="tabular-nums">Venc: {format(new Date(cob.dataVencimento), 'dd/MM/yyyy')}</span>
                  {cob.isComplementar && <span className="text-[#C25A10] font-semibold">· Complementar</span>}
                  {cob.compensacaoCaucao?.ativo && <span className="text-amber-800 font-semibold">· Caução</span>}
                  {cob.whatsappEnviado && <span className="text-emerald-700 font-semibold">· WhatsApp enviado</span>}
                </div>
                <div className="pt-2.5 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-0.5">
                    <button
                      onClick={() => downloadInquilinoPDF(cob)}
                      disabled={baixandoPdf === cob.id}
                      className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-lg transition-colors disabled:opacity-50"
                      title="Baixar Prestação de Contas"
                    >
                      <Download size={16} />
                    </button>
                    <label
                      className="inline-flex p-1.5 text-gray-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                      title="Anexar Boleto PDF e Conferir Envio WhatsApp"
                    >
                      <Paperclip size={16} />
                      <input
                        type="file"
                        accept=".pdf,application/pdf"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          e.target.value = '';
                          if (file) setWhatsappTarget({ cobranca: cob, file });
                        }}
                      />
                    </label>
                    <button
                      onClick={() => setWhatsappTarget({ cobranca: cob, file: null })}
                      className={cn(
                        'p-1.5 rounded-lg transition-colors',
                        cob.whatsappEnviado ? 'text-emerald-700 hover:bg-emerald-50' : 'text-gray-500 hover:text-emerald-700 hover:bg-emerald-50'
                      )}
                      title={cob.whatsappEnviado ? 'Reenviar / Conferir WhatsApp' : 'Conferir e Enviar WhatsApp'}
                    >
                      <MessageCircle size={16} />
                    </button>
                    <button
                      onClick={() => openEditCobranca(cob)}
                      className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-lg transition-colors"
                      title="Revisar / Editar Valores"
                    >
                      <Edit2 size={16} />
                    </button>
                    <button
                      onClick={() => handleDeleteCobranca(cob.id)}
                      className="p-1.5 text-gray-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                      title="Excluir Cobrança"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  {cob.status !== 'Pago' && (
                    <button
                      onClick={() => marcarComoPago(cob)}
                      className="text-xs bg-emerald-50 text-emerald-700 px-2.5 py-1.5 rounded-lg hover:bg-emerald-100 font-semibold transition-colors whitespace-nowrap"
                    >
                      Marcar Pago
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className={cn('w-full text-left border-collapse', rowText)}>
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-500">
                    <th className={cellPadding}>Inquilino / Contrato</th>
                    <th className={cellPadding}>Referência</th>
                    <th className={cellPadding}>Vencimento</th>
                    <th className={cn(cellPadding, 'text-right')}>Valor</th>
                    <th className={cellPadding}>Status</th>
                    <th className={cn(cellPadding, 'text-right')}>Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredCobrancas.map(cob => (
                    <tr key={cob.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className={cn(cellPadding, 'max-w-[300px]')}>
                        <TruncatedText
                          text={inquilinos[cob.inquilinoId]?.nome || 'Desconhecido'}
                          className="font-semibold text-[#1E2732]"
                        />
                        <div className="text-xs text-gray-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                          <span className="font-mono tabular-nums">CT: {contratos[cob.contratoId]?.codigo}</span>
                          {cob.isComplementar && <span className="text-[#C25A10] font-semibold">· Complementar</span>}
                          {cob.compensacaoCaucao?.ativo && <span className="text-amber-800 font-semibold">· Caução Compensada</span>}
                          {cob.whatsappEnviado && (
                            <span
                              className="text-emerald-700 font-semibold inline-flex items-center gap-1"
                              title={`Enviado para ${cob.whatsappDestinatarioNome || ''} (${cob.whatsappDestinatarioNumero || ''})${cob.whatsappEnviadoEm ? ` em ${format(new Date(cob.whatsappEnviadoEm), 'dd/MM/yyyy HH:mm')}` : ''}`}
                            >
                              · WhatsApp enviado
                            </span>
                          )}
                          {cob.boletoAnexadoNome && (
                            <span className="truncate max-w-[160px]" title={cob.boletoAnexadoNome}>
                              · Boleto: {cob.boletoAnexadoNome}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className={cn(cellPadding, 'text-xs text-gray-600 tabular-nums whitespace-nowrap')}>
                        {cob.mesReferencia}
                      </td>
                      <td className={cn(cellPadding, 'text-xs text-gray-600 tabular-nums whitespace-nowrap')}>
                        {format(new Date(cob.dataVencimento), 'dd/MM/yyyy')}
                      </td>
                      <td className={cn(cellPadding, 'text-right font-bold text-[#1E2732] tabular-nums whitespace-nowrap')}>
                        {formatCurrency(cob.valorTotal)}
                      </td>
                      <td className={cellPadding}>{getStatusBadge(cob.status)}</td>
                      <td className={cn(cellPadding, 'text-right whitespace-nowrap')}>
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            onClick={() => downloadInquilinoPDF(cob)}
                            disabled={baixandoPdf === cob.id}
                            className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-lg transition-colors disabled:opacity-50"
                            title="Baixar Prestação de Contas"
                          >
                            <Download size={16} />
                          </button>
                          <label
                            className="inline-flex p-1.5 text-gray-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                            title="Anexar Boleto PDF e Conferir Envio WhatsApp"
                          >
                            <Paperclip size={16} />
                            <input
                              type="file"
                              accept=".pdf,application/pdf"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0] || null;
                                e.target.value = '';
                                if (file) setWhatsappTarget({ cobranca: cob, file });
                              }}
                            />
                          </label>
                          <button
                            onClick={() => setWhatsappTarget({ cobranca: cob, file: null })}
                            className={cn(
                              'p-1.5 rounded-lg transition-colors',
                              cob.whatsappEnviado
                                ? 'text-emerald-700 hover:bg-emerald-50'
                                : 'text-gray-500 hover:text-emerald-700 hover:bg-emerald-50'
                            )}
                            title={cob.whatsappEnviado ? 'Reenviar / Conferir WhatsApp' : 'Conferir e Enviar WhatsApp'}
                          >
                            <MessageCircle size={16} />
                          </button>
                          <button
                            onClick={() => openEditCobranca(cob)}
                            className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-lg transition-colors"
                            title="Revisar / Editar Valores"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            onClick={() => handleDeleteCobranca(cob.id)}
                            className="p-1.5 text-gray-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                            title="Excluir Cobrança"
                          >
                            <Trash2 size={16} />
                          </button>
                          {cob.status !== 'Pago' && (
                            <button
                              onClick={() => marcarComoPago(cob)}
                              className="ml-1 text-xs bg-emerald-50 text-emerald-700 px-2.5 py-1.5 rounded-lg hover:bg-emerald-100 font-semibold transition-colors"
                            >
                              Marcar Pago
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : activeTab === 'pagar' ? (
        filteredRepasses.length === 0 ? (
          <EmptyState
            title="Nenhum repasse encontrado"
            description={`Não há repasses para ${selectedMonth}/${selectedYear} com os filtros aplicados.`}
            actionLabel={searchTerm || statusFilter !== 'Todos' ? 'Limpar filtros' : undefined}
            onAction={
              searchTerm || statusFilter !== 'Todos'
                ? () => {
                    setSearchTerm('');
                    setStatusFilter('Todos');
                  }
                : undefined
            }
          />
        ) : viewMode === 'cards' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredRepasses.map(rep => {
              const resumoEnvio = (rep.whatsappComprovantesEnviados || [])
                .map(id => {
                  if (id === 'comprovante_repasse') return 'Repasse';
                  if (id === 'comprovante_condominio') return 'Cond.';
                  if (id === 'comprovante_iptu') return 'IPTU';
                  if (id === 'prestacao_proprietario') return 'Prestação';
                  return '';
                })
                .filter(Boolean)
                .join(' + ');
              const benefNome = rep.isDevolucaoInquilino
                ? `Devolução Inquilino: ${inquilinos[rep.inquilinoId || '']?.nome || 'Inquilino'}`
                : proprietarios[rep.proprietarioId]?.nome || 'Desconhecido';
              return (
                <div key={rep.id} className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        {getStatusBadge(rep.status)}
                        <span className="text-gray-300">·</span>
                        <span className="font-mono text-gray-500 tabular-nums">
                          {contratos[rep.contratoId]?.codigo || '—'}
                        </span>
                      </div>
                      <TruncatedText text={benefNome} className="font-semibold text-[#1E2732] text-sm mt-1" />
                    </div>
                    <span className="text-sm font-bold text-[#1E2732] tabular-nums whitespace-nowrap">
                      {formatCurrency(rep.valorLiquido)}
                    </span>
                  </div>
                  <div className="text-xs text-gray-500 flex flex-wrap gap-x-2 gap-y-1 tabular-nums">
                    <span>Bruto: {formatCurrency(rep.valorRecebido)}</span>
                    <span>·</span>
                    <span className="text-red-700">Taxa: -{formatCurrency(rep.taxaAdministracao)}</span>
                    {rep.isComplementar && <span className="text-[#C25A10] font-semibold">· Complementar</span>}
                    {rep.whatsappEnviado && (
                      <span className="text-emerald-700 font-semibold">
                        · {resumoEnvio ? `Whats: ${resumoEnvio}` : 'WhatsApp enviado'}
                      </span>
                    )}
                  </div>
                  <div className="pt-2.5 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-0.5">
                      <button
                        onClick={() => downloadProprietarioPDF(rep)}
                        disabled={baixandoPdf === rep.id}
                        className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-lg transition-colors disabled:opacity-50"
                        title="Baixar Recibo de Repasse"
                      >
                        <Download size={16} />
                      </button>
                      {!rep.isDevolucaoInquilino && (
                        <>
                          <label
                            className="inline-flex p-1.5 text-gray-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                            title="Anexar Comprovante de Transferência"
                          >
                            <Paperclip size={16} />
                            <input
                              type="file"
                              accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0] || null;
                                e.target.value = '';
                                if (file) setWhatsappRepasseTarget({ repasse: rep, file });
                              }}
                            />
                          </label>
                          <button
                            onClick={() => setWhatsappRepasseTarget({ repasse: rep, file: null })}
                            className={cn(
                              'p-1.5 rounded-lg transition-colors',
                              rep.whatsappEnviado ? 'text-emerald-700 hover:bg-emerald-50' : 'text-gray-500 hover:text-emerald-700 hover:bg-emerald-50'
                            )}
                            title={rep.whatsappEnviado ? 'Reenviar / Conferir Comprovantes no WhatsApp' : 'Conferir Comprovantes e Enviar WhatsApp'}
                          >
                            <MessageCircle size={16} />
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => openEditRepasse(rep)}
                        className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-lg transition-colors"
                        title="Revisar / Editar Valores"
                      >
                        <Edit2 size={16} />
                      </button>
                      <button
                        onClick={() => handleDeleteRepasse(rep.id)}
                        className="p-1.5 text-gray-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                        title="Excluir Repasse"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    {rep.status !== 'Pago' && (
                      <button
                        onClick={() => marcarRepassePago(rep.id)}
                        className="text-xs bg-blue-50 text-blue-700 px-2.5 py-1.5 rounded-lg hover:bg-blue-100 font-semibold transition-colors whitespace-nowrap"
                      >
                        Efetuar Repasse
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className={cn('w-full text-left border-collapse', rowText)}>
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-500">
                    <th className={cellPadding}>Proprietário / Contrato</th>
                    <th className={cellPadding}>Referência</th>
                    <th className={cn(cellPadding, 'text-right')}>Valor Bruto</th>
                    <th className={cn(cellPadding, 'text-right')}>Taxa Adm</th>
                    <th className={cn(cellPadding, 'text-right')}>Líquido a Repassar</th>
                    <th className={cellPadding}>Status</th>
                    <th className={cn(cellPadding, 'text-right')}>Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredRepasses.map(rep => {
                    const resumoEnvio = (rep.whatsappComprovantesEnviados || [])
                      .map(id => {
                        if (id === 'comprovante_repasse') return 'Repasse';
                        if (id === 'comprovante_condominio') return 'Cond.';
                        if (id === 'comprovante_iptu') return 'IPTU';
                        if (id === 'prestacao_proprietario') return 'Prestação';
                        return '';
                      })
                      .filter(Boolean)
                      .join(' + ');

                    const benefNome = rep.isDevolucaoInquilino
                      ? `Devolução Inquilino: ${inquilinos[rep.inquilinoId || '']?.nome || 'Inquilino'}`
                      : proprietarios[rep.proprietarioId]?.nome || 'Desconhecido';

                    return (
                      <tr key={rep.id} className="hover:bg-gray-50/80 transition-colors">
                        <td className={cn(cellPadding, 'max-w-[300px]')}>
                          <TruncatedText text={benefNome} className="font-semibold text-[#1E2732]" />
                          <div className="text-xs text-gray-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                            <span className="font-mono tabular-nums">CT: {contratos[rep.contratoId]?.codigo}</span>
                            {rep.isComplementar && <span className="text-[#C25A10] font-semibold">· Complementar</span>}
                            {rep.isDevolucaoInquilino && <span className="text-emerald-700 font-semibold">· Caução</span>}
                            {rep.whatsappEnviado && (
                              <span
                                className="text-emerald-700 font-semibold"
                                title={`Enviado para ${rep.whatsappDestinatarioNome || ''} (${rep.whatsappDestinatarioNumero || ''})${rep.whatsappEnviadoEm ? ` em ${format(new Date(rep.whatsappEnviadoEm), 'dd/MM/yyyy HH:mm')}` : ''}${resumoEnvio ? ` • Itens: ${resumoEnvio}` : ''}`}
                              >
                                · {resumoEnvio ? `Whats: ${resumoEnvio}` : 'WhatsApp enviado'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className={cn(cellPadding, 'text-xs text-gray-600 tabular-nums whitespace-nowrap')}>
                          {rep.mesReferencia}
                        </td>
                        <td className={cn(cellPadding, 'text-right text-xs text-gray-700 tabular-nums whitespace-nowrap')}>
                          {formatCurrency(rep.valorRecebido)}
                        </td>
                        <td className={cn(cellPadding, 'text-right text-xs text-red-700 tabular-nums whitespace-nowrap')}>
                          -{formatCurrency(rep.taxaAdministracao)}
                        </td>
                        <td className={cn(cellPadding, 'text-right font-bold text-[#1E2732] tabular-nums whitespace-nowrap')}>
                          {formatCurrency(rep.valorLiquido)}
                        </td>
                        <td className={cellPadding}>{getStatusBadge(rep.status)}</td>
                        <td className={cn(cellPadding, 'text-right whitespace-nowrap')}>
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              onClick={() => downloadProprietarioPDF(rep)}
                              disabled={baixandoPdf === rep.id}
                              className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-lg transition-colors disabled:opacity-50"
                              title="Baixar Recibo de Repasse"
                            >
                              <Download size={16} />
                            </button>
                            {!rep.isDevolucaoInquilino && (
                              <>
                                <label
                                  className="inline-flex p-1.5 text-gray-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                  title="Anexar Comprovante de Transferência e Conferir Envio WhatsApp"
                                >
                                  <Paperclip size={16} />
                                  <input
                                    type="file"
                                    accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                                    className="hidden"
                                    onChange={(e) => {
                                      const file = e.target.files?.[0] || null;
                                      e.target.value = '';
                                      if (file) setWhatsappRepasseTarget({ repasse: rep, file });
                                    }}
                                  />
                                </label>
                                <button
                                  onClick={() => setWhatsappRepasseTarget({ repasse: rep, file: null })}
                                  className={cn(
                                    'p-1.5 rounded-lg transition-colors',
                                    rep.whatsappEnviado
                                      ? 'text-emerald-700 hover:bg-emerald-50'
                                      : 'text-gray-500 hover:text-emerald-700 hover:bg-emerald-50'
                                  )}
                                  title={rep.whatsappEnviado ? 'Reenviar / Conferir Comprovantes no WhatsApp' : 'Conferir Comprovantes e Enviar WhatsApp'}
                                >
                                  <MessageCircle size={16} />
                                </button>
                              </>
                            )}
                            <button
                              onClick={() => openEditRepasse(rep)}
                              className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-lg transition-colors"
                              title="Revisar / Editar Valores"
                            >
                              <Edit2 size={16} />
                            </button>
                            <button
                              onClick={() => handleDeleteRepasse(rep.id)}
                              className="p-1.5 text-gray-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                              title="Excluir Repasse"
                            >
                              <Trash2 size={16} />
                            </button>
                            {rep.status !== 'Pago' && (
                              <button
                                onClick={() => marcarRepassePago(rep.id)}
                                className="ml-1 text-xs bg-blue-50 text-blue-700 px-2.5 py-1.5 rounded-lg hover:bg-blue-100 font-semibold transition-colors"
                              >
                                Efetuar Repasse
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}

      {/* Modal de Edição de Cobrança */}
      {editingCobranca && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center flex-shrink-0">
              <h2 className="text-xl font-bold text-[#1E2732]">Revisar Cobrança</h2>
              <button onClick={() => setEditingCobranca(null)} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSubmit(onSubmitEditCobranca)} className="flex flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">Vencimento</label>
                    <input type="date" {...register('dataVencimento', { required: true })} className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">Aluguel (R$)</label>
                    <input type="number" step="0.01" {...register('valorAluguel', { required: true })} className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">Condomínio (R$)</label>
                    <input type="number" step="0.01" {...register('valorCondominio')} className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">IPTU (R$)</label>
                    <input type="number" step="0.01" {...register('valorIptu')} className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">Taxas Extras (R$)</label>
                    <input type="number" step="0.01" {...register('taxasExtras')} className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 pt-2">
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">Condomínio Proporcional</label>
                    <div className="flex gap-2">
                      <input type="text" placeholder="Descrição" {...register('condoProporcionalDesc')} className="flex-1 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                      <input type="number" step="0.01" placeholder="Valor" {...register('condoProporcionalValor')} className="w-40 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">IPTU Proporcional</label>
                    <div className="flex gap-2">
                      <input type="text" placeholder="Descrição" {...register('iptuProporcionalDesc')} className="flex-1 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                      <input type="number" step="0.01" placeholder="Valor" {...register('iptuProporcionalValor')} className="w-40 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-gray-100">
                  <div className="flex justify-between items-center mb-2">
                    <h3 className="text-sm font-semibold text-[#1E2732]">Itens Adicionais (Água, Luz, etc)</h3>
                    <button 
                      type="button" 
                      onClick={() => setEditingItens([...editingItens, { id: Date.now().toString(), descricao: '', valor: 0, tipo: 'acrescimo' }])}
                      className="text-xs bg-gray-100 text-gray-700 px-2 py-1 rounded hover:bg-gray-200 flex items-center gap-1"
                    >
                      <Plus size={12} /> Adicionar
                    </button>
                  </div>
                  {editingItens.map((item, index) => (
                    <div key={item.id} className="flex gap-2 mb-2 items-start">
                      <input 
                        type="text" 
                        placeholder="Descrição" 
                        value={item.descricao}
                        onChange={(e) => {
                          const newItens = [...editingItens];
                          newItens[index].descricao = e.target.value;
                          setEditingItens(newItens);
                        }}
                        className="flex-1 p-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                      />
                      <input 
                        type="number" 
                        step="0.01"
                        placeholder="Valor" 
                        value={item.valor}
                        onChange={(e) => {
                          const newItens = [...editingItens];
                          newItens[index].valor = Number(e.target.value);
                          setEditingItens(newItens);
                        }}
                        className="w-24 p-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                      />
                      <select
                        value={item.tipo}
                        onChange={(e) => {
                          const newItens = [...editingItens];
                          newItens[index].tipo = e.target.value as any;
                          setEditingItens(newItens);
                        }}
                        className="w-36 p-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                      >
                        <option value="debito">- Débito (Cobrança)</option>
                        <option value="credito">+ Crédito (Abatimento / Caução)</option>
                        <option value="acrescimo">Acréscimo</option>
                        <option value="desconto">Desconto</option>
                        <option value="despesa_proprietario">Desp. Proprietário</option>
                      </select>
                      <div className="flex items-center gap-1 h-9 px-2 border border-gray-300 rounded-lg bg-gray-50 flex-shrink-0">
                        <input 
                          type="checkbox" 
                          id={`cob-condo-${item.id}`}
                          checked={item.fazParteCondominio || false}
                          onChange={(e) => {
                            const newItens = [...editingItens];
                            newItens[index].fazParteCondominio = e.target.checked;
                            setEditingItens(newItens);
                          }}
                          className="rounded text-[#F47B20] focus:ring-[#F47B20]"
                        />
                        <label htmlFor={`cob-condo-${item.id}`} className="text-[10px] leading-tight text-gray-600 font-medium">Boleto Cond.</label>
                      </div>
                      <button 
                        type="button" 
                        onClick={() => setEditingItens(editingItens.filter((_, i) => i !== index))}
                        className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>

                {/* PAINEL DE COMPENSAÇÃO DE CAUÇÃO (RESCISÃO CONTRATUAL) */}
                <div className="pt-4 border-t border-gray-200">
                  <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input 
                          type="checkbox" 
                          checked={compensarCaucao} 
                          onChange={(e) => setCompensarCaucao(e.target.checked)}
                          className="w-4 h-4 rounded text-[#F47B20] focus:ring-[#F47B20]"
                        />
                        <span className="font-bold text-sm text-[#1E2732]">
                          Compensar Saldo de Caução nesta Cobrança (Rescisão)
                        </span>
                      </label>
                      <span className="text-xs bg-amber-200 text-amber-900 px-2 py-0.5 rounded font-bold">
                        Encontro de Contas
                      </span>
                    </div>

                    {compensarCaucao && (
                      <div className="space-y-3 pt-2 border-t border-amber-200/60">
                        <p className="text-xs text-gray-600">
                          Informe a caução retida, a correção da poupança e a multa rescisória. O saldo apurado será abatido das despesas desta cobrança e constará no relatório final.
                        </p>
                        
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">
                              Caução Original (R$)
                            </label>
                            <input 
                              type="number" 
                              step="0.01" 
                              placeholder="10200.00"
                              value={caucaoOriginal}
                              onChange={(e) => setCaucaoOriginal(e.target.value)}
                              className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white font-medium"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">
                              Rend. Poupança (R$)
                            </label>
                            <input 
                              type="number" 
                              step="0.01" 
                              placeholder="68.98"
                              value={rendimentoPoupanca}
                              onChange={(e) => setRendimentoPoupanca(e.target.value)}
                              className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white font-medium"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">
                              Multa Rescisória (R$)
                            </label>
                            <input 
                              type="number" 
                              step="0.01" 
                              placeholder="6800.00"
                              value={multaRescisoria}
                              onChange={(e) => setMultaRescisoria(e.target.value)}
                              className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white font-medium text-red-600"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-gray-700 mb-1">
                            Descrição da Multa (Para o Relatório e Repasse do Proprietário)
                          </label>
                          <input 
                            type="text" 
                            placeholder="Ex: Multa Rescisória Contratual (2 meses de locação)"
                            value={descricaoMulta}
                            onChange={(e) => setDescricaoMulta(e.target.value)}
                            className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white"
                          />
                        </div>

                        {/* RESUMO DO CÁLCULO DA COMPENSAÇÃO */}
                        {(() => {
                          const vC = Number(Number(caucaoOriginal).toFixed(2)) || 0;
                          const vR = Number(Number(rendimentoPoupanca).toFixed(2)) || 0;
                          const vTot = Number((vC + vR).toFixed(2));
                          const vM = Number(Number(multaRescisoria).toFixed(2)) || 0;
                          const vSaldoAplicar = Number((vTot - vM).toFixed(2));

                          return (
                            <div className="bg-white p-3 rounded-lg border border-amber-200 text-xs space-y-1">
                              <div className="flex justify-between text-gray-600">
                                <span>Total Caução Atualizada (+):</span>
                                <span className="font-bold text-green-700">{formatCurrency(vTot)}</span>
                              </div>
                              <div className="flex justify-between text-gray-600">
                                <span>(-) Retenção Multa Rescisória:</span>
                                <span className="font-bold text-red-600">-{formatCurrency(vM)}</span>
                              </div>
                              <div className="flex justify-between border-t border-gray-100 pt-1 font-bold text-emerald-800">
                                <span>(=) Saldo de Caução Utilizado para Abater do Mês:</span>
                                <span>-{formatCurrency(vSaldoAplicar)}</span>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-6 border-t border-gray-100 flex justify-end gap-3 flex-shrink-0">
                <button type="button" onClick={() => setEditingCobranca(null)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg font-medium transition-colors">
                  Cancelar
                </button>
                <button type="submit" className="px-4 py-2 bg-[#F47B20] text-white rounded-lg hover:bg-[#d96a1b] font-medium transition-colors">
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Edição de Repasse */}
      {editingRepasse && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center flex-shrink-0">
              <h2 className="text-xl font-bold text-[#1E2732]">Revisar Repasse</h2>
              <button onClick={() => setEditingRepasse(null)} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSubmitRepasse(onSubmitEditRepasse)} className="flex flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {/* ALERTA DE COMPENSAÇÃO DE CAUÇÃO (ENCONTRO DE CONTAS) */}
                {(() => {
                  const cob = cobrancas.find(c => c.id === editingRepasse.cobrancaId);
                  const comp = editingRepasse.compensacaoCaucao || cob?.compensacaoCaucao;
                  if (!comp?.ativo) return null;

                  const valorRealInquilino = cob ? Number(cob.valorTotal.toFixed(2)) : 0;

                  return (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-emerald-900 flex items-center gap-1.5">
                          <CheckCircle size={16} className="text-emerald-600" />
                          Encontro de Contas & Compensação de Caução
                        </span>
                        <span className="text-xs bg-emerald-200 text-emerald-900 px-2 py-0.5 rounded font-bold">
                          Caução em Custódia
                        </span>
                      </div>
                      
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-gray-600 bg-white p-3 rounded-lg border border-emerald-100">
                        <div>
                          <span className="text-gray-400 block text-[10px]">Caução Atualizada</span>
                          <span className="font-semibold text-emerald-800">{formatCurrency(comp.valorCaucaoAtualizada)}</span>
                        </div>
                        <div>
                          <span className="text-gray-400 block text-[10px]">Multa Rescisória</span>
                          <span className="font-semibold text-red-600">-{formatCurrency(comp.valorMultaRescisoria)}</span>
                        </div>
                        <div>
                          <span className="text-gray-400 block text-[10px]">Saldo Aplicado Mês</span>
                          <span className="font-semibold text-gray-700">-{formatCurrency(comp.saldoCaucaoAplicado)}</span>
                        </div>
                        <div>
                          <span className="text-gray-400 block text-[10px]">Pago pelo Inquilino</span>
                          <span className="font-bold text-[#F47B20]">{formatCurrency(valorRealInquilino)}</span>
                        </div>
                      </div>

                      <p className="text-xs text-emerald-800">
                        O locador já reteve a caução que cobre a multa rescisória e o abatimento das despesas do mês. Apenas o saldo em dinheiro pago pelo inquilino deve ser repassado ao locador.
                      </p>

                      <button
                        type="button"
                        onClick={() => {
                          setValueRepasse('valorRecebido', valorRealInquilino);
                          setValueRepasse('taxaAdministracao', 0);
                          setValueRepasse('tipoCondominio', 'nenhum');
                          setValueRepasse('tipoIptu', 'nenhum');
                          setEditingItensRepasse(editingItensRepasse.map(i => ({ ...i, tipo: 'nenhum' as const })));
                        }}
                        className="text-xs bg-emerald-600 text-white font-medium px-3 py-1.5 rounded-lg hover:bg-emerald-700 transition-colors shadow-sm flex items-center gap-1.5"
                      >
                        <RefreshCw size={12} /> Ajustar para Repassar Diferença Recebida ({formatCurrency(valorRealInquilino)})
                      </button>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">Aluguel (R$)</label>
                    <input type="number" step="0.01" {...registerRepasse('valorAluguel', { required: true })} className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">Valor Recebido (Total Inquilino)</label>
                    <input type="number" step="0.01" {...registerRepasse('valorRecebido', { required: true })} className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">Taxa Adm. (R$)</label>
                    <input type="number" step="0.01" {...registerRepasse('taxaAdministracao', { required: true })} className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4">
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">Condomínio Total (Boleto ADM)</label>
                    <div className="flex gap-2">
                      <input type="number" step="0.01" {...registerRepasse('valorCondominio')} className="w-40 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                      <select {...registerRepasse('tipoCondominio')} className="flex-1 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none bg-white">
                        <option value="nenhum">Nenhum</option>
                        <option value="desconto">Desconto (Pago pela ADM)</option>
                        <option value="repasse">Repasse (Recebido do Inquilino)</option>
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">IPTU Total (Boleto ADM)</label>
                    <div className="flex gap-2">
                      <input type="number" step="0.01" {...registerRepasse('valorIptu')} className="w-40 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                      <select {...registerRepasse('tipoIptu')} className="flex-1 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none bg-white">
                        <option value="nenhum">Nenhum</option>
                        <option value="desconto">Desconto (Pago pela ADM)</option>
                        <option value="repasse">Repasse (Recebido do Inquilino)</option>
                      </select>
                    </div>
                    {imoveis[contratos[editingRepasse.contratoId]?.imovelId]?.iptuPagoPelaAdm && (
                      <p className="text-[10px] text-blue-600 font-medium flex items-center gap-1 mt-1">
                        <AlertCircle size={10} /> Obs: Este imóvel está sinalizado com IPTU pago pela administração.
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 pt-2">
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">Condomínio Proporcional</label>
                    <div className="flex gap-2">
                      <input type="text" placeholder="Descrição" {...registerRepasse('condoProporcionalDesc')} className="flex-1 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                      <input type="number" step="0.01" placeholder="Valor" {...registerRepasse('condoProporcionalValor')} className="w-40 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-gray-700">IPTU Proporcional</label>
                    <div className="flex gap-2">
                      <input type="text" placeholder="Descrição" {...registerRepasse('iptuProporcionalDesc')} className="flex-1 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                      <input type="number" step="0.01" placeholder="Valor" {...registerRepasse('iptuProporcionalValor')} className="w-40 p-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#F47B20] outline-none" />
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-gray-100">
                  <div className="flex justify-between items-center mb-2">
                    <h3 className="text-sm font-semibold text-[#1E2732]">Itens Adicionais</h3>
                    <button 
                      type="button" 
                      onClick={() => setEditingItensRepasse([...editingItensRepasse, { id: Date.now().toString(), descricao: '', valor: 0, tipo: 'acrescimo' }])}
                      className="text-xs bg-gray-100 text-gray-700 px-2 py-1 rounded hover:bg-gray-200 flex items-center gap-1"
                    >
                      <Plus size={12} /> Adicionar
                    </button>
                  </div>
                  {editingItensRepasse.map((item, index) => {
                    const itemKey = item.id || `rep-item-${index}`;
                    const isIrrfDesc = /\birrf\b|imposto\s+de\s+renda/i.test(item.descricao || '');
                    const isLegadoIrrfPendente = Boolean(item.paraDimob && !item.naturezaDimob && isIrrfDesc);

                    return (
                      <div key={itemKey} className="mb-2.5 space-y-1.5">
                        <div className="flex gap-2 items-start">
                          <input 
                            type="text" 
                            placeholder="Descrição" 
                            value={item.descricao}
                            onChange={(e) => {
                              const newItens = [...editingItensRepasse];
                              newItens[index].descricao = e.target.value;
                              setEditingItensRepasse(newItens);
                            }}
                            className="flex-1 p-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                          />
                          <input 
                            type="number" 
                            step="0.01"
                            placeholder="Valor" 
                            value={item.valor}
                            onChange={(e) => {
                              const newItens = [...editingItensRepasse];
                              newItens[index].valor = Number(e.target.value);
                              setEditingItensRepasse(newItens);
                            }}
                            className="w-24 p-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                          />
                          <select
                            value={item.tipo}
                            onChange={(e) => {
                              const newItens = [...editingItensRepasse];
                              newItens[index].tipo = e.target.value as any;
                              setEditingItensRepasse(newItens);
                            }}
                            className="w-44 p-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                          >
                            <option value="acrescimo">+ Crédito / Acréscimo</option>
                            <option value="desconto">- Débito / Desconto</option>
                            <option value="nenhum">Nenhum (Informativo)</option>
                          </select>
                          <div className="flex items-center gap-1 h-10 px-2 border border-gray-300 rounded-lg bg-gray-50 flex-shrink-0">
                            <input 
                              type="checkbox" 
                              id={`condo-${itemKey}`}
                              checked={item.fazParteCondominio || false}
                              onChange={(e) => {
                                const newItens = [...editingItensRepasse];
                                newItens[index].fazParteCondominio = e.target.checked;
                                setEditingItensRepasse(newItens);
                              }}
                              className="rounded text-[#F47B20] focus:ring-[#F47B20]"
                            />
                            <label htmlFor={`condo-${itemKey}`} className="text-[10px] leading-tight text-gray-600 font-medium">Boleto Cond.</label>
                          </div>
                          <div className="flex items-center gap-1 h-10 px-2 border border-orange-200 rounded-lg bg-orange-50/70 flex-shrink-0" title="Incluir e classificar este valor para o relatório DIMOB">
                            <input 
                              type="checkbox" 
                              id={`dimob-${itemKey}`}
                              checked={item.paraDimob || false}
                              onChange={(e) => {
                                const newItens = [...editingItensRepasse];
                                const checked = e.target.checked;
                                newItens[index] = { ...newItens[index], paraDimob: checked };
                                if (checked && !newItens[index].naturezaDimob) {
                                  newItens[index].naturezaDimob = isIrrfDesc ? 'irrf_retido' : 'comissao';
                                } else if (!checked) {
                                  delete newItens[index].naturezaDimob;
                                }
                                setEditingItensRepasse(newItens);
                              }}
                              className="rounded text-[#F47B20] focus:ring-[#F47B20]"
                            />
                            <label htmlFor={`dimob-${itemKey}`} className="text-[10px] leading-tight text-orange-800 font-bold">DIMOB</label>
                          </div>
                          <button 
                            type="button" 
                            onClick={() => setEditingItensRepasse(editingItensRepasse.filter((_, i) => i !== index))}
                            className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>

                        {item.paraDimob && (
                          <div className={`flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                            isLegadoIrrfPendente
                              ? 'bg-amber-50 border-amber-300 text-amber-900'
                              : 'bg-orange-50/50 border-orange-200/80 text-gray-700'
                          }`}>
                            <label htmlFor={`nat-dimob-${itemKey}`} className="text-[11px] font-semibold text-orange-900 whitespace-nowrap">
                              Natureza fiscal DIMOB:
                            </label>
                            <select
                              id={`nat-dimob-${itemKey}`}
                              value={item.naturezaDimob || (isLegadoIrrfPendente ? '' : 'comissao')}
                              onChange={(e) => {
                                const newItens = [...editingItensRepasse];
                                const val = e.target.value as NaturezaDimobItem | '';
                                if (val) {
                                  newItens[index] = { ...newItens[index], naturezaDimob: val };
                                } else {
                                  delete newItens[index].naturezaDimob;
                                }
                                setEditingItensRepasse(newItens);
                              }}
                              className="px-2 py-1 border border-orange-200 rounded-md bg-white text-xs text-gray-800 focus:ring-2 focus:ring-[#F47B20] outline-none"
                            >
                              {isLegadoIrrfPendente && (
                                <option value="">Pendente de classificação (selecione...)</option>
                              )}
                              <option value="comissao">Comissão / Taxa da Imobiliária</option>
                              <option value="irrf_retido">IRRF Retido na Fonte (não soma comissão)</option>
                              <option value="rendimento_bruto">Rendimento Bruto (Locador)</option>
                              <option value="encargo_neutro">Encargo Neutro (não computar na DIMOB)</option>
                            </select>
                            {isLegadoIrrfPendente && (
                              <span className="text-[11px] font-medium text-amber-800">
                                Item legado com descrição de IRRF: confirme como &quot;IRRF Retido na Fonte&quot;.
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* RESUMO EM TEMPO REAL DO VALOR LÍQUIDO DO REPASSE */}
                {(() => {
                  const vRec = Number(watchRepasse('valorRecebido')) || 0;
                  const vTaxa = Number(watchRepasse('taxaAdministracao')) || 0;
                  const vCondo = Number(watchRepasse('valorCondominio')) || 0;
                  const tCondo = watchRepasse('tipoCondominio');
                  const vIptu = Number(watchRepasse('valorIptu')) || 0;
                  const tIptu = watchRepasse('tipoIptu');
                  
                  let totalLiq = vRec - vTaxa;
                  if (tCondo === 'desconto') totalLiq -= vCondo;
                  if (tIptu === 'desconto') totalLiq -= vIptu;
                  
                  editingItensRepasse.forEach(item => {
                    if (item.tipo === 'acrescimo' || item.tipo === 'credito') totalLiq += Number(item.valor) || 0;
                    else if (item.tipo === 'desconto' || item.tipo === 'debito') totalLiq -= Number(item.valor) || 0;
                  });

                  return (
                    <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 flex justify-between items-center mt-3">
                      <div>
                        <span className="text-xs font-semibold text-gray-700 block">Total Líquido Apurado do Repasse:</span>
                        <span className="text-[11px] text-gray-500">Valor exato que será transferido para o locador</span>
                      </div>
                      <span className="text-xl font-bold text-emerald-700">{formatCurrency(totalLiq)}</span>
                    </div>
                  );
                })()}
              </div>

              <div className="p-6 border-t border-gray-100 flex justify-end gap-3 flex-shrink-0">
                <button type="button" onClick={() => setEditingRepasse(null)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg font-medium transition-colors">
                  Cancelar
                </button>
                <button type="submit" className="px-4 py-2 bg-[#F47B20] text-white rounded-lg hover:bg-[#d96a1b] font-medium transition-colors">
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Global Modals */}
      <ConfirmDialog 
        isOpen={!!confirmAction} 
        title={confirmAction?.title || ''} 
        message={confirmAction?.message || ''} 
        onConfirm={() => confirmAction?.onConfirm()} 
        onCancel={() => setConfirmAction(null)} 
      />
      <AlertDialog 
        isOpen={!!alertMessage} 
        title={alertMessage?.title || ''} 
        message={alertMessage?.message || ''} 
        onClose={() => setAlertMessage(null)} 
      />
      {/* Modal de Seleção Individual */}
      {isIndividualModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center shrink-0">
              <h2 className="text-xl font-bold text-[#1E2732]">Gerar Cobrança Individual</h2>
              <button onClick={() => setIsIndividualModalOpen(false)} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg transition-colors">
                <X size={20} />
              </button>
            </div>
            
            <div className="p-6 space-y-4 flex-1 flex flex-col overflow-hidden">
              <p className="text-sm text-gray-500">
                Selecione um contrato para gerar a cobrança da competência <strong>{mesGeracao}/{anoGeracao}</strong>.
              </p>
              
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input 
                  type="text"
                  placeholder="Buscar por contrato, inquilino ou proprietário..."
                  value={searchTermIndividual}
                  onChange={(e) => setSearchTermIndividual(e.target.value)}
                  className="w-full pl-10 p-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-[#F47B20]"
                />
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-2 custom-scrollbar">
                {Object.entries(contratos)
                  .filter(([_, c]: [string, any]) => {
                    const inquilinoNome = (inquilinos[c.inquilinoId]?.nome || '').toLowerCase();
                    const proprietarioNome = (proprietarios[c.proprietarioId]?.nome || '').toLowerCase();
                    const search = searchTermIndividual.toLowerCase();
                    return c.status === 'Ativo' && (
                      c.codigo.toLowerCase().includes(search) ||
                      inquilinoNome.includes(search) ||
                      proprietarioNome.includes(search)
                    );
                  })
                  .map(([id, contrato]: [string, any]) => {
                    const cobJaExiste = cobrancas.some(cob => cob.contratoId === id && cob.mesReferencia === `${mesGeracao}/${anoGeracao}`);
                    
                    return (
                      <div key={id} className="flex items-center justify-between p-4 border border-gray-100 rounded-xl hover:bg-gray-50 transition-colors">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-[#1E2732]">{contrato.codigo}</span>
                            {cobJaExiste && (
                              <span className="text-[10px] bg-green-100 text-green-600 font-bold px-1.5 py-0.5 rounded-full uppercase">
                                Já Gerado
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500">I: {inquilinos[contrato.inquilinoId]?.nome}</p>
                          <p className="text-xs text-gray-500">P: {proprietarios[contrato.proprietarioId]?.nome}</p>
                        </div>
                        <button 
                          onClick={() => gerarCobrancaIndividual(id)}
                          disabled={gerando || cobJaExiste}
                          className="px-4 py-2 bg-[#F47B20] text-white rounded-lg hover:bg-[#d96a1b] font-medium text-xs disabled:opacity-30 transition-colors"
                        >
                          Gerar
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>
            
            <div className="p-4 bg-gray-50 border-t border-gray-100 flex justify-end shrink-0">
              <button 
                onClick={() => setIsIndividualModalOpen(false)}
                className="px-4 py-2 text-gray-600 hover:bg-gray-200 rounded-lg font-medium transition-colors"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      <FechamentoComplementarModal
        isOpen={isComplementarModalOpen}
        onClose={() => setIsComplementarModalOpen(false)}
        onSuccess={() => {
          setIsComplementarModalOpen(false);
          fetchData();
        }}
        contratos={Object.values(contratos)}
        imoveis={imoveis}
        inquilinos={inquilinos}
        proprietarios={proprietarios}
        mesGeracao={selectedMonth}
        anoGeracao={selectedYear}
      />

      <EnviarWhatsappCobrancaModal
        isOpen={!!whatsappTarget}
        onClose={() => setWhatsappTarget(null)}
        onSuccess={() => {
          setWhatsappTarget(null);
          fetchData();
        }}
        cobranca={whatsappTarget?.cobranca || null}
        contrato={whatsappTarget ? contratos[whatsappTarget.cobranca.contratoId] : null}
        inquilino={whatsappTarget ? inquilinos[whatsappTarget.cobranca.inquilinoId] : null}
        imovel={whatsappTarget ? imoveis[contratos[whatsappTarget.cobranca.contratoId]?.imovelId] : null}
        initialBoletoFile={whatsappTarget?.file || null}
      />

      <EnviarWhatsappRepasseModal
        isOpen={!!whatsappRepasseTarget}
        onClose={() => setWhatsappRepasseTarget(null)}
        onSuccess={() => {
          setWhatsappRepasseTarget(null);
          fetchData();
        }}
        repasse={whatsappRepasseTarget?.repasse || null}
        cobranca={whatsappRepasseTarget ? cobrancas.find(c => c.id === whatsappRepasseTarget.repasse.cobrancaId) : undefined}
        contrato={whatsappRepasseTarget ? contratos[whatsappRepasseTarget.repasse.contratoId] : null}
        proprietario={whatsappRepasseTarget ? proprietarios[whatsappRepasseTarget.repasse.proprietarioId] : null}
        inquilino={whatsappRepasseTarget ? inquilinos[contratos[whatsappRepasseTarget.repasse.contratoId]?.inquilinoId] : null}
        imovel={whatsappRepasseTarget ? imoveis[contratos[whatsappRepasseTarget.repasse.contratoId]?.imovelId] : null}
        initialRepasseFile={whatsappRepasseTarget?.file || null}
      />
    </div>
  );
}
