export type NaturezaDimobItem = 'comissao' | 'irrf_retido' | 'rendimento_bruto' | 'encargo_neutro';

export interface DimobMesValores {
  mes: number; // 1..12
  mesReferencia: string; // "01/2026" .. "12/2026"
  rendimentoBruto: number;
  irrfRetido: number;
  comissao: number;
  origensIds: string[];
}

export interface DimobContratoConsolidado {
  contratoId: string;
  contratoCodigo: string;
  proprietarioNome: string;
  proprietarioDocumento: string;
  proprietarioTipoPessoa?: 'PF' | 'PJ';
  inquilinoNome: string;
  inquilinoDocumento: string;
  imovelCodigo?: string;
  imovelEndereco?: string;
  totalRendimento: number;
  totalIrrf: number;
  totalComissao: number;
  mesesDetalhados: Record<number, DimobMesValores>;
  meses: any[];
}

export type DimobPendenciaTipo =
  | 'VALOR_ALUGUEL_ZERADO'
  | 'ALUGUEL_PROPORCIONAL_NAO_CLASSIFICADO'
  | 'IRRF_LEGADO_PENDENTE'
  | 'POSSIVEL_DUPLICIDADE_MES';

export interface DimobPendenciaRevisao {
  tipo: DimobPendenciaTipo;
  contratoId: string;
  contratoCodigo: string;
  repasseId?: string;
  mesReferencia: string;
  valorReferencia: number;
  descricaoItem?: string;
  motivo: string;
}

export interface DimobIntermediacaoCalcItem {
  id: string;
  tipo: 'venda' | 'locacao_sem_adm';
  dataTransacao: string;
  imovelCodigo?: string;
  imovelEndereco: string;
  imovelMatriculaCib?: string;
  proprietarioNome: string;
  proprietarioDocumento: string;
  clienteNome: string;
  clienteDocumento: string;
  valorOperacao: number;
  comissaoRecebidaAno: number;
  qtdParcelasRecebidasAno: number;
  qtdParcelasTotais: number;
  repassesParceirosPagosAno: number;
}

const round2 = (value: number): number => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

export const isDescricaoIrrf = (desc?: string): boolean =>
  /\birrf\b|imposto\s+de\s+renda/i.test(desc || '');

export const isDescricaoAluguelProporcional = (desc?: string): boolean => {
  const text = (desc || '').trim();
  if (!text) return false;
  const hasExplicitRentWord = /\b(aluguel|aluguer|loca[çc][aã]o|pro[- ]?rata)\b/i.test(text);
  if (hasExplicitRentWord) return true;
  const hasProporcionalWord = /\bproporcional\b/i.test(text);
  const isEncargoComum = /\b(condom[íi]nio|iptu|taxa|seguro|multa|[áa]gua|luz|energia|g[áa]s)\b/i.test(text);
  return hasProporcionalWord && !isEncargoComum;
};

export const parseMesAnoReferencia = (
  mesRef?: string
): { mes: number; ano: number; mesReferencia: string } | null => {
  if (!mesRef || typeof mesRef !== 'string') return null;
  const parts = mesRef.trim().split('/');
  if (parts.length !== 2) return null;
  const mes = Number(parts[0]);
  const ano = Number(parts[1]);
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) return null;
  if (!Number.isInteger(ano) || ano < 1900 || ano > 2999) return null;
  return {
    mes,
    ano,
    mesReferencia: `${String(mes).padStart(2, '0')}/${ano}`,
  };
};

export const getYearFromDateStr = (dateStr?: string): number | null => {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const clean = dateStr.split('T')[0].trim();
  const dashParts = clean.split('-');
  if (dashParts.length >= 1 && /^\d{4}$/.test(dashParts[0])) {
    return Number(dashParts[0]);
  }
  const slashParts = clean.split('/');
  const lastPart = slashParts[slashParts.length - 1];
  if (/^\d{4}$/.test(lastPart)) {
    return Number(lastPart);
  }
  return null;
};

