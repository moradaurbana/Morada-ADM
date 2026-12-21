import type {
  DimobContratoConsolidado,
  DimobMesValores,
} from './dimobCalculator';

export interface DimobRateioLocadorConfig {
  proprietarioId: string;
  percentual: number; // Percentual de 0.01 a 100 (máximo 2 casas decimais = basis points)
}

export interface DimobContratoLocadorExpandido extends DimobContratoConsolidado {
  locadorId: string;
  percentualCota: number; // 0..100
  basisPointsCota: number; // 0..10000
  isLocadorPrincipal: boolean;
}

export type DimobRateioErroCodigo =
  | 'RATEIO_LOCADORES_PENDENTE'
  | 'RATEIO_PERCENTUAL_INVALIDO'
  | 'RATEIO_SOMA_INVALIDA'
  | 'RATEIO_DUPLICADO'
  | 'RATEIO_LOCADOR_INEXISTENTE';

export interface DimobRateioErro {
  codigo: DimobRateioErroCodigo;
  contratoId: string;
  contratoCodigo: string;
  mensagem: string;
}

export const onlyDigits = (val?: string): string => String(val || '').replace(/\D/g, '');

export function validarCpf(raw?: string): boolean {
  const digits = onlyDigits(raw);
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  let soma = 0;
  for (let i = 0; i < 9; i += 1) {
    soma += Number(digits[i]) * (10 - i);
  }
  let resto = soma % 11;
  const dv1 = resto < 2 ? 0 : 11 - resto;
  if (Number(digits[9]) !== dv1) return false;

  soma = 0;
  for (let i = 0; i < 10; i += 1) {
    soma += Number(digits[i]) * (11 - i);
  }
  resto = soma % 11;
  const dv2 = resto < 2 ? 0 : 11 - resto;
  return Number(digits[10]) === dv2;
}

