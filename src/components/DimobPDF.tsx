import React from 'react';
import { Document, Page, Text, View, StyleSheet, Image } from '@react-pdf/renderer';
import { LOGOS } from '../constants/images';

const logo1Path = LOGOS.logo1;

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

const styles = StyleSheet.create({
  page: { padding: 40, fontFamily: 'Helvetica', fontSize: 9, color: '#334155', backgroundColor: '#ffffff' },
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
  coverFooter: { position: 'absolute', bottom: 50, left: 50, right: 50, textAlign: 'center', color: '#999', fontSize: 8, borderTop: '1px solid #333', paddingTop: 15 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: 12, marginBottom: 20 },
  logo: { width: 75, height: 'auto', opacity: 0.9 },
  title: { fontSize: 16, fontWeight: 'bold', color: '#1E2732', letterSpacing: 0.5 },
  subtitle: { fontSize: 9, color: '#64748b', marginTop: 3 },
  section: { marginBottom: 20 },
  sectionTitle: { fontSize: 10, fontWeight: 'bold', color: '#F47B20', borderBottom: '1px solid #f1f5f9', paddingBottom: 4, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row', borderBottom: '1px solid #f8fafc', paddingVertical: 6 },
  tableHeader: { flexDirection: 'row', backgroundColor: '#f1f5f9', borderBottom: '1px solid #cbd5e1', paddingVertical: 6 },
  colCid: { width: '12%' },
  colNome: { width: '28%' },
  colDoc: { width: '20%' },
  colVal: { width: '20%', textAlign: 'right' },
  colCom: { width: '20%', textAlign: 'right' },
  bold: { fontWeight: 'bold', color: '#1e293b' },
  text: { fontSize: 9, color: '#475569', lineHeight: 1.4 },
  totalRow: { flexDirection: 'row', borderTop: '1px solid #cbd5e1', paddingVertical: 8, marginTop: 6, backgroundColor: '#f8fafc' },
  footer: { position: 'absolute', bottom: 30, left: 40, right: 40, textAlign: 'center', color: '#94a3b8', fontSize: 8, borderTop: '1px solid #f1f5f9', paddingTop: 12 },
  explNote: { fontSize: 8, color: '#64748b', fontStyle: 'italic', marginTop: 4 }
});

const CapaDimobPDF = ({ ano }: { ano: number }) => (
  <Page size="A4" style={styles.coverPage}>
    <Image src="https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?q=80&w=2070&auto=format&fit=crop" style={styles.coverImage} />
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
      <Text>Declaração de Informações sobre Atividades Imobiliárias • Uso Exclusivo Contábil</Text>
    </View>
  </Page>
);

export const DimobPDF = ({ ano, itensDimob }: { ano: number; itensDimob: any[] }) => {
  const totalGeralRendimento = itensDimob.reduce((acc, item) => acc + (item.totalRendimento || 0), 0);
  const totalGeralComissao = itensDimob.reduce((acc, item) => acc + (item.totalComissao || 0), 0);

  return (
    <Document>
      <CapaDimobPDF ano={ano} />
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>CONSOLIDAÇÃO DIMOB - ANO {ano}</Text>
            <Text style={styles.subtitle}>Demonstrativo de Locações Intermediadas para Declaração</Text>
          </View>
          <View>
            <Image src={logo1Path} style={styles.logo} />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. IDENTIFICAÇÃO DA IMOBILIÁRIA FONTE</Text>
          <Text style={styles.text}><Text style={styles.bold}>Razão Social:</Text> MORADA URBANA CONSULTORIA IMOBILIARIA SLU LTDA</Text>
          <Text style={styles.text}><Text style={styles.bold}>CNPJ:</Text> 52.098.528/0001-49</Text>
          <Text style={styles.text}><Text style={styles.bold}>Endereço:</Text> Rua General Alencastro Guimarães, 253 - São Paulo / SP</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>2. RESUMO EXECUTIVO DA OPERAÇÃO</Text>
          <View style={styles.row}>
            <Text style={[styles.text, { width: '70%' }]}>Total de Contratos Intermediados no Período (Quantidade distinta)</Text>
            <Text style={[styles.bold, { width: '30%', textAlign: 'right' }]}>{itensDimob.length}</Text>
          </View>
          <View style={styles.row}>
            <Text style={[styles.text, { width: '70%' }]}>Valor Bruto Total de Locações (Soma dos aluguéis gerados no ano)</Text>
            <Text style={[styles.bold, { width: '30%', textAlign: 'right' }]}>{formatCurrency(totalGeralRendimento)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={[styles.text, { width: '70%' }]}>Total de Comissões / Taxas de Administração (Receita da imobiliária)</Text>
            <Text style={[styles.bold, { width: '30%', textAlign: 'right', color: '#F47B20' }]}>{formatCurrency(totalGeralComissao)}</Text>
          </View>
          <Text style={styles.explNote}>
            Nota: A taxa de administração e a comissão por locação representam a remuneração da imobiliária sobre a intermediação e gestão dos contratos.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>3. RELAÇÃO ANALÍTICA DE CONTRATOS (DIMOB)</Text>
          <View style={styles.tableHeader}>
            <Text style={[styles.colCid, styles.bold]}>Contrato</Text>
            <Text style={[styles.colNome, styles.bold]}>Locador / Proprietário</Text>
            <Text style={[styles.colDoc, styles.bold]}>Locatário</Text>
            <Text style={[styles.colVal, styles.bold]}>Rendimento Bruto</Text>
            <Text style={[styles.colCom, styles.bold]}>Comissão / Taxa</Text>
          </View>

          {itensDimob.map((item, index) => (
            <View key={index} style={styles.row}>
              <Text style={[styles.colCid, styles.text, styles.bold]}>{item.contratoCodigo || 'N/A'}</Text>
              <Text style={[styles.colNome, styles.text]} title={item.proprietarioNome}>
                {item.proprietarioNome || 'N/A'}
              </Text>
              <Text style={[styles.colDoc, styles.text]} title={item.inquilinoNome}>
                {item.inquilinoNome || 'N/A'}
              </Text>
              <Text style={[styles.colVal, styles.text]}>{formatCurrency(item.totalRendimento)}</Text>
              <Text style={[styles.colCom, styles.text]}>{formatCurrency(item.totalComissao)}</Text>
            </View>
          ))}

          <View style={styles.totalRow}>
            <Text style={[styles.bold, { width: '60%' }]}>TOTAIS CONSOLIDADOS</Text>
            <Text style={[styles.bold, { width: '20%', textAlign: 'right' }]}>{formatCurrency(totalGeralRendimento)}</Text>
            <Text style={[styles.bold, { width: '20%', textAlign: 'right' }]}>{formatCurrency(totalGeralComissao)}</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <Text>Morada Urbana • Sistema de Gestão Imobiliária Profissional</Text>
        </View>
      </Page>
    </Document>
  );
};