const criarMatrizMensalVazia = (anoBase: number): Record<number, DimobMesValores> => {
  const matriz: Record<number, DimobMesValores> = {};
  for (let mes = 1; mes <= 12; mes += 1) {
    matriz[mes] = {
      mes,
      mesReferencia: `${String(mes).padStart(2, '0')}/${anoBase}`,
      rendimentoBruto: 0,
      irrfRetido: 0,
      comissao: 0,
      origensIds: [],
    };
  }
  return matriz;
};

export function calcularDimobAdministracao(params: {
  repasses: any[];
  contratos: any[];
  proprietarios: any[];
  inquilinos: any[];
  imoveis?: any[];
  anoBase: number;
}): {
  contratosConsolidados: DimobContratoConsolidado[];
  pendenciasRevisao: DimobPendenciaRevisao[];
} {
  const { repasses, contratos, proprietarios, inquilinos, imoveis = [], anoBase } = params;

  const porContrato: Record<string, DimobContratoConsolidado> = {};
  const pendenciasRevisao: DimobPendenciaRevisao[] = [];

  const seenDocIds = new Set<string>();
  const seenCobrancaKeys = new Set<string>();
  const seenPrincipalMesKeys = new Set<string>();

  // Pré-varredura independente da ordem do Firestore: identifica competências com repasse principal pago e valorAluguel > 0
  const principalComAluguelMesKeys = new Set<string>();
  (repasses || []).forEach((r: any) => {
    if (!r || r.status !== 'Pago') return;
    if (r.isDevolucaoInquilino === true || r.beneficiarioTipo === 'inquilino') return;
    if (r.isComplementar) return;
    if (Number(r.valorAluguel || 0) <= 0) return;

    const parsedMes = parseMesAnoReferencia(r.mesReferencia);
    if (!parsedMes || parsedMes.ano !== anoBase) return;

    const contrato = contratos.find(c => c.id === r.contratoId);
    const proprietario = proprietarios.find(p => p.id === contrato?.proprietarioId);
    const inquilino = inquilinos.find(i => i.id === contrato?.inquilinoId);
    if (!contrato || !proprietario || !inquilino) return;

    principalComAluguelMesKeys.add(`${r.contratoId}::${parsedMes.mesReferencia}`);
  });

  (repasses || []).forEach((r: any) => {
    if (!r || r.status !== 'Pago') return;

    // Devoluções de caução ao inquilino nunca são rendimento de locação ao locador
    if (r.isDevolucaoInquilino === true || r.beneficiarioTipo === 'inquilino') {
      return;
    }

    const parsedMes = parseMesAnoReferencia(r.mesReferencia);
    if (!parsedMes || parsedMes.ano !== anoBase) return;

    const contrato = contratos.find(c => c.id === r.contratoId);
    const proprietario = proprietarios.find(p => p.id === contrato?.proprietarioId);
    const inquilino = inquilinos.find(i => i.id === contrato?.inquilinoId);

    // Ignora registros órfãos sem contrato, proprietário ou inquilino válidos
    if (!contrato || !proprietario || !inquilino) {
      return;
    }

    // Deduplicação 1: documento único por ID
    const docId = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : '';
    if (docId) {
      if (seenDocIds.has(docId)) return;
      seenDocIds.add(docId);
    }

    const contratoCodigo = contrato.codigo || 'N/A';

    // Deduplicação 2: mesma cobrancaId no mesmo contrato e mês
    const cobrancaId = typeof r.cobrancaId === 'string' && r.cobrancaId.trim() ? r.cobrancaId.trim() : '';
    if (cobrancaId) {
      const cobKey = `${r.contratoId}::${parsedMes.mesReferencia}::cobranca:${cobrancaId}`;
      if (seenCobrancaKeys.has(cobKey)) {
        pendenciasRevisao.push({
          tipo: 'POSSIVEL_DUPLICIDADE_MES',
          contratoId: r.contratoId,
          contratoCodigo,
          repasseId: docId || undefined,
          mesReferencia: parsedMes.mesReferencia,
          valorReferencia: round2(Number(r.valorAluguel || r.valorRecebido || 0)),
          motivo:
            'Repasse duplicado apontando para a mesma cobrança neste contrato/mês; o registro excedente foi ignorado na soma.',
        });
        return;
      }
      seenCobrancaKeys.add(cobKey);
    }

    // Deduplicação 3: dois repasses principais (!isComplementar) no mesmo contratoId + mesReferencia
    if (!r.isComplementar) {
      const principalKey = `${r.contratoId}::${parsedMes.mesReferencia}::rendimento_base::principal`;
      if (seenPrincipalMesKeys.has(principalKey)) {
        pendenciasRevisao.push({
          tipo: 'POSSIVEL_DUPLICIDADE_MES',
          contratoId: r.contratoId,
          contratoCodigo,
          repasseId: docId || undefined,
          mesReferencia: parsedMes.mesReferencia,
          valorReferencia: round2(Number(r.valorAluguel || r.valorRecebido || 0)),
          motivo:
            'Mais de um repasse principal pago encontrado para o mesmo contrato e mês de referência; registro adicional bloqueado para evitar dupla contagem.',
        });
        return;
      }
      seenPrincipalMesKeys.add(principalKey);
    }

    if (!porContrato[r.contratoId]) {
      const imovel = imoveis.find(im => im.id === contrato.imovelId);
      porContrato[r.contratoId] = {
        contratoId: r.contratoId,
        contratoCodigo,
        proprietarioNome: proprietario.nome || 'N/A',
        proprietarioDocumento: proprietario.documento || 'N/I',
        proprietarioTipoPessoa: proprietario.tipoPessoa,
        inquilinoNome: inquilino.nome || 'N/A',
        inquilinoDocumento: inquilino.documento || 'N/I',
        imovelCodigo: imovel?.codigo,
        imovelEndereco: imovel?.endereco,
        totalRendimento: 0,
        totalIrrf: 0,
        totalComissao: 0,
        mesesDetalhados: criarMatrizMensalVazia(anoBase),
        meses: [],
      };
    }

    // Regra estrita: elimina fallback cego para r.valorRecebido
    const aluguelBase = Number(r.valorAluguel || 0);
    let rendimentoRepasse = aluguelBase;
    let comissaoRepasse = Number(r.taxaAdministracao || 0);
    let irrfRepasse = 0;

    let temItemRendimentoBruto = false;
    const candidatosProporcionais: Array<{ descricao: string; valor: number }> = [];

    if (Array.isArray(r.itensAdicionais)) {
      r.itensAdicionais.forEach((item: any) => {
        if (!item) return;
        const valorItem = Number(item.valor || 0);
        const natRaw = typeof item.naturezaDimob === 'string' ? item.naturezaDimob.trim() : undefined;
        const nat = (natRaw || undefined) as NaturezaDimobItem | undefined;
        const isMarcadoDimob =
          item.paraDimob === true ||
          item.paraDimob === 'true' ||
          (item.paraDimob === undefined && Boolean(nat));

        if (isMarcadoDimob) {
          if (nat === 'irrf_retido') {
            irrfRepasse += valorItem;
          } else if (nat === 'rendimento_bruto') {
            rendimentoRepasse += valorItem;
            if (valorItem > 0) {
              temItemRendimentoBruto = true;
              if (aluguelBase > 0) {
                pendenciasRevisao.push({
                  tipo: 'POSSIVEL_DUPLICIDADE_MES',
                  contratoId: r.contratoId,
                  contratoCodigo,
                  repasseId: docId || undefined,
                  mesReferencia: parsedMes.mesReferencia,
                  valorReferencia: round2(valorItem),
                  descricaoItem: item.descricao || 'Item classificado como Rendimento Bruto',
                  motivo: `Possível duplicidade de Rendimento Bruto: este repasse já possui valorAluguel (${aluguelBase.toFixed(2)}) e também um item marcado como DIMOB > Rendimento Bruto (${round2(valorItem).toFixed(2)}). Se for repasse líquido/encargo, reclassifique em Financeiro > Repasses.`,
                });
              }
            }
          } else if (nat === 'encargo_neutro') {
            // Ignorado propositalmente nos totais fiscais da DIMOB
          } else if (nat === 'comissao') {
            comissaoRepasse += valorItem;
          } else {
            // Legado sem naturezaDimob explícita
            if (isDescricaoIrrf(item.descricao)) {
              pendenciasRevisao.push({
                tipo: 'IRRF_LEGADO_PENDENTE',
                contratoId: r.contratoId,
                contratoCodigo,
                repasseId: docId || undefined,
                mesReferencia: parsedMes.mesReferencia,
                valorReferencia: round2(valorItem),
                descricaoItem: item.descricao || 'IRRF sem descrição',
                motivo:
                  'Item legado de IRRF marcado para DIMOB sem natureza fiscal explícita (não somado em comissão). Classifique como "IRRF Retido na Fonte" em Financeiro > Repasses.',
              });
            } else {
              comissaoRepasse += valorItem;
            }
          }
          return;
        }

        // Itens não marcados para DIMOB que aparentam ser aluguel proporcional quando valorAluguel <= 0
        if (aluguelBase <= 0 && valorItem > 0 && isDescricaoAluguelProporcional(item.descricao)) {
          candidatosProporcionais.push({
            descricao: item.descricao || 'Aluguel proporcional',
            valor: valorItem,
          });
        }
      });
    }

    // Diagnóstico para repasses com valorAluguel === 0 (ex.: complementares/proporcionais como CT-0027)
    if (aluguelBase <= 0) {
      if (candidatosProporcionais.length > 0) {
        candidatosProporcionais.forEach(cand => {
          pendenciasRevisao.push({
            tipo: 'ALUGUEL_PROPORCIONAL_NAO_CLASSIFICADO',
            contratoId: r.contratoId,
            contratoCodigo,
            repasseId: docId || undefined,
            mesReferencia: parsedMes.mesReferencia,
            valorReferencia: round2(cand.valor),
            descricaoItem: cand.descricao,
            motivo:
              'Repasse com valorAluguel zerado possui item com descrição de aluguel/pro-rata não marcado como Rendimento Bruto. Classifique em Financeiro > Repasses (DIMOB > Rendimento Bruto) se compuser a locação tributável.',
          });
        });
      } else {
        const possuiPrincipalComAluguelNoMes =
          r.isComplementar === true &&
          principalComAluguelMesKeys.has(`${r.contratoId}::${parsedMes.mesReferencia}`);

        if (
          Number(r.valorRecebido || 0) > 0 &&
          !temItemRendimentoBruto &&
          !possuiPrincipalComAluguelNoMes
        ) {
          pendenciasRevisao.push({
            tipo: 'VALOR_ALUGUEL_ZERADO',
            contratoId: r.contratoId,
            contratoCodigo,
            repasseId: docId || undefined,
            mesReferencia: parsedMes.mesReferencia,
            valorReferencia: round2(Number(r.valorRecebido || 0)),
            motivo:
              'Repasse pago com valorAluguel zerado; o valorRecebido não foi somado automaticamente para evitar inclusão de condomínio/IPTU/encargos. Revise em Financeiro > Repasses se houver aluguel proporcional a classificar.',
          });
        }
      }
    }

    const bucketMes = porContrato[r.contratoId].mesesDetalhados[parsedMes.mes];
    bucketMes.rendimentoBruto = round2(bucketMes.rendimentoBruto + rendimentoRepasse);
    bucketMes.irrfRetido = round2(bucketMes.irrfRetido + irrfRepasse);
    bucketMes.comissao = round2(bucketMes.comissao + comissaoRepasse);
    if (docId) {
      bucketMes.origensIds.push(docId);
    }

    porContrato[r.contratoId].meses.push(r);
  });

  // Garante fechamento exato: soma dos 12 meses === totais anuais do contrato
  const contratosConsolidados = Object.values(porContrato).map(contratoItem => {
    let totalRendimento = 0;
    let totalIrrf = 0;
    let totalComissao = 0;

    for (let mes = 1; mes <= 12; mes += 1) {
      const m = contratoItem.mesesDetalhados[mes];
      totalRendimento = round2(totalRendimento + m.rendimentoBruto);
      totalIrrf = round2(totalIrrf + m.irrfRetido);
      totalComissao = round2(totalComissao + m.comissao);
    }

    return {
      ...contratoItem,
      totalRendimento,
      totalIrrf,
      totalComissao,
    };
  });

  contratosConsolidados.sort((a, b) =>
    String(a.contratoCodigo || '').localeCompare(String(b.contratoCodigo || ''), 'pt-BR')
  );

  return {
    contratosConsolidados,
    pendenciasRevisao,
  };
}

