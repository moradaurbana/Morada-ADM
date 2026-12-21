import type {
  DimobContratoConsolidado,
  DimobPendenciaRevisao,
} from './dimobCalculator';
import { getYearFromDateStr } from './dimobCalculator';
import {
  expandirLocadoresDimob,
  onlyDigits,
  validarCpf,
  validarCnpj,
  validarCpfOuCnpj,
  type DimobContratoLocadorExpandido,
  type DimobRateioErro,
  type DimobRateioLocadorConfig,
} from './dimobRateio';

export {
  onlyDigits,
  validarCpf,
  validarCnpj,
  validarCpfOuCnpj,
  type DimobContratoLocadorExpandido,
  type DimobRateioErro,
  type DimobRateioLocadorConfig,
};

export type VersaoRegraDimob = 'DIMOB_2025_V1' | 'DIMOB_2026_V1' | 'DIMOB_2026_V2';

export type DimobEstadoItem =
  | 'PENDENTE_VALIDACAO'
  | 'VALIDADO'
  | 'NAO_APLICAVEL'
  | 'INCONSISTENTE';

export interface RegraFiscalExercicio {
  exercicio: number;
  versaoRegra: VersaoRegraDimob;
  regimeR04Vendas: 'COMPETENCIA_CONTRATACAO_EFETIVA';
  enquadramentoLocacaoSemAdm: 'R02_SEM_PRESUNCAO';
}

export interface DimobDeclarantePermanente {
  razaoSocial: string;
  cnpj: string;
  cpfResponsavel: string;
  endereco: string;
  cidade: string;
  uf: string;
  codigoMunicipioTom: string;
}

export interface DimobParametrosExercicio {
  exercicio: number;
  versaoRegra?: VersaoRegraDimob;
  retificadora: boolean;
  numeroReciboAnterior?: string;
  situacaoEspecial: boolean;
}

export interface DimobMetadadoOperacao {
  codigoMunicipioTom?: string;
  uf?: string;
  cidade?: string;
  endereco?: string;
  cep?: string;
  tipoImovel?: 'U' | 'R';
  dataContrato?: string; // YYYY-MM-DD
  mesmaCidadeUfDeclaranteConfirmada?: boolean;
  tipoOperacao?: 'escritura' | 'contrato_particular';
  pagamentoDiretoConfirmadoSemAluguel?: boolean;
  rateioLocadores?: DimobRateioLocadorConfig[];
}

export interface DimobAuditoriaOverride {
  confirmadoPorEmail: string;
  justificativa: string;
  confirmadoEmIso: string;
}

export interface DimobTomMunicipioEntry {
  codigo: string;
  municipio: string;
  uf: string;
}

export interface DimobExportInput {
  declarantePermanente: DimobDeclarantePermanente;
  parametrosExercicio: DimobParametrosExercicio;
  contratosAdministrados: DimobContratoConsolidado[];
  pendenciasRevisao: DimobPendenciaRevisao[];
  transacoesIntermediacao: any[];
  contratos?: any[];
  imoveis?: any[];
  proprietarios?: any[];
  inquilinos?: any[];
  metadados?: Record<string, DimobMetadadoOperacao>;
  tabelaTomAdicional?: Record<string, DimobTomMunicipioEntry>;
  auditoriaOverride?: DimobAuditoriaOverride;
  operadorEmail?: string;
  agoraIso?: string;
}

export interface DimobValidationIssue {
  severidade: 'BLOQUEANTE' | 'RESSALVA';
  codigo: string;
  justificavel: boolean;
  entidade: 'DECLARANTE' | 'R02' | 'R04' | 'AUDITORIA';
  referencia: string;
  mensagem: string;
}

export interface DimobAvaliacaoItem {
  idRef: string;
  codigo: string;
  origem: 'R02_ADMINISTRACAO' | 'R02_LOCACAO_SEM_ADM' | 'R04_VENDA';
  enquadramento: 'R02' | 'R04' | 'FORA_ESCOPO';
  estado: DimobEstadoItem;
  motivos: string[];
  codigosValidacao: string[];
  codigoMunicipioTomResolvido?: string;
  ufResolvida?: string;
  cidadeResolvida?: string;
  locadorId?: string;
  locadorDoc?: string;
  locadorNome?: string;
  percentualCota?: number;
  totais: {
    rendimentoBruto: number;
    irrfRetido: number;
    comissao: number;
    valorOperacao: number;
  };
}

export interface DimobManifestoExterno {
  versaoLeiaute: 'PGD_DIMOB_POSICIONAL';
  versaoRegra: VersaoRegraDimob;
  exercicio: number;
  geradoEmIso: string;
  status: 'PRONTO' | 'APROVADO_COM_RESSALVA' | 'BLOQUEADO';
  hashIntegridade: string;
  contadores: {
    r02Validados: number;
    r02Pendentes: number;
    r02Inconsistentes: number;
    r04Validados: number;
    r04Pendentes: number;
    r04Inconsistentes: number;
    naoAplicaveis: number;
  };
  totaisAgregados: {
    r02RendimentoBruto: number;
    r02Irrf: number;
    r02Comissao: number;
    r04ValorOperacoes: number;
    r04Comissao: number;
  };
  codigosValidacao: string[];
}

export interface DimobAuditoriaInterna {
  responsavelEmail: string;
  dataGeracaoIso: string;
  exercicio: number;
  versaoRegra: VersaoRegraDimob;
  statusExportacao: 'PRONTO' | 'APROVADO_COM_RESSALVA' | 'BLOQUEADO';
  preservacaoSnapshotId?: string;
  justificativaOverride?: DimobAuditoriaOverride;
  itensAvaliados: DimobAvaliacaoItem[];
  bloqueios: DimobValidationIssue[];
  ressalvas: DimobValidationIssue[];
}

export interface DimobExportSnapshot {
  snapshotId: string;
  exercicio: number;
  versaoRegra: VersaoRegraDimob;
  geradoEmIso: string;
  hashIntegridade: string;
  decNomeArquivo: string;
  declarantePermanente: DimobDeclarantePermanente;
  parametrosExercicio: DimobParametrosExercicio;
  resumoTotais: DimobManifestoExterno['totaisAgregados'];
  auditoriaInterna: DimobAuditoriaInterna;
  manifestoExterno: DimobManifestoExterno;
}

export interface DimobExportBundle {
  status: 'PRONTO' | 'APROVADO_COM_RESSALVA' | 'BLOQUEADO';
  regraAplicada: RegraFiscalExercicio;
  validacao: {
    bloqueios: DimobValidationIssue[];
    ressalvas: DimobValidationIssue[];
    resumoChecks: {
      totalItensAvaliados: number;
      integridadeMatrizOk: boolean;
      documentosValidosOk: boolean;
      municipiosTomOk: boolean;
    };
  };
  itensAvaliados: DimobAvaliacaoItem[];
  auditoriaInterna: DimobAuditoriaInterna;
  manifestoExterno: DimobManifestoExterno;
  snapshotDefinitivo?: DimobExportSnapshot;
  arquivos: {
    decConteudo?: string;
    decNomeSugerido: string;
    csvConferencia: string;
    manifestoExternoJson: string;
  };
}

// Tabela TOM oficial reduzida (códigos verificados RFB/SIAFI) + suporte a tabelaTomAdicional
const TABELA_TOM_VERIFICADA: Record<string, DimobTomMunicipioEntry> = {
  '7107': { codigo: '7107', municipio: 'SAO PAULO', uf: 'SP' },
  '6477': { codigo: '6477', municipio: 'GUARULHOS', uf: 'SP' },
  '6291': { codigo: '6291', municipio: 'CAMPINAS', uf: 'SP' },
  '6001': { codigo: '6001', municipio: 'RIO DE JANEIRO', uf: 'RJ' },
};

const round2 = (value: number): number =>
  Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

export const normalizeAsciiUpper = (val?: string): string =>
  String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

export const sanitizarMensagemSemPii = (msg: string): string =>
  String(msg || '')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[DOC-PF]')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[DOC-PJ]');

