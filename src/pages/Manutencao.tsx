import React, { useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { Database, Download, ShieldCheck, AlertTriangle, FileSpreadsheet } from 'lucide-react';
import { format } from 'date-fns';
import { PageHeader } from '../components/ui';

export default function Manutencao() {
  const [exporting, setExporting] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error', message: string } | null>(null);

  const collections = [
    'proprietarios',
    'inquilinos',
    'imoveis',
    'contratos',
    'cobrancas',
    'repasses',
    'usuarios'
  ];

  const exportBackup = async () => {
    try {
      setExporting(true);
      setStatus(null);

      const collections = [
        'proprietarios',
        'inquilinos',
        'imoveis',
        'contratos',
        'cobrancas',
        'repasses',
        'usuarios'
      ];

      const backupData: Record<string, any[]> = {};

      // Buscar dados de todas as coleções em paralelo
      await Promise.all(collections.map(async (colName) => {
        const snap = await getDocs(collection(db, colName));
        backupData[colName] = snap.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
      }));

      // Gerar o arquivo JSON
      const jsonString = JSON.stringify(backupData, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      
      // Criar link temporário para download
      const link = document.createElement('a');
      const timestamp = format(new Date(), 'yyyy-MM-dd-HHmm');
      link.href = url;
      link.download = `backup-imobiliaria-${timestamp}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setStatus({ type: 'success', message: 'Backup exportado com sucesso!' });
    } catch (error) {
      console.error('Erro ao exportar backup:', error);
      setStatus({ type: 'error', message: 'Falha ao exportar backup. Verifique sua conexão e permissões.' });
      handleFirestoreError(error, OperationType.LIST, 'backup_export');
    } finally {
      setExporting(false);
    }
  };

  const exportToCSV = async (colName: string) => {
    try {
      setExporting(true);
      setStatus(null);

      const snap = await getDocs(collection(db, colName));
      const data = snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

      if (data.length === 0) {
        setStatus({ type: 'error', message: `A coleção ${colName} está vazia.` });
        return;
      }

      // Função para achatar objetos aninhados para o CSV
      const flatten = (obj: any, prefix = ''): any => {
        return Object.keys(obj).reduce((acc: any, k: string) => {
          const pre = prefix.length ? prefix + '_' : '';
          if (typeof obj[k] === 'object' && obj[k] !== null && !Array.isArray(obj[k]) && !(obj[k] instanceof Date)) {
            Object.assign(acc, flatten(obj[k], pre + k));
          } else if (Array.isArray(obj[k])) {
            acc[pre + k] = obj[k].join('; ');
          } else {
            acc[pre + k] = obj[k];
          }
          return acc;
        }, {});
      };

      const flattenedData = data.map(item => flatten(item));
      
      // Obter todos os cabeçalhos únicos
      const headers = Array.from(new Set(flattenedData.flatMap(item => Object.keys(item))));
      
      const csvContent = [
        headers.join(','),
        ...flattenedData.map(item => 
          headers.map(header => {
            let val = item[header];
            if (val === null || val === undefined) val = '';
            // Escapar aspas e envolver em aspas
            return `"${String(val).replace(/"/g, '""')}"`;
          }).join(',')
        )
      ].join('\n');

      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `export-${colName}-${format(new Date(), 'yyyy-MM-dd')}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setStatus({ type: 'success', message: `Coleção ${colName} exportada com sucesso!` });
    } catch (error) {
      console.error(`Erro ao exportar ${colName}:`, error);
      setStatus({ type: 'error', message: `Falha ao exportar ${colName}.` });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manutenção"
        subtitle="Ferramentas de sistema, backup completo e exportação de coleções"
        count={collections.length}
        countLabel="coleções"
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Card de Exportação */}
        <div className="bg-white p-6 rounded-xl border border-gray-200 flex flex-col">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 bg-slate-100 rounded-lg">
              <Database className="text-[#1E2732]" size={20} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#1E2732]">Backup de Dados</h2>
              <p className="text-xs text-gray-500">Snapshot completo em JSON</p>
            </div>
          </div>

          <p className="text-gray-600 text-sm mb-5 leading-relaxed">
            Exporte todos os dados cadastrados no sistema (Proprietários, Inquilinos, Imóveis, Contratos e Financeiro) em um arquivo JSON para armazenamento seguro.
          </p>

          <div className="space-y-4 mt-auto">
            <div className="bg-blue-50/70 p-3.5 rounded-lg border border-blue-200/80 flex items-start gap-2.5">
              <ShieldCheck className="text-blue-600 shrink-0 mt-0.5" size={16} />
              <p className="text-xs text-blue-900 leading-relaxed">
                O arquivo gerado contém informações sensíveis. Armazene-o em local seguro e evite compartilhamento não autorizado.
              </p>
            </div>

            <button
              onClick={exportBackup}
              disabled={exporting}
              className={`w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                exporting
                  ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                  : 'bg-[#1E2732] text-white hover:bg-[#2c3847]'
              }`}
            >
              {exporting ? (
                <>Gerando arquivo...</>
              ) : (
                <>
                  <Download size={16} />
                  Exportar Backup Completo (JSON)
                </>
              )}
            </button>

            {status && (
              <div
                className={`p-3 rounded-lg text-xs font-medium text-center border ${
                  status.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                {status.message}
              </div>
            )}
          </div>
        </div>

        {/* Card de Exportação CSV */}
        <div className="bg-white p-6 rounded-xl border border-gray-200 flex flex-col">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 bg-emerald-50 rounded-lg border border-emerald-100">
              <FileSpreadsheet className="text-emerald-700" size={20} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#1E2732]">Exportar Planilhas (CSV)</h2>
              <p className="text-xs text-gray-500">Compatível com Excel e Google Sheets</p>
            </div>
          </div>

          <p className="text-gray-600 text-sm mb-5 leading-relaxed">
            Exporte coleções individuais separadas por vírgula para conferência ou análise externa.
          </p>

          <div className="grid grid-cols-2 gap-2 mt-auto">
            {collections.map(col => (
              <button
                key={col}
                onClick={() => exportToCSV(col)}
                disabled={exporting}
                className="flex items-center justify-between px-3 py-2.5 bg-gray-50 hover:bg-gray-100 disabled:opacity-60 text-gray-800 text-xs font-medium rounded-lg border border-gray-200 transition-colors capitalize whitespace-nowrap"
              >
                <span>{col}</span>
                <Download size={14} className="text-gray-400 shrink-0" />
              </button>
            ))}
          </div>
        </div>

        {/* Card de Informações Importantes */}
        <div className="bg-white p-6 rounded-xl border border-gray-200 md:col-span-2">
          <div className="flex items-center gap-3 mb-4">
            <div className="p-2 bg-amber-50 rounded-lg border border-amber-100">
              <AlertTriangle className="text-amber-700" size={20} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#1E2732]">Informações Importantes</h2>
              <p className="text-xs text-gray-500">Orientações de segurança e integridade</p>
            </div>
          </div>

          <ul className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm text-gray-600">
            <li className="flex gap-2">
              <span className="text-[#F47B20] font-bold">•</span>
              <span>O backup inclui todas as coleções principais do banco de dados.</span>
            </li>
            <li className="flex gap-2">
              <span className="text-[#F47B20] font-bold">•</span>
              <span>Arquivos anexos (fotos, PDFs) não são incluídos no JSON, apenas links e metadados.</span>
            </li>
            <li className="flex gap-2">
              <span className="text-[#F47B20] font-bold">•</span>
              <span>A restauração de dados a partir deste arquivo deve ser feita apenas por suporte técnico especializado.</span>
            </li>
            <li className="flex gap-2">
              <span className="text-[#F47B20] font-bold">•</span>
              <span>O tempo de geração depende do volume de registros e da velocidade da conexão.</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
