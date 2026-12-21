import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularDimobAdministracao } from './dimobCalculator';
import {
  gerarLoteExportacaoDimob,
  validarCpf,
  validarCnpj,
  type DimobDeclarantePermanente,
  type DimobMetadadoOperacao,
  type DimobParametrosExercicio,
} from './dimobExporter';
import {
  expandirLocadoresDimob,
  ratearCentavosPorCotas,
} from './dimobRateio';

// Geradores determinísticos de CPF/CNPJ estritamente fictícios para testes
function gerarCpfTeste(base9: string): string {
  const nums = base9.split('').map(Number);
  const calc = (arr: number[], pesoInicial: number) => {
    const soma = arr.reduce((acc, n, i) => acc + n * (pesoInicial - i), 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const d1 = calc(nums, 10);
  const d2 = calc([...nums, d1], 11);
  return `${base9}${d1}${d2}`;
}

function gerarCnpjTeste(base12: string): string {
  const nums = base12.split('').map(Number);
  const calc = (arr: number[], pesos: number[]) => {
    const soma = arr.reduce((acc, n, i) => acc + n * pesos[i], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const d1 = calc(nums, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc([...nums, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${base12}${d1}${d2}`;
}

const CNPJ_DECLARANTE_TESTE = gerarCnpjTeste('112223330001');
const CPF_RESPONSAVEL_TESTE = gerarCpfTeste('529982247');
const CPF_LOCADOR_TESTE = gerarCpfTeste('111444777');
const CPF_LOCATARIO_TESTE = gerarCpfTeste('987654321');
const CPF_COMPRADOR_TESTE = gerarCpfTeste('123456789');
const CNPJ_VENDEDOR_TESTE = gerarCnpjTeste('223334440001');

const DECLARANTE_FICTICIO: DimobDeclarantePermanente = {
  razaoSocial: 'Imobiliaria Exemplo Alfa Ltda',
  cnpj: CNPJ_DECLARANTE_TESTE,
  cpfResponsavel: CPF_RESPONSAVEL_TESTE,
  endereco: 'Rua Ficticia Central, 100 - Sao Paulo / SP',
  cidade: 'SAO PAULO',
  uf: 'SP',
  codigoMunicipioTom: '7107',
};

const PARAMS_2026: DimobParametrosExercicio = {
  exercicio: 2026,
  versaoRegra: 'DIMOB_2026_V1',
  retificadora: false,
  situacaoEspecial: false,
};

test('Validadores de CPF e CNPJ aceitam documentos ficticios validos e rejeitam invalidos', () => {
  assert.equal(validarCnpj(CNPJ_DECLARANTE_TESTE), true);
  assert.equal(validarCpf(CPF_RESPONSAVEL_TESTE), true);
  assert.equal(validarCpf('00000000000'), false);
  assert.equal(validarCnpj('11111111111111'), false);
});

test('Ajuste 1 (codigoMunicipioTom): proibe fallback cego pela sede, valida UF/cidade e aceita metadado valido', () => {
  const { contratosConsolidados, pendenciasRevisao } = calcularDimobAdministracao({
    anoBase: 2026,
    contratos: [{ id: 'c1', codigo: 'CT-1001', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-10' }],
    proprietarios: [{ id: 'p1', nome: 'Locador Alfa', documento: CPF_LOCADOR_TESTE }],
    inquilinos: [{ id: 'i1', nome: 'Locatario Beta', documento: CPF_LOCATARIO_TESTE }],
    imoveis: [{ id: 'im1', codigo: 'IM-01', endereco: 'Rua Sem Cidade Definida, 50', cep: '07010000' }],
    repasses: [{ id: 'r1', contratoId: 'c1', status: 'Pago', mesReferencia: '03/2026', valorAluguel: 2500, valorRecebido: 2500, taxaAdministracao: 250 }],
  });

  // 1a. Sem cidade/UF no imóvel e sem metadado: NÃO pode usar 7107 da sede cegamente
  const loteSemTom = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: PARAMS_2026,
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos: [{ id: 'c1', codigo: 'CT-1001', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-10' }],
    imoveis: [{ id: 'im1', codigo: 'IM-01', endereco: 'Rua Sem Cidade Definida, 50', cep: '07010000' }],
  });

  assert.equal(loteSemTom.status, 'BLOQUEADO');
  assert.equal(loteSemTom.arquivos.decConteudo, undefined);
  assert.equal(loteSemTom.itensAvaliados[0].estado, 'PENDENTE_VALIDACAO');
  assert.ok(loteSemTom.itensAvaliados[0].codigosValidacao.includes('TOM_MUNICIPIO_AUSENTE'));

  // 1b. Divergência entre codigoMunicipioTom (6477 Guarulhos/SP) e endereço em RJ: deve bloquear como INCONSISTENTE
  const loteDivergente = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: PARAMS_2026,
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos: [{ id: 'c1', codigo: 'CT-1001', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-10' }],
    imoveis: [{ id: 'im1', codigo: 'IM-01', endereco: 'Av Atlantica, 200 - Rio de Janeiro / RJ', cep: '22010000' }],
    metadados: { c1: { codigoMunicipioTom: '6477', uf: 'RJ' } },
  });

  assert.equal(loteDivergente.status, 'BLOQUEADO');
  assert.equal(loteDivergente.itensAvaliados[0].estado, 'INCONSISTENTE');
  assert.ok(loteDivergente.itensAvaliados[0].codigosValidacao.includes('TOM_UF_DIVERGENTE'));

  // 1c. Metadado válido (6477 Guarulhos/SP) consistente com endereço/UF: aprova e gera .DEC
  const loteValido = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: PARAMS_2026,
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos: [{ id: 'c1', codigo: 'CT-1001', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-10' }],
    imoveis: [{ id: 'im1', codigo: 'IM-01', endereco: 'Av Paulista Guarulhos, 50 - Guarulhos / SP', cep: '07010000' }],
    metadados: { c1: { codigoMunicipioTom: '6477', uf: 'SP', cidade: 'Guarulhos' } },
  });

  assert.equal(loteValido.status, 'PRONTO');
  assert.ok(loteValido.arquivos.decConteudo?.includes('6477SP'));
});

test('Ajuste 2 (Regras versionadas): R04 por contratacao efetiva sem duplicidade entre exercicios e locacao_sem_adm em R02 sem presuncao', () => {
  const transacoes = [
    // Venda fechada em 2025 com parcela recebida em 2026 -> NAO_APLICAVEL em 2026 (evita duplicidade/alternância para caixa)
    {
      id: 'tx_venda_2025',
      tipo: 'venda',
      estagio: 'fechado',
      dataTransacao: '2025-12-15',
      imovelCodigo: 'IM-V25',
      imovelEndereco: 'Rua Teste, 10 - Sao Paulo / SP',
      imovelCep: '01001000',
      proprietarioNome: 'Vendedor Exemplo',
      proprietarioDocumento: CNPJ_VENDEDOR_TESTE,
      clienteNome: 'Comprador Exemplo',
      clienteDocumento: CPF_COMPRADOR_TESTE,
      valorOperacao: 500000,
      valorComissaoTotal: 25000,
      parcelas: [{ id: 'p1', status: 'Recebido', valor: 25000, dataRecebimento: '2026-01-20' }],
    },
    // Venda em negociação -> NAO_APLICAVEL explícito (nunca excluída silenciosamente)
    {
      id: 'tx_negoc',
      tipo: 'venda',
      estagio: 'em_negociacao',
      dataTransacao: '2026-04-01',
      imovelCodigo: 'IM-NEG',
      valorOperacao: 300000,
      valorComissaoTotal: 15000,
    },
    // Venda efetivada em 2026 -> R04 VALIDADO com valor integral
    {
      id: 'tx_venda_2026',
      tipo: 'venda',
      estagio: 'fechado',
      dataTransacao: '2026-05-10',
      imovelCodigo: 'IM-V26',
      imovelEndereco: 'Rua Campinas, 200 - Campinas / SP',
      imovelCep: '13010000',
      proprietarioNome: 'Vendedor Exemplo',
      proprietarioDocumento: CNPJ_VENDEDOR_TESTE,
      clienteNome: 'Comprador Exemplo',
      clienteDocumento: CPF_COMPRADOR_TESTE,
      valorOperacao: 800000,
      valorComissaoTotal: 40000,
      parcelas: [{ id: 'p2', status: 'Pendente', valor: 40000, dataVencimento: '2026-06-10' }],
    },
    // Locação sem adm em 2026 sem confirmação de pagamento direto -> R02 PENDENTE_VALIDACAO sem gerar aluguéis futuros
    {
      id: 'tx_loc_sem_adm',
      tipo: 'locacao_sem_adm',
      estagio: 'fechado',
      dataTransacao: '2026-06-01',
      imovelCodigo: 'IM-LSA',
      imovelEndereco: 'Rua Sao Paulo, 300 - Sao Paulo / SP',
      imovelCep: '01310000',
      proprietarioNome: 'Locador Exemplo',
      proprietarioDocumento: CPF_LOCADOR_TESTE,
      clienteNome: 'Locatario Exemplo',
      clienteDocumento: CPF_LOCATARIO_TESTE,
      valorOperacao: 3500,
      valorComissaoTotal: 3500,
      parcelas: [{ id: 'p3', status: 'Recebido', valor: 3500, dataRecebimento: '2026-06-05' }],
    },
  ];

  const lote = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: PARAMS_2026,
    contratosAdministrados: [],
    pendenciasRevisao: [],
    transacoesIntermediacao: transacoes,
    metadados: {
      tx_venda_2026: { codigoMunicipioTom: '6291', uf: 'SP', cidade: 'Campinas' },
      tx_loc_sem_adm: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' },
    },
  });

  // Nenhuma transação pode ser omitida silenciosamente
  assert.equal(lote.itensAvaliados.length, 4);
  const item2025 = lote.itensAvaliados.find(i => i.idRef === 'tx_venda_2025');
  const itemNeg = lote.itensAvaliados.find(i => i.idRef === 'tx_negoc');
  const item2026 = lote.itensAvaliados.find(i => i.idRef === 'tx_venda_2026');
  const itemLsa = lote.itensAvaliados.find(i => i.idRef === 'tx_loc_sem_adm');

  assert.equal(item2025?.estado, 'NAO_APLICAVEL');
  assert.equal(itemNeg?.estado, 'NAO_APLICAVEL');
  assert.equal(item2026?.estado, 'VALIDADO');
  assert.equal(item2026?.enquadramento, 'R04');
  assert.equal(item2026?.totais.valorOperacao, 800000);
  assert.equal(item2026?.totais.comissao, 40000);

  // locacao_sem_adm em R02 com zero aluguel presumido e PENDENTE_VALIDACAO por pagamento direto
  assert.equal(itemLsa?.enquadramento, 'R02');
  assert.equal(itemLsa?.estado, 'PENDENTE_VALIDACAO');
  assert.equal(itemLsa?.totais.rendimentoBruto, 0);
  assert.equal(itemLsa?.totais.comissao, 3500);

  // .DEC bloqueado enquanto locacao_sem_adm estiver PENDENTE_VALIDACAO, mas CSV gerado
  assert.equal(lote.status, 'BLOQUEADO');
  assert.equal(lote.arquivos.decConteudo, undefined);
  assert.ok(lote.arquivos.csvConferencia.includes('VND-IM-V25'));
  assert.ok(lote.arquivos.csvConferencia.includes('NAO_APLICAVEL'));
});

test('Ajuste 3 (Auditoria e minimizacao): manifestoExterno sem PII e auditoriaOverride restrita a alertas justificaveis', () => {
  const { contratosConsolidados, pendenciasRevisao } = calcularDimobAdministracao({
    anoBase: 2026,
    contratos: [{ id: 'c_zero', codigo: 'CT-9001', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-05' }],
    proprietarios: [{ id: 'p1', nome: 'Nome Sensivel Locador', documento: CPF_LOCADOR_TESTE }],
    inquilinos: [{ id: 'i1', nome: 'Nome Sensivel Locatario', documento: CPF_LOCATARIO_TESTE }],
    imoveis: [{ id: 'im1', codigo: 'IM-90', endereco: 'Rua Privada Secreta, 999 - Sao Paulo / SP', cep: '01001000' }],
    repasses: [
      { id: 'r_zero', contratoId: 'c_zero', status: 'Pago', mesReferencia: '02/2026', isComplementar: true, valorAluguel: 0, valorRecebido: 450, taxaAdministracao: 0 },
      { id: 'r_ok', contratoId: 'c_zero', status: 'Pago', mesReferencia: '03/2026', valorAluguel: 3000, valorRecebido: 3000, taxaAdministracao: 300 },
    ],
  });

  // 3a. Com override válido sobre VALOR_ALUGUEL_ZERADO -> APROVADO_COM_RESSALVA e manifestoExterno sem PII
  const loteRessalva = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: PARAMS_2026,
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos: [{ id: 'c_zero', codigo: 'CT-9001', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-05' }],
    imoveis: [{ id: 'im1', codigo: 'IM-90', endereco: 'Rua Privada Secreta, 999 - Sao Paulo / SP', cep: '01001000' }],
    metadados: { c_zero: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' } },
    operadorEmail: 'auditor@exemplo.local',
    auditoriaOverride: {
      confirmadoPorEmail: 'auditor@exemplo.local',
      justificativa: 'Justificativa confidencial interna sobre reembolso exclusivo de condominio sem aluguel.',
      confirmadoEmIso: '2026-12-17T14:00:00.000Z',
    },
  });

  assert.equal(loteRessalva.status, 'APROVADO_COM_RESSALVA');
  assert.ok(loteRessalva.arquivos.decConteudo);
  assert.ok(loteRessalva.auditoriaInterna.justificativaOverride?.justificativa.includes('confidencial'));

  const manifestoRaw = loteRessalva.arquivos.manifestoExternoJson;
  assert.equal(manifestoRaw.includes(CPF_LOCADOR_TESTE), false);
  assert.equal(manifestoRaw.includes(CPF_LOCATARIO_TESTE), false);
  assert.equal(manifestoRaw.includes(CNPJ_DECLARANTE_TESTE), false);
  assert.equal(manifestoRaw.includes('Nome Sensivel'), false);
  assert.equal(manifestoRaw.includes('Rua Privada'), false);
  assert.equal(manifestoRaw.includes('confidencial'), false);
  assert.equal(manifestoRaw.includes('c_zero'), false);

  // 3b. Override NÃO pode liberar documento inválido ou falha estrutural
  const contratosComCpfInvalido = [
    { ...contratosConsolidados[0], proprietarioDocumento: '000.000.000-00' },
  ];
  const loteBloqueadoMesmoComOverride = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: PARAMS_2026,
    contratosAdministrados: contratosComCpfInvalido,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos: [{ id: 'c_zero', codigo: 'CT-9001', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-05' }],
    imoveis: [{ id: 'im1', codigo: 'IM-90', endereco: 'Rua Privada Secreta, 999 - Sao Paulo / SP', cep: '01001000' }],
    metadados: { c_zero: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' } },
    auditoriaOverride: {
      confirmadoPorEmail: 'auditor@exemplo.local',
      justificativa: 'Tentativa de bypass indevido para documento invalido.',
      confirmadoEmIso: '2026-12-17T14:00:00.000Z',
    },
  });

  assert.equal(loteBloqueadoMesmoComOverride.status, 'BLOQUEADO');
  assert.equal(loteBloqueadoMesmoComOverride.arquivos.decConteudo, undefined);
});

test('Ajuste 4 (Snapshot e consistencia R02/IRRF): gera snapshot imutavel com valores exatos em R02 sem misturar IRRF em comissao', () => {
  const { contratosConsolidados, pendenciasRevisao } = calcularDimobAdministracao({
    anoBase: 2026,
    contratos: [
      { id: 'c_prop', codigo: 'CT-2001', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-10-01' },
      { id: 'c_irrf', codigo: 'CT-2002', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-01' },
    ],
    proprietarios: [{ id: 'p1', nome: 'Locador Exemplo', documento: CPF_LOCADOR_TESTE }],
    inquilinos: [{ id: 'i1', nome: 'Locatario Exemplo', documento: CPF_LOCATARIO_TESTE }],
    imoveis: [{ id: 'im1', codigo: 'IM-10', endereco: 'Rua Teste, 10 - Sao Paulo / SP', cep: '01001000' }],
    repasses: [
      {
        id: 'r_nov',
        contratoId: 'c_prop',
        status: 'Pago',
        mesReferencia: '11/2026',
        isComplementar: true,
        valorAluguel: 0,
        valorRecebido: 2655.16,
        taxaAdministracao: 192,
        itensAdicionais: [
          { id: 'i1', descricao: 'Aluguel proporcional', valor: 1706.67, tipo: 'acrescimo', paraDimob: true, naturezaDimob: 'rendimento_bruto' },
          { id: 'i2', descricao: 'Condominio proporcional', valor: 948.49, tipo: 'acrescimo' },
        ],
      },
      { id: 'r_dez', contratoId: 'c_prop', status: 'Pago', mesReferencia: '12/2026', valorAluguel: 3200, valorRecebido: 3200, taxaAdministracao: 3200 },
      {
        id: 'r_irrf',
        contratoId: 'c_irrf',
        status: 'Pago',
        mesReferencia: '12/2026',
        valorAluguel: 15000,
        valorRecebido: 10792.77,
        taxaAdministracao: 1200,
        itensAdicionais: [
          { id: 'i3', descricao: 'IRRF', valor: 4207.23, tipo: 'nenhum', paraDimob: true, naturezaDimob: 'irrf_retido' },
        ],
      },
    ],
  });

  const lote = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: PARAMS_2026,
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos: [
      { id: 'c_prop', codigo: 'CT-2001', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-10-01' },
      { id: 'c_irrf', codigo: 'CT-2002', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-01' },
    ],
    imoveis: [{ id: 'im1', codigo: 'IM-10', endereco: 'Rua Teste, 10 - Sao Paulo / SP', cep: '01001000' }],
    metadados: {
      c_prop: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' },
      c_irrf: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' },
    },
    agoraIso: '2026-12-17T14:30:00.000Z',
  });

  assert.equal(lote.status, 'PRONTO');
  assert.ok(lote.snapshotDefinitivo);
  assert.equal(lote.manifestoExterno.totaisAgregados.r02RendimentoBruto, 19906.67); // 4906.67 + 15000
  assert.equal(lote.manifestoExterno.totaisAgregados.r02Irrf, 4207.23);
  assert.equal(lote.manifestoExterno.totaisAgregados.r02Comissao, 4592); // 3392 + 1200

  // Verifica que o .DEC contém os valores exatos em centavos e trailer T9
  const dec = lote.arquivos.decConteudo || '';
  assert.ok(dec.startsWith('DIMOB\r\nR01'));
  assert.ok(dec.includes('00000000170667')); // Nov rendimento 1706.67
  assert.ok(dec.includes('00000000420723')); // IRRF 4207.23 isolado
  assert.ok(dec.includes('T9000000100000020000000'));
});

test('DIMOB_2026_V1 regressao: ignora coProprietariosIds e mantem 1 unica linha R02 com 100% no principal', () => {
  const cpfCo = gerarCpfTeste('234567890');
  const contratos = [
    {
      id: 'c_coprop_v1',
      codigo: 'CT-3001',
      proprietarioId: 'p1',
      coProprietariosIds: ['p2'],
      inquilinoId: 'i1',
      imovelId: 'im1',
      dataInicio: '2026-01-01',
    },
  ];
  const proprietarios = [
    { id: 'p1', nome: 'Principal V1', documento: CPF_LOCADOR_TESTE },
    { id: 'p2', nome: 'Coproprietario V1', documento: cpfCo },
  ];
  const inquilinos = [{ id: 'i1', nome: 'Locatario V1', documento: CPF_LOCATARIO_TESTE }];
  const imoveis = [{ id: 'im1', codigo: 'IM-30', endereco: 'Rua V1, 10 - Sao Paulo / SP', cep: '01001000' }];

  const { contratosConsolidados, pendenciasRevisao } = calcularDimobAdministracao({
    anoBase: 2026,
    contratos,
    proprietarios,
    inquilinos,
    imoveis,
    repasses: [
      { id: 'r1', contratoId: 'c_coprop_v1', status: 'Pago', mesReferencia: '05/2026', valorAluguel: 5000, valorRecebido: 5000, taxaAdministracao: 500 },
    ],
  });

  const loteV1 = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: PARAMS_2026,
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos,
    imoveis,
    proprietarios,
    metadados: { c_coprop_v1: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' } },
    agoraIso: '2026-12-21T09:00:00.000Z',
  });

  assert.equal(loteV1.status, 'PRONTO');
  assert.equal(loteV1.itensAvaliados.length, 1);
  assert.equal(loteV1.itensAvaliados[0].percentualCota, 100);
  assert.equal(loteV1.itensAvaliados[0].locadorDoc, CPF_LOCADOR_TESTE);
  assert.equal(loteV1.itensAvaliados[0].totais.rendimentoBruto, 5000);
  assert.ok(loteV1.arquivos.decConteudo?.includes('T9000000100000010000000'));
  assert.ok(loteV1.arquivos.csvConferencia.includes('LocadorDoc;PercentualCota'));
});

test('DIMOB_2026_V2 rateio por 2 e 3 locadores: resíduo de centavos no principal, paridade .DEC x IR, T9 e hash', () => {
  const cpfCo1 = gerarCpfTeste('234567890');
  const cpfCo2 = gerarCpfTeste('345678901');

  // Teste unitário direto de centavos (2 e 3 partes)
  assert.deepEqual(
    ratearCentavosPorCotas(100.01, [
      { proprietarioId: 'p1', basisPoints: 5000, isPrincipal: true },
      { proprietarioId: 'p2', basisPoints: 5000, isPrincipal: false },
    ]),
    [5001, 5000]
  );
  assert.deepEqual(
    ratearCentavosPorCotas(100.01, [
      { proprietarioId: 'p1', basisPoints: 3334, isPrincipal: true },
      { proprietarioId: 'p2', basisPoints: 3333, isPrincipal: false },
      { proprietarioId: 'p3', basisPoints: 3333, isPrincipal: false },
    ]),
    [3335, 3333, 3333]
  );

  // Cenário completo 3 locadores (33,34% principal / 33,33% / 33,33%) + 1 contrato com 1 locador (retrocompatível)
  const contratos = [
    {
      id: 'c_tri',
      codigo: 'CT-3002',
      proprietarioId: 'p1',
      coProprietariosIds: ['p2', 'p3'],
      inquilinoId: 'i1',
      imovelId: 'im1',
      dataInicio: '2026-01-01',
    },
    {
      id: 'c_solo',
      codigo: 'CT-3003',
      proprietarioId: 'p1',
      inquilinoId: 'i1',
      imovelId: 'im1',
      dataInicio: '2026-01-01',
    },
  ];
  const proprietarios = [
    { id: 'p1', nome: 'Locador Principal', documento: CPF_LOCADOR_TESTE },
    { id: 'p2', nome: 'Coproprietario Dois', documento: cpfCo1 },
    { id: 'p3', nome: 'Coproprietario Tres', documento: cpfCo2 },
  ];
  const inquilinos = [{ id: 'i1', nome: 'Inquilino Teste', documento: CPF_LOCATARIO_TESTE }];
  const imoveis = [{ id: 'im1', codigo: 'IM-31', endereco: 'Rua V2, 100 - Sao Paulo / SP', cep: '01001000' }];

  const { contratosConsolidados, pendenciasRevisao } = calcularDimobAdministracao({
    anoBase: 2026,
    contratos,
    proprietarios,
    inquilinos,
    imoveis,
    repasses: [
      {
        id: 'r_tri',
        contratoId: 'c_tri',
        status: 'Pago',
        mesReferencia: '06/2026',
        valorAluguel: 10000.01,
        valorRecebido: 5792.78,
        taxaAdministracao: 1000.01,
        itensAdicionais: [
          { id: 'i_irrf', descricao: 'IRRF', valor: 4207.23, tipo: 'nenhum', paraDimob: true, naturezaDimob: 'irrf_retido' },
        ],
      },
      {
        id: 'r_solo',
        contratoId: 'c_solo',
        status: 'Pago',
        mesReferencia: '06/2026',
        valorAluguel: 2000,
        valorRecebido: 2000,
        taxaAdministracao: 200,
      },
    ],
  });

  const metadados: Record<string, DimobMetadadoOperacao> = {
    c_tri: {
      codigoMunicipioTom: '7107',
      uf: 'SP',
      cidade: 'Sao Paulo',
      rateioLocadores: [
        { proprietarioId: 'p1', percentual: 33.34 },
        { proprietarioId: 'p2', percentual: 33.33 },
        { proprietarioId: 'p3', percentual: 33.33 },
      ],
    },
    c_solo: {
      codigoMunicipioTom: '7107',
      uf: 'SP',
      cidade: 'Sao Paulo',
    },
  };

  // Mesmo helper usado pelo InformeIRProprietarioPDF
  const { contratosExpandidos, errosRateio } = expandirLocadoresDimob({
    contratosConsolidados,
    contratos,
    proprietarios,
    metadados,
  });
  assert.equal(errosRateio.length, 0);
  assert.equal(contratosExpandidos.length, 4); // 3 do c_tri + 1 do c_solo

  const triP1 = contratosExpandidos.find(e => e.contratoId === 'c_tri' && e.locadorId === 'p1')!;
  const triP2 = contratosExpandidos.find(e => e.contratoId === 'c_tri' && e.locadorId === 'p2')!;
  const triP3 = contratosExpandidos.find(e => e.contratoId === 'c_tri' && e.locadorId === 'p3')!;

  // 10000.01 -> 3334.01 (resíduo 0.01 no principal) + 3333.00 + 3333.00
  assert.equal(triP1.mesesDetalhados[6].rendimentoBruto, 3334.01);
  assert.equal(triP2.mesesDetalhados[6].rendimentoBruto, 3333.00);
  assert.equal(triP3.mesesDetalhados[6].rendimentoBruto, 3333.00);
  // 1000.01 -> 333.41 (resíduo 0.01 no principal) + 333.30 + 333.30
  assert.equal(triP1.mesesDetalhados[6].comissao, 333.41);
  assert.equal(triP2.mesesDetalhados[6].comissao, 333.30);
  assert.equal(triP3.mesesDetalhados[6].comissao, 333.30);
  // 4207.23 -> principal = 1402.70 (1402.69 + 0.01? vamos validar soma exata!)
  const somaIrrfCents =
    Math.round(triP1.mesesDetalhados[6].irrfRetido * 100) +
    Math.round(triP2.mesesDetalhados[6].irrfRetido * 100) +
    Math.round(triP3.mesesDetalhados[6].irrfRetido * 100);
  assert.equal(somaIrrfCents, 420723);

  const loteV2 = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: { ...PARAMS_2026, versaoRegra: 'DIMOB_2026_V2' },
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos,
    imoveis,
    proprietarios,
    metadados,
    agoraIso: '2026-12-21T09:00:00.000Z',
  });

  assert.equal(loteV2.status, 'PRONTO');
  assert.equal(loteV2.itensAvaliados.length, 4);
  assert.equal(loteV2.manifestoExterno.totaisAgregados.r02RendimentoBruto, 12000.01);
  assert.equal(loteV2.manifestoExterno.totaisAgregados.r02Comissao, 1200.01);
  assert.equal(loteV2.manifestoExterno.totaisAgregados.r02Irrf, 4207.23);

  // Paridade exata .DEC x InformeIR (expandirLocadoresDimob) + sequencial + trailer T9
  const decLines = (loteV2.arquivos.decConteudo || '').split('\r\n');
  const r02Lines = decLines.filter(l => l.startsWith('R02'));
  assert.equal(r02Lines.length, 4);
  assert.ok(r02Lines[0].includes(`0000001${CPF_LOCADOR_TESTE}`));
  assert.ok(r02Lines[1].includes(`0000002${cpfCo1}`));
  assert.ok(r02Lines[2].includes(`0000003${cpfCo2}`));
  assert.ok(r02Lines[3].includes(`0000004${CPF_LOCADOR_TESTE}`));
  assert.ok(r02Lines[0].includes('00000000333401'));
  assert.ok(r02Lines[1].includes('00000000333300'));
  assert.ok(r02Lines[2].includes('00000000333300'));
  assert.ok(decLines.some(l => l === 'T9000000100000040000000'));

  // CSV contém LocadorDoc e PercentualCota de cada linha
  assert.ok(loteV2.arquivos.csvConferencia.includes(`${CPF_LOCADOR_TESTE};33,34`));
  assert.ok(loteV2.arquivos.csvConferencia.includes(`${cpfCo1};33,33`));
  assert.ok(loteV2.arquivos.csvConferencia.includes(`${cpfCo2};33,33`));
  assert.ok(loteV2.arquivos.csvConferencia.includes(`${CPF_LOCADOR_TESTE};100,00`));

  // Hash muda quando o rateio muda
  const loteV2OutroRateio = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: { ...PARAMS_2026, versaoRegra: 'DIMOB_2026_V2' },
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos,
    imoveis,
    proprietarios,
    metadados: {
      ...metadados,
      c_tri: {
        ...metadados.c_tri,
        rateioLocadores: [
          { proprietarioId: 'p1', percentual: 50 },
          { proprietarioId: 'p2', percentual: 25 },
          { proprietarioId: 'p3', percentual: 25 },
        ],
      },
    },
    agoraIso: '2026-12-21T09:00:00.000Z',
  });
  assert.notEqual(loteV2.manifestoExterno.hashIntegridade, loteV2OutroRateio.manifestoExterno.hashIntegridade);
});

test('DIMOB_2026_V2 bloqueios: soma != 100%, cotista sem percentual, duplicidade e CPF invalido', () => {
  const cpfCo = gerarCpfTeste('234567890');
  const contratos = [
    {
      id: 'c_err',
      codigo: 'CT-3004',
      proprietarioId: 'p1',
      coProprietariosIds: ['p2'],
      inquilinoId: 'i1',
      imovelId: 'im1',
      dataInicio: '2026-01-01',
    },
  ];
  const proprietarios = [
    { id: 'p1', nome: 'Principal', documento: CPF_LOCADOR_TESTE },
    { id: 'p2', nome: 'Cotista Dois', documento: cpfCo },
  ];
  const inquilinos = [{ id: 'i1', nome: 'Locatario', documento: CPF_LOCATARIO_TESTE }];
  const imoveis = [{ id: 'im1', codigo: 'IM-32', endereco: 'Rua Err, 10 - Sao Paulo / SP', cep: '01001000' }];

  const { contratosConsolidados, pendenciasRevisao } = calcularDimobAdministracao({
    anoBase: 2026,
    contratos,
    proprietarios,
    inquilinos,
    imoveis,
    repasses: [
      { id: 'r_err', contratoId: 'c_err', status: 'Pago', mesReferencia: '04/2026', valorAluguel: 3000, valorRecebido: 3000, taxaAdministracao: 300 },
    ],
  });

  // 1. Sem rateioLocadores -> RATEIO_LOCADORES_PENDENTE (proibe 50/50 automático)
  const semRateio = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: { ...PARAMS_2026, versaoRegra: 'DIMOB_2026_V2' },
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos,
    imoveis,
    proprietarios,
    metadados: { c_err: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' } },
  });
  assert.equal(semRateio.status, 'BLOQUEADO');
  assert.equal(semRateio.arquivos.decConteudo, undefined);
  assert.ok(semRateio.validacao.bloqueios.some(b => b.codigo === 'RATEIO_LOCADORES_PENDENTE'));

  // 2. Soma != 100% -> RATEIO_SOMA_INVALIDA
  const somaInvalida = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: { ...PARAMS_2026, versaoRegra: 'DIMOB_2026_V2' },
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos,
    imoveis,
    proprietarios,
    metadados: {
      c_err: {
        codigoMunicipioTom: '7107',
        uf: 'SP',
        cidade: 'Sao Paulo',
        rateioLocadores: [
          { proprietarioId: 'p1', percentual: 60 },
          { proprietarioId: 'p2', percentual: 39.99 },
        ],
      },
    },
  });
  assert.equal(somaInvalida.status, 'BLOQUEADO');
  assert.ok(somaInvalida.validacao.bloqueios.some(b => b.codigo === 'RATEIO_SOMA_INVALIDA'));

  // 3. Cotista duplicado -> RATEIO_DUPLICADO
  const duplicado = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: { ...PARAMS_2026, versaoRegra: 'DIMOB_2026_V2' },
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos,
    imoveis,
    proprietarios,
    metadados: {
      c_err: {
        codigoMunicipioTom: '7107',
        uf: 'SP',
        cidade: 'Sao Paulo',
        rateioLocadores: [
          { proprietarioId: 'p1', percentual: 50 },
          { proprietarioId: 'p1', percentual: 50 },
        ],
      },
    },
  });
  assert.equal(duplicado.status, 'BLOQUEADO');
  assert.ok(duplicado.validacao.bloqueios.some(b => b.codigo === 'RATEIO_DUPLICADO'));

  // 4. CPF inválido no coproprietário -> R02_LOCADOR_DOC_INVALIDO
  const docInvalido = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: { ...PARAMS_2026, versaoRegra: 'DIMOB_2026_V2' },
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos,
    imoveis,
    proprietarios: [
      { id: 'p1', nome: 'Principal', documento: CPF_LOCADOR_TESTE },
      { id: 'p2', nome: 'Cotista Invalido', documento: '000.000.000-00' },
    ],
    metadados: {
      c_err: {
        codigoMunicipioTom: '7107',
        uf: 'SP',
        cidade: 'Sao Paulo',
        rateioLocadores: [
          { proprietarioId: 'p1', percentual: 60 },
          { proprietarioId: 'p2', percentual: 40 },
        ],
      },
    },
  });
  assert.equal(docInvalido.status, 'BLOQUEADO');
  assert.ok(docInvalido.validacao.bloqueios.some(b => b.codigo === 'R02_LOCADOR_DOC_INVALIDO'));
});

test('DEC 6 chars: CT-0030..CT-0039 nao colidem e colisao residual bloqueia explicitamente', () => {
  const contratos = [
    { id: 'c30', codigo: 'CT-0030', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-01' },
    { id: 'c31', codigo: 'CT-0031', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-01' },
  ];
  const proprietarios = [{ id: 'p1', nome: 'Locador Unico', documento: CPF_LOCADOR_TESTE }];
  const inquilinos = [{ id: 'i1', nome: 'Locatario Unico', documento: CPF_LOCATARIO_TESTE }];
  const imoveis = [{ id: 'im1', codigo: 'IM-1', endereco: 'Rua Teste, 1 - Sao Paulo / SP', cep: '01001000' }];

  const { contratosConsolidados, pendenciasRevisao } = calcularDimobAdministracao({
    anoBase: 2026,
    contratos,
    proprietarios,
    inquilinos,
    imoveis,
    repasses: [
      { id: 'r30', contratoId: 'c30', status: 'Pago', mesReferencia: '01/2026', valorAluguel: 1500, valorRecebido: 1500, taxaAdministracao: 150 },
      { id: 'r31', contratoId: 'c31', status: 'Pago', mesReferencia: '01/2026', valorAluguel: 1800, valorRecebido: 1800, taxaAdministracao: 180 },
    ],
  });

  const loteDistinto = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: PARAMS_2026,
    contratosAdministrados: contratosConsolidados,
    pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos,
    imoveis,
    proprietarios,
    metadados: {
      c30: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' },
      c31: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' },
    },
  });

  assert.equal(loteDistinto.status, 'PRONTO');
  assert.ok(loteDistinto.arquivos.decConteudo?.includes('CT003001012026'));
  assert.ok(loteDistinto.arquivos.decConteudo?.includes('CT003101012026'));

  // Colisão residual entre dois contratos distintos deve bloquear explicitamente
  const contratosColisao = [
    { id: 'ca', codigo: 'ABCDEF-X', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-01' },
    { id: 'cb', codigo: 'ABCDEF-Y', proprietarioId: 'p1', inquilinoId: 'i1', imovelId: 'im1', dataInicio: '2026-01-01' },
  ];
  const calcColisao = calcularDimobAdministracao({
    anoBase: 2026,
    contratos: contratosColisao,
    proprietarios,
    inquilinos,
    imoveis,
    repasses: [
      { id: 'ra', contratoId: 'ca', status: 'Pago', mesReferencia: '01/2026', valorAluguel: 1500, valorRecebido: 1500, taxaAdministracao: 150 },
      { id: 'rb', contratoId: 'cb', status: 'Pago', mesReferencia: '01/2026', valorAluguel: 1800, valorRecebido: 1800, taxaAdministracao: 180 },
    ],
  });

  const loteColisao = gerarLoteExportacaoDimob({
    declarantePermanente: DECLARANTE_FICTICIO,
    parametrosExercicio: PARAMS_2026,
    contratosAdministrados: calcColisao.contratosConsolidados,
    pendenciasRevisao: calcColisao.pendenciasRevisao,
    transacoesIntermediacao: [],
    contratos: contratosColisao,
    imoveis,
    proprietarios,
    metadados: {
      ca: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' },
      cb: { codigoMunicipioTom: '7107', uf: 'SP', cidade: 'Sao Paulo' },
    },
  });

  assert.equal(loteColisao.status, 'BLOQUEADO');
  assert.equal(loteColisao.arquivos.decConteudo, undefined);
  assert.ok(loteColisao.validacao.bloqueios.some(b => b.codigo === 'R02_CODIGO_DEC_COLISAO'));
});

