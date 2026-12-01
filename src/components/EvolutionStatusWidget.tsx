import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  QrCode,
  RefreshCw,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { cn } from '../lib/utils';

interface EvolutionStatusState {
  loading: boolean;
  reconnecting: boolean;
  configured: boolean;
  connected: boolean;
  state: string;
  instance?: string;
  message?: string;
  qrCodeBase64?: string;
  pairingCode?: string;
  checkedAt?: string;
}

interface EvolutionStatusWidgetProps {
  variant?: 'header' | 'card';
  className?: string;
}

export default function EvolutionStatusWidget({
  variant = 'header',
  className,
}: EvolutionStatusWidgetProps) {
  const [status, setStatus] = useState<EvolutionStatusState>({
    loading: true,
    reconnecting: false,
    configured: true,
    connected: false,
    state: 'checking',
  });
  const [showDetailsModal, setShowDetailsModal] = useState(false);

  const fetchStatus = async () => {
    setStatus(prev => ({ ...prev, loading: true }));
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setStatus(prev => ({
          ...prev,
          loading: false,
          configured: false,
          connected: false,
          state: 'unauthenticated',
          message: 'Sessão não autenticada.',
        }));
        return;
      }

      const resp = await fetch('/api/whatsapp/status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json().catch(() => null);

      if (!resp.ok || !data) {
        setStatus(prev => ({
          ...prev,
          loading: false,
          configured: false,
          connected: false,
          state: `http_${resp.status}`,
          message: data?.error || `Falha ao consultar Evolution API (HTTP ${resp.status}).`,
          checkedAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        }));
        return;
      }

      setStatus(prev => ({
        ...prev,
        loading: false,
        configured: !!data.configured,
        connected: !!data.connected,
        state: data.state || 'unknown',
        instance: data.instance,
        message: data.message,
        qrCodeBase64: data.connected ? undefined : prev.qrCodeBase64,
        pairingCode: data.connected ? undefined : prev.pairingCode,
        checkedAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      }));
    } catch {
      setStatus(prev => ({
        ...prev,
        loading: false,
        configured: false,
        connected: false,
        state: 'unreachable',
        message: 'Não foi possível comunicar com o servidor da aplicação.',
        checkedAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      }));
    }
  };

  const handleReconnect = async () => {
    setStatus(prev => ({ ...prev, reconnecting: true }));
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;

      const resp = await fetch('/api/whatsapp/reconnect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json().catch(() => null);

      if (!resp.ok || !data) {
        setStatus(prev => ({
          ...prev,
          reconnecting: false,
          connected: false,
          state: `http_${resp.status}`,
          message: data?.error || 'Erro ao tentar reconectar a instância.',
          checkedAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        }));
        setShowDetailsModal(true);
        return;
      }

      const nextConnected = !!data.connected;
      setStatus({
        loading: false,
        reconnecting: false,
        configured: !!data.configured,
        connected: nextConnected,
        state: data.state || 'unknown',
        instance: data.instance,
        message: data.message,
        qrCodeBase64: data.qrCodeBase64,
        pairingCode: data.pairingCode,
        checkedAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      });

      if (!nextConnected && (data.qrCodeBase64 || data.pairingCode || data.message)) {
        setShowDetailsModal(true);
      }
    } catch {
      setStatus(prev => ({
        ...prev,
        reconnecting: false,
        connected: false,
        state: 'unreachable',
        message: 'Falha de comunicação ao tentar reconectar a Evolution API.',
      }));
      setShowDetailsModal(true);
    }
  };

  useEffect(() => {
    fetchStatus();
  }, []);

  const isBusy = status.loading || status.reconnecting;

  const statusTone = status.loading
    ? {
        border: 'border-slate-200',
        bg: 'bg-slate-50',
        text: 'text-slate-600',
        iconBg: 'bg-slate-100 text-slate-500',
        label: 'Verificando Evolution...',
      }
    : status.connected
    ? {
        border: 'border-emerald-200',
        bg: 'bg-emerald-50/70',
        text: 'text-emerald-800',
        iconBg: 'bg-emerald-100 text-emerald-700',
        label: 'Conectado',
      }
    : !status.configured
    ? {
        border: 'border-amber-200',
        bg: 'bg-amber-50/70',
        text: 'text-amber-800',
        iconBg: 'bg-amber-100 text-amber-700',
        label: 'Não configurada',
      }
    : {
        border: 'border-red-200',
        bg: 'bg-red-50/70',
        text: 'text-red-800',
        iconBg: 'bg-red-100 text-red-700',
        label: 'Desconectado',
      };

  const renderModal = () => {
    if (!showDetailsModal) return null;

    return (
      <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
          <div className="px-5 py-4 bg-[#1E2732] text-white flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              {status.connected ? (
                <Wifi size={18} className="text-emerald-400" />
              ) : (
                <WifiOff size={18} className="text-red-400" />
              )}
              <div>
                <h3 className="text-sm font-bold">Status da Evolution API</h3>
                <p className="text-xs text-slate-300">
                  {status.instance ? `Instância: ${status.instance}` : 'Integração WhatsApp'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowDetailsModal(false)}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-5 space-y-4">
            <div
              className={cn(
                'p-3.5 rounded-lg border flex items-start gap-2.5 text-sm',
                status.connected
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              )}
            >
              {status.connected ? (
                <CheckCircle2 size={18} className="shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle size={18} className="shrink-0 mt-0.5 text-red-600" />
              )}
              <div className="space-y-1">
                <p className="font-semibold">
                  {status.connected
                    ? `WhatsApp conectado (${status.instance || 'OK'})`
                    : `Instância ${status.instance || ''} offline (${status.state})`}
                </p>
                {status.message && <p className="text-xs leading-relaxed">{status.message}</p>}
              </div>
            </div>

            {!status.connected && status.qrCodeBase64 && (
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 flex flex-col items-center text-center gap-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1E2732]">
                  <QrCode size={15} className="text-[#F47B20]" />
                  Escaneie o QR Code no WhatsApp do celular
                </div>
                <img
                  src={status.qrCodeBase64}
                  alt="QR Code Evolution API"
                  className="w-52 h-52 object-contain bg-white p-2 rounded-lg border border-slate-200"
                />
                {status.pairingCode && (
                  <p className="text-xs text-slate-600">
                    Código de pareamento:{' '}
                    <span className="font-mono font-bold text-[#1E2732]">{status.pairingCode}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowDetailsModal(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200 rounded-lg transition-colors"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={handleReconnect}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#1E2732] text-white hover:bg-[#2a3646] rounded-lg transition-colors disabled:opacity-50"
            >
              <RefreshCw size={13} className={isBusy ? 'animate-spin' : ''} />
              {status.reconnecting ? 'Reconectando...' : 'Sincronizar / Reconectar'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (variant === 'card') {
    return (
      <>
        <div
          className={cn(
            'bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3',
            className
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className={cn('w-9 h-9 rounded-lg flex items-center justify-center shrink-0', statusTone.iconBg)}>
              {status.loading ? (
                <Loader2 size={18} className="animate-spin" />
              ) : status.connected ? (
                <Wifi size={18} />
              ) : (
                <WifiOff size={18} />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Evolution API
                </span>
                <span className={cn('text-xs font-bold', statusTone.text)}>• {statusTone.label}</span>
              </div>
              <p className="text-sm font-medium text-[#1E2732] truncate">
                {status.instance ? `Instância ${status.instance}` : 'Conexão WhatsApp'}
                {status.checkedAt && (
                  <span className="text-xs text-slate-400 font-normal ml-2 tabular-nums">
                    verificado às {status.checkedAt}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!status.connected && !status.loading && (
              <button
                type="button"
                onClick={() => setShowDetailsModal(true)}
                className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Ver diagnóstico
              </button>
            )}
            <button
              type="button"
              onClick={handleReconnect}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#1E2732] text-white hover:bg-[#2b3747] rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw size={13} className={isBusy ? 'animate-spin' : ''} />
              {status.reconnecting ? 'Sincronizando...' : 'Sincronizar / Reconectar'}
            </button>
          </div>
        </div>
        {renderModal()}
      </>
    );
  }

  return (
    <>
      <div
        className={cn(
          'flex items-center gap-2 border rounded-lg px-2.5 py-1.5 text-xs',
          statusTone.border,
          statusTone.bg,
          className
        )}
      >
        <button
          type="button"
          onClick={() => setShowDetailsModal(true)}
          className="flex items-center gap-2 text-left min-w-0 hover:opacity-85 transition-opacity"
          title={status.message || `Evolution API: ${statusTone.label}`}
        >
          <span className={cn('w-6 h-6 rounded-md flex items-center justify-center shrink-0', statusTone.iconBg)}>
            {status.loading ? (
              <Loader2 size={14} className="animate-spin" />
            ) : status.connected ? (
              <Wifi size={14} />
            ) : (
              <WifiOff size={14} />
            )}
          </span>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-semibold text-[#1E2732] whitespace-nowrap hidden sm:inline">
              Evolution API
            </span>
            <span className={cn('font-semibold whitespace-nowrap', statusTone.text)}>
              {statusTone.label}
            </span>
            {status.instance && (
              <span className="text-slate-500 font-mono text-[11px] truncate max-w-[110px] hidden md:inline">
                ({status.instance})
              </span>
            )}
          </div>
        </button>

        <span className="h-4 w-px bg-slate-200 shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={handleReconnect}
          disabled={isBusy}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-200 text-[#1E2732] hover:bg-slate-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          title="Verificar conexão ou reconectar instância da Evolution API"
        >
          <RefreshCw size={12} className={isBusy ? 'animate-spin' : ''} />
          <span>{status.reconnecting ? 'Sincronizando...' : 'Sincronizar/Reconectar'}</span>
        </button>
      </div>
      {renderModal()}
    </>
  );
}
