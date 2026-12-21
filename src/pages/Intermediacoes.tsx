import React, { useState, useEffect } from 'react';
import { collection, getDocs, addDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  AlertTriangle,
  Building,
  X,
  Save,
  Briefcase,
  AlertCircle,
  TrendingUp,
  CheckCircle2,
} from 'lucide-react';
import PainelPrevisibilidadeComissoes from '../components/PainelPrevisibilidadeComissoes';
import {
  EmptyState,
  FilterBar,
  PageHeader,
  SkeletonCards,
  SkeletonTable,
  TruncatedText,
  ViewToggle,
  matchesMultiFieldSearch,
  useDebouncedValue,
  useViewPreferences,
} from '../components/ui';

export interface ParcelaComissao {
  id: string;
  numero: number;
  valor: number;
  dataVencimento: string;
  dataRecebimento?: string;
  status: 'Pendente' | 'Recebido';
}

export interface RepasseParceiro {
  id: string;
  nomeParceiro: string;
  documentoParceiro: string;
  tipoCalculo: 'percentual' | 'valor_fixo';
  percentualOuValor: number;
  valorRepasse: number;
  parcelaId?: string;
  dataRepasse?: string;
  status: 'Pendente' | 'Pago';
}

export interface TransacaoIntermediacao {
  id?: string;
  tipo: 'locacao_sem_adm' | 'venda';
  estagio: 'em_negociacao' | 'previsto' | 'fechado' | 'cancelado';

  // Imóvel (híbrido: cadastrado na base ou avulso)
  imovelOrigem: 'cadastrado' | 'avulso';
  imovelId?: string;
  imovelCodigo?: string;
  imovelEndereco: string;
  imovelCep?: string;
  imovelTipo?: string;
  imovelMatriculaCib?: string;

  // Proprietário / Vendedor / Locador (híbrido)
  proprietarioOrigem: 'cadastrado' | 'avulso';
  proprietarioId?: string;
  proprietarioNome: string;
  proprietarioDocumento: string;
  proprietarioTipoPessoa?: 'PF' | 'PJ';
  proprietarioTelefone?: string;
  proprietarioEmail?: string;

  // Cliente / Comprador / Locatário (híbrido)
  clienteOrigem: 'cadastrado' | 'avulso';
  clienteId?: string;
  clienteNome: string;
  clienteDocumento: string;
  clienteTipoPessoa?: 'PF' | 'PJ';
  clienteTelefone?: string;
  clienteEmail?: string;

  dataTransacao: string;
  valorOperacao: number;
  valorComissaoTotal: number;
  observacoes?: string;
  parcelas: ParcelaComissao[];
  repassesParceiros: RepasseParceiro[];
  createdAt?: string;
  updatedAt?: string;
}

const ESTAGIO_COLORS: Record<string, string> = {
  em_negociacao: 'bg-amber-100 text-amber-800 border-amber-200',
  previsto: 'bg-blue-100 text-blue-800 border-blue-200',
  fechado: 'bg-green-100 text-green-800 border-green-200',
  cancelado: 'bg-red-100 text-red-800 border-red-200',
};

const ESTAGIO_LABELS: Record<string, string> = {
  em_negociacao: 'Em Negociação',
  previsto: 'Previsto',
  fechado: 'Fechado',
  cancelado: 'Cancelado',
};

function inferTipoPessoa(docValue?: string): 'PF' | 'PJ' {
  const digits = String(docValue || '').replace(/\D/g, '');
  return digits.length > 11 ? 'PJ' : 'PF';
}

function formatCpfCnpj(value?: string): string {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
}

function formatTelefone(value?: string): string {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 11);
  if (!digits) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

function formatCurrencyInput(value: number | string | undefined): string {
  const num = typeof value === 'number' ? value : Number(value || 0);
  const safeNum = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeNum);
}

function parseCurrencyInput(rawValue: string): number {
  const digits = String(rawValue || '').replace(/\D/g, '');
  if (!digits) return 0;
  return Number(digits) / 100;
}

function removeUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(item => removeUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const cleaned: Record<string, any> = {};
    Object.entries(value as Record<string, any>).forEach(([key, val]) => {
      if (val !== undefined) {
        cleaned[key] = removeUndefinedDeep(val);
      }
    });
    return cleaned as T;
  }
  return value;
}

function getEmptyFormState(): TransacaoIntermediacao {
  const hoje = new Date().toISOString().split('T')[0];
  return {
    tipo: 'venda',
    estagio: 'em_negociacao',
    imovelOrigem: 'cadastrado',
    imovelId: '',
    imovelCodigo: '',
    imovelEndereco: '',
    imovelCep: '',
    imovelTipo: 'Apartamento',
    imovelMatriculaCib: '',
    proprietarioOrigem: 'cadastrado',
    proprietarioId: '',
    proprietarioNome: '',
    proprietarioDocumento: '',
    proprietarioTipoPessoa: 'PF',
    proprietarioTelefone: '',
    proprietarioEmail: '',
    clienteOrigem: 'avulso',
    clienteId: '',
    clienteNome: '',
    clienteDocumento: '',
    clienteTipoPessoa: 'PF',
    clienteTelefone: '',
    clienteEmail: '',
    dataTransacao: hoje,
    valorOperacao: 0,
    valorComissaoTotal: 0,
    observacoes: '',
    parcelas: [
      {
        id: Date.now().toString(),
        numero: 1,
        valor: 0,
        dataVencimento: hoje,
        status: 'Pendente',
      },
    ],
    repassesParceiros: [],
  };
}