export function resolverRegraExercicio(
  exercicio: number,
  versaoSolicitada?: VersaoRegraDimob
): RegraFiscalExercicio {
  const versaoRegra: VersaoRegraDimob =
    versaoSolicitada || (exercicio <= 2025 ? 'DIMOB_2025_V1' : 'DIMOB_2026_V1');

  return {
    exercicio,
    versaoRegra,
    regimeR04Vendas: 'COMPETENCIA_CONTRATACAO_EFETIVA',
    enquadramentoLocacaoSemAdm: 'R02_SEM_PRESUNCAO',
  };
}

const extrairUfDeTexto = (texto?: string): string => {
  const norm = normalizeAsciiUpper(texto);
  const match = norm.match(/(?:^|[\s\-,/])(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/);
  return match ? match[1] : '';
};

const extrairCidadeUfDeEndereco = (
  endereco?: string,
  cidadeExplicita?: string,
  ufExplicita?: string
): { cidade: string; uf: string } => {
  const ufNorm = normalizeAsciiUpper(ufExplicita).slice(0, 2);
  const cidadeNorm = normalizeAsciiUpper(cidadeExplicita);
  if (cidadeNorm && ufNorm) {
    return { cidade: cidadeNorm, uf: ufNorm };
  }

  const endNorm = normalizeAsciiUpper(endereco);
  // Tenta padrão "... - CIDADE / UF" ou "... - CIDADE - UF"
  const match = endNorm.match(/-\s*([A-Z0-9\s]+?)\s*[/\-]\s*(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/);
  if (match) {
    return {
      cidade: cidadeNorm || match[1].trim(),
      uf: ufNorm || match[2].trim(),
    };
  }

  return {
    cidade: cidadeNorm,
    uf: ufNorm || extrairUfDeTexto(endNorm),
  };
};

export function resolverCodigoMunicipioTom(params: {
  metadado?: DimobMetadadoOperacao;
  imovel?: any;
  enderecoFallback?: string;
  declarante: DimobDeclarantePermanente;
  tabelaTom: Record<string, DimobTomMunicipioEntry>;
}): {
  ok: boolean;
  estado: 'VALIDADO' | 'PENDENTE_VALIDACAO' | 'INCONSISTENTE';
  codigoTom?: string;
  uf?: string;
  cidade?: string;
  codigoErro?: string;
  motivo?: string;
} {
  const { metadado, imovel, enderecoFallback, declarante, tabelaTom } = params;

  const endImovel = metadado?.endereco || imovel?.endereco || enderecoFallback || '';
  const loc = extrairCidadeUfDeEndereco(
    endImovel,
    metadado?.cidade || imovel?.cidade,
    metadado?.uf || imovel?.estado || imovel?.uf
  );

  const ufDeclarante = normalizeAsciiUpper(declarante.uf).slice(0, 2);
  const cidadeDeclarante = normalizeAsciiUpper(declarante.cidade);
  const tomDeclarante = onlyDigits(declarante.codigoMunicipioTom);

  const validarTomContraLocal = (
    codigoTomBruto: string,
    origemLabel: string
  ): {
    ok: boolean;
    estado: 'VALIDADO' | 'INCONSISTENTE';
    codigoTom?: string;
    uf?: string;
    cidade?: string;
    codigoErro?: string;
    motivo?: string;
  } => {
    const tomDigits = onlyDigits(codigoTomBruto);
    if (!/^\d{4}$/.test(tomDigits)) {
      return {
        ok: false,
        estado: 'INCONSISTENTE',
        codigoErro: 'TOM_FORMATO_INVALIDO',
        motivo: `${origemLabel} possui codigoMunicipioTom inválido (esperado 4 dígitos TOM).`,
      };
    }

    const entry = tabelaTom[tomDigits];
    if (entry) {
      if (loc.uf && entry.uf !== loc.uf) {
        return {
          ok: false,
          estado: 'INCONSISTENTE',
          codigoErro: 'TOM_UF_DIVERGENTE',
          motivo: `Divergência entre código TOM (${tomDigits} -> ${entry.uf}) e a UF do imóvel (${loc.uf}).`,
        };
      }
      if (loc.cidade && entry.municipio !== loc.cidade) {
        return {
          ok: false,
          estado: 'INCONSISTENTE',
          codigoErro: 'TOM_CIDADE_DIVERGENTE',
          motivo: `Divergência entre código TOM (${tomDigits} -> ${entry.municipio}) e a cidade do imóvel (${loc.cidade}).`,
        };
      }
      return {
        ok: true,
        estado: 'VALIDADO',
        codigoTom: tomDigits,
        uf: entry.uf,
        cidade: entry.municipio,
      };
    }

    // Código TOM de 4 dígitos não listado na tabela reduzida embutida: exige UF explícita para validar
    if (!loc.uf || loc.uf.length !== 2) {
      return {
        ok: false,
        estado: 'INCONSISTENTE',
        codigoErro: 'TOM_SEM_UF_CONFERENCIA',
        motivo: `Código TOM ${tomDigits} informado em ${origemLabel} sem UF do imóvel para conferência.`,
      };
    }

    return {
      ok: true,
      estado: 'VALIDADO',
      codigoTom: tomDigits,
      uf: loc.uf,
      cidade: loc.cidade || undefined,
    };
  };

  // 1. Prioridade: metadados[id].codigoMunicipioTom validado contra UF/endereço
  if (metadado?.codigoMunicipioTom && metadado.codigoMunicipioTom.trim()) {
    return validarTomContraLocal(metadado.codigoMunicipioTom, 'Metadados da operação');
  }

  // 2. Cadastro do imóvel (codigoMunicipioTom explícito)
  if (imovel?.codigoMunicipioTom && String(imovel.codigoMunicipioTom).trim()) {
    return validarTomContraLocal(String(imovel.codigoMunicipioTom), 'Cadastro do imóvel');
  }

  // 3. Tabela TOM a partir de cidade + UF explícitas/extraídas do imóvel
  if (loc.cidade && loc.uf) {
    const matchTabela = Object.values(tabelaTom).find(
      item => item.municipio === loc.cidade && item.uf === loc.uf
    );
    if (matchTabela) {
      return {
        ok: true,
        estado: 'VALIDADO',
        codigoTom: matchTabela.codigo,
        uf: matchTabela.uf,
        cidade: matchTabela.municipio,
      };
    }
  }

  // 4. Município do declarante SOMENTE com confirmação independente de mesma cidade e mesma UF
  const temConfirmacaoIndependenteMesmaCidadeUf =
    Boolean(loc.cidade && loc.uf && cidadeDeclarante && ufDeclarante && loc.cidade === cidadeDeclarante && loc.uf === ufDeclarante) ||
    Boolean(
      metadado?.mesmaCidadeUfDeclaranteConfirmada === true &&
      (!loc.uf || loc.uf === ufDeclarante) &&
      (!loc.cidade || loc.cidade === cidadeDeclarante) &&
      Boolean(cidadeDeclarante && ufDeclarante)
    );

  if (temConfirmacaoIndependenteMesmaCidadeUf && /^\d{4}$/.test(tomDeclarante)) {
    return validarTomContraLocal(tomDeclarante, 'Município confirmado do declarante');
  }

  // Se houver cidade/UF diferente da sede sem código TOM, ou se cidade/UF estiver ausente: NUNCA usar sede como fallback cego
  if (loc.uf && ufDeclarante && loc.uf !== ufDeclarante) {
    return {
      ok: false,
      estado: 'INCONSISTENTE',
      codigoErro: 'TOM_DIVERGENTE_SEDE',
      motivo: `Imóvel em UF (${loc.uf}) distinta do declarante (${ufDeclarante}) e sem codigoMunicipioTom próprio.`,
    };
  }

  return {
    ok: false,
    estado: 'PENDENTE_VALIDACAO',
    codigoErro: 'TOM_MUNICIPIO_AUSENTE',
    motivo:
      'Código TOM do município do imóvel ausente ou sem confirmação independente de cidade/UF (fallback cego pela sede proibido).',
  };
}

const padRightAscii = (val: string, len: number): string =>
  normalizeAsciiUpper(val).slice(0, len).padEnd(len, ' ');

const compactarCodigoDec6 = (val: string): string => {
  const alnum = normalizeAsciiUpper(val).replace(/[^A-Z0-9]/g, '');
  if (!alnum) return '';
  if (alnum.length <= 6) return alnum;
  const matchPrefixDigits = alnum.match(/^([A-Z]+)(\d+)$/);
  if (matchPrefixDigits) {
    const [, prefix, digits] = matchPrefixDigits;
    if (digits.length < 6) {
      return `${prefix.slice(0, 6 - digits.length)}${digits}`;
    }
    return digits.slice(-6);
  }
  return alnum.slice(0, 6);
};

const padLeftZero = (val: number | string, len: number): string =>
  onlyDigits(String(val)).slice(-len).padStart(len, '0');

const formatCentsFixed = (val: number, len: number): string => {
  const cents = Math.max(0, Math.round(Number(val || 0) * 100));
  return String(cents).slice(-len).padStart(len, '0');
};

const formatDateDdMmYyyy = (dateStr?: string): string => {
  if (!dateStr || typeof dateStr !== 'string') return '00000000';
  const clean = dateStr.split('T')[0].trim();
  const dash = clean.split('-');
  if (dash.length === 3 && /^\d{4}$/.test(dash[0])) {
    return `${dash[2].padStart(2, '0')}${dash[1].padStart(2, '0')}${dash[0]}`;
  }
  const slash = clean.split('/');
  if (slash.length === 3 && /^\d{4}$/.test(slash[2])) {
    return `${slash[0].padStart(2, '0')}${slash[1].padStart(2, '0')}${slash[2]}`;
  }
  return '00000000';
};

const computeDeterministicHash = (content: string): string => {
  // FNV-1a 64-bit em duas metades hex (determinístico, síncrono e puro em browser/Node)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < content.length; i += 1) {
    const code = content.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `fnv_${p1}${p2}`;
};

const csvEscape = (value: unknown): string => {
  const s = String(value ?? '');
  if (s.includes(';') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

const construirManifestoExternoAllowlist = (params: {
  versaoRegra: VersaoRegraDimob;
  exercicio: number;
  geradoEmIso: string;
  status: DimobManifestoExterno['status'];
  hashIntegridade: string;
  itensAvaliados: DimobAvaliacaoItem[];
  totaisAgregados: DimobManifestoExterno['totaisAgregados'];
  bloqueios: DimobValidationIssue[];
  ressalvas: DimobValidationIssue[];
}): DimobManifestoExterno => {
  const {
    versaoRegra,
    exercicio,
    geradoEmIso,
    status,
    hashIntegridade,
    itensAvaliados,
    totaisAgregados,
    bloqueios,
    ressalvas,
  } = params;

  const codigosSet = new Set<string>();
  bloqueios.forEach(b => codigosSet.add(b.codigo));
  ressalvas.forEach(r => codigosSet.add(r.codigo));
  itensAvaliados.forEach(i => i.codigosValidacao.forEach(c => codigosSet.add(c)));

  const r02Items = itensAvaliados.filter(i => i.enquadramento === 'R02');
  const r04Items = itensAvaliados.filter(i => i.enquadramento === 'R04');
  const naoAplicaveis = itensAvaliados.filter(i => i.estado === 'NAO_APLICAVEL').length;

  // Allowlist estrita: zero PII, zero CPF/CNPJ, zero endereços, zero justificativas livres, zero IDs internos
  return {
    versaoLeiaute: 'PGD_DIMOB_POSICIONAL',
    versaoRegra,
    exercicio,
    geradoEmIso,
    status,
    hashIntegridade,
    contadores: {
      r02Validados: r02Items.filter(i => i.estado === 'VALIDADO').length,
      r02Pendentes: r02Items.filter(i => i.estado === 'PENDENTE_VALIDACAO').length,
      r02Inconsistentes: r02Items.filter(i => i.estado === 'INCONSISTENTE').length,
      r04Validados: r04Items.filter(i => i.estado === 'VALIDADO').length,
      r04Pendentes: r04Items.filter(i => i.estado === 'PENDENTE_VALIDACAO').length,
      r04Inconsistentes: r04Items.filter(i => i.estado === 'INCONSISTENTE').length,
      naoAplicaveis,
    },
    totaisAgregados: {
      r02RendimentoBruto: round2(totaisAgregados.r02RendimentoBruto),
      r02Irrf: round2(totaisAgregados.r02Irrf),
      r02Comissao: round2(totaisAgregados.r02Comissao),
      r04ValorOperacoes: round2(totaisAgregados.r04ValorOperacoes),
      r04Comissao: round2(totaisAgregados.r04Comissao),
    },
    codigosValidacao: Array.from(codigosSet).sort(),
  };
};

export function gerarLoteExportacaoDimob(input: DimobExportInput): DimobExportBundle {
  const {
    declarantePermanente,
    parametrosExercicio,
    contratosAdministrados,
    pendenciasRevisao,
    transacoesIntermediacao,
    contratos = [],
    imoveis = [],
    proprietarios = [],
    inquilinos = [],
    metadados = {},
    tabelaTomAdicional = {},
    auditoriaOverride,
    operadorEmail = 'operador',
    agoraIso = new Date().toISOString(),
  } = input;

  const regraAplicada = resolverRegraExercicio(
    parametrosExercicio.exercicio,
    parametrosExercicio.versaoRegra
  );

  const tabelaTom: Record<string, DimobTomMunicipioEntry> = {
    ...TABELA_TOM_VERIFICADA,
    ...tabelaTomAdicional,
  };

  const bloqueios: DimobValidationIssue[] = [];
  const ressalvas: DimobValidationIssue[] = [];
  const itensAvaliados: DimobAvaliacaoItem[] = [];

  let integridadeMatrizOk = true;
  let documentosValidosOk = true;
  let municipiosTomOk = true;

  // 1. Validar Declarante (R01)
  const cnpjDecl = validarCpfOuCnpj(declarantePermanente.cnpj);
  if (!cnpjDecl.valido || cnpjDecl.tipo !== 'PJ') {
    documentosValidosOk = false;
    bloqueios.push({
      severidade: 'BLOQUEANTE',
      codigo: 'DECLARANTE_CNPJ_INVALIDO',
      justificavel: false,
      entidade: 'DECLARANTE',
      referencia: 'R01_DECLARANTE',
      mensagem: 'CNPJ do declarante ausente ou com dígito verificador inválido.',
    });
  }

  const cpfResp = validarCpfOuCnpj(declarantePermanente.cpfResponsavel);
  if (!cpfResp.valido || cpfResp.tipo !== 'PF') {
    documentosValidosOk = false;
    bloqueios.push({
      severidade: 'BLOQUEANTE',
      codigo: 'DECLARANTE_CPF_RESPONSAVEL_INVALIDO',
      justificavel: false,
      entidade: 'DECLARANTE',
      referencia: 'R01_DECLARANTE',
      mensagem: 'CPF do responsável pela PJ ausente ou inválido.',
    });
  }

  if (!normalizeAsciiUpper(declarantePermanente.razaoSocial)) {
    bloqueios.push({
      severidade: 'BLOQUEANTE',
      codigo: 'DECLARANTE_RAZAO_AUSENTE',
      justificavel: false,
      entidade: 'DECLARANTE',
      referencia: 'R01_DECLARANTE',
      mensagem: 'Razão social do declarante é obrigatória.',
    });
  }

  const ufDecl = normalizeAsciiUpper(declarantePermanente.uf).slice(0, 2);
  const tomDecl = onlyDigits(declarantePermanente.codigoMunicipioTom);
  if (!ufDecl || ufDecl.length !== 2 || !/^\d{4}$/.test(tomDecl)) {
    municipiosTomOk = false;
    bloqueios.push({
      severidade: 'BLOQUEANTE',
      codigo: 'DECLARANTE_MUNICIPIO_TOM_INVALIDO',
      justificavel: false,
      entidade: 'DECLARANTE',
      referencia: 'R01_DECLARANTE',
      mensagem: 'UF e código TOM (4 dígitos) do município do declarante são obrigatórios.',
    });
  } else if (tabelaTom[tomDecl] && tabelaTom[tomDecl].uf !== ufDecl) {
    municipiosTomOk = false;
    bloqueios.push({
      severidade: 'BLOQUEANTE',
      codigo: 'DECLARANTE_TOM_UF_DIVERGENTE',
      justificavel: false,
      entidade: 'DECLARANTE',
      referencia: 'R01_DECLARANTE',
      mensagem: `Código TOM do declarante (${tomDecl}) diverge da UF informada (${ufDecl}).`,
    });
  }

  if (parametrosExercicio.retificadora && !onlyDigits(parametrosExercicio.numeroReciboAnterior)) {
    bloqueios.push({
      severidade: 'BLOQUEANTE',
      codigo: 'RETIFICADORA_SEM_RECIBO',
      justificavel: false,
      entidade: 'DECLARANTE',
      referencia: 'R01_DECLARANTE',
      mensagem: 'Declaração retificadora exige o número do recibo anterior.',
    });
  }

  // 2. Pendências da Camada 2 (somente VALOR_ALUGUEL_ZERADO aceita justificativa auditada)
  const temOverrideValido = Boolean(
    auditoriaOverride &&
    auditoriaOverride.confirmadoPorEmail?.trim() &&
    auditoriaOverride.justificativa?.trim().length >= 10
  );

  (pendenciasRevisao || []).forEach(pend => {
    if (pend.tipo === 'VALOR_ALUGUEL_ZERADO') {
      if (temOverrideValido) {
        ressalvas.push({
          severidade: 'RESSALVA',
          codigo: 'VALOR_ALUGUEL_ZERADO',
          justificavel: true,
          entidade: 'AUDITORIA',
          referencia: `${pend.contratoCodigo} (${pend.mesReferencia})`,
          mensagem: 'Valor de aluguel zerado confirmado com justificativa auditada.',
        });
      } else {
        bloqueios.push({
          severidade: 'BLOQUEANTE',
          codigo: 'VALOR_ALUGUEL_ZERADO',
          justificavel: true,
          entidade: 'AUDITORIA',
          referencia: `${pend.contratoCodigo} (${pend.mesReferencia})`,
          mensagem:
            'Repasse com valorAluguel zerado e valorRecebido positivo exige revisão ou confirmação auditada antes de gerar o .DEC.',
        });
      }
      return;
    }

    bloqueios.push({
      severidade: 'BLOQUEANTE',
      codigo: pend.tipo,
      justificavel: false,
      entidade: 'AUDITORIA',
      referencia: `${pend.contratoCodigo} (${pend.mesReferencia})`,
      mensagem: sanitizarMensagemSemPii(pend.motivo),
    });
  });

  // 3. Avaliar R02 — Contratos Administrados (usando exclusivamente matriz mesesDetalhados[1..12])
  interface R02LinhaPronta {
    idRef: string;
    contratoCodigo: string;
    codigoDec?: string;
    locadorDoc: string;
    locadorNome: string;
    locatarioDoc: string;
    locatarioNome: string;
    dataContrato: string;
    tipoImovel: 'U' | 'R';
    endereco: string;
    cep: string;
    codigoTom: string;
    uf: string;
    mesesDetalhados: DimobContratoConsolidado['mesesDetalhados'];
  }
  const linhasR02Prontas: R02LinhaPronta[] = [];

  const usarRateioV2 = regraAplicada.versaoRegra === 'DIMOB_2026_V2';
  const { contratosExpandidos, errosRateio } = usarRateioV2
    ? expandirLocadoresDimob({
        contratosConsolidados: contratosAdministrados || [],
        contratos,
        proprietarios,
        metadados,
      })
    : {
        contratosExpandidos: (contratosAdministrados || []).map(item => ({
          ...item,
          locadorId: contratos.find(c => c.id === item.contratoId)?.proprietarioId || item.contratoId,
          percentualCota: 100,
          basisPointsCota: 10000,
          isLocadorPrincipal: true,
        })),
        errosRateio: [] as DimobRateioErro[],
      };

  const errosRateioPorContrato = new Map<string, DimobRateioErro[]>();
  errosRateio.forEach(err => {
    const lista = errosRateioPorContrato.get(err.contratoId) || [];
    lista.push(err);
    errosRateioPorContrato.set(err.contratoId, lista);
    bloqueios.push({
      severidade: 'BLOQUEANTE',
      codigo: err.codigo,
      justificavel: false,
      entidade: 'R02',
      referencia: err.contratoCodigo,
      mensagem: sanitizarMensagemSemPii(err.mensagem),
    });
  });

  contratosExpandidos.forEach(item => {
    const motivos: string[] = [];
    const codigos: string[] = [];
    let estado: DimobEstadoItem = 'VALIDADO';

    const errosRateioItem = errosRateioPorContrato.get(item.contratoId) || [];
    errosRateioItem.forEach(err => {
      codigos.push(err.codigo);
      motivos.push(err.mensagem);
      if (err.codigo === 'RATEIO_LOCADORES_PENDENTE') {
        if (estado !== 'INCONSISTENTE') estado = 'PENDENTE_VALIDACAO';
      } else {
        estado = 'INCONSISTENTE';
      }
    });

    const contratoRef = contratos.find(c => c.id === item.contratoId);
    const imovelRef = imoveis.find(im => im.id === contratoRef?.imovelId);
    const meta = metadados[item.contratoId] || (imovelRef?.id ? metadados[imovelRef.id] : undefined);

    // 3a. Conferência matemática estrita entre soma(mesesDetalhados[1..12]) e totais do contrato
    let somaRend = 0;
    let somaIrrf = 0;
    let somaCom = 0;
    for (let m = 1; m <= 12; m += 1) {
      const cell = item.mesesDetalhados?.[m];
      somaRend = round2(somaRend + Number(cell?.rendimentoBruto || 0));
      somaIrrf = round2(somaIrrf + Number(cell?.irrfRetido || 0));
      somaCom = round2(somaCom + Number(cell?.comissao || 0));
    }

    if (
      Math.abs(somaRend - round2(item.totalRendimento)) > 0.01 ||
      Math.abs(somaIrrf - round2(item.totalIrrf)) > 0.01 ||
      Math.abs(somaCom - round2(item.totalComissao)) > 0.01
    ) {
      integridadeMatrizOk = false;
      estado = 'INCONSISTENTE';
      codigos.push('MATRIZ_DIVERGENTE');
      motivos.push('Divergência matemática entre a matriz mensal Jan–Dez e os totais anuais do contrato.');
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: 'MATRIZ_DIVERGENTE',
        justificavel: false,
        entidade: 'R02',
        referencia: item.contratoCodigo,
        mensagem: 'Soma mensal Jan–Dez diverge do total consolidado do contrato.',
      });
    }

    // 3b. Validação documental Locador e Locatário
    const docLocador = validarCpfOuCnpj(item.proprietarioDocumento);
    if (!docLocador.valido) {
      documentosValidosOk = false;
      estado = estado === 'INCONSISTENTE' ? 'INCONSISTENTE' : 'PENDENTE_VALIDACAO';
      codigos.push('R02_LOCADOR_DOC_INVALIDO');
      motivos.push('CPF/CNPJ do locador ausente ou inválido.');
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: 'R02_LOCADOR_DOC_INVALIDO',
        justificavel: false,
        entidade: 'R02',
        referencia: item.contratoCodigo,
        mensagem: 'Documento fiscal (CPF/CNPJ) do locador ausente ou inválido.',
      });
    }

    const docLocatario = validarCpfOuCnpj(item.inquilinoDocumento);
    if (!docLocatario.valido) {
      documentosValidosOk = false;
      estado = estado === 'INCONSISTENTE' ? 'INCONSISTENTE' : 'PENDENTE_VALIDACAO';
      codigos.push('R02_LOCATARIO_DOC_INVALIDO');
      motivos.push('CPF/CNPJ do locatário ausente ou inválido.');
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: 'R02_LOCATARIO_DOC_INVALIDO',
        justificavel: false,
        entidade: 'R02',
        referencia: item.contratoCodigo,
        mensagem: 'Documento fiscal (CPF/CNPJ) do locatário ausente ou inválido.',
      });
    }

    // 3c. Código município TOM (proibido fallback cego pela sede)
    const tomRes = resolverCodigoMunicipioTom({
      metadado: meta,
      imovel: imovelRef,
      enderecoFallback: item.imovelEndereco,
      declarante: declarantePermanente,
      tabelaTom,
    });

    if (!tomRes.ok) {
      municipiosTomOk = false;
      estado = tomRes.estado === 'INCONSISTENTE' ? 'INCONSISTENTE' : estado === 'INCONSISTENTE' ? 'INCONSISTENTE' : 'PENDENTE_VALIDACAO';
      const errCode = tomRes.codigoErro || 'TOM_MUNICIPIO_AUSENTE';
      codigos.push(errCode);
      motivos.push(tomRes.motivo || 'Código TOM do município pendente/inconsistente.');
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: errCode,
        justificavel: false,
        entidade: 'R02',
        referencia: item.contratoCodigo,
        mensagem: sanitizarMensagemSemPii(tomRes.motivo || 'Código TOM do município inválido.'),
      });
    }

    // Se houver pendência bloqueante da Camada 2 ligada a este contrato, reflete no estado do item
    const pendenciasContrato = (pendenciasRevisao || []).filter(p => p.contratoId === item.contratoId);
    pendenciasContrato.forEach(p => {
      if (p.tipo === 'POSSIVEL_DUPLICIDADE_MES') {
        estado = 'INCONSISTENTE';
        codigos.push(p.tipo);
        motivos.push(p.motivo);
      } else if (p.tipo === 'IRRF_LEGADO_PENDENTE' || p.tipo === 'ALUGUEL_PROPORCIONAL_NAO_CLASSIFICADO') {
        if (estado !== 'INCONSISTENTE') estado = 'PENDENTE_VALIDACAO';
        codigos.push(p.tipo);
        motivos.push(p.motivo);
      } else if (p.tipo === 'VALOR_ALUGUEL_ZERADO' && !temOverrideValido) {
        if (estado !== 'INCONSISTENTE') estado = 'PENDENTE_VALIDACAO';
        codigos.push(p.tipo);
        motivos.push(p.motivo);
      }
    });

    const dataContrato = meta?.dataContrato || contratoRef?.dataInicio || '';
    if (!dataContrato || formatDateDdMmYyyy(dataContrato) === '00000000') {
      if (estado !== 'INCONSISTENTE') estado = 'PENDENTE_VALIDACAO';
      codigos.push('R02_DATA_CONTRATO_AUSENTE');
      motivos.push('Data de início do contrato ausente.');
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: 'R02_DATA_CONTRATO_AUSENTE',
        justificavel: false,
        entidade: 'R02',
        referencia: item.contratoCodigo,
        mensagem: 'Data do contrato de locação ausente para o registro R02.',
      });
    }

    const enderecoImovel = meta?.endereco || item.imovelEndereco || imovelRef?.endereco || '';
    const cepDigits = onlyDigits(meta?.cep || imovelRef?.cep);
    if (!normalizeAsciiUpper(enderecoImovel) || cepDigits.length !== 8) {
      if (estado !== 'INCONSISTENTE') estado = 'PENDENTE_VALIDACAO';
      codigos.push('R02_ENDERECO_CEP_INCOMPLETO');
      motivos.push('Endereço ou CEP (8 dígitos) do imóvel incompleto.');
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: 'R02_ENDERECO_CEP_INCOMPLETO',
        justificavel: false,
        entidade: 'R02',
        referencia: item.contratoCodigo,
        mensagem: 'Endereço ou CEP válido (8 dígitos) do imóvel ausente para o registro R02.',
      });
    }

    itensAvaliados.push({
      idRef: item.contratoId,
      codigo: item.contratoCodigo,
      origem: 'R02_ADMINISTRACAO',
      enquadramento: 'R02',
      estado,
      motivos,
      codigosValidacao: Array.from(new Set(codigos)),
      codigoMunicipioTomResolvido: tomRes.codigoTom,
      ufResolvida: tomRes.uf,
      cidadeResolvida: tomRes.cidade,
      locadorId: item.locadorId,
      locadorDoc: docLocador.digits,
      locadorNome: item.proprietarioNome,
      percentualCota: item.percentualCota,
      totais: {
        rendimentoBruto: round2(item.totalRendimento),
        irrfRetido: round2(item.totalIrrf),
        comissao: round2(item.totalComissao),
        valorOperacao: 0,
      },
    });

    if (estado === 'VALIDADO') {
      linhasR02Prontas.push({
        idRef: item.contratoId,
        contratoCodigo: item.contratoCodigo,
        locadorDoc: docLocador.digits,
        locadorNome: item.proprietarioNome,
        locatarioDoc: docLocatario.digits,
        locatarioNome: item.inquilinoNome,
        dataContrato,
        tipoImovel: meta?.tipoImovel || (imovelRef?.classificacaoImovel === 'R' ? 'R' : 'U'),
        endereco: enderecoImovel,
        cep: cepDigits,
        codigoTom: tomRes.codigoTom || '',
        uf: tomRes.uf || '',
        mesesDetalhados: item.mesesDetalhados,
      });
    }
  });

  // 4. Avaliar Transações de Intermediação (R04 Vendas & R02 Locação sem Adm)
  // Nunca excluir silenciosamente: toda transação recebe estado explícito
  interface R04LinhaPronta {
    idRef: string;
    codigoOperacao: string;
    codigoDec?: string;
    compradorDoc: string;
    compradorNome: string;
    vendedorDoc: string;
    vendedorNome: string;
    dataOperacao: string;
    tipoOperacao: '1' | '2'; // 1 = Escritura, 2 = Contrato Particular
    valorOperacao: number;
    valorComissao: number;
    tipoImovel: 'U' | 'R';
    endereco: string;
    cep: string;
    codigoTom: string;
    uf: string;
  }
  const linhasR04Prontas: R04LinhaPronta[] = [];

  (transacoesIntermediacao || []).forEach((t: any, idx: number) => {
    const idRef = String(t?.id || `transacao_${idx}`);
    const imovelRef = t?.imovelId ? imoveis.find(im => im.id === t.imovelId) : null;
    const meta = metadados[idRef] || (imovelRef?.id ? metadados[imovelRef.id] : undefined);
    const propRef = t?.proprietarioId ? proprietarios.find(p => p.id === t.proprietarioId) : null;
    const cliRef = t?.clienteId ? inquilinos.find(i => i.id === t.clienteId) : null;

    const codigoLabel = t?.imovelCodigo
      ? `${t.tipo === 'venda' ? 'VND' : 'LOC'}-${t.imovelCodigo}`
      : `${t?.tipo === 'venda' ? 'VND' : 'LOC'}-${String(idx + 1).padStart(3, '0')}`;

    const anoContratacao = getYearFromDateStr(t?.dataTransacao);
    const estagio = t?.estagio;
    const tipo = t?.tipo;

    // Transações não efetivadas ou de outro exercício recebem NAO_APLICAVEL explícito
    if (tipo !== 'venda' && tipo !== 'locacao_sem_adm') {
      itensAvaliados.push({
        idRef,
        codigo: codigoLabel,
        origem: 'R04_VENDA',
        enquadramento: 'FORA_ESCOPO',
        estado: 'INCONSISTENTE',
        motivos: ['Tipo de transação não reconhecido para DIMOB.'],
        codigosValidacao: ['TIPO_TRANSACAO_INVALIDO'],
        totais: { rendimentoBruto: 0, irrfRetido: 0, comissao: 0, valorOperacao: 0 },
      });
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: 'TIPO_TRANSACAO_INVALIDO',
        justificavel: false,
        entidade: 'R04',
        referencia: codigoLabel,
        mensagem: 'Transação com tipo inválido para enquadramento DIMOB.',
      });
      return;
    }

    const origem: DimobAvaliacaoItem['origem'] =
      tipo === 'venda' ? 'R04_VENDA' : 'R02_LOCACAO_SEM_ADM';
    const enquadramento: DimobAvaliacaoItem['enquadramento'] = tipo === 'venda' ? 'R04' : 'R02';

    if (estagio !== 'fechado') {
      itensAvaliados.push({
        idRef,
        codigo: codigoLabel,
        origem,
        enquadramento: 'FORA_ESCOPO',
        estado: 'NAO_APLICAVEL',
        motivos: [`Transação no estágio "${estagio || 'indefinido'}" (não efetivada).`],
        codigosValidacao: ['ESTAGIO_NAO_EFETIVADO'],
        totais: { rendimentoBruto: 0, irrfRetido: 0, comissao: 0, valorOperacao: 0 },
      });
      return;
    }

    if (!anoContratacao) {
      itensAvaliados.push({
        idRef,
        codigo: codigoLabel,
        origem,
        enquadramento,
        estado: 'INCONSISTENTE',
        motivos: ['Transação fechada sem data de contratação efetiva válida.'],
        codigosValidacao: ['DATA_CONTRATACAO_AUSENTE'],
        totais: {
          rendimentoBruto: 0,
          irrfRetido: 0,
          comissao: round2(Number(t?.valorComissaoTotal || 0)),
          valorOperacao: round2(Number(t?.valorOperacao || 0)),
        },
      });
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: 'DATA_CONTRATACAO_AUSENTE',
        justificavel: false,
        entidade: enquadramento,
        referencia: codigoLabel,
        mensagem: 'Transação fechada sem data de contratação efetiva para determinar o exercício.',
      });
      return;
    }

    if (anoContratacao !== regraAplicada.exercicio) {
      itensAvaliados.push({
        idRef,
        codigo: codigoLabel,
        origem,
        enquadramento: 'FORA_ESCOPO',
        estado: 'NAO_APLICAVEL',
        motivos: [
          `Contratação efetiva em ${anoContratacao}, pertencente a outro exercício (regra ${regraAplicada.versaoRegra} evita duplicidade entre exercícios).`,
        ],
        codigosValidacao: ['EXERCICIO_DISTINTO'],
        totais: { rendimentoBruto: 0, irrfRetido: 0, comissao: 0, valorOperacao: 0 },
      });
      return;
    }

    // Validação comum de documentos e município TOM
    const propDocRaw = t?.proprietarioDocumento || propRef?.documento;
    const propNome = t?.proprietarioNome || propRef?.nome || '';
    const cliDocRaw = t?.clienteDocumento || cliRef?.documento;
    const cliNome = t?.clienteNome || cliRef?.nome || '';

    const docProp = validarCpfOuCnpj(propDocRaw);
    const docCli = validarCpfOuCnpj(cliDocRaw);

    const motivos: string[] = [];
    const codigos: string[] = [];
    let estado: DimobEstadoItem = 'VALIDADO';

    if (!docProp.valido) {
      documentosValidosOk = false;
      estado = 'PENDENTE_VALIDACAO';
      codigos.push(`${enquadramento}_PARTE1_DOC_INVALIDO`);
      motivos.push('CPF/CNPJ do vendedor/locador ausente ou inválido.');
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: `${enquadramento}_PARTE1_DOC_INVALIDO`,
        justificavel: false,
        entidade: enquadramento,
        referencia: codigoLabel,
        mensagem: 'CPF/CNPJ do vendedor/locador ausente ou inválido.',
      });
    }

    if (!docCli.valido) {
      documentosValidosOk = false;
      estado = 'PENDENTE_VALIDACAO';
      codigos.push(`${enquadramento}_PARTE2_DOC_INVALIDO`);
      motivos.push('CPF/CNPJ do comprador/locatário ausente ou inválido.');
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: `${enquadramento}_PARTE2_DOC_INVALIDO`,
        justificavel: false,
        entidade: enquadramento,
        referencia: codigoLabel,
        mensagem: 'CPF/CNPJ do comprador/locatário ausente ou inválido.',
      });
    }

    const tomRes = resolverCodigoMunicipioTom({
      metadado: meta,
      imovel: imovelRef,
      enderecoFallback: t?.imovelEndereco,
      declarante: declarantePermanente,
      tabelaTom,
    });

    if (!tomRes.ok) {
      municipiosTomOk = false;
      estado = tomRes.estado === 'INCONSISTENTE' ? 'INCONSISTENTE' : estado;
      if (estado === 'VALIDADO') estado = 'PENDENTE_VALIDACAO';
      const errCode = tomRes.codigoErro || 'TOM_MUNICIPIO_AUSENTE';
      codigos.push(errCode);
      motivos.push(tomRes.motivo || 'Código TOM ausente ou divergente.');
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: errCode,
        justificavel: false,
        entidade: enquadramento,
        referencia: codigoLabel,
        mensagem: sanitizarMensagemSemPii(tomRes.motivo || 'Código TOM inválido.'),
      });
    }

    const enderecoImovel = meta?.endereco || t?.imovelEndereco || imovelRef?.endereco || '';
    const cepDigits = onlyDigits(meta?.cep || t?.imovelCep || imovelRef?.cep);
    if (!normalizeAsciiUpper(enderecoImovel) || cepDigits.length !== 8) {
      if (estado !== 'INCONSISTENTE') estado = 'PENDENTE_VALIDACAO';
      codigos.push(`${enquadramento}_ENDERECO_CEP_INCOMPLETO`);
      motivos.push('Endereço ou CEP (8 dígitos) do imóvel incompleto.');
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: `${enquadramento}_ENDERECO_CEP_INCOMPLETO`,
        justificavel: false,
        entidade: enquadramento,
        referencia: codigoLabel,
        mensagem: 'Endereço ou CEP válido (8 dígitos) do imóvel ausente.',
      });
    }

    if (tipo === 'venda') {
      // R04: valor integral da operação e comissão auferida da imobiliária no exercício da contratação efetiva
      const valorOperacao = round2(Number(t?.valorOperacao || 0));
      const parcelas: any[] = Array.isArray(t?.parcelas) ? t.parcelas : [];
      const somaParcelas = round2(parcelas.reduce((acc, p) => acc + Number(p?.valor || 0), 0));
      const valorComissaoTotal = round2(Number(t?.valorComissaoTotal || somaParcelas || 0));

      if (valorOperacao <= 0) {
        estado = 'INCONSISTENTE';
        codigos.push('R04_VALOR_OPERACAO_INVALIDO');
        motivos.push('Venda efetivada sem valor integral da operação.');
        bloqueios.push({
          severidade: 'BLOQUEANTE',
          codigo: 'R04_VALOR_OPERACAO_INVALIDO',
          justificavel: false,
          entidade: 'R04',
          referencia: codigoLabel,
          mensagem: 'Venda em R04 requer valor integral da operação maior que zero.',
        });
      }

      if (valorComissaoTotal <= 0) {
        estado = 'INCONSISTENTE';
        codigos.push('R04_COMISSAO_INVALIDA');
        motivos.push('Venda efetivada sem comissão auferida da imobiliária.');
        bloqueios.push({
          severidade: 'BLOQUEANTE',
          codigo: 'R04_COMISSAO_INVALIDA',
          justificavel: false,
          entidade: 'R04',
          referencia: codigoLabel,
          mensagem: 'Venda em R04 requer comissão auferida maior que zero.',
        });
      }

      if (
        parcelas.length > 0 &&
        Number(t?.valorComissaoTotal || 0) > 0 &&
        Math.abs(somaParcelas - Number(t.valorComissaoTotal)) > 0.05
      ) {
        estado = 'INCONSISTENTE';
        codigos.push('R04_PARCELAS_DIVERGENTES_COMISSAO');
        motivos.push('Soma das parcelas de comissão diverge do valorComissaoTotal da venda.');
        bloqueios.push({
          severidade: 'BLOQUEANTE',
          codigo: 'R04_PARCELAS_DIVERGENTES_COMISSAO',
          justificavel: false,
          entidade: 'R04',
          referencia: codigoLabel,
          mensagem: 'Soma das parcelas de comissão diverge do total contratado da venda.',
        });
      }

      itensAvaliados.push({
        idRef,
        codigo: codigoLabel,
        origem: 'R04_VENDA',
        enquadramento: 'R04',
        estado,
        motivos,
        codigosValidacao: Array.from(new Set(codigos)),
        codigoMunicipioTomResolvido: tomRes.codigoTom,
        ufResolvida: tomRes.uf,
        cidadeResolvida: tomRes.cidade,
        totais: {
          rendimentoBruto: 0,
          irrfRetido: 0,
          comissao: valorComissaoTotal,
          valorOperacao,
        },
      });

      if (estado === 'VALIDADO') {
        linhasR04Prontas.push({
          idRef,
          codigoOperacao: codigoLabel,
          compradorDoc: docCli.digits,
          compradorNome: cliNome,
          vendedorDoc: docProp.digits,
          vendedorNome: propNome,
          dataOperacao: t.dataTransacao,
          tipoOperacao: meta?.tipoOperacao === 'escritura' ? '1' : '2',
          valorOperacao,
          valorComissao: valorComissaoTotal,
          tipoImovel: meta?.tipoImovel || (imovelRef?.classificacaoImovel === 'R' ? 'R' : 'U'),
          endereco: enderecoImovel,
          cep: cepDigits,
          codigoTom: tomRes.codigoTom || '',
          uf: tomRes.uf || '',
        });
      }
      return;
    }

    // locacao_sem_adm -> enquadramento em R02 sem gerar aluguéis futuros nem presumir pagamentos
    const parcelasLoc: any[] = Array.isArray(t?.parcelas) ? t.parcelas : [];
    const comissaoRecebida = round2(
      parcelasLoc
        .filter(p => p?.status === 'Recebido')
        .reduce((acc, p) => acc + Number(p?.valor || 0), 0)
    );
    const comissaoAuferida = round2(Number(t?.valorComissaoTotal || comissaoRecebida || 0));

    // Pagamentos diretos ao proprietário entram como PENDENTE_VALIDACAO sem presumir aluguéis mensais
    const pagamentoDiretoConfirmado = Boolean(
      meta?.pagamentoDiretoConfirmadoSemAluguel || t?.pagamentoDiretoConfirmadoSemAluguel
    );

    if (!pagamentoDiretoConfirmado) {
      if (estado !== 'INCONSISTENTE') estado = 'PENDENTE_VALIDACAO';
      codigos.push('LOCACAO_SEM_ADM_PAGAMENTO_DIRETO_PENDENTE');
      motivos.push(
        'Locação sem administração enquadrada em R02 possui pagamentos de aluguel diretos ao proprietário sem confirmação de rendimento mensal pela imobiliária (zero presunção de aluguéis futuros).'
      );
      bloqueios.push({
        severidade: 'BLOQUEANTE',
        codigo: 'LOCACAO_SEM_ADM_PAGAMENTO_DIRETO_PENDENTE',
        justificavel: false,
        entidade: 'R02',
        referencia: codigoLabel,
        mensagem:
          'Locação sem administração requer validação fiscal quanto aos pagamentos diretos ao proprietário antes da geração do .DEC.',
      });
    }

    itensAvaliados.push({
      idRef,
      codigo: codigoLabel,
      origem: 'R02_LOCACAO_SEM_ADM',
      enquadramento: 'R02',
      estado,
      motivos,
      codigosValidacao: Array.from(new Set(codigos)),
      codigoMunicipioTomResolvido: tomRes.codigoTom,
      ufResolvida: tomRes.uf,
      cidadeResolvida: tomRes.cidade,
      locadorDoc: docProp.digits,
      locadorNome: propNome,
      percentualCota: 100,
      totais: {
        rendimentoBruto: 0, // Zero presunção de aluguéis futuros/diretos
        irrfRetido: 0,
        comissao: comissaoAuferida,
        valorOperacao: round2(Number(t?.valorOperacao || 0)),
      },
    });

    if (estado === 'VALIDADO') {
      const dateStr = String(t.dataTransacao || '');
      const mesMatch = dateStr.split('-')[1];
      const mesIdx = Math.min(12, Math.max(1, Number(mesMatch || 1)));
      const mesesLoc: DimobContratoConsolidado['mesesDetalhados'] = {};
      for (let m = 1; m <= 12; m += 1) {
        mesesLoc[m] = {
          mes: m,
          mesReferencia: `${String(m).padStart(2, '0')}/${regraAplicada.exercicio}`,
          rendimentoBruto: 0,
          irrfRetido: 0,
          comissao: m === mesIdx ? comissaoAuferida : 0,
          origensIds: m === mesIdx ? [idRef] : [],
        };
      }

      linhasR02Prontas.push({
        idRef,
        contratoCodigo: codigoLabel,
        locadorDoc: docProp.digits,
        locadorNome: propNome,
        locatarioDoc: docCli.digits,
        locatarioNome: cliNome,
        dataContrato: dateStr,
        tipoImovel: meta?.tipoImovel || (imovelRef?.classificacaoImovel === 'R' ? 'R' : 'U'),
        endereco: enderecoImovel,
        cep: cepDigits,
        codigoTom: tomRes.codigoTom || '',
        uf: tomRes.uf || '',
        mesesDetalhados: mesesLoc,
      });
    }
  });

  // 4b. Normalização de 6 caracteres e bloqueio explícito contra colisão no .DEC
  const registrarCodigosSemColisao = (
    linhas: Array<{ idRef: string; codigoDec?: string }>,
    getCodigoOriginal: (l: any) => string,
    entidade: 'R02' | 'R04',
    errorCode: 'R02_CODIGO_DEC_COLISAO' | 'R04_CODIGO_DEC_COLISAO'
  ) => {
    const mapa = new Map<string, Map<string, string>>();
    for (const linha of linhas) {
      const original = getCodigoOriginal(linha);
      const compact = compactarCodigoDec6(original);
      linha.codigoDec = compact;
      if (!compact) continue;
      if (!mapa.has(compact)) mapa.set(compact, new Map());
      mapa.get(compact)!.set(linha.idRef, original);
    }

    mapa.forEach((refs, compactCode) => {
      if (refs.size > 1) {
        const originais = Array.from(new Set(refs.values())).join(', ');
        bloqueios.push({
          severidade: 'BLOQUEANTE',
          codigo: errorCode,
          justificavel: false,
          entidade,
          referencia: compactCode,
          mensagem: `Colisão de código no .DEC (${compactCode}) entre registros distintos (${originais}). Ajuste os códigos para manter identificação única em 6 caracteres.`,
        });
      }
    });
  };

  registrarCodigosSemColisao(
    linhasR02Prontas,
    (l: R02LinhaPronta) => l.contratoCodigo,
    'R02',
    'R02_CODIGO_DEC_COLISAO'
  );
  registrarCodigosSemColisao(
    linhasR04Prontas,
    (l: R04LinhaPronta) => l.codigoOperacao,
    'R04',
    'R04_CODIGO_DEC_COLISAO'
  );

  // 5. Status consolidado do lote (gate)
  const status: DimobExportBundle['status'] =
    bloqueios.length > 0
      ? 'BLOQUEADO'
      : ressalvas.length > 0
      ? 'APROVADO_COM_RESSALVA'
      : 'PRONTO';

  // 6. Totais agregados (mesma apuração para CSV, manifesto e .DEC)
  const r02ItemsAvaliados = itensAvaliados.filter(i => i.enquadramento === 'R02');
  const r04ItemsAvaliados = itensAvaliados.filter(i => i.enquadramento === 'R04');

  const totaisAgregados: DimobManifestoExterno['totaisAgregados'] = {
    r02RendimentoBruto: round2(r02ItemsAvaliados.reduce((acc, i) => acc + i.totais.rendimentoBruto, 0)),
    r02Irrf: round2(r02ItemsAvaliados.reduce((acc, i) => acc + i.totais.irrfRetido, 0)),
    r02Comissao: round2(r02ItemsAvaliados.reduce((acc, i) => acc + i.totais.comissao, 0)),
    r04ValorOperacoes: round2(r04ItemsAvaliados.reduce((acc, i) => acc + i.totais.valorOperacao, 0)),
    r04Comissao: round2(r04ItemsAvaliados.reduce((acc, i) => acc + i.totais.comissao, 0)),
  };

  // 7. Geração do .DEC posicional apenas se não houver bloqueios
  let decConteudo: string | undefined;
  if (status !== 'BLOQUEADO') {
    const decLines: string[] = [];
    // Header DIMOB
    decLines.push('DIMOB');

    // Registro R01 - Declarante
    const r01 = [
      'R01',
      padLeftZero(cnpjDecl.digits, 14),
      String(regraAplicada.exercicio),
      parametrosExercicio.retificadora ? '1' : '0',
      padLeftZero(parametrosExercicio.numeroReciboAnterior || '0', 10),
      parametrosExercicio.situacaoEspecial ? '1' : '0',
      '00000000',
      '00',
      padRightAscii(declarantePermanente.razaoSocial, 60),
      padLeftZero(cpfResp.digits, 11),
      padRightAscii(declarantePermanente.endereco, 120),
      padRightAscii(ufDecl, 2),
      padLeftZero(tomDecl, 4),
    ].join('');
    decLines.push(r01);

    // Registros R02 - Locação (matriz Jan-Dez)
    linhasR02Prontas.forEach((r02Item, idxR02) => {
      const blocosMensais: string[] = [];
      for (let m = 1; m <= 12; m += 1) {
        const cell = r02Item.mesesDetalhados[m] || { rendimentoBruto: 0, irrfRetido: 0, comissao: 0 };
        blocosMensais.push(
          formatCentsFixed(cell.rendimentoBruto, 14) +
          formatCentsFixed(cell.comissao, 14) +
          formatCentsFixed(cell.irrfRetido, 14)
        );
      }
      const lineR02 = [
        'R02',
        padLeftZero(cnpjDecl.digits, 14),
        String(regraAplicada.exercicio),
        padLeftZero(idxR02 + 1, 7),
        padRightAscii(r02Item.locadorDoc, 14),
        padRightAscii(r02Item.locadorNome, 60),
        padRightAscii(r02Item.locatarioDoc, 14),
        padRightAscii(r02Item.locatarioNome, 60),
        padRightAscii(r02Item.codigoDec || compactarCodigoDec6(r02Item.contratoCodigo), 6),
        formatDateDdMmYyyy(r02Item.dataContrato),
        ...blocosMensais,
        r02Item.tipoImovel,
        padRightAscii(r02Item.endereco, 60),
        padLeftZero(r02Item.cep, 8),
        padLeftZero(r02Item.codigoTom, 4),
        padRightAscii(r02Item.uf, 2),
      ].join('');
      decLines.push(lineR02);
    });

    // Registros R04 - Compra e Venda
    linhasR04Prontas.forEach((r04Item, idxR04) => {
      const lineR04 = [
        'R04',
        padLeftZero(cnpjDecl.digits, 14),
        String(regraAplicada.exercicio),
        padLeftZero(idxR04 + 1, 7),
        padRightAscii(r04Item.compradorDoc, 14),
        padRightAscii(r04Item.compradorNome, 60),
        padRightAscii(r04Item.vendedorDoc, 14),
        padRightAscii(r04Item.vendedorNome, 60),
        padRightAscii(r04Item.codigoDec || compactarCodigoDec6(r04Item.codigoOperacao), 6),
        formatDateDdMmYyyy(r04Item.dataOperacao),
        r04Item.tipoOperacao,
        formatCentsFixed(r04Item.valorOperacao, 14),
        formatCentsFixed(r04Item.valorComissao, 14),
        r04Item.tipoImovel,
        padRightAscii(r04Item.endereco, 60),
        padLeftZero(r04Item.cep, 8),
        padLeftZero(r04Item.codigoTom, 4),
        padRightAscii(r04Item.uf, 2),
      ].join('');
      decLines.push(lineR04);
    });

    // Trailer T9
    const lineT9 = [
      'T9',
      padLeftZero(1, 7),
      padLeftZero(linhasR02Prontas.length, 7),
      padLeftZero(linhasR04Prontas.length, 7),
    ].join('');
    decLines.push(lineT9);

    decConteudo = `${decLines.join('\r\n')}\r\n`;
  }

  // 8. CSV de conferência (sempre gerado para simulação/auditoria mesmo com pendências)
  const csvHeader = [
    'Exercicio',
    'VersaoRegra',
    'Origem',
    'Enquadramento',
    'Codigo',
    'LocadorDoc',
    'PercentualCota',
    'Estado',
    'CodigoMunicipioTOM',
    'UF',
    'RendimentoBrutoAnual',
    'IRRFRetidoAnual',
    'ComissaoAnual',
    'ValorOperacao',
    'CodigosValidacao',
    'Motivos',
  ].join(';');

  const csvRows = itensAvaliados.map(item =>
    [
      regraAplicada.exercicio,
      regraAplicada.versaoRegra,
      item.origem,
      item.enquadramento,
      item.codigo,
      item.locadorDoc || '',
      item.percentualCota !== undefined ? item.percentualCota.toFixed(2).replace('.', ',') : '',
      item.estado,
      item.codigoMunicipioTomResolvido || '',
      item.ufResolvida || '',
      item.totais.rendimentoBruto.toFixed(2).replace('.', ','),
      item.totais.irrfRetido.toFixed(2).replace('.', ','),
      item.totais.comissao.toFixed(2).replace('.', ','),
      item.totais.valorOperacao.toFixed(2).replace('.', ','),
      item.codigosValidacao.join(' | '),
      item.motivos.join(' | '),
    ]
      .map(csvEscape)
      .join(';')
  );
  const csvConferencia = `\uFEFF${[csvHeader, ...csvRows].join('\n')}`;

  // 9. Hash determinístico do conteúdo consolidado + separação estrita auditoriaInterna vs manifestoExterno
  const hashBase = JSON.stringify({
    exercicio: regraAplicada.exercicio,
    versaoRegra: regraAplicada.versaoRegra,
    totaisAgregados,
    decConteudo: decConteudo || null,
    estados: itensAvaliados.map(i =>
      usarRateioV2
        ? { c: i.codigo, e: i.estado, t: i.totais, l: i.locadorDoc || null, p: i.percentualCota ?? null }
        : { c: i.codigo, e: i.estado, t: i.totais }
    ),
  });
  const hashIntegridade = computeDeterministicHash(hashBase);

  const manifestoExterno = construirManifestoExternoAllowlist({
    versaoRegra: regraAplicada.versaoRegra,
    exercicio: regraAplicada.exercicio,
    geradoEmIso: agoraIso,
    status,
    hashIntegridade,
    itensAvaliados,
    totaisAgregados,
    bloqueios,
    ressalvas,
  });

  const snapshotId =
    status !== 'BLOQUEADO'
      ? `dimob_snap_${regraAplicada.exercicio}_${hashIntegridade}`
      : undefined;

  const auditoriaInterna: DimobAuditoriaInterna = {
    responsavelEmail: operadorEmail,
    dataGeracaoIso: agoraIso,
    exercicio: regraAplicada.exercicio,
    versaoRegra: regraAplicada.versaoRegra,
    statusExportacao: status,
    preservacaoSnapshotId: snapshotId,
    justificativaOverride: temOverrideValido ? auditoriaOverride : undefined,
    itensAvaliados,
    bloqueios,
    ressalvas,
  };

  const decNomeSugerido = `DIMOB_${regraAplicada.exercicio}_${cnpjDecl.digits || 'DECLARANTE'}.DEC`;

  const snapshotDefinitivo: DimobExportSnapshot | undefined =
    status !== 'BLOQUEADO' && snapshotId
      ? {
          snapshotId,
          exercicio: regraAplicada.exercicio,
          versaoRegra: regraAplicada.versaoRegra,
          geradoEmIso: agoraIso,
          hashIntegridade,
          decNomeArquivo: decNomeSugerido,
          declarantePermanente: { ...declarantePermanente },
          parametrosExercicio: { ...parametrosExercicio },
          resumoTotais: manifestoExterno.totaisAgregados,
          auditoriaInterna,
          manifestoExterno,
        }
      : undefined;

  return {
    status,
    regraAplicada,
    validacao: {
      bloqueios,
      ressalvas,
      resumoChecks: {
        totalItensAvaliados: itensAvaliados.length,
        integridadeMatrizOk,
        documentosValidosOk,
        municipiosTomOk,
      },
    },
    itensAvaliados,
    auditoriaInterna,
    manifestoExterno,
    snapshotDefinitivo,
    arquivos: {
      decConteudo,
      decNomeSugerido,
      csvConferencia,
      manifestoExternoJson: JSON.stringify(manifestoExterno, null, 2),
    },
  };
}
