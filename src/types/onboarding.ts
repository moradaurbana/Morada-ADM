export type TipoFichaOnboarding =
  | 'venda_comprador'
  | 'venda_vendedor'
  | 'locacao_locatario'
  | 'locacao_fiador'
  | 'locacao_proprietario';

export interface OnboardingRouteConfig {
  tipoFicha: TipoFichaOnboarding;
  path: string;
  categoria: 'venda' | 'locacao';
  label: string;
  shortLabel: string;
  tituloPublico: string;
  subtituloPublico: string;
  papelSegundoParticipante: string;
  destacaBanco: boolean;
  incluiImovel: boolean;
  ativo: boolean;
}

export const ONBOARDING_ROUTE_REGISTRY: Record<TipoFichaOnboarding, OnboardingRouteConfig> = {
  venda_comprador: {
    tipoFicha: 'venda_comprador',
    path: '/venda/comprador',
    categoria: 'venda',
    label: 'Venda — Comprador',
    shortLabel: 'Comprador',
    tituloPublico: 'Ficha Cadastral de Comprador',
    subtituloPublico: 'Preencha seus dados e envie os documentos para darmos andamento à aquisição.',
    papelSegundoParticipante: '2º comprador ou cônjuge',
    destacaBanco: false,
    incluiImovel: false,
    ativo: true,
  },
  venda_vendedor: {
    tipoFicha: 'venda_vendedor',
    path: '/venda/vendedor',
    categoria: 'venda',
    label: 'Venda — Vendedor',
    shortLabel: 'Vendedor',
    tituloPublico: 'Ficha Cadastral de Vendedor',
    subtituloPublico: 'Informe seus dados, dados bancários e documentação do imóvel com segurança.',
    papelSegundoParticipante: '2º vendedor ou cônjuge',
    destacaBanco: true,
    incluiImovel: true,
    ativo: true,
  },
  locacao_locatario: {
    tipoFicha: 'locacao_locatario',
    path: '/locacao/locatario',
    categoria: 'locacao',
    label: 'Locação — Locatário',
    shortLabel: 'Locatário',
    tituloPublico: 'Ficha Cadastral de Locatário',
    subtituloPublico: 'Em breve disponível para locações.',
    papelSegundoParticipante: '2º locatário ou cônjuge',
    destacaBanco: false,
    incluiImovel: false,
    ativo: false,
  },
  locacao_fiador: {
    tipoFicha: 'locacao_fiador',
    path: '/locacao/fiador',
    categoria: 'locacao',
    label: 'Locação — Fiador',
    shortLabel: 'Fiador',
    tituloPublico: 'Ficha Cadastral de Fiador',
    subtituloPublico: 'Em breve disponível para locações.',
    papelSegundoParticipante: 'Cônjuge do fiador',
    destacaBanco: false,
    incluiImovel: false,
    ativo: false,
  },
  locacao_proprietario: {
    tipoFicha: 'locacao_proprietario',
    path: '/locacao/proprietario',
    categoria: 'locacao',
    label: 'Locação — Proprietário',
    shortLabel: 'Proprietário',
    tituloPublico: 'Ficha Cadastral de Proprietário',
    subtituloPublico: 'Em breve disponível para locações.',
    papelSegundoParticipante: 'Co-proprietário ou cônjuge',
    destacaBanco: true,
    incluiImovel: true,
    ativo: false,
  },
};

export function findOnboardingRouteByPathname(pathname: string): OnboardingRouteConfig | null {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const match = Object.values(ONBOARDING_ROUTE_REGISTRY).find((r) => r.path === normalized);
  return match ?? null;
}

export const ACTIVE_ONBOARDING_TYPES: OnboardingRouteConfig[] = Object.values(
  ONBOARDING_ROUTE_REGISTRY
).filter((r) => r.ativo);

export type OnboardingTokenStatus = 'pendente' | 'preenchido' | 'revogado' | 'expirado';

export interface OnboardingChecklistItem {
  id: string;
  label: string;
  placeholderTexto: string;
  descricao: string;
  obrigatorio: boolean;
  ordem: number;
  ativo: boolean;
  exigeTexto: boolean;
  exigeArquivo: boolean;
}

