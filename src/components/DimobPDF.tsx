import React from 'react';
import { Document, Page, Text as PdfText, View, StyleSheet, Image, type TextProps } from '@react-pdf/renderer';
import { LOGOS } from '../constants/images';
import type { DimobContratoConsolidado, DimobPendenciaRevisao } from '../lib/dimobCalculator';

const logo1Path = LOGOS.logo1;

const noHyphenation = (word: string) => [word];
const Text: React.FC<React.PropsWithChildren<TextProps>> = ({ hyphenationCallback, ...props }) => (
  <PdfText hyphenationCallback={hyphenationCallback || noHyphenation} {...props} />
);

export interface DimobIntermediacaoItem {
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

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

const formatDateBr = (dateStr?: string) => {
  if (!dateStr || typeof dateStr !== 'string') return '-';
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const styles = StyleSheet.create({
  page: {
    paddingTop: 34,
    paddingHorizontal: 28,
    paddingBottom: 55,
    fontFamily: 'Helvetica',
    fontSize: 9,
    color: '#334155',
    backgroundColor: '#ffffff',
  },
  coverPage: { padding: 0, backgroundColor: '#1E2732', position: 'relative' },
  coverImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.3, objectFit: 'cover' },
  coverOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#0a1118', opacity: 0.6 },
  coverContent: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, padding: 50 },
  coverHeader: { marginTop: 20 },
  coverHeaderLine: { width: 30, height: 2, backgroundColor: '#F47B20', marginBottom: 10 },
  coverBrand: { color: '#fff', fontSize: 14, fontWeight: 'bold', letterSpacing: 2 },
  coverSubBrand: { color: '#aaa', fontSize: 8, letterSpacing: 1, marginTop: 4 },
  coverMainText: { color: '#fff', fontSize: 28, fontWeight: 'bold', marginTop: 5, lineHeight: 1.1 },
  coverDocRef: { color: '#F47B20', fontSize: 10, fontWeight: 'bold', letterSpacing: 2, marginBottom: 10 },
  coverFooter: {
    position: 'absolute',
    bottom: 50,
    left: 50,
    right: 50,
    textAlign: 'center',
    color: '#999',
    fontSize: 8,
    borderTop: '1px solid #333',
    paddingTop: 15,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottom: '1px solid #e2e8f0',
    paddingBottom: 12,
    marginBottom: 18,
  },
  logo: { width: 75, height: 'auto', opacity: 0.9 },
  title: { fontSize: 15, fontWeight: 'bold', color: '#1E2732', letterSpacing: 0.5 },
  subtitle: { fontSize: 8.5, color: '#64748b', marginTop: 3 },
  section: { marginBottom: 18 },
  sectionTitle: {
    fontSize: 9.5,
    fontWeight: 'bold',
    color: '#F47B20',
    borderBottom: '1px solid #f1f5f9',
    paddingBottom: 4,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  row: { flexDirection: 'row', borderBottom: '1px solid #f1f5f9', paddingVertical: 5, alignItems: 'flex-start' },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderBottom: '1px solid #cbd5e1',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  // Colunas Seção 3 (Contratos Administrados - padrão sem IRRF)
  colCid: { width: '12%', paddingRight: 6 },
  colNome: { width: '30%', paddingRight: 8 },
  colDoc: { width: '24%', paddingRight: 8 },
  colVal: { width: '17%', textAlign: 'right', paddingRight: 6 },
  colCom: { width: '17%', textAlign: 'right' },
  // Colunas Seção 3 (Contratos Administrados - com coluna IRRF Retido)
  colCidIrrf: { width: '11%', paddingRight: 5 },
  colNomeIrrf: { width: '26%', paddingRight: 6 },
  colDocIrrf: { width: '22%', paddingRight: 6 },
  colValIrrf: { width: '14%', textAlign: 'right', paddingRight: 5 },
  colIrrfVal: { width: '13%', textAlign: 'right', paddingRight: 5 },
  colComIrrf: { width: '14%', textAlign: 'right' },
  // Colunas Seção 4 (Intermediações)
  colIntTipo: { width: '13%', paddingRight: 6 },
  colIntImovel: { width: '23%', paddingRight: 8 },
  colIntPartes: { width: '33%', paddingRight: 8 },
  colIntOp: { width: '16%', textAlign: 'right', paddingRight: 6 },
  colIntCom: { width: '15%', textAlign: 'right' },
  bold: { fontWeight: 'bold', color: '#1e293b' },
  text: { fontSize: 8.5, color: '#475569', lineHeight: 1.35 },
  smallText: { fontSize: 7.5, color: '#64748b', lineHeight: 1.3 },
  docLine: { fontSize: 7.5, color: '#64748b', lineHeight: 1.25, marginTop: 1 },
  totalRow: {
    flexDirection: 'row',
    borderTop: '1px solid #cbd5e1',
    paddingVertical: 7,
    paddingHorizontal: 4,
    marginTop: 4,
    backgroundColor: '#f8fafc',
  },
  highlightTotalRow: {
    flexDirection: 'row',
    borderTop: '1.5px solid #1E2732',
    borderBottom: '1.5px solid #1E2732',
    paddingVertical: 8,
    paddingHorizontal: 6,
    marginTop: 6,
    backgroundColor: '#fff7ed',
    alignItems: 'center',
  },
  badgeVenda: {
    fontSize: 7,
    fontWeight: 'bold',
    color: '#6b21a8',
    textTransform: 'uppercase',
  },
  badgeLoc: {
    fontSize: 7,
    fontWeight: 'bold',
    color: '#c2410c',
    textTransform: 'uppercase',
  },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 28,
    right: 28,
    textAlign: 'center',
    color: '#94a3b8',
    fontSize: 7.5,
    borderTop: '1px solid #f1f5f9',
    paddingTop: 10,
  },
  explNote: { fontSize: 7.5, color: '#64748b', fontStyle: 'italic', marginTop: 6, lineHeight: 1.35 },
  emptyBox: {
    padding: 10,
    backgroundColor: '#f8fafc',
    border: '1px solid #e2e8f0',
    fontSize: 8.5,
    color: '#64748b',
  },
  auditOkBox: {
    padding: 8,
    marginBottom: 14,
    backgroundColor: '#ecfdf5',
    border: '1px solid #6ee7b7',
  },
  auditOkTitle: {
    fontSize: 8.5,
    fontWeight: 'bold',
    color: '#065f46',
    textTransform: 'uppercase',
  },
  auditOkText: {
    fontSize: 7.5,
    color: '#047857',
    marginTop: 2,
    lineHeight: 1.3,
  },
  auditWarnBox: {
    padding: 8,
    marginBottom: 14,
    backgroundColor: '#fffbeb',
    border: '1px solid #fcd34d',
  },
  auditWarnTitle: {
    fontSize: 8.5,
    fontWeight: 'bold',
    color: '#92400e',
    textTransform: 'uppercase',
  },
  auditWarnItem: {
    fontSize: 7.5,
    color: '#78350f',
    marginTop: 3,
    lineHeight: 1.3,
  },
  monthCard: {
    border: '1px solid #cbd5e1',
    marginBottom: 10,
    backgroundColor: '#ffffff',
  },
  monthCardHeader: {
    backgroundColor: '#f1f5f9',
    borderBottom: '1px solid #cbd5e1',
    paddingVertical: 5,
    paddingHorizontal: 6,
  },
  monthCardGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 5,
  },
  monthHalfTable: {
    width: '49%',
  },
  monthSubHeader: {
    flexDirection: 'row',
    backgroundColor: '#f8fafc',
    borderBottom: '1px solid #e2e8f0',
    paddingVertical: 3,
    paddingHorizontal: 3,
  },
  monthRow: {
    flexDirection: 'row',
    borderBottom: '1px solid #f1f5f9',
    paddingVertical: 2.5,
    paddingHorizontal: 3,
  },
  mColMes: { width: '16%', fontSize: 7 },
  mColRend: { width: '31%', fontSize: 7, textAlign: 'right', paddingRight: 3 },
  mColIrrf: { width: '25%', fontSize: 7, textAlign: 'right', paddingRight: 3 },
  mColCom: { width: '28%', fontSize: 7, textAlign: 'right' },
  monthCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    borderTop: '1px solid #cbd5e1',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
});