export function calcularDimobIntermediacoes(params: {
  transacoes: any[];
  imoveis: any[];
  proprietarios: any[];
  inquilinos: any[];
  anoBase: number;
}): DimobIntermediacaoCalcItem[] {
  const { transacoes, imoveis, proprietarios, inquilinos, anoBase } = params;
  const seenIds = new Set<string>();
  const itensInt: DimobIntermediacaoCalcItem[] = [];

  (transacoes || []).forEach((t: any) => {
    if (!t) return;
    const docId = typeof t.id === 'string' ? t.id : '';
    if (docId) {
      if (seenIds.has(docId)) return;
      seenIds.add(docId);
    }

    if (t.estagio !== 'fechado') return;
    if (t.tipo !== 'venda' && t.tipo !== 'locacao_sem_adm') return;

    const parcelas: any[] = Array.isArray(t.parcelas) ? t.parcelas : [];
    const parcelasRecebidasAno = parcelas.filter(p => {
      if (p?.status !== 'Recebido') return false;
      const anoEfetivo = getYearFromDateStr(p.dataRecebimento || p.dataVencimento || t.dataTransacao);
      return anoEfetivo === anoBase;
    });

    if (parcelasRecebidasAno.length === 0) return;

    const comissaoRecebidaAno = round2(
      parcelasRecebidasAno.reduce((acc, p) => acc + Number(p?.valor || 0), 0)
    );

    const repassesParceiros: any[] = Array.isArray(t.repassesParceiros) ? t.repassesParceiros : [];
    const repassesParceirosPagosAno = round2(
      repassesParceiros.reduce((acc, r) => {
        if (r?.status !== 'Pago') return acc;
        const parcelaVinc = r.parcelaId ? parcelas.find(p => p.id === r.parcelaId) : null;
        const anoRep = getYearFromDateStr(
          r.dataRepasse || parcelaVinc?.dataRecebimento || t.dataTransacao
        );
        return anoRep === anoBase ? acc + Number(r?.valorRepasse || 0) : acc;
      }, 0)
    );

    const imovelRef = t.imovelId ? imoveis.find(im => im.id === t.imovelId) : null;
    const propRef = t.proprietarioId ? proprietarios.find(p => p.id === t.proprietarioId) : null;
    const cliRef = t.clienteId ? inquilinos.find(i => i.id === t.clienteId) : null;

    itensInt.push({
      id: docId,
      tipo: t.tipo,
      dataTransacao: t.dataTransacao || '',
      imovelCodigo: t.imovelCodigo || imovelRef?.codigo || '',
      imovelEndereco: t.imovelEndereco || imovelRef?.endereco || 'Imóvel não informado',
      imovelMatriculaCib: t.imovelMatriculaCib || '',
      proprietarioNome: t.proprietarioNome || propRef?.nome || 'N/I',
      proprietarioDocumento: t.proprietarioDocumento || propRef?.documento || 'N/I',
      clienteNome: t.clienteNome || cliRef?.nome || 'N/I',
      clienteDocumento: t.clienteDocumento || cliRef?.documento || 'N/I',
      valorOperacao: round2(Number(t.valorOperacao || 0)),
      comissaoRecebidaAno,
      qtdParcelasRecebidasAno: parcelasRecebidasAno.length,
      qtdParcelasTotais: parcelas.length || parcelasRecebidasAno.length,
      repassesParceirosPagosAno,
    });
  });

  itensInt.sort((a, b) => String(a.dataTransacao || '').localeCompare(String(b.dataTransacao || '')));
  return itensInt;
}