export interface OnboardingChecklistDoc {
  tipoFicha: TipoFichaOnboarding;
  itens: OnboardingChecklistItem[];
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_ONBOARDING_CHECKLISTS: Record<TipoFichaOnboarding, OnboardingChecklistItem[]> = {
  venda_comprador: [
    {
      id: 'rg_cpf',
      label: 'RG e CPF',
      placeholderTexto: 'Ex.: RG 00.000.000-0 SSP/SP · CPF 000.000.000-00',
      descricao: 'Envie foto legível ou PDF frente e verso (ou CNH).',
      obrigatorio: true,
      ordem: 1,
      ativo: true,
      exigeTexto: false,
      exigeArquivo: true,
    },
    {
      id: 'certidao_estado_civil',
      label: 'Certidão de casamento ou nascimento',
      placeholderTexto: 'Ex.: Cartório / livro / folha ou data de emissão',
      descricao: 'Atualizada conforme seu estado civil (inclua averbação se divorciado).',
      obrigatorio: true,
      ordem: 2,
      ativo: true,
      exigeTexto: false,
      exigeArquivo: true,
    },
    {
      id: 'comprovante_residencia',
      label: 'Comprovante de residência',
      placeholderTexto: 'Ex.: Conta de energia/água/internet e mês de referência',
      descricao: 'Emitido nos últimos 90 dias.',
      obrigatorio: true,
      ordem: 3,
      ativo: true,
      exigeTexto: false,
      exigeArquivo: true,
    },
  ],
  venda_vendedor: [
    {
      id: 'rg_cpf',
      label: 'RG e CPF',
      placeholderTexto: 'Ex.: RG 00.000.000-0 SSP/SP · CPF 000.000.000-00',
      descricao: 'Envie foto legível ou PDF frente e verso (ou CNH).',
      obrigatorio: true,
      ordem: 1,
      ativo: true,
      exigeTexto: false,
      exigeArquivo: true,
    },
    {
      id: 'certidao_estado_civil',
      label: 'Certidão de casamento ou nascimento',
      placeholderTexto: 'Ex.: Cartório / livro / folha ou data de emissão',
      descricao: 'Atualizada conforme seu estado civil (inclua averbação se divorciado).',
      obrigatorio: true,
      ordem: 2,
      ativo: true,
      exigeTexto: false,
      exigeArquivo: true,
    },
    {
      id: 'comprovante_residencia',
      label: 'Comprovante de residência',
      placeholderTexto: 'Ex.: Conta de energia/água/internet e mês de referência',
      descricao: 'Emitido nos últimos 90 dias.',
      obrigatorio: true,
      ordem: 3,
      ativo: true,
      exigeTexto: false,
      exigeArquivo: true,
    },
    {
      id: 'iptu',
      label: 'IPTU (SQL e exercício)',
      placeholderTexto: 'Ex.: SQL 000.000.0000-0 · Exercício 2026',
      descricao: 'Informe o número do SQL/inscrição e envie a folha de rosto do carnê.',
      obrigatorio: true,
      ordem: 4,
      ativo: true,
      exigeTexto: true,
      exigeArquivo: true,
    },
    {
      id: 'matricula',
      label: 'Matrícula do imóvel (nº e cartório)',
      placeholderTexto: 'Ex.: Matrícula nº 00.000 · 1º CRI de São Paulo',
      descricao: 'Informe número e cartório e anexe a matrícula atualizada.',
      obrigatorio: true,
      ordem: 5,
      ativo: true,
      exigeTexto: true,
      exigeArquivo: true,
    },
  ],
  locacao_locatario: [],
  locacao_fiador: [],
  locacao_proprietario: [],
};

export interface EnderecoOnboarding {
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
}

export interface DadosBancariosOnboarding {
  banco: string;
  agencia: string;
  conta: string;
  tipoConta: string;
  pix: string;
}

export interface ParticipanteOnboarding {
  nomeCompleto: string;
  rg: string;
  cpf: string;
  estadoCivil: string;
  regimeCasamento: string;
  profissao: string;
  nacionalidade: string;
  telefoneResidencial: string;
  telefoneComercial: string;
  celularWhatsapp: string;
  email: string;
  endereco: EnderecoOnboarding;
  dadosBancarios?: DadosBancariosOnboarding;
  usarMesmoEndereco?: boolean;
}

export interface ImovelInfoVendedor {
  sqlIptu: string;
  iptuExercicio: string;
  matriculaNumero: string;
  matriculaCartorio: string;
}

export interface ArquivoAnexado {
  fileId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
}

export interface DocumentoRecebido {
  checklistItemId: string;
  label: string;
  textoInformado: string;
  obrigatorio: boolean;
  arquivos: ArquivoAnexado[];
}

export interface OnboardingTokenView {
  id: string;
  tipoFicha: TipoFichaOnboarding;
  grupoVinculoId: string | null;
  negocioId: string | null;
  imovelId: string | null;
  destinatarioNome: string | null;
  destinatarioTelefone: string | null;
  status: OnboardingTokenStatus;
  rawStatus: 'pendente' | 'preenchido' | 'revogado';
  criadoPor: string;
  criadoEm: string;
  expiraEm: string;
  preenchidoEm: string | null;
  preCadastroId: string | null;
  observacaoInterna: string | null;
}

export type PreCadastroStatus = 'novo' | 'em_analise' | 'aprovado' | 'rejeitado';

export interface PreCadastroDoc {
  id: string;
  protocolo: string;
  tokenId: string;
  tipoFicha: TipoFichaOnboarding;
  grupoVinculoId: string | null;
  negocioId: string | null;
  imovelId: string | null;
  status: PreCadastroStatus;
  titular: ParticipanteOnboarding;
  possuiSegundoParticipante: boolean;
  segundoParticipante: ParticipanteOnboarding | null;
  imovelInfo: ImovelInfoVendedor | null;
  documentos: DocumentoRecebido[];
  outrosDocumentos: ArquivoAnexado[];
  emailNotificacao: {
    enviado: boolean;
    enviadoEm?: string;
    modo?: 'anexos' | 'links' | 'misto';
    erro?: string;
  };
  recebidoEm: string;
  revisadoEm?: string | null;
  revisadoPor?: string | null;
  motivoRejeicao?: string | null;
  entidadesCriadasIds?: {
    proprietarioId?: string;
    imovelId?: string;
    transacaoIntermediacaoId?: string;
    inquilinoId?: string;
  };
}

export interface CreatedTokenResponseItem {
  id: string;
  tipoFicha: TipoFichaOnboarding;
  url: string;
  expiraEm: string;
  grupoVinculoId: string | null;
  destinatarioNome: string | null;
  destinatarioTelefone: string | null;
}