export function validarCnpj(raw?: string): boolean {
  const digits = onlyDigits(raw);
  if (digits.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(digits)) return false;

  const calcDv = (base: string, pesos: number[]) => {
    const soma = base
      .split('')
      .reduce((acc, ch, idx) => acc + Number(ch) * pesos[idx], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const dv1 = calcDv(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  if (Number(digits[12]) !== dv1) return false;

  const dv2 = calcDv(digits.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(digits[13]) === dv2;
}

export function validarCpfOuCnpj(raw?: string): {
  valido: boolean;
  tipo?: 'PF' | 'PJ';
  digits: string;
} {
  const digits = onlyDigits(raw);
  if (digits.length === 11) {
    return { valido: validarCpf(digits), tipo: 'PF', digits };
  }
  if (digits.length === 14) {
    return { valido: validarCnpj(digits), tipo: 'PJ', digits };
  }
  return { valido: false, digits };
}

const toCents = (value: number): number => Math.round(Number(value || 0) * 100);
const fromCents = (cents: number): number => (cents === 0 ? 0 : Math.round(cents) / 100);

export function percentualParaBasisPoints(percentual: number): number | null {
  const num = Number(percentual);
  if (!Number.isFinite(num) || num <= 0 || num > 100) return null;
  const scaled = num * 100;
  const rounded = Math.round(scaled);
  // Aceita ruído de ponto flutuante (ex.: 33.33 * 100), mas rejeita > 2 casas decimais
  if (Math.abs(scaled - rounded) > 1e-6) return null;
  if (rounded <= 0 || rounded > 10000) return null;
  return rounded;
}

/**
 * Divide um valor em reais usando centavos inteiros e basis points (soma = 10.000).
 * Qualquer resíduo de arredondamento é alocado de forma determinística no locador principal.
 */
export function ratearCentavosPorCotas(
  valorReais: number,
  cotas: Array<{ proprietarioId: string; basisPoints: number; isPrincipal: boolean }>
): number[] {
  if (cotas.length === 0) return [];
  if (cotas.length === 1) return [toCents(valorReais)];

  const totalCents = toCents(valorReais);
  const sign = totalCents < 0 ? -1 : 1;
  const absTotal = Math.abs(totalCents);

  const parcelasAbs = cotas.map(c => Math.floor((absTotal * c.basisPoints) / 10000));
  const somaFloors = parcelasAbs.reduce((acc, v) => acc + v, 0);
  const residuo = absTotal - somaFloors;

  if (residuo > 0) {
    const idxPrincipal = cotas.findIndex(c => c.isPrincipal);
    const targetIdx = idxPrincipal >= 0 ? idxPrincipal : 0;
    parcelasAbs[targetIdx] += residuo;
  }

  return parcelasAbs.map(v => (v === 0 ? 0 : sign * v));
}

function criarMatrizVaziaDe(base: DimobContratoConsolidado): Record<number, DimobMesValores> {
  const matriz: Record<number, DimobMesValores> = {};
  for (let m = 1; m <= 12; m += 1) {
    const orig = base.mesesDetalhados?.[m];
    matriz[m] = {
      mes: m,
      mesReferencia: orig?.mesReferencia || String(m).padStart(2, '0'),
      rendimentoBruto: 0,
      irrfRetido: 0,
      comissao: 0,
      origensIds: orig?.origensIds ? [...orig.origensIds] : [],
    };
  }
  return matriz;
}

/**
 * Expande contratos administrados por múltiplos locadores (DIMOB_2026_V2) de forma pura,
 * garantindo fonte única de rateio e centavos exatos entre .DEC/CSV e Demonstrativo de IR.
 *
 * Contratos com apenas 1 locador e sem rateio configurado retornam 100% inalterados.
 * Contratos com coProprietariosIds sem percentuais válidos emitem erro bloqueante
 * (RATEIO_LOCADORES_PENDENTE), nunca presumindo divisão automática (ex.: 50/50).
 */
export function expandirLocadoresDimob(params: {
  contratosConsolidados: DimobContratoConsolidado[];
  contratos?: any[];
  proprietarios?: any[];
  metadados?: Record<string, { rateioLocadores?: DimobRateioLocadorConfig[] }>;
}): {
  contratosExpandidos: DimobContratoLocadorExpandido[];
  errosRateio: DimobRateioErro[];
} {
  const {
    contratosConsolidados,
    contratos = [],
    proprietarios = [],
    metadados = {},
  } = params;

  const contratosExpandidos: DimobContratoLocadorExpandido[] = [];
  const errosRateio: DimobRateioErro[] = [];

  (contratosConsolidados || []).forEach(item => {
    const contratoRef = contratos.find(c => c.id === item.contratoId);
    const principalId = String(contratoRef?.proprietarioId || '').trim();
    const coPropIds: string[] = Array.isArray(contratoRef?.coProprietariosIds)
      ? Array.from(
          new Set(
            contratoRef.coProprietariosIds
              .map((id: any) => String(id || '').trim())
              .filter((id: string) => Boolean(id) && id !== principalId)
          )
        )
      : [];

    const rateioConfig = metadados[item.contratoId]?.rateioLocadores;
    const temRateioConfigurado = Array.isArray(rateioConfig) && rateioConfig.length > 0;

    // Retrocompatibilidade estrita: 1 locador e sem rateio configurado
    if (coPropIds.length === 0 && !temRateioConfigurado) {
      contratosExpandidos.push({
        ...item,
        locadorId: principalId || item.contratoId,
        percentualCota: 100,
        basisPointsCota: 10000,
        isLocadorPrincipal: true,
      });
      return;
    }

    const fallbackUnexpanded = () => {
      contratosExpandidos.push({
        ...item,
        locadorId: principalId || item.contratoId,
        percentualCota: 100,
        basisPointsCota: 10000,
        isLocadorPrincipal: true,
      });
    };

    // Contrato com coProprietários sem rateio explícito -> bloqueio obrigatório (proibido 50/50 automático)
    if (!temRateioConfigurado) {
      errosRateio.push({
        codigo: 'RATEIO_LOCADORES_PENDENTE',
        contratoId: item.contratoId,
        contratoCodigo: item.contratoCodigo,
        mensagem:
          'Contrato possui co-proprietários cadastrados sem percentuais de rateio configurados em rateioLocadores (proibida divisão automática 50/50).',
      });
      fallbackUnexpanded();
      return;
    }

    const errosContrato: DimobRateioErro[] = [];
    const seenIds = new Set<string>();
    const cotasValidadas: Array<{
      proprietarioId: string;
      basisPoints: number;
      percentual: number;
      isPrincipal: boolean;
      nome: string;
      documento: string;
      tipoPessoa?: 'PF' | 'PJ';
    }> = [];

    let somaBps = 0;

    (rateioConfig || []).forEach(entry => {
      const propId = String(entry?.proprietarioId || '').trim();
      if (!propId) {
        errosContrato.push({
          codigo: 'RATEIO_PERCENTUAL_INVALIDO',
          contratoId: item.contratoId,
          contratoCodigo: item.contratoCodigo,
          mensagem: 'Entrada de rateioLocadores sem proprietarioId válido.',
        });
        return;
      }

      if (seenIds.has(propId)) {
        errosContrato.push({
          codigo: 'RATEIO_DUPLICADO',
          contratoId: item.contratoId,
          contratoCodigo: item.contratoCodigo,
          mensagem: `Locador duplicado na configuração de rateio (${propId}).`,
        });
        return;
      }
      seenIds.add(propId);

      const bps = percentualParaBasisPoints(entry.percentual);
      if (bps === null) {
        errosContrato.push({
          codigo: 'RATEIO_PERCENTUAL_INVALIDO',
          contratoId: item.contratoId,
          contratoCodigo: item.contratoCodigo,
          mensagem: `Percentual inválido (${entry.percentual}) para o locador ${propId}. Informe valor > 0 e <= 100 com até 2 casas decimais.`,
        });
        return;
      }
      somaBps += bps;

      const propRef = proprietarios.find(p => p.id === propId);
      if (!propRef) {
        errosContrato.push({
          codigo: 'RATEIO_LOCADOR_INEXISTENTE',
          contratoId: item.contratoId,
          contratoCodigo: item.contratoCodigo,
          mensagem: `Locador ${propId} referenciado em rateioLocadores não foi encontrado no cadastro de proprietários.`,
        });
        return;
      }

      cotasValidadas.push({
        proprietarioId: propId,
        basisPoints: bps,
        percentual: bps / 100,
        isPrincipal: propId === principalId,
        nome: propRef.nome || 'N/A',
        documento: propRef.documento || 'N/I',
        tipoPessoa: propRef.tipoPessoa,
      });
    });

    // Verifica cobertura integral de principal + coProprietariosIds cadastrados no contrato
    const idsEsperados = Array.from(
      new Set([principalId, ...coPropIds].filter(Boolean))
    );
    const idsFaltantes = idsEsperados.filter(id => !seenIds.has(id));
    if (idsFaltantes.length > 0) {
      errosContrato.push({
        codigo: 'RATEIO_LOCADORES_PENDENTE',
        contratoId: item.contratoId,
        contratoCodigo: item.contratoCodigo,
        mensagem: `Faltam percentuais em rateioLocadores para participante(s) do contrato: ${idsFaltantes.join(', ')}.`,
      });
    }

    // Valida soma exata em basis points (10.000 bps = 100,00%)
    if (
      errosContrato.filter(
        e =>
          e.codigo === 'RATEIO_PERCENTUAL_INVALIDO' ||
          e.codigo === 'RATEIO_DUPLICADO'
      ).length === 0 &&
      somaBps !== 10000
    ) {
      errosContrato.push({
        codigo: 'RATEIO_SOMA_INVALIDA',
        contratoId: item.contratoId,
        contratoCodigo: item.contratoCodigo,
        mensagem: `Soma dos percentuais de rateio (${(somaBps / 100).toFixed(2)}%) difere de 100,00% (${somaBps} / 10000 basis points).`,
      });
    }

    if (errosContrato.length > 0) {
      errosRateio.push(...errosContrato);
      fallbackUnexpanded();
      return;
    }

    // Ordenação determinística: locador principal primeiro; mantém ordem relativa dos demais
    const cotasOrdenadas = [...cotasValidadas].sort((a, b) => {
      if (a.isPrincipal && !b.isPrincipal) return -1;
      if (!a.isPrincipal && b.isPrincipal) return 1;
      return 0;
    });

    if (!cotasOrdenadas.some(c => c.isPrincipal) && cotasOrdenadas.length > 0) {
      cotasOrdenadas[0].isPrincipal = true;
    }

    const matrizes = cotasOrdenadas.map(() => criarMatrizVaziaDe(item));
    const totaisRendCents = cotasOrdenadas.map(() => 0);
    const totaisIrrfCents = cotasOrdenadas.map(() => 0);
    const totaisComCents = cotasOrdenadas.map(() => 0);

    for (let m = 1; m <= 12; m += 1) {
      const cell = item.mesesDetalhados?.[m];
      const rendMesCents = ratearCentavosPorCotas(
        Number(cell?.rendimentoBruto || 0),
        cotasOrdenadas
      );
      const irrfMesCents = ratearCentavosPorCotas(
        Number(cell?.irrfRetido || 0),
        cotasOrdenadas
      );
      const comMesCents = ratearCentavosPorCotas(
        Number(cell?.comissao || 0),
        cotasOrdenadas
      );

      cotasOrdenadas.forEach((_, idx) => {
        matrizes[idx][m].rendimentoBruto = fromCents(rendMesCents[idx]);
        matrizes[idx][m].irrfRetido = fromCents(irrfMesCents[idx]);
        matrizes[idx][m].comissao = fromCents(comMesCents[idx]);

        totaisRendCents[idx] += rendMesCents[idx];
        totaisIrrfCents[idx] += irrfMesCents[idx];
        totaisComCents[idx] += comMesCents[idx];
      });
    }

    cotasOrdenadas.forEach((cota, idx) => {
      contratosExpandidos.push({
        ...item,
        locadorId: cota.proprietarioId,
        proprietarioNome: cota.nome,
        proprietarioDocumento: cota.documento,
        proprietarioTipoPessoa: cota.tipoPessoa,
        percentualCota: cota.percentual,
        basisPointsCota: cota.basisPoints,
        isLocadorPrincipal: cota.isPrincipal,
        totalRendimento: fromCents(totaisRendCents[idx]),
        totalIrrf: fromCents(totaisIrrfCents[idx]),
        totalComissao: fromCents(totaisComCents[idx]),
        mesesDetalhados: matrizes[idx],
      });
    });
  });

  return {
    contratosExpandidos,
    errosRateio,
  };
}
