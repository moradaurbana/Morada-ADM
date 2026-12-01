import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Download, Loader2, AlertCircle } from 'lucide-react';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

interface PdfCanvasPreviewProps {
  base64Data: string;
  fileName: string;
  maxHeightClass?: string;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes('base64,') ? base64.split('base64,')[1] : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export default function PdfCanvasPreview({
  base64Data,
  fileName,
  maxHeightClass = 'max-h-80',
}: PdfCanvasPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    const renderPdf = async () => {
      if (!base64Data) return;
      setLoading(true);
      setError(null);
      setNumPages(0);

      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }

      try {
        const bytes = base64ToUint8Array(base64Data);
        loadingTask = pdfjsLib.getDocument({ data: bytes });
        const pdfDoc = await loadingTask.promise;
        if (cancelled) {
          loadingTask.destroy().catch(() => {});
          return;
        }

        setNumPages(pdfDoc.numPages);

        const targetWidth = Math.max((containerRef.current?.clientWidth || 600) - 24, 320);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
          if (cancelled) break;
          const page = await pdfDoc.getPage(pageNum);
          const unscaledViewport = page.getViewport({ scale: 1 });
          const scale = targetWidth / unscaledViewport.width;
          const viewport = page.getViewport({ scale });

          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;
          canvas.className = 'bg-white shadow-sm rounded border border-gray-200 mx-auto block';

          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          await page.render({
            canvasContext: ctx,
            viewport,
            canvas,
          }).promise;

          if (!cancelled && containerRef.current) {
            if (pdfDoc.numPages > 1) {
              const badge = document.createElement('div');
              badge.className = 'text-[10px] text-gray-500 text-center font-medium mt-2 mb-1';
              badge.textContent = `Página ${pageNum} de ${pdfDoc.numPages}`;
              containerRef.current.appendChild(badge);
            }
            containerRef.current.appendChild(canvas);
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Erro ao renderizar preview do PDF:', err);
          setError('Não foi possível renderizar a pré-visualização deste PDF.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    renderPdf();

    return () => {
      cancelled = true;
      if (loadingTask) {
        loadingTask.destroy().catch(() => {});
      }
    };
  }, [base64Data]);

  const handleDownload = () => {
    try {
      const bytes = base64ToUint8Array(base64Data);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName || 'documento.pdf';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      console.error('Erro ao baixar PDF:', err);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between px-1 text-[11px] text-gray-600">
        <span>
          {loading
            ? 'Carregando páginas...'
            : numPages > 0
            ? `${numPages} ${numPages === 1 ? 'página' : 'páginas'}`
            : ''}
        </span>
        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex items-center gap-1 text-[#1E2732] hover:text-[#F47B20] font-medium"
        >
          <Download size={12} />
          Baixar cópia
        </button>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-8 text-xs text-gray-500 gap-2">
          <Loader2 size={16} className="animate-spin text-[#F47B20]" />
          Renderizando visualização do PDF...
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div
        ref={containerRef}
        className={`${maxHeightClass} overflow-y-auto p-3 space-y-2 bg-gray-100 rounded-b-xl`}
      />
    </div>
  );
}