export default function Intermediacoes() {
  const [transacoes, setTransacoes] = useState<TransacaoIntermediacao[]>([]);
  const [imoveis, setImoveis] = useState<any[]>([]);
  const [proprietarios, setProprietarios] = useState<any[]>([]);
  const [inquilinos, setInquilinos] = useState<any[]>([]);
  const [contratos, setContratos] = useState<any[]>([]);
  const [repassesAdm, setRepassesAdm] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [erroIntermediacoes, setErroIntermediacoes] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [sucessoAcao, setSucessoAcao] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'painel' | 'negocios'>('painel');

  const [busca, setBusca] = useState('');
  const debouncedBusca = useDebouncedValue(busca, 200);
  const [filtroTipo, setFiltroTipo] = useState<string>('todos');
  const [filtroEstagio, setFiltroEstagio] = useState<string>('todos');
  const [sortBy, setSortBy] = useState<string>('recentes');
  const { viewMode, setViewMode, density, toggleDensity } = useViewPreferences('intermediacoes', 'cards');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete Confirmation Modal State (evita window.confirm bloqueado em iframe)
  const [deleteTarget, setDeleteTarget] = useState<TransacaoIntermediacao | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);

  // Form State
  const [formData, setFormData] = useState<TransacaoIntermediacao>(getEmptyFormState());
  const [alertaImovel, setAlertaImovel] = useState<string | null>(null);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setErroIntermediacoes(null);

    // 1. Leitura independente das coleções de referência (base atual)
    const refResults = await Promise.allSettled([
      getDocs(collection(db, 'imoveis')),
      getDocs(collection(db, 'proprietarios')),
      getDocs(collection(db, 'inquilinos')),
      getDocs(collection(db, 'contratos')),
      getDocs(collection(db, 'repasses')),
    ]);

    if (refResults[0].status === 'fulfilled') {
      const imList = refResults[0].value.docs.map(d => ({ id: d.id, ...d.data() }));
      imList.sort((a: any, b: any) =>
        String(a.codigo || '').localeCompare(String(b.codigo || ''), undefined, { numeric: true, sensitivity: 'base' })
      );
      setImoveis(imList);
    } else {
      console.error('Erro ao carregar imóveis:', refResults[0].reason);
    }

    if (refResults[1].status === 'fulfilled') {
      const propList = refResults[1].value.docs.map(d => ({ id: d.id, ...d.data() }));
      propList.sort((a: any, b: any) =>
        String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR', { sensitivity: 'base' })
      );
      setProprietarios(propList);
    } else {
      console.error('Erro ao carregar proprietários:', refResults[1].reason);
    }

    if (refResults[2].status === 'fulfilled') {
      const inqList = refResults[2].value.docs.map(d => ({ id: d.id, ...d.data() }));
      inqList.sort((a: any, b: any) =>
        String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR', { sensitivity: 'base' })
      );
      setInquilinos(inqList);
    } else {
      console.error('Erro ao carregar inquilinos:', refResults[2].reason);
    }

    if (refResults[3].status === 'fulfilled') {
      setContratos(refResults[3].value.docs.map(d => ({ id: d.id, ...d.data() })));
    } else {
      console.error('Erro ao carregar contratos:', refResults[3].reason);
    }

    if (refResults[4].status === 'fulfilled') {
      setRepassesAdm(refResults[4].value.docs.map(d => ({ id: d.id, ...d.data() })));
    } else {
      console.error('Erro ao carregar repasses (somente leitura):', refResults[4].reason);
    }

    // 2. Leitura isolada da coleção transacoes_intermediacao
    try {
      const tSnap = await getDocs(collection(db, 'transacoes_intermediacao'));
      setTransacoes(tSnap.docs.map(d => ({ id: d.id, ...d.data() } as TransacaoIntermediacao)));
    } catch (error: any) {
      console.error('Erro ao carregar transacoes_intermediacao:', error);
      const msg = error?.code === 'permission-denied' || String(error?.message || '').toLowerCase().includes('permission')
        ? 'Sem permissão para ler a coleção "transacoes_intermediacao". Verifique se o arquivo firestore.rules atualizado já foi publicado no Console do Firebase.'
        : 'Não foi possível carregar as transações de intermediação no momento.';
      setErroIntermediacoes(msg);
      setTransacoes([]);
    } finally {
      setLoading(false);
    }
  };

  // Validar Alerta não bloqueante ancorado no imovelId (apenas contratos ativos ou intermediações recentes para o mesmo imóvel)
  const verificarAlertaImovel = (imovelId?: string, currentEditingId?: string | null) => {
    if (!imovelId) {
      setAlertaImovel(null);
      return;
    }

    const activeEditId = currentEditingId !== undefined ? currentEditingId : editingId;

    // Verificar se existe contrato de administração ATIVO para este imóvel (ignora Encerrado)
    const contratoAtivo = contratos.find(
      c => c.imovelId === imovelId && (c.status === 'Ativo' || c.status === 'Inadimplente')
    );

    // Verificar se existe outra transação não cancelada para o mesmo imóvel
    const outraTransacao = transacoes.find(
      t => t.imovelId === imovelId && t.estagio !== 'cancelado' && t.id !== activeEditId
    );

    if (contratoAtivo) {
      setAlertaImovel(
        `Atenção: Este imóvel possui um Contrato de Administração ativo (${contratoAtivo.codigo || 'em vigência'}) no sistema. Confirme se trata-se realmente de uma operação de intermediação avulsa.`
      );
    } else if (outraTransacao) {
      setAlertaImovel(
        `Atenção: Este imóvel já possui outra transação de intermediação registrada (${ESTAGIO_LABELS[outraTransacao.estagio] || outraTransacao.estagio} em ${outraTransacao.dataTransacao}).`
      );
    } else {
      setAlertaImovel(null);
    }
  };

  const handleSelectImovelCadastrado = (imovelId: string) => {
    const im = imoveis.find(item => item.id === imovelId);
    setFormData(prev => ({
      ...prev,
      imovelId,
      imovelCodigo: im?.codigo || '',
      imovelEndereco: im?.endereco || '',
      imovelCep: im?.cep || '',
      imovelTipo: im?.tipo || 'Apartamento',
    }));
    verificarAlertaImovel(imovelId);
  };

  const handleSelectProprietarioCadastrado = (proprietarioId: string) => {
    const prop = proprietarios.find(item => item.id === proprietarioId);
    const docFormatado = formatCpfCnpj(prop?.documento || '');
    setFormData(prev => ({
      ...prev,
      proprietarioId,
      proprietarioNome: prop?.nome || '',
      proprietarioDocumento: docFormatado,
      proprietarioTipoPessoa: prop?.tipoPessoa || inferTipoPessoa(docFormatado),
      proprietarioTelefone: formatTelefone(prop?.telefone || ''),
      proprietarioEmail: prop?.email || '',
    }));
  };

  const handleSelectClienteCadastrado = (clienteId: string) => {
    const cli = inquilinos.find(item => item.id === clienteId);
    const docFormatado = formatCpfCnpj(cli?.documento || '');
    setFormData(prev => ({
      ...prev,
      clienteId,
      clienteNome: cli?.nome || '',
      clienteDocumento: docFormatado,
      clienteTipoPessoa: inferTipoPessoa(docFormatado),
      clienteTelefone: formatTelefone(cli?.telefone || ''),
      clienteEmail: cli?.email || '',
    }));
  };

  const handleOpenModal = (t?: TransacaoIntermediacao) => {
    setErroAcao(null);
    setSucessoAcao(null);
    if (t) {
      const im = imoveis.find(i => i.id === t.imovelId);
      const prop = proprietarios.find(p => p.id === t.proprietarioId);
      const cli = inquilinos.find(i => i.id === t.clienteId);

      const imovelOrigem = t.imovelOrigem || (t.imovelId ? 'cadastrado' : 'avulso');
      const proprietarioOrigem = t.proprietarioOrigem || (t.proprietarioId ? 'cadastrado' : 'avulso');
      const clienteOrigem = t.clienteOrigem || (t.clienteId ? 'cadastrado' : 'avulso');

      const propDoc = formatCpfCnpj(t.proprietarioDocumento || prop?.documento || '');
      const propTel = formatTelefone(t.proprietarioTelefone || prop?.telefone || '');
      const cliDoc = formatCpfCnpj(t.clienteDocumento || cli?.documento || '');
      const cliTel = formatTelefone(t.clienteTelefone || cli?.telefone || '');

      setEditingId(t.id || null);
      setFormData({
        tipo: t.tipo,
        estagio: t.estagio,
        imovelOrigem,
        imovelId: t.imovelId || '',
        imovelCodigo: t.imovelCodigo || im?.codigo || '',
        imovelEndereco: t.imovelEndereco || im?.endereco || '',
        imovelCep: t.imovelCep || im?.cep || '',
        imovelTipo: t.imovelTipo || im?.tipo || 'Apartamento',
        imovelMatriculaCib: t.imovelMatriculaCib || '',
        proprietarioOrigem,
        proprietarioId: t.proprietarioId || '',
        proprietarioNome: t.proprietarioNome || prop?.nome || '',
        proprietarioDocumento: propDoc,
        proprietarioTipoPessoa: t.proprietarioTipoPessoa || prop?.tipoPessoa || inferTipoPessoa(propDoc),
        proprietarioTelefone: propTel,
        proprietarioEmail: t.proprietarioEmail || prop?.email || '',
        clienteOrigem,
        clienteId: t.clienteId || '',
        clienteNome: t.clienteNome || cli?.nome || '',
        clienteDocumento: cliDoc,
        clienteTipoPessoa: t.clienteTipoPessoa || inferTipoPessoa(cliDoc),
        clienteTelefone: cliTel,
        clienteEmail: t.clienteEmail || cli?.email || '',
        dataTransacao: t.dataTransacao || new Date().toISOString().split('T')[0],
        valorOperacao: Number(t.valorOperacao) || 0,
        valorComissaoTotal: Number(t.valorComissaoTotal) || 0,
        observacoes: t.observacoes || '',
        parcelas: (t.parcelas || []).map(p => ({
          ...p,
          valor: Number(p.valor) || 0,
        })),
        repassesParceiros: (t.repassesParceiros || []).map(r => ({
          ...r,
          documentoParceiro: formatCpfCnpj(r.documentoParceiro || ''),
          valorRepasse: Number(r.valorRepasse) || 0,
        })),
      });
      if (imovelOrigem === 'cadastrado' && t.imovelId) {
        verificarAlertaImovel(t.imovelId, t.id || null);
      } else {
        setAlertaImovel(null);
      }
    } else {
      setEditingId(null);
      setFormData(getEmptyFormState());
      setAlertaImovel(null);
    }
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErroAcao(null);

    if (!formData.dataTransacao) {
      setErroAcao('Informe a data da transação.');
      return;
    }
    if (formData.imovelOrigem === 'cadastrado' && !formData.imovelId) {
      setErroAcao('Selecione um imóvel cadastrado ou marque "Imóvel avulso".');
      return;
    }
    if (!formData.imovelEndereco.trim()) {
      setErroAcao('Informe o endereço completo do imóvel.');
      return;
    }
    if (formData.proprietarioOrigem === 'cadastrado' && !formData.proprietarioId) {
      setErroAcao('Selecione um Proprietário/Vendedor da base ou marque "Novo / Avulso".');
      return;
    }
    if (!formData.proprietarioNome.trim() || !formData.proprietarioDocumento.trim()) {
      setErroAcao('Informe o Nome e CPF/CNPJ do Proprietário / Vendedor / Locador.');
      return;
    }
    if (formData.clienteOrigem === 'cadastrado' && !formData.clienteId) {
      setErroAcao('Selecione um Cliente/Comprador da base ou marque "Novo / Avulso".');
      return;
    }
    if (!formData.clienteNome.trim() || !formData.clienteDocumento.trim()) {
      setErroAcao('Informe o Nome e CPF/CNPJ do Cliente / Comprador / Locatário.');
      return;
    }

    try {
      setSaving(true);
      const nowIso = new Date().toISOString();

      // Garante ausência de propriedades undefined (compatível com Firestore)
      const cleanParcelas: ParcelaComissao[] = (formData.parcelas || []).map((p, idx) => ({
        id: p.id || `${Date.now()}_${idx}`,
        numero: idx + 1,
        valor: Number(p.valor) || 0,
        dataVencimento: p.dataVencimento || formData.dataTransacao,
        status: p.status || 'Pendente',
        ...(p.dataRecebimento ? { dataRecebimento: p.dataRecebimento } : {}),
      }));

      const cleanRepasses: RepasseParceiro[] = (formData.repassesParceiros || []).map((r, idx) => ({
        id: r.id || `${Date.now()}_rep_${idx}`,
        nomeParceiro: String(r.nomeParceiro || '').trim(),
        documentoParceiro: String(r.documentoParceiro || '').trim(),
        tipoCalculo: r.tipoCalculo || 'valor_fixo',
        percentualOuValor: Number(r.percentualOuValor) || 0,
        valorRepasse: Number(r.valorRepasse) || 0,
        status: r.status || 'Pendente',
        ...(r.parcelaId ? { parcelaId: r.parcelaId } : {}),
        ...(r.dataRepasse ? { dataRepasse: r.dataRepasse } : {}),
      }));

      const payload: Record<string, any> = {
        tipo: formData.tipo,
        estagio: formData.estagio,
        imovelOrigem: formData.imovelOrigem,
        imovelEndereco: formData.imovelEndereco.trim(),
        imovelCep: (formData.imovelCep || '').trim(),
        imovelTipo: formData.imovelTipo || 'Apartamento',
        imovelMatriculaCib: (formData.imovelMatriculaCib || '').trim(),
        ...(formData.imovelOrigem === 'cadastrado' && formData.imovelId
          ? { imovelId: formData.imovelId, imovelCodigo: formData.imovelCodigo || '' }
          : { imovelId: '', imovelCodigo: '' }),

        proprietarioOrigem: formData.proprietarioOrigem,
        proprietarioNome: formData.proprietarioNome.trim(),
        proprietarioDocumento: formData.proprietarioDocumento.trim(),
        proprietarioTipoPessoa: formData.proprietarioTipoPessoa || 'PF',
        proprietarioTelefone: (formData.proprietarioTelefone || '').trim(),
        proprietarioEmail: (formData.proprietarioEmail || '').trim(),
        ...(formData.proprietarioOrigem === 'cadastrado' && formData.proprietarioId
          ? { proprietarioId: formData.proprietarioId }
          : { proprietarioId: '' }),

        clienteOrigem: formData.clienteOrigem,
        clienteNome: formData.clienteNome.trim(),
        clienteDocumento: formData.clienteDocumento.trim(),
        clienteTipoPessoa: formData.clienteTipoPessoa || 'PF',
        clienteTelefone: (formData.clienteTelefone || '').trim(),
        clienteEmail: (formData.clienteEmail || '').trim(),
        ...(formData.clienteOrigem === 'cadastrado' && formData.clienteId
          ? { clienteId: formData.clienteId }
          : { clienteId: '' }),

        dataTransacao: formData.dataTransacao,
        valorOperacao: Number(formData.valorOperacao) || 0,
        valorComissaoTotal: Number(formData.valorComissaoTotal) || 0,
        observacoes: (formData.observacoes || '').trim(),
        parcelas: cleanParcelas,
        repassesParceiros: cleanRepasses,
        updatedAt: nowIso,
      };

      const sanitizedPayload = removeUndefinedDeep(payload);

      if (editingId) {
        await updateDoc(doc(db, 'transacoes_intermediacao', editingId), sanitizedPayload);
      } else {
        await addDoc(
          collection(db, 'transacoes_intermediacao'),
          removeUndefinedDeep({
            ...sanitizedPayload,
            createdAt: nowIso,
          })
        );
      }

      setSucessoAcao(
        editingId
          ? 'Transação de intermediação atualizada com sucesso.'
          : 'Transação de intermediação salva com sucesso.'
      );
      setIsModalOpen(false);
      setEditingId(null);
      await fetchData();
    } catch (error: any) {
      console.error('Erro ao salvar transação de intermediação:', error);
      const isPerm =
        error?.code === 'permission-denied' ||
        String(error?.message || '').toLowerCase().includes('permission');
      const msg = isPerm
        ? 'Erro de permissão no Firestore ao salvar em "transacoes_intermediacao". Verifique se o usuário tem perfil operador/admin e se as regras estão publicadas.'
        : `Não foi possível salvar a transação (${error?.code || error?.message || 'erro desconhecido'}).`;
      setErroAcao(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDeleteModal = (t: TransacaoIntermediacao) => {
    setErroExclusao(null);
    setSucessoAcao(null);
    setDeleteTarget(t);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?.id) {
      setErroExclusao('Não foi possível identificar o ID desta transação para exclusão.');
      return;
    }

    const targetId = deleteTarget.id;
    setErroExclusao(null);
    setErroIntermediacoes(null);
    setDeleting(true);

    try {
      await deleteDoc(doc(db, 'transacoes_intermediacao', targetId));
      setTransacoes(prev => prev.filter(item => item.id !== targetId));
      setDeleteTarget(null);
      setSucessoAcao('Transação de intermediação excluída com sucesso.');
      await fetchData();
    } catch (error: any) {
      console.error('Erro ao excluir transação:', error);
      const isPerm =
        error?.code === 'permission-denied' ||
        String(error?.message || '').toLowerCase().includes('permission');
      const msg = isPerm
        ? 'Sem permissão no Firestore para excluir em "transacoes_intermediacao". Verifique seu perfil (admin/operador) e as regras publicadas.'
        : `Erro ao excluir transação de intermediação (${error?.code || error?.message || 'erro desconhecido'}).`;
      setErroExclusao(msg);
      setErroIntermediacoes(msg);
    } finally {
      setDeleting(false);
    }
  };

  // Ações rápidas da Fase 2: baixa e estorno de parcelas e repasses a parceiros
  const handleBaixarParcela = async (transacaoId: string, parcelaId: string, dataRecebimento: string) => {
    const transacao = transacoes.find(t => t.id === transacaoId);
    if (!transacao) throw new Error('Transação não encontrada.');
    const nowIso = new Date().toISOString();

    const updatedParcelas = (transacao.parcelas || []).map(p =>
      p.id === parcelaId
        ? { ...p, status: 'Recebido' as const, dataRecebimento }
        : p
    );

    const payload = removeUndefinedDeep({
      parcelas: updatedParcelas,
      updatedAt: nowIso,
    });

    await updateDoc(doc(db, 'transacoes_intermediacao', transacaoId), payload);
    setTransacoes(prev =>
      prev.map(t => (t.id === transacaoId ? { ...t, parcelas: updatedParcelas, updatedAt: nowIso } : t))
    );
  };

  const handleEstornarParcela = async (transacaoId: string, parcelaId: string) => {
    const transacao = transacoes.find(t => t.id === transacaoId);
    if (!transacao) throw new Error('Transação não encontrada.');
    const nowIso = new Date().toISOString();

    const updatedParcelas: ParcelaComissao[] = (transacao.parcelas || []).map(p => {
      if (p.id !== parcelaId) return p;
      const { dataRecebimento: _removed, ...rest } = p;
      return { ...rest, status: 'Pendente' as const };
    });

    const payload = removeUndefinedDeep({
      parcelas: updatedParcelas,
      updatedAt: nowIso,
    });

    await updateDoc(doc(db, 'transacoes_intermediacao', transacaoId), payload);
    setTransacoes(prev =>
      prev.map(t => (t.id === transacaoId ? { ...t, parcelas: updatedParcelas, updatedAt: nowIso } : t))
    );
  };

  const handlePagarRepasse = async (transacaoId: string, repasseId: string, dataRepasse: string) => {
    const transacao = transacoes.find(t => t.id === transacaoId);
    if (!transacao) throw new Error('Transação não encontrada.');
    const nowIso = new Date().toISOString();

    const updatedRepasses = (transacao.repassesParceiros || []).map(r =>
      r.id === repasseId
        ? { ...r, status: 'Pago' as const, dataRepasse }
        : r
    );

    const payload = removeUndefinedDeep({
      repassesParceiros: updatedRepasses,
      updatedAt: nowIso,
    });

    await updateDoc(doc(db, 'transacoes_intermediacao', transacaoId), payload);
    setTransacoes(prev =>
      prev.map(t =>
        t.id === transacaoId ? { ...t, repassesParceiros: updatedRepasses, updatedAt: nowIso } : t
      )
    );
  };

  const handleEstornarRepasse = async (transacaoId: string, repasseId: string) => {
    const transacao = transacoes.find(t => t.id === transacaoId);
    if (!transacao) throw new Error('Transação não encontrada.');
    const nowIso = new Date().toISOString();

    const updatedRepasses: RepasseParceiro[] = (transacao.repassesParceiros || []).map(r => {
      if (r.id !== repasseId) return r;
      const { dataRepasse: _removed, ...rest } = r;
      return { ...rest, status: 'Pendente' as const };
    });

    const payload = removeUndefinedDeep({
      repassesParceiros: updatedRepasses,
      updatedAt: nowIso,
    });

    await updateDoc(doc(db, 'transacoes_intermediacao', transacaoId), payload);
    setTransacoes(prev =>
      prev.map(t =>
        t.id === transacaoId ? { ...t, repassesParceiros: updatedRepasses, updatedAt: nowIso } : t
      )
    );
  };

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

  const filteredTransacoes = transacoes
    .filter(t => {
      const imovel = t.imovelId ? imoveis.find(i => i.id === t.imovelId) : null;
      const prop = t.proprietarioId ? proprietarios.find(p => p.id === t.proprietarioId) : null;
      const cli = t.clienteId ? inquilinos.find(i => i.id === t.clienteId) : null;

      const endTexto = t.imovelEndereco || imovel?.endereco || '';
      const codTexto = t.imovelCodigo || imovel?.codigo || '';
      const propTexto = t.proprietarioNome || prop?.nome || '';
      const cliTexto = t.clienteNome || cli?.nome || '';

      const matchBusca = matchesMultiFieldSearch(debouncedBusca, [
        endTexto,
        codTexto,
        propTexto,
        cliTexto,
        t.proprietarioDocumento,
        t.clienteDocumento,
      ]);

      const matchTipo = filtroTipo === 'todos' || t.tipo === filtroTipo;
      const matchEstagio = filtroEstagio === 'todos' || t.estagio === filtroEstagio;

      return matchBusca && matchTipo && matchEstagio;
    })
    .sort((a, b) => {
      if (sortBy === 'valor_desc') return (b.valorOperacao || 0) - (a.valorOperacao || 0);
      if (sortBy === 'comissao_desc') return (b.valorComissaoTotal || 0) - (a.valorComissaoTotal || 0);
      if (sortBy === 'nome') {
        const aEnd = a.imovelEndereco || '';
        const bEnd = b.imovelEndereco || '';
        return aEnd.localeCompare(bEnd, 'pt-BR');
      }
      return 0;
    });

  const hasActiveFilters =
    Boolean(busca.trim()) || filtroTipo !== 'todos' || filtroEstagio !== 'todos' || sortBy !== 'recentes';
  const cellPad = density === 'compact' ? 'px-3 py-2' : 'px-4 py-3';
  const countVenda = transacoes.filter(t => t.tipo === 'venda').length;
  const countLocSemAdm = transacoes.filter(t => t.tipo === 'locacao_sem_adm').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Intermediações"
        subtitle="Vendas e locações sem administração, parcelas de comissão e repasses a parceiros"
        count={transacoes.length}
        countLabel="negócios"
        actions={
          <button
            onClick={() => handleOpenModal()}
            className="px-4 py-2 bg-[#F47B20] text-white rounded-lg hover:bg-[#d96a1b] font-semibold text-sm transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus size={16} />
            Nova Intermediação
          </button>
        }
      />

      {/* Aviso isolado caso transacoes_intermediacao falhe (sem bloquear cadastros base) */}
      {erroIntermediacoes && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertCircle size={18} className="shrink-0 mt-0.5 text-red-600" />
            <div className="space-y-1">
              <p className="font-semibold">Erro na operação de intermediações</p>
              <p className="text-xs text-red-800">{erroIntermediacoes}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setErroIntermediacoes(null)}
            className="text-red-500 hover:text-red-800 p-1"
            title="Fechar aviso"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {sucessoAcao && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />
            <span className="font-medium text-xs sm:text-sm">{sucessoAcao}</span>
          </div>
          <button
            type="button"
            onClick={() => setSucessoAcao(null)}
            className="text-emerald-600 hover:text-emerald-900 p-1"
            title="Fechar aviso"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Navegação por Abas */}
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('painel')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'painel'
              ? 'bg-[#1E2732] text-white'
              : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
          }`}
        >
          <TrendingUp size={15} className={activeTab === 'painel' ? 'text-[#F47B20]' : 'text-gray-400'} />
          Controle e Previsibilidade
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('negocios')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'negocios'
              ? 'bg-[#1E2732] text-white'
              : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
          }`}
        >
          <Briefcase size={15} className={activeTab === 'negocios' ? 'text-[#F47B20]' : 'text-gray-400'} />
          Negócios e Cadastro
          <span className={`tabular-nums text-xs ${activeTab === 'negocios' ? 'text-gray-300' : 'text-gray-400'}`}>
            ({transacoes.length})
          </span>
        </button>
      </div>

      {activeTab === 'painel' ? (
        <PainelPrevisibilidadeComissoes
          transacoes={transacoes}
          repassesAdm={repassesAdm}
          loading={loading}
          onBaixarParcela={handleBaixarParcela}
          onEstornarParcela={handleEstornarParcela}
          onPagarRepasse={handlePagarRepasse}
          onEstornarRepasse={handleEstornarRepasse}
          onAbrirTransacao={(t) => handleOpenModal(t)}
        />
      ) : (
        <div className="space-y-4">
          <FilterBar
            searchValue={busca}
            onSearchChange={setBusca}
            searchPlaceholder="Buscar por código, endereço, proprietário, cliente ou CPF/CNPJ..."
            filters={[
              { value: 'todos', label: 'Todos', count: transacoes.length },
              { value: 'venda', label: 'Venda', count: countVenda },
              { value: 'locacao_sem_adm', label: 'Locação s/ Adm', count: countLocSemAdm },
            ]}
            activeFilter={filtroTipo}
            onFilterChange={setFiltroTipo}
            sortValue={sortBy}
            onSortChange={setSortBy}
            sortOptions={[
              { value: 'recentes', label: 'Ordem padrão' },
              { value: 'valor_desc', label: 'Maior operação' },
              { value: 'comissao_desc', label: 'Maior comissão' },
              { value: 'nome', label: 'Endereço (A–Z)' },
            ]}
            resultCount={filteredTransacoes.length}
            totalCount={transacoes.length}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={() => {
              setBusca('');
              setFiltroTipo('todos');
              setFiltroEstagio('todos');
              setSortBy('recentes');
            }}
            extraControls={
              <select
                value={filtroEstagio}
                onChange={(e) => setFiltroEstagio(e.target.value)}
                className="h-9 px-2.5 border border-gray-200 rounded-lg text-xs font-medium text-gray-700 focus:ring-2 focus:ring-[#F47B20] outline-none bg-white"
                aria-label="Filtrar por estágio"
              >
                <option value="todos">Todos os estágios</option>
                <option value="em_negociacao">Em Negociação</option>
                <option value="previsto">Previsto</option>
                <option value="fechado">Fechado</option>
                <option value="cancelado">Cancelado</option>
              </select>
            }
            rightSlot={
              <ViewToggle
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                density={density}
                onToggleDensity={toggleDensity}
              />
            }
          />

          {/* Listagem */}
          {loading ? (
            viewMode === 'table' ? <SkeletonTable rows={6} cols={6} /> : <SkeletonCards count={6} />
          ) : filteredTransacoes.length === 0 ? (
            <EmptyState
              icon={<Briefcase size={24} className="text-gray-400" />}
              title="Nenhuma intermediação encontrada"
              description={
                hasActiveFilters
                  ? 'Ajuste a busca ou limpe os filtros para ver outros negócios.'
                  : 'Cadastre uma venda ou locação sem administração para acompanhar comissões.'
              }
              actionLabel={hasActiveFilters ? 'Limpar filtros' : 'Nova Intermediação'}
              onAction={
                hasActiveFilters
                  ? () => {
                      setBusca('');
                      setFiltroTipo('todos');
                      setFiltroEstagio('todos');
                      setSortBy('recentes');
                    }
                  : () => handleOpenModal()
              }
            />
          ) : viewMode === 'table' ? (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500">
                      <th className={`${cellPad} font-semibold`}>Imóvel</th>
                      <th className={`${cellPad} font-semibold whitespace-nowrap`}>Tipo / Estágio</th>
                      <th className={`${cellPad} font-semibold`}>Partes</th>
                      <th className={`${cellPad} font-semibold text-right whitespace-nowrap`}>Operação</th>
                      <th className={`${cellPad} font-semibold text-right whitespace-nowrap`}>Comissão</th>
                      <th className={`${cellPad} font-semibold text-right whitespace-nowrap`}>Recebido</th>
                      <th className={`${cellPad} font-semibold text-right whitespace-nowrap`}>Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredTransacoes.map((t) => {
                      const imovel = t.imovelId ? imoveis.find(i => i.id === t.imovelId) : null;
                      const prop = t.proprietarioId ? proprietarios.find(p => p.id === t.proprietarioId) : null;
                      const cli = t.clienteId ? inquilinos.find(i => i.id === t.clienteId) : null;
                      const enderecoExibicao = t.imovelEndereco || imovel?.endereco || 'Imóvel não informado';
                      const codigoExibicao = t.imovelCodigo || imovel?.codigo;
                      const propExibicao = t.proprietarioNome || prop?.nome || 'N/A';
                      const cliExibicao = t.clienteNome || cli?.nome || 'N/A';
                      const totalParcelasRecebidas =
                        t.parcelas?.filter(p => p.status === 'Recebido').reduce((acc, p) => acc + p.valor, 0) || 0;

                      return (
                        <tr key={t.id} className="hover:bg-gray-50/80 transition-colors">
                          <td className={`${cellPad} max-w-[260px]`}>
                            <TruncatedText text={enderecoExibicao} className="font-medium text-[#1E2732] block" />
                            <div className="text-xs text-gray-500 tabular-nums mt-0.5">
                              {codigoExibicao ? `${codigoExibicao} · ` : ''}
                              {t.parcelas?.length || 0} parc. · {t.repassesParceiros?.length || 0} parc. ext.
                            </div>
                          </td>
                          <td className={`${cellPad} whitespace-nowrap`}>
                            <div className="text-xs font-medium text-[#1E2732]">
                              {t.tipo === 'venda' ? 'Venda' : 'Locação s/ Adm'}
                            </div>
                            <div className="text-xs text-gray-500 mt-0.5">
                              {ESTAGIO_LABELS[t.estagio] || t.estagio}
                            </div>
                          </td>
                          <td className={`${cellPad} max-w-[220px]`}>
                            <div className="text-xs text-gray-800 truncate" title={`Vendedor/Locador: ${propExibicao}`}>
                              {propExibicao}
                            </div>
                            <div className="text-xs text-gray-500 truncate mt-0.5" title={`Comprador/Cliente: ${cliExibicao}`}>
                              {cliExibicao}
                            </div>
                          </td>
                          <td className={`${cellPad} text-right font-medium text-[#1E2732] tabular-nums whitespace-nowrap`}>
                            {formatCurrency(t.valorOperacao)}
                          </td>
                          <td className={`${cellPad} text-right font-semibold text-[#F47B20] tabular-nums whitespace-nowrap`}>
                            {formatCurrency(t.valorComissaoTotal)}
                          </td>
                          <td className={`${cellPad} text-right text-emerald-700 font-medium tabular-nums whitespace-nowrap`}>
                            {formatCurrency(totalParcelasRecebidas)}
                          </td>
                          <td className={`${cellPad} text-right whitespace-nowrap`}>
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleOpenModal(t)}
                                className="p-1.5 text-gray-500 hover:text-[#F47B20] hover:bg-orange-50 rounded-md transition-colors"
                                title="Editar"
                              >
                                <Edit3 size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenDeleteModal(t)}
                                className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                                title="Excluir"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredTransacoes.map((t) => {
                const imovel = t.imovelId ? imoveis.find(i => i.id === t.imovelId) : null;
                const prop = t.proprietarioId ? proprietarios.find(p => p.id === t.proprietarioId) : null;
                const cli = t.clienteId ? inquilinos.find(i => i.id === t.clienteId) : null;

                const enderecoExibicao = t.imovelEndereco || imovel?.endereco || 'Imóvel não informado';
                const codigoExibicao = t.imovelCodigo || imovel?.codigo;
                const propExibicao = t.proprietarioNome || prop?.nome || 'N/A';
                const cliExibicao = t.clienteNome || cli?.nome || 'N/A';

                const totalParcelasRecebidas =
                  t.parcelas?.filter(p => p.status === 'Recebido').reduce((acc, p) => acc + p.valor, 0) || 0;

                return (
                  <div
                    key={t.id}
                    className="bg-white p-4 rounded-xl border border-gray-200 hover:border-gray-300 transition-colors flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className={t.tipo === 'venda' ? 'font-semibold text-purple-700' : 'font-semibold text-[#C25E12]'}>
                          {t.tipo === 'venda' ? 'Venda de Imóvel' : 'Locação s/ Adm'}
                        </span>
                        <span className="text-gray-500 font-medium">
                          {ESTAGIO_LABELS[t.estagio] || t.estagio}
                        </span>
                      </div>

                      <div>
                        <h3
                          className="font-semibold text-[#1E2732] text-sm line-clamp-2 flex items-start gap-1.5"
                          title={enderecoExibicao}
                        >
                          <Building size={14} className="text-gray-400 shrink-0 mt-0.5" />
                          <span>
                            {codigoExibicao ? (
                              <span className="tabular-nums text-gray-500 mr-1">{codigoExibicao} ·</span>
                            ) : null}
                            {enderecoExibicao}
                          </span>
                        </h3>
                        <p className="text-xs text-gray-500 mt-1.5 truncate" title={propExibicao}>
                          <span className="text-gray-400">Prop.:</span> {propExibicao}
                        </p>
                        <p className="text-xs text-gray-500 truncate" title={cliExibicao}>
                          <span className="text-gray-400">Cliente:</span> {cliExibicao}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-3 border-t border-gray-100 text-xs">
                        <div>
                          <span className="text-gray-400 block">Valor Operação</span>
                          <span className="font-semibold text-[#1E2732] tabular-nums">{formatCurrency(t.valorOperacao)}</span>
                        </div>
                        <div>
                          <span className="text-gray-400 block">Comissão Total</span>
                          <span className="font-semibold text-[#F47B20] tabular-nums">{formatCurrency(t.valorComissaoTotal)}</span>
                        </div>
                      </div>

                      <div className="text-[11px] text-gray-500 flex items-center justify-between gap-2 tabular-nums">
                        <span>{t.parcelas?.length || 0} parcelas · {t.repassesParceiros?.length || 0} parceiros</span>
                        <span className="text-emerald-700 font-medium">Rec.: {formatCurrency(totalParcelasRecebidas)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1 pt-2 border-t border-gray-100">
                      <button
                        type="button"
                        onClick={() => handleOpenModal(t)}
                        className="px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:text-[#F47B20] hover:bg-orange-50 rounded-md transition-colors inline-flex items-center gap-1"
                        title="Editar"
                      >
                        <Edit3 size={13} /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenDeleteModal(t)}
                        className="px-2.5 py-1.5 text-xs font-medium text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors inline-flex items-center gap-1"
                        title="Excluir"
                      >
                        <Trash2 size={13} /> Excluir
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal de Cadastro / Edição */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/55 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-[#1E2732] text-white shrink-0">
              <h2 className="text-lg font-bold">
                {editingId ? 'Editar Transação de Intermediação' : 'Nova Transação de Intermediação'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-2 text-gray-300 hover:text-white rounded-lg"
              >
                <X size={20} />
              </button>
            </div>

            <form noValidate onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-6">
              {erroAcao && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2.5">
                  <AlertCircle size={18} className="shrink-0 mt-0.5 text-red-600" />
                  <span>{erroAcao}</span>
                </div>
              )}

              {/* Alerta não bloqueante ancorado no imovelId */}
              {alertaImovel && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2.5">
                  <AlertTriangle size={18} className="shrink-0 mt-0.5 text-amber-600" />
                  <span>{alertaImovel}</span>
                </div>
              )}

              {/* Dados Principais */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase">Tipo de Operação *</label>
                  <select
                    value={formData.tipo}
                    onChange={(e) => setFormData({ ...formData, tipo: e.target.value as any })}
                    className="w-full p-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-[#F47B20] outline-none bg-white"
                  >
                    <option value="venda">Venda de Imóvel</option>
                    <option value="locacao_sem_adm">Locação sem Administração</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase">Estágio / Status *</label>
                  <select
                    value={formData.estagio}
                    onChange={(e) => setFormData({ ...formData, estagio: e.target.value as any })}
                    className="w-full p-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-[#F47B20] outline-none bg-white"
                  >
                    <option value="em_negociacao">Em Negociação</option>
                    <option value="previsto">Previsto</option>
                    <option value="fechado">Fechado</option>
                    <option value="cancelado">Cancelado</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase">Data da Transação *</label>
                  <input
                    type="date"
                    value={formData.dataTransacao}
                    onChange={(e) => setFormData({ ...formData, dataTransacao: e.target.value })}
                    className="w-full p-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                    required
                  />
                </div>
              </div>

              {/* Bloco 1: Imóvel (Híbrido) */}
              <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/70 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#1E2732] uppercase tracking-wide">
                    Imóvel Objeto da Intermediação *
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={formData.imovelOrigem === 'avulso'}
                      onChange={(e) => {
                        const isAvulso = e.target.checked;
                        setAlertaImovel(null);
                        setFormData(prev => ({
                          ...prev,
                          imovelOrigem: isAvulso ? 'avulso' : 'cadastrado',
                          imovelId: isAvulso ? '' : prev.imovelId,
                          imovelCodigo: isAvulso ? '' : prev.imovelCodigo,
                          imovelEndereco: isAvulso ? prev.imovelEndereco : '',
                          imovelCep: isAvulso ? prev.imovelCep : '',
                        }));
                      }}
                      className="rounded text-[#F47B20] focus:ring-[#F47B20]"
                    />
                    Imóvel avulso (não cadastrado na administração)
                  </label>
                </div>

                {formData.imovelOrigem === 'cadastrado' ? (
                  <div className="space-y-3">
                    <select
                      value={formData.imovelId || ''}
                      onChange={(e) => handleSelectImovelCadastrado(e.target.value)}
                      className="w-full p-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-[#F47B20] outline-none bg-white"
                    >
                      <option value="">
                        {imoveis.length === 0 ? 'Nenhum imóvel cadastrado encontrado' : 'Selecione o imóvel cadastrado...'}
                      </option>
                      {imoveis.map(im => (
                        <option key={im.id} value={im.id}>
                          {im.codigo ? `[${im.codigo}] ` : ''}
                          {im.endereco || 'Sem endereço'}
                          {im.cep ? ` • CEP ${im.cep}` : ''}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-gray-500 uppercase">Endereço (Snapshot)</label>
                        <input
                          type="text"
                          value={formData.imovelEndereco}
                          onChange={(e) => setFormData({ ...formData, imovelEndereco: e.target.value })}
                          placeholder="Preenchido ao selecionar o imóvel"
                          className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-gray-500 uppercase">Matrícula / CIB (Opcional)</label>
                        <input
                          type="text"
                          value={formData.imovelMatriculaCib || ''}
                          onChange={(e) => setFormData({ ...formData, imovelMatriculaCib: e.target.value })}
                          placeholder="Ex: Matrícula 12.345 / Cartório"
                          className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div className="md:col-span-2 space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 uppercase">Endereço Completo *</label>
                      <input
                        type="text"
                        value={formData.imovelEndereco}
                        onChange={(e) => setFormData({ ...formData, imovelEndereco: e.target.value })}
                        placeholder="Rua, número, complemento, bairro, cidade/UF"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 uppercase">CEP</label>
                      <input
                        type="text"
                        value={formData.imovelCep || ''}
                        onChange={(e) => setFormData({ ...formData, imovelCep: e.target.value })}
                        placeholder="00000-000"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 uppercase">Tipo</label>
                      <select
                        value={formData.imovelTipo || 'Apartamento'}
                        onChange={(e) => setFormData({ ...formData, imovelTipo: e.target.value })}
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
                      >
                        <option value="Apartamento">Apartamento</option>
                        <option value="Casa">Casa</option>
                        <option value="Comercial">Comercial</option>
                        <option value="Terreno">Terreno</option>
                        <option value="Outro">Outro</option>
                      </select>
                    </div>
                    <div className="md:col-span-4 space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 uppercase">Matrícula / CIB (Opcional)</label>
                      <input
                        type="text"
                        value={formData.imovelMatriculaCib || ''}
                        onChange={(e) => setFormData({ ...formData, imovelMatriculaCib: e.target.value })}
                        placeholder="Número da matrícula, cartório ou CIB (se disponível)"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Bloco 2: Partes (Híbrido) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Proprietário / Vendedor / Locador */}
                <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/70 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#1E2732] uppercase">
                      Proprietário / Vendedor / Locador *
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={formData.proprietarioOrigem === 'avulso'}
                        onChange={(e) => {
                          const isAvulso = e.target.checked;
                          setFormData(prev => ({
                            ...prev,
                            proprietarioOrigem: isAvulso ? 'avulso' : 'cadastrado',
                            proprietarioId: isAvulso ? '' : prev.proprietarioId,
                            proprietarioNome: isAvulso ? prev.proprietarioNome : '',
                            proprietarioDocumento: isAvulso ? prev.proprietarioDocumento : '',
                          }));
                        }}
                        className="rounded text-[#F47B20] focus:ring-[#F47B20]"
                      />
                      Novo / Avulso
                    </label>
                  </div>

                  {formData.proprietarioOrigem === 'cadastrado' && (
                    <select
                      value={formData.proprietarioId || ''}
                      onChange={(e) => handleSelectProprietarioCadastrado(e.target.value)}
                      className="w-full p-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-[#F47B20] outline-none bg-white"
                    >
                      <option value="">
                        {proprietarios.length === 0 ? 'Nenhum proprietário cadastrado' : 'Selecione da base de proprietários...'}
                      </option>
                      {proprietarios.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.nome} ({p.documento})
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 uppercase">Nome / Razão Social *</label>
                      <input
                        type="text"
                        value={formData.proprietarioNome}
                        onChange={(e) => setFormData({ ...formData, proprietarioNome: e.target.value })}
                        placeholder="Nome completo ou Razão Social"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 uppercase">CPF / CNPJ *</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={18}
                        value={formData.proprietarioDocumento}
                        onChange={(e) => {
                          const formatted = formatCpfCnpj(e.target.value);
                          setFormData({
                            ...formData,
                            proprietarioDocumento: formatted,
                            proprietarioTipoPessoa: inferTipoPessoa(formatted),
                          });
                        }}
                        placeholder="000.000.000-00 ou 00.000.000/0000-00"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 uppercase">Tipo</label>
                      <select
                        value={formData.proprietarioTipoPessoa || 'PF'}
                        onChange={(e) => setFormData({ ...formData, proprietarioTipoPessoa: e.target.value as 'PF' | 'PJ' })}
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
                      >
                        <option value="PF">Pessoa Física (PF)</option>
                        <option value="PJ">Pessoa Jurídica (PJ)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-500 uppercase">Telefone (Opcional)</label>
                      <input
                        type="text"
                        inputMode="tel"
                        maxLength={15}
                        value={formData.proprietarioTelefone || ''}
                        onChange={(e) => setFormData({ ...formData, proprietarioTelefone: formatTelefone(e.target.value) })}
                        placeholder="(11) 99999-9999"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-500 uppercase">E-mail (Opcional)</label>
                      <input
                        type="email"
                        value={formData.proprietarioEmail || ''}
                        onChange={(e) => setFormData({ ...formData, proprietarioEmail: e.target.value })}
                        placeholder="email@exemplo.com"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white"
                      />
                    </div>
                  </div>
                </div>

                {/* Cliente / Comprador / Locatário */}
                <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/70 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#1E2732] uppercase">
                      Cliente / Comprador / Locatário *
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={formData.clienteOrigem === 'avulso'}
                        onChange={(e) => {
                          const isAvulso = e.target.checked;
                          setFormData(prev => ({
                            ...prev,
                            clienteOrigem: isAvulso ? 'avulso' : 'cadastrado',
                            clienteId: isAvulso ? '' : prev.clienteId,
                            clienteNome: isAvulso ? prev.clienteNome : '',
                            clienteDocumento: isAvulso ? prev.clienteDocumento : '',
                          }));
                        }}
                        className="rounded text-[#F47B20] focus:ring-[#F47B20]"
                      />
                      Novo / Avulso
                    </label>
                  </div>

                  {formData.clienteOrigem === 'cadastrado' && (
                    <select
                      value={formData.clienteId || ''}
                      onChange={(e) => handleSelectClienteCadastrado(e.target.value)}
                      className="w-full p-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-[#F47B20] outline-none bg-white"
                    >
                      <option value="">
                        {inquilinos.length === 0 ? 'Nenhum cliente/inquilino cadastrado' : 'Selecione da base de inquilinos...'}
                      </option>
                      {inquilinos.map(i => (
                        <option key={i.id} value={i.id}>
                          {i.nome} ({i.documento})
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 uppercase">Nome / Razão Social *</label>
                      <input
                        type="text"
                        value={formData.clienteNome}
                        onChange={(e) => setFormData({ ...formData, clienteNome: e.target.value })}
                        placeholder="Nome completo ou Razão Social"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 uppercase">CPF / CNPJ *</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={18}
                        value={formData.clienteDocumento}
                        onChange={(e) => {
                          const formatted = formatCpfCnpj(e.target.value);
                          setFormData({
                            ...formData,
                            clienteDocumento: formatted,
                            clienteTipoPessoa: inferTipoPessoa(formatted),
                          });
                        }}
                        placeholder="000.000.000-00 ou 00.000.000/0000-00"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-600 uppercase">Tipo</label>
                      <select
                        value={formData.clienteTipoPessoa || 'PF'}
                        onChange={(e) => setFormData({ ...formData, clienteTipoPessoa: e.target.value as 'PF' | 'PJ' })}
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-[#F47B20] outline-none"
                      >
                        <option value="PF">Pessoa Física (PF)</option>
                        <option value="PJ">Pessoa Jurídica (PJ)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-500 uppercase">Telefone (Opcional)</label>
                      <input
                        type="text"
                        inputMode="tel"
                        maxLength={15}
                        value={formData.clienteTelefone || ''}
                        onChange={(e) => setFormData({ ...formData, clienteTelefone: formatTelefone(e.target.value) })}
                        placeholder="(11) 99999-9999"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-gray-500 uppercase">E-mail (Opcional)</label>
                      <input
                        type="email"
                        value={formData.clienteEmail || ''}
                        onChange={(e) => setFormData({ ...formData, clienteEmail: e.target.value })}
                        placeholder="email@exemplo.com"
                        className="w-full p-2 border border-gray-300 rounded-lg text-sm bg-white"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Valores da Transação */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase">Valor Total da Operação (R$) *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatCurrencyInput(formData.valorOperacao)}
                    onChange={(e) => setFormData({ ...formData, valorOperacao: parseCurrencyInput(e.target.value) })}
                    className="w-full p-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-[#F47B20] outline-none tabular-nums"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 uppercase">Valor Total da Comissão Imobiliária (R$) *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatCurrencyInput(formData.valorComissaoTotal)}
                    onChange={(e) => setFormData({ ...formData, valorComissaoTotal: parseCurrencyInput(e.target.value) })}
                    className="w-full p-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-[#F47B20] outline-none font-bold text-[#F47B20] tabular-nums"
                    required
                  />
                </div>
              </div>

              {/* Seção de Parcelas */}
              <div className="space-y-3 pt-4 border-t border-gray-100">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-gray-700 uppercase tracking-wide">Parcelas da Comissão</h3>
                  <button
                    type="button"
                    onClick={() => {
                      const newP: ParcelaComissao = {
                        id: Date.now().toString(),
                        numero: (formData.parcelas?.length || 0) + 1,
                        valor: 0,
                        dataVencimento: new Date().toISOString().split('T')[0],
                        status: 'Pendente',
                      };
                      setFormData({ ...formData, parcelas: [...(formData.parcelas || []), newP] });
                    }}
                    className="text-xs bg-gray-100 text-gray-700 px-2.5 py-1 rounded-lg hover:bg-gray-200 font-medium flex items-center gap-1"
                  >
                    <Plus size={14} /> Adicionar Parcela
                  </button>
                </div>

                {formData.parcelas?.map((p, idx) => (
                  <div key={p.id || idx} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-center bg-gray-50 p-3 rounded-xl border border-gray-200">
                    <div className="text-xs font-bold text-gray-600">#{idx + 1} Parcela</div>
                    <div>
                      <label className="text-[10px] text-gray-400 block">Valor (R$)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatCurrencyInput(p.valor)}
                        onChange={(e) => {
                          const parsed = parseCurrencyInput(e.target.value);
                          const ps = formData.parcelas.map((item, i) =>
                            i === idx ? { ...item, valor: parsed } : item
                          );
                          setFormData({ ...formData, parcelas: ps });
                        }}
                        className="w-full p-1.5 border border-gray-300 rounded-lg text-xs bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-400 block">Vencimento</label>
                      <input
                        type="date"
                        value={p.dataVencimento}
                        onChange={(e) => {
                          const ps = [...formData.parcelas];
                          ps[idx].dataVencimento = e.target.value;
                          setFormData({ ...formData, parcelas: ps });
                        }}
                        className="w-full p-1.5 border border-gray-300 rounded-lg text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-400 block">Status</label>
                      <select
                        value={p.status}
                        onChange={(e) => {
                          const ps = [...formData.parcelas];
                          ps[idx].status = e.target.value as any;
                          if (e.target.value === 'Recebido' && !ps[idx].dataRecebimento) {
                            ps[idx].dataRecebimento = new Date().toISOString().split('T')[0];
                          }
                          if (e.target.value === 'Pendente') {
                            delete ps[idx].dataRecebimento;
                          }
                          setFormData({ ...formData, parcelas: ps });
                        }}
                        className="w-full p-1.5 border border-gray-300 rounded-lg text-xs bg-white"
                      >
                        <option value="Pendente">Pendente</option>
                        <option value="Recebido">Recebido</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-400 block">Recebimento</label>
                      <input
                        type="date"
                        value={p.dataRecebimento || ''}
                        disabled={p.status !== 'Recebido'}
                        onChange={(e) => {
                          const ps = [...formData.parcelas];
                          ps[idx].dataRecebimento = e.target.value;
                          setFormData({ ...formData, parcelas: ps });
                        }}
                        className="w-full p-1.5 border border-gray-300 rounded-lg text-xs bg-white disabled:bg-gray-100 disabled:text-gray-400"
                      />
                    </div>
                    <div className="flex items-end justify-end h-full pt-4 sm:pt-0">
                      <button
                        type="button"
                        onClick={() => {
                          const ps = formData.parcelas.filter((_, i) => i !== idx);
                          setFormData({ ...formData, parcelas: ps });
                        }}
                        className="p-1.5 text-red-500 hover:bg-red-100 rounded-lg"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Seção de Repasses a Parceiros */}
              <div className="space-y-3 pt-4 border-t border-gray-100">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-gray-700 uppercase tracking-wide">
                    Repasses a Corretores Parceiros / Terceiros
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      const newR: RepasseParceiro = {
                        id: Date.now().toString(),
                        nomeParceiro: '',
                        documentoParceiro: '',
                        tipoCalculo: 'valor_fixo',
                        percentualOuValor: 0,
                        valorRepasse: 0,
                        status: 'Pendente',
                      };
                      setFormData({ ...formData, repassesParceiros: [...(formData.repassesParceiros || []), newR] });
                    }}
                    className="text-xs bg-gray-100 text-gray-700 px-2.5 py-1 rounded-lg hover:bg-gray-200 font-medium flex items-center gap-1"
                  >
                    <Plus size={14} /> Adicionar Parceiro
                  </button>
                </div>

                {formData.repassesParceiros?.map((r, idx) => (
                  <div
                    key={r.id || idx}
                    className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-center bg-gray-50 p-3 rounded-xl border border-gray-200"
                  >
                    <div className="sm:col-span-2">
                      <label className="text-[10px] text-gray-400 block">Nome / CPF-CNPJ do Parceiro</label>
                      <input
                        type="text"
                        placeholder="Nome / Imobiliária parceira"
                        value={r.nomeParceiro}
                        onChange={(e) => {
                          const rs = [...formData.repassesParceiros];
                          rs[idx].nomeParceiro = e.target.value;
                          setFormData({ ...formData, repassesParceiros: rs });
                        }}
                        className="w-full p-1.5 border border-gray-300 rounded-lg text-xs bg-white mb-1"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={18}
                        placeholder="CPF/CNPJ do parceiro (opcional)"
                        value={r.documentoParceiro || ''}
                        onChange={(e) => {
                          const formatted = formatCpfCnpj(e.target.value);
                          const rs = formData.repassesParceiros.map((item, i) =>
                            i === idx ? { ...item, documentoParceiro: formatted } : item
                          );
                          setFormData({ ...formData, repassesParceiros: rs });
                        }}
                        className="w-full p-1.5 border border-gray-300 rounded-lg text-[11px] bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-400 block">Valor Repasse (R$)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatCurrencyInput(r.valorRepasse)}
                        onChange={(e) => {
                          const parsed = parseCurrencyInput(e.target.value);
                          const rs = formData.repassesParceiros.map((item, i) =>
                            i === idx ? { ...item, valorRepasse: parsed } : item
                          );
                          setFormData({ ...formData, repassesParceiros: rs });
                        }}
                        className="w-full p-1.5 border border-gray-300 rounded-lg text-xs bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-400 block">Vínculo Parcela</label>
                      <select
                        value={r.parcelaId || ''}
                        onChange={(e) => {
                          const rs = [...formData.repassesParceiros];
                          rs[idx].parcelaId = e.target.value;
                          setFormData({ ...formData, repassesParceiros: rs });
                        }}
                        className="w-full p-1.5 border border-gray-300 rounded-lg text-xs bg-white"
                      >
                        <option value="">Geral / Qualquer</option>
                        {formData.parcelas?.map((p, pIdx) => (
                          <option key={p.id || pIdx} value={p.id}>
                            #{pIdx + 1} - {formatCurrency(p.valor)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] text-gray-400 block">Status</label>
                      <select
                        value={r.status}
                        onChange={(e) => {
                          const rs = [...formData.repassesParceiros];
                          rs[idx].status = e.target.value as any;
                          if (e.target.value === 'Pago' && !rs[idx].dataRepasse) {
                            rs[idx].dataRepasse = new Date().toISOString().split('T')[0];
                          }
                          if (e.target.value === 'Pendente') {
                            delete rs[idx].dataRepasse;
                          }
                          setFormData({ ...formData, repassesParceiros: rs });
                        }}
                        className="w-full p-1.5 border border-gray-300 rounded-lg text-xs bg-white"
                      >
                        <option value="Pendente">Pendente</option>
                        <option value="Pago">Pago</option>
                      </select>
                    </div>
                    <div className="flex items-end justify-end h-full pt-4 sm:pt-0">
                      <button
                        type="button"
                        onClick={() => {
                          const rs = formData.repassesParceiros.filter((_, i) => i !== idx);
                          setFormData({ ...formData, repassesParceiros: rs });
                        }}
                        className="p-1.5 text-red-500 hover:bg-red-100 rounded-lg"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-600 uppercase">Observações</label>
                <textarea
                  rows={2}
                  value={formData.observacoes || ''}
                  onChange={(e) => setFormData({ ...formData, observacoes: e.target.value })}
                  className="w-full p-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-[#F47B20] outline-none"
                  placeholder="Detalhes adicionais sobre a intermediação..."
                />
              </div>

              {erroAcao && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2.5">
                  <AlertCircle size={18} className="shrink-0 mt-0.5 text-red-600" />
                  <span>{erroAcao}</span>
                </div>
              )}

              <div className="pt-4 border-t border-gray-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={saving}
                  className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-xl text-sm font-medium disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 bg-[#F47B20] text-white rounded-xl hover:bg-[#d96a1b] font-bold text-sm flex items-center gap-2 shadow-sm disabled:opacity-50"
                >
                  <Save size={16} /> {saving ? 'Salvando...' : 'Salvar Transação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Próprio de Confirmação de Exclusão */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/55 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-gray-100">
            <div className="px-5 py-4 bg-red-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm sm:text-base">
                <AlertTriangle size={18} />
                <span>Confirmar Exclusão</span>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-red-100 hover:text-white rounded-lg disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-sm">
              <p className="text-gray-700">
                Tem certeza que deseja excluir definitivamente esta transação de intermediação?
              </p>

              <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 space-y-1 text-xs">
                <p className="font-bold text-[#1E2732]">
                  {deleteTarget.tipo === 'venda' ? 'Venda de Imóvel' : 'Locação sem Adm'} •{' '}
                  {ESTAGIO_LABELS[deleteTarget.estagio] || deleteTarget.estagio}
                </p>
                <p className="text-gray-600">
                  <strong>Imóvel:</strong> {deleteTarget.imovelEndereco || 'Não informado'}
                </p>
                <p className="text-gray-600">
                  <strong>Valor da Operação:</strong> {formatCurrency(deleteTarget.valorOperacao)}
                </p>
                <p className="text-gray-600">
                  <strong>Comissão Total:</strong> {formatCurrency(deleteTarget.valorComissaoTotal)}
                </p>
              </div>

              {erroExclusao && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2">
                  <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
                  <span>{erroExclusao}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-xl text-gray-600 hover:bg-gray-100 font-medium text-xs sm:text-sm disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 rounded-xl bg-red-600 text-white hover:bg-red-700 font-bold text-xs sm:text-sm flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 size={15} />
                  {deleting ? 'Excluindo...' : 'Confirmar Exclusão'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