const CapaDimobPDF = ({ ano }: { ano: number }) => (
  <Page size="A4" style={styles.coverPage}>
    <Image
      src="https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?q=80&w=2070&auto=format&fit=crop"
      style={styles.coverImage}
    />
    <View style={styles.coverOverlay} />
    <View style={styles.coverContent}>
      <View style={styles.coverHeader}>
        <View style={styles.coverHeaderLine} />
        <Text style={styles.coverBrand}>MORADA URBANA</Text>
        <Text style={styles.coverSubBrand}>CONSULTORIA IMOBILIÁRIA</Text>
      </View>

      <View style={{ marginTop: 110 }}>
        <Text style={styles.coverDocRef}>RELATÓRIO FISCAL CONSOLIDADO</Text>
        <Text style={styles.coverMainText}>DIMOB</Text>
        <Text style={[styles.coverMainText, { color: '#F47B20', fontSize: 22 }]}>ANO-CALENDÁRIO {ano}</Text>
      </View>
    </View>
    <View style={styles.coverFooter}>
      <Text>
        Declaração de Informações sobre Atividades Imobiliárias • Administração e Intermediações • Uso Exclusivo Contábil
      </Text>
    </View>
  </Page>
);

const MESES_ABREV = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const getPendenciaLabel = (tipo: DimobPendenciaRevisao['tipo']) => {
  switch (tipo) {
    case 'IRRF_LEGADO_PENDENTE':
      return 'IRRF Legado';
    case 'ALUGUEL_PROPORCIONAL_NAO_CLASSIFICADO':
      return 'Aluguel Proporcional s/ Classif.';
    case 'VALOR_ALUGUEL_ZERADO':
      return 'Valor Aluguel Zerado';
    case 'POSSIVEL_DUPLICIDADE_MES':
      return 'Possível Duplicidade';
    default:
      return 'Revisão';
  }
};

export const DimobPDF = ({
  ano,
  itensDimob,
  intermediacoesDimob = [],
  pendenciasRevisao = [],
}: {
  ano: number;
  itensDimob: Array<DimobContratoConsolidado | any>;
  intermediacoesDimob?: DimobIntermediacaoItem[];
  pendenciasRevisao?: DimobPendenciaRevisao[];
}) => {
  const formatPercent = (val: number) => `${val.toFixed(2).replace('.', ',')}%`;
  const somaCentavos = (getter: (item: any) => number) =>
    itensDimob.reduce((acc, item) => acc + Math.round((getter(item) || 0) * 100), 0) / 100;

  // Totais da Administração (fluxo original + IRRF segregado; soma em centavos exatos)
  const qtdContratosAdm = new Set(itensDimob.map(item => item.contratoId || item.contratoCodigo)).size;
  const totalGeralRendimentoAdm = somaCentavos(item => item.totalRendimento || 0);
  const totalGeralComissaoAdm = somaCentavos(item => item.totalComissao || 0);
  const totalGeralIrrfAdm = somaCentavos(item => item.totalIrrf || 0);

  // Totais das Intermediações (somente negócios fechados com parcelas recebidas no ano)
  const locacoesSemAdm = intermediacoesDimob.filter(i => i.tipo === 'locacao_sem_adm');
  const vendasIntermediadas = intermediacoesDimob.filter(i => i.tipo === 'venda');

  const totalOpLocSemAdm = locacoesSemAdm.reduce((acc, i) => acc + (i.valorOperacao || 0), 0);
  const totalComLocSemAdm = locacoesSemAdm.reduce((acc, i) => acc + (i.comissaoRecebidaAno || 0), 0);

  const totalOpVendas = vendasIntermediadas.reduce((acc, i) => acc + (i.valorOperacao || 0), 0);
  const totalComVendas = vendasIntermediadas.reduce((acc, i) => acc + (i.comissaoRecebidaAno || 0), 0);

  const totalOpIntermediacoes = totalOpLocSemAdm + totalOpVendas;
  const totalComIntermediacoes = totalComLocSemAdm + totalComVendas;

  const totalGeralComissoesDimob = totalGeralComissaoAdm + totalComIntermediacoes;
  const temPendencias = pendenciasRevisao.length > 0;
  const contratosComMatriz = itensDimob.filter(item => item?.mesesDetalhados);

  return (
    <Document>
      <CapaDimobPDF ano={ano} />
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>CONSOLIDAÇÃO DIMOB - ANO {ano}</Text>
            <Text style={styles.subtitle}>
              Demonstrativo Contábil de Locações Administradas e Intermediações (Vendas / Locações s/ Adm)
            </Text>
            <Text
              style={[
                styles.smallText,
                { marginTop: 3, fontWeight: 'bold', color: temPendencias ? '#b45309' : '#047857' },
              ]}
            >
              Status de Auditoria:{' '}
              {temPendencias
                ? `Revisão pendente (${pendenciasRevisao.length} ${pendenciasRevisao.length === 1 ? 'ocorrência' : 'ocorrências'})`
                : 'Sem pendências de revisão'}
            </Text>
          </View>
          <View>
            <Image src={logo1Path} style={styles.logo} />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. IDENTIFICAÇÃO DA IMOBILIÁRIA FONTE</Text>
          <Text style={styles.text}>
            <Text style={styles.bold}>Razão Social:</Text> MORADA URBANA CONSULTORIA IMOBILIARIA SLU LTDA
          </Text>
          <Text style={styles.text}>
            <Text style={styles.bold}>CNPJ:</Text> 52.098.528/0001-49
          </Text>
          <Text style={styles.text}>
            <Text style={styles.bold}>Endereço:</Text> Rua General Alencastro Guimarães, 253 - São Paulo / SP
          </Text>
        </View>

        {temPendencias ? (
          <View style={styles.auditWarnBox} wrap={false}>
            <Text style={styles.auditWarnTitle}>
              AUDITORIA DE CONSOLIDAÇÃO — REVISÃO PENDENTE ({pendenciasRevisao.length}{' '}
              {pendenciasRevisao.length === 1 ? 'OCORRÊNCIA' : 'OCORRÊNCIAS'})
            </Text>
            {pendenciasRevisao.map((pend, idx) => (
              <Text key={`${pend.tipo}_${pend.contratoId}_${pend.mesReferencia}_${idx}`} style={styles.auditWarnItem}>
                • [{getPendenciaLabel(pend.tipo)}] {pend.contratoCodigo} ({pend.mesReferencia})
                {pend.descricaoItem ? ` — "${pend.descricaoItem}"` : ''} • {formatCurrency(pend.valorReferencia)}:{' '}
                {pend.motivo}
              </Text>
            ))}
          </View>
        ) : (
          <View style={styles.auditOkBox} wrap={false}>
            <Text style={styles.auditOkTitle}>AUDITORIA DE CONSOLIDAÇÃO — SEM PENDÊNCIAS DE REVISÃO</Text>
            <Text style={styles.auditOkText}>
              Nenhum alerta bloqueante detectado (IRRF legado sem classificação, valor de aluguel zerado com encargos ou
              duplicidade no mesmo mês).
            </Text>
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>2. RESUMO EXECUTIVO DA OPERAÇÃO ({ano})</Text>

          <View style={styles.row} wrap={false}>
            <Text style={[styles.text, { width: '70%' }]}>
              Contratos Administrados (Locação) — {qtdContratosAdm} {qtdContratosAdm === 1 ? 'contrato' : 'contratos'}
              {itensDimob.length > qtdContratosAdm ? ` (${itensDimob.length} cotas R02)` : ''} • Aluguéis Brutos:{' '}
              {formatCurrency(totalGeralRendimentoAdm)}
            </Text>
            <Text style={[styles.bold, { width: '30%', textAlign: 'right' }]}>
              {formatCurrency(totalGeralComissaoAdm)}
            </Text>
          </View>

          {totalGeralIrrfAdm > 0 && (
            <View style={styles.row} wrap={false}>
              <Text style={[styles.smallText, { width: '70%', color: '#92400e' }]}>
                IRRF Retido na Fonte (Contratos Administrados — informativo fiscal, não soma em comissão)
              </Text>
              <Text style={[styles.smallText, styles.bold, { width: '30%', textAlign: 'right', color: '#92400e' }]}>
                {formatCurrency(totalGeralIrrfAdm)}
              </Text>
            </View>
          )}

          <View style={styles.row} wrap={false}>
            <Text style={[styles.text, { width: '70%' }]}>
              Locações por Intermediação (Sem Adm) — {locacoesSemAdm.length}{' '}
              {locacoesSemAdm.length === 1 ? 'operação' : 'operações'} • Operações:{' '}
              {formatCurrency(totalOpLocSemAdm)}
            </Text>
            <Text style={[styles.bold, { width: '30%', textAlign: 'right' }]}>
              {formatCurrency(totalComLocSemAdm)}
            </Text>
          </View>

          <View style={styles.row} wrap={false}>
            <Text style={[styles.text, { width: '70%' }]}>
              Vendas por Intermediação — {vendasIntermediadas.length}{' '}
              {vendasIntermediadas.length === 1 ? 'venda' : 'vendas'} • Volume de Vendas:{' '}
              {formatCurrency(totalOpVendas)}
            </Text>
            <Text style={[styles.bold, { width: '30%', textAlign: 'right' }]}>
              {formatCurrency(totalComVendas)}
            </Text>
          </View>

          <View style={styles.highlightTotalRow} wrap={false}>
            <Text style={[styles.bold, { width: '74%', fontSize: 9 }]}>
              TOTAL CONSOLIDADO DE COMISSÕES (RECEITA BRUTA DIMOB)
            </Text>
            <Text style={[styles.bold, { width: '26%', textAlign: 'right', color: '#F47B20', fontSize: 10 }]}>
              {formatCurrency(totalGeralComissoesDimob)}
            </Text>
          </View>

          <Text style={styles.explNote}>
            Nota Contábil: Nas locações administradas, consideram-se os repasses pagos no ano-base (taxa de administração e
            itens classificados como comissão na DIMOB; valores marcados como IRRF Retido na Fonte são segregados em coluna própria e não somam em comissão). Nas intermediações, consideram-se exclusivamente negócios com estágio &quot;Fechado&quot; e
            parcelas de comissão com status &quot;Recebido&quot; no ano-base, preservando o valor bruto da imobiliária (sem dedução
            de repasses a corretores parceiros).
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>3. RELAÇÃO ANALÍTICA — CONTRATOS ADMINISTRADOS (LOCAÇÃO)</Text>
          {itensDimob.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text>Nenhum repasse de contrato administrado pago no ano-calendário {ano}.</Text>
            </View>
          ) : totalGeralIrrfAdm > 0 ? (
            <>
              <View style={styles.tableHeader}>
                <Text style={[styles.colCidIrrf, styles.bold]}>Contrato</Text>
                <Text style={[styles.colNomeIrrf, styles.bold]}>Locador / Proprietário</Text>
                <Text style={[styles.colDocIrrf, styles.bold]}>Locatário</Text>
                <Text style={[styles.colValIrrf, styles.bold]}>Rend. Bruto</Text>
                <Text style={[styles.colIrrfVal, styles.bold]}>IRRF Retido</Text>
                <Text style={[styles.colComIrrf, styles.bold]}>Comissão</Text>
              </View>

              {itensDimob.map((item, index) => {
                const exibeCota = typeof item.percentualCota === 'number' && item.percentualCota < 100;
                const docLabel = item.proprietarioDocumento || 'N/I';
                return (
                  <View key={`${item.contratoId || 'c'}_${item.locadorId || index}`} style={styles.row} wrap={false}>
                    <Text style={[styles.colCidIrrf, styles.text, styles.bold]}>{item.contratoCodigo || 'N/A'}</Text>
                    <View style={styles.colNomeIrrf}>
                      <Text style={styles.text}>{item.proprietarioNome || 'N/A'}</Text>
                      <Text style={styles.docLine}>
                        {docLabel}
                        {exibeCota ? ` • Cota: ${formatPercent(item.percentualCota)}` : ''}
                      </Text>
                    </View>
                    <Text style={[styles.colDocIrrf, styles.text]}>{item.inquilinoNome || 'N/A'}</Text>
                    <Text style={[styles.colValIrrf, styles.text]}>{formatCurrency(item.totalRendimento)}</Text>
                    <Text style={[styles.colIrrfVal, styles.text, { color: '#92400e' }]}>
                      {formatCurrency(item.totalIrrf || 0)}
                    </Text>
                    <Text style={[styles.colComIrrf, styles.text]}>{formatCurrency(item.totalComissao)}</Text>
                  </View>
                );
              })}

              <View style={styles.totalRow} wrap={false}>
                <Text style={[styles.bold, { width: '59%' }]}>SUBTOTAL — CONTRATOS ADMINISTRADOS</Text>
                <Text style={[styles.bold, { width: '14%', textAlign: 'right', paddingRight: 5 }]}>
                  {formatCurrency(totalGeralRendimentoAdm)}
                </Text>
                <Text style={[styles.bold, { width: '13%', textAlign: 'right', paddingRight: 5, color: '#92400e' }]}>
                  {formatCurrency(totalGeralIrrfAdm)}
                </Text>
                <Text style={[styles.bold, { width: '14%', textAlign: 'right' }]}>
                  {formatCurrency(totalGeralComissaoAdm)}
                </Text>
              </View>
            </>
          ) : (
            <>
              <View style={styles.tableHeader}>
                <Text style={[styles.colCid, styles.bold]}>Contrato</Text>
                <Text style={[styles.colNome, styles.bold]}>Locador / Proprietário</Text>
                <Text style={[styles.colDoc, styles.bold]}>Locatário</Text>
                <Text style={[styles.colVal, styles.bold]}>Rendimento Bruto</Text>
                <Text style={[styles.colCom, styles.bold]}>Comissão / Taxa</Text>
              </View>

              {itensDimob.map((item, index) => {
                const exibeCota = typeof item.percentualCota === 'number' && item.percentualCota < 100;
                const docLabel = item.proprietarioDocumento || 'N/I';
                return (
                  <View key={`${item.contratoId || 'c'}_${item.locadorId || index}`} style={styles.row} wrap={false}>
                    <Text style={[styles.colCid, styles.text, styles.bold]}>{item.contratoCodigo || 'N/A'}</Text>
                    <View style={styles.colNome}>
                      <Text style={styles.text}>{item.proprietarioNome || 'N/A'}</Text>
                      <Text style={styles.docLine}>
                        {docLabel}
                        {exibeCota ? ` • Cota: ${formatPercent(item.percentualCota)}` : ''}
                      </Text>
                    </View>
                    <Text style={[styles.colDoc, styles.text]}>{item.inquilinoNome || 'N/A'}</Text>
                    <Text style={[styles.colVal, styles.text]}>{formatCurrency(item.totalRendimento)}</Text>
                    <Text style={[styles.colCom, styles.text]}>{formatCurrency(item.totalComissao)}</Text>
                  </View>
                );
              })}

              <View style={styles.totalRow} wrap={false}>
                <Text style={[styles.bold, { width: '66%' }]}>SUBTOTAL — CONTRATOS ADMINISTRADOS</Text>
                <Text style={[styles.bold, { width: '17%', textAlign: 'right', paddingRight: 6 }]}>
                  {formatCurrency(totalGeralRendimentoAdm)}
                </Text>
                <Text style={[styles.bold, { width: '17%', textAlign: 'right' }]}>
                  {formatCurrency(totalGeralComissaoAdm)}
                </Text>
              </View>
            </>
          )}
        </View>

        {contratosComMatriz.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              3B. ABERTURA MENSAL (JAN–DEZ {ano}) — CONTRATOS ADMINISTRADOS (CONFERÊNCIA R02)
            </Text>
            {contratosComMatriz.map((item, idx) => {
              const mesesMap = item.mesesDetalhados || {};
              let somaRendCents = 0;
              let somaIrrfCents = 0;
              let somaComCents = 0;

              for (let m = 1; m <= 12; m += 1) {
                const cell = mesesMap[m];
                somaRendCents += Math.round(Number(cell?.rendimentoBruto || 0) * 100);
                somaIrrfCents += Math.round(Number(cell?.irrfRetido || 0) * 100);
                somaComCents += Math.round(Number(cell?.comissao || 0) * 100);
              }

              const somaRend = somaRendCents / 100;
              const somaIrrf = somaIrrfCents / 100;
              const somaCom = somaComCents / 100;
              const exibeCota = typeof item.percentualCota === 'number' && item.percentualCota < 100;

              const renderHalfRows = (startMes: number) =>
                [0, 1, 2, 3, 4, 5].map(offset => {
                  const mesNum = startMes + offset;
                  const cell = mesesMap[mesNum] || { rendimentoBruto: 0, irrfRetido: 0, comissao: 0 };
                  const temMovimento =
                    Number(cell.rendimentoBruto || 0) !== 0 ||
                    Number(cell.irrfRetido || 0) !== 0 ||
                    Number(cell.comissao || 0) !== 0;
                  const rowColor = temMovimento ? '#1e293b' : '#94a3b8';

                  return (
                    <View key={mesNum} style={styles.monthRow}>
                      <Text style={[styles.mColMes, { color: rowColor, fontWeight: temMovimento ? 'bold' : 'normal' }]}>
                        {MESES_ABREV[mesNum - 1]}
                      </Text>
                      <Text style={[styles.mColRend, { color: rowColor }]}>
                        {formatCurrency(cell.rendimentoBruto || 0)}
                      </Text>
                      <Text style={[styles.mColIrrf, { color: Number(cell.irrfRetido || 0) > 0 ? '#92400e' : rowColor }]}>
                        {formatCurrency(cell.irrfRetido || 0)}
                      </Text>
                      <Text style={[styles.mColCom, { color: temMovimento ? '#c2410c' : rowColor }]}>
                        {formatCurrency(cell.comissao || 0)}
                      </Text>
                    </View>
                  );
                });

              return (
                <View key={`${item.contratoId || 'c'}_${item.locadorId || idx}`} style={styles.monthCard} wrap={false}>
                  <View style={styles.monthCardHeader}>
                    <Text style={[styles.text, styles.bold]}>
                      {item.contratoCodigo || 'N/A'} — Locador: {item.proprietarioNome || 'N/A'} (
                      {item.proprietarioDocumento || 'N/I'})
                      {exibeCota ? ` • Cota: ${formatPercent(item.percentualCota)}` : ''} • Locatário:{' '}
                      {item.inquilinoNome || 'N/A'} ({item.inquilinoDocumento || 'N/I'})
                    </Text>
                    {item.imovelEndereco ? (
                      <Text style={styles.smallText}>
                        Imóvel: {item.imovelCodigo ? `[${item.imovelCodigo}] ` : ''}
                        {item.imovelEndereco}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.monthCardGrid}>
                    <View style={styles.monthHalfTable}>
                      <View style={styles.monthSubHeader}>
                        <Text style={[styles.mColMes, styles.bold]}>Mês</Text>
                        <Text style={[styles.mColRend, styles.bold]}>Rend. Bruto</Text>
                        <Text style={[styles.mColIrrf, styles.bold]}>IRRF</Text>
                        <Text style={[styles.mColCom, styles.bold]}>Comissão</Text>
                      </View>
                      {renderHalfRows(1)}
                    </View>

                    <View style={styles.monthHalfTable}>
                      <View style={styles.monthSubHeader}>
                        <Text style={[styles.mColMes, styles.bold]}>Mês</Text>
                        <Text style={[styles.mColRend, styles.bold]}>Rend. Bruto</Text>
                        <Text style={[styles.mColIrrf, styles.bold]}>IRRF</Text>
                        <Text style={[styles.mColCom, styles.bold]}>Comissão</Text>
                      </View>
                      {renderHalfRows(7)}
                    </View>
                  </View>

                  <View style={styles.monthCardFooter}>
                    <Text style={[styles.smallText, styles.bold]}>TOTAL ANUAL ({ano})</Text>
                    <Text style={[styles.smallText, styles.bold]}>
                      Rend. Bruto: {formatCurrency(somaRend)} • IRRF Retido: {formatCurrency(somaIrrf)} • Comissão:{' '}
                      {formatCurrency(somaCom)}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            4. RELAÇÃO ANALÍTICA — INTERMEDIAÇÕES (VENDAS E LOCAÇÕES SEM ADMINISTRAÇÃO)
          </Text>
          {intermediacoesDimob.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text>
                Nenhuma venda ou locação sem administração fechada com comissão recebida no ano-calendário {ano}.
              </Text>
            </View>
          ) : (
            <>
              <View style={styles.tableHeader}>
                <Text style={[styles.colIntTipo, styles.bold]}>Tipo / Data</Text>
                <Text style={[styles.colIntImovel, styles.bold]}>Imóvel</Text>
                <Text style={[styles.colIntPartes, styles.bold]}>Vendedor/Locador & Comprador/Locatário</Text>
                <Text style={[styles.colIntOp, styles.bold]}>Valor Operação</Text>
                <Text style={[styles.colIntCom, styles.bold]}>Comissão Bruta</Text>
              </View>

              {intermediacoesDimob.map((item) => (
                <View key={item.id} style={styles.row} wrap={false}>
                  <View style={styles.colIntTipo}>
                    <Text style={item.tipo === 'venda' ? styles.badgeVenda : styles.badgeLoc}>
                      {item.tipo === 'venda' ? 'Venda' : 'Loc. s/ Adm'}
                    </Text>
                    <Text style={styles.smallText}>{formatDateBr(item.dataTransacao)}</Text>
                    <Text style={styles.smallText}>
                      {item.qtdParcelasRecebidasAno}/{item.qtdParcelasTotais} parc. ano
                    </Text>
                  </View>

                  <View style={styles.colIntImovel}>
                    <Text style={[styles.text, styles.bold]}>
                      {item.imovelCodigo ? `[${item.imovelCodigo}] ` : ''}
                      {item.imovelEndereco || 'Não informado'}
                    </Text>
                    {item.imovelMatriculaCib ? (
                      <Text style={styles.smallText}>Matr./CIB: {item.imovelMatriculaCib}</Text>
                    ) : null}
                  </View>

                  <View style={styles.colIntPartes}>
                    <Text style={styles.text}>
                      <Text style={styles.bold}>{item.tipo === 'venda' ? 'Vend.: ' : 'Loc.: '}</Text>
                      {item.proprietarioNome}
                    </Text>
                    <Text style={styles.docLine}>
                      CPF/CNPJ: {item.proprietarioDocumento || 'N/I'}
                    </Text>

                    <Text style={[styles.text, { marginTop: 3 }]}>
                      <Text style={styles.bold}>{item.tipo === 'venda' ? 'Comp.: ' : 'Inq.: '}</Text>
                      {item.clienteNome}
                    </Text>
                    <Text style={styles.docLine}>
                      CPF/CNPJ: {item.clienteDocumento || 'N/I'}
                    </Text>
                  </View>

                  <Text style={[styles.colIntOp, styles.text]}>{formatCurrency(item.valorOperacao)}</Text>

                  <View style={styles.colIntCom}>
                    <Text style={[styles.text, styles.bold, { textAlign: 'right' }]}>
                      {formatCurrency(item.comissaoRecebidaAno)}
                    </Text>
                    {item.repassesParceirosPagosAno > 0 ? (
                      <Text style={[styles.smallText, { textAlign: 'right' }]}>
                        Rep. parc.: {formatCurrency(item.repassesParceirosPagosAno)}
                      </Text>
                    ) : null}
                  </View>
                </View>
              ))}

              <View style={styles.totalRow} wrap={false}>
                <Text style={[styles.bold, { width: '69%' }]}>SUBTOTAL — INTERMEDIAÇÕES (VENDAS + LOC. S/ ADM)</Text>
                <Text style={[styles.bold, { width: '16%', textAlign: 'right', paddingRight: 6 }]}>
                  {formatCurrency(totalOpIntermediacoes)}
                </Text>
                <Text style={[styles.bold, { width: '15%', textAlign: 'right', color: '#F47B20' }]}>
                  {formatCurrency(totalComIntermediacoes)}
                </Text>
              </View>
            </>
          )}
        </View>

        <View style={styles.footer} fixed>
          <Text>Morada Urbana • Sistema de Gestão Imobiliária Profissional • Consolidação Contábil DIMOB {ano}</Text>
        </View>
      </Page>
    </Document>
  );
};
