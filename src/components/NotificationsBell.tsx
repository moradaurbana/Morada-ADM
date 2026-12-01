import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, Building2, CheckCheck, FileText, Landmark, X } from 'lucide-react';
import { auth } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '../lib/utils';

export interface PlatformNotificationItem {
  id: string;
  title: string;
  body: string;
  category: 'contrato' | 'condominio' | 'iptu' | 'resumo';
  severity: 'urgente' | 'aviso';
  dueDateStr: string;
  entityCode?: string;
  route: string;
  createdAt: string;
  read?: boolean;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function NotificationsBell() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState<PlatformNotificationItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [toastNotification, setToastNotification] = useState<PlatformNotificationItem | null>(null);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [pushLoading, setPushLoading] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const fetchNotifications = useCallback(async () => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    try {
      const resp = await fetch('/api/notifications', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
      }
    } catch {
      // Silencioso em falhas transitórias
    }
  }, []);

  const showNativeBrowserNotification = useCallback(async (item: PlatformNotificationItem) => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/sw-push.js');
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(item.title, {
            body: item.body,
            icon: '/logo2.png',
            tag: `inapp-${item.id}`,
            data: { url: item.route || '/alertas' },
          });
          return;
        }
      }
      new Notification(item.title, {
        body: item.body,
        icon: '/logo2.png',
      });
    } catch {
      // Alguns navegadores bloqueiam Notification fora do SW em contextos restritos
    }
  }, []);

  // Verifica suporte a Service Worker / Web Push e sincroniza assinatura existente
  useEffect(() => {
    if (!user?.uid) return;
    const supported =
      typeof window !== 'undefined' &&
      'Notification' in window &&
      'serviceWorker' in navigator &&
      'PushManager' in window;

    setPushSupported(supported);
    if (!supported) {
      setPushPermission('unsupported');
      return;
    }

    setPushPermission(Notification.permission);

    (async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw-push.js');
        const existingSub = await reg.pushManager.getSubscription();
        setPushSubscribed(Boolean(existingSub));
        if (existingSub && Notification.permission === 'granted') {
          const token = await auth.currentUser?.getIdToken();
          if (token) {
            await fetch('/api/push/subscribe', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ subscription: existingSub.toJSON() }),
            }).catch(() => {});
          }
        }
      } catch {
        // Ignora se SW não puder ser registrado neste contexto
      }
    })();
  }, [user?.uid]);

  // Carrega notificações e abre stream SSE autenticado
  useEffect(() => {
    if (!user?.uid) return;
    void fetchNotifications();

    const abortController = new AbortController();
    let reconnectTimer: number | null = null;

    const connectStream = async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token || abortController.signal.aborted) return;

        const resp = await fetch('/api/notifications/stream', {
          headers: { Authorization: `Bearer ${token}` },
          signal: abortController.signal,
        });

        if (!resp.ok || !resp.body) {
          throw new Error('SSE unavailable');
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!abortController.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const chunks = buffer.split('\n\n');
          buffer = chunks.pop() || '';

          for (const chunk of chunks) {
            const lines = chunk.split('\n');
            let eventType = 'message';
            let dataStr = '';

            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataStr += line.slice(5).trim();
              }
            }

            if (eventType === 'notification' && dataStr) {
              try {
                const incoming = JSON.parse(dataStr) as PlatformNotificationItem;
                setNotifications((prev) => {
                  if (prev.some((p) => p.id === incoming.id)) return prev;
                  return [{ ...incoming, read: false }, ...prev].slice(0, 100);
                });
                setToastNotification(incoming);
                if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
                toastTimerRef.current = window.setTimeout(() => {
                  setToastNotification(null);
                }, 8000);
                void showNativeBrowserNotification(incoming);
              } catch {
                // Ignora payload malformado
              }
            }
          }
        }
      } catch {
        if (!abortController.signal.aborted) {
          reconnectTimer = window.setTimeout(() => {
            void connectStream();
          }, 10000);
        }
      }
    };

    void connectStream();

    return () => {
      abortController.abort();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [user?.uid, fetchNotifications, showNativeBrowserNotification]);

  // Fecha popover ao clicar fora
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleEnableBrowserPush = async () => {
    if (!pushSupported) return;
    setPushLoading(true);
    setPushFeedback(null);

    try {
      const permission = await Notification.requestPermission();
      setPushPermission(permission);

      if (permission !== 'granted') {
        setPushFeedback('Permissão negada no navegador. Você continuará recebendo os alertas aqui na plataforma.');
        return;
      }

      const token = await auth.currentUser?.getIdToken();
      if (!token) return;

      const keyResp = await fetch('/api/push/vapid-public-key', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const keyData = await keyResp.json();
      if (!keyData?.publicKey) {
        throw new Error('Chave pública VAPID indisponível.');
      }

      const reg = await navigator.serviceWorker.register('/sw-push.js');
      await navigator.serviceWorker.ready;

      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        await existing.unsubscribe().catch(() => {});
      }

      const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey) as BufferSource,
      });

      const subResp = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ subscription: subscription.toJSON() }),
      });

      if (!subResp.ok) {
        throw new Error('Falha ao registrar assinatura no servidor.');
      }

      setPushSubscribed(true);
      setPushFeedback('Notificações Push ativadas neste navegador!');
    } catch (err: any) {
      setPushFeedback(
        err?.message || 'Push nativo indisponível neste contexto (iframe). Alertas internos na plataforma continuam ativos.'
      );
    } finally {
      setPushLoading(false);
    }
  };

  const handleMarkRead = async (item: PlatformNotificationItem) => {
    setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    setIsOpen(false);
    navigate(item.route || '/alertas');

    const token = await auth.currentUser?.getIdToken();
    if (token) {
      fetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      fetch('/api/notifications/read-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const getCategoryIcon = (category: PlatformNotificationItem['category']) => {
    if (category === 'condominio') return Building2;
    if (category === 'iptu') return Landmark;
    return FileText;
  };

  const getCategoryBadgeClass = (category: PlatformNotificationItem['category']) => {
    if (category === 'condominio') return 'bg-amber-50 text-amber-700 border-amber-200';
    if (category === 'iptu') return 'bg-purple-50 text-purple-700 border-purple-200';
    return 'bg-red-50 text-red-700 border-red-200';
  };

  const getCategoryLabel = (category: PlatformNotificationItem['category']) => {
    if (category === 'condominio') return 'Condomínio';
    if (category === 'iptu') return 'IPTU';
    if (category === 'contrato') return 'Contrato';
    return 'Resumo';
  };

  return (
    <>
      <div className="relative" ref={popoverRef}>
        <button
          type="button"
          onClick={() => {
            setIsOpen((v) => !v);
            if (!isOpen) void fetchNotifications();
          }}
          className="relative p-2 rounded-lg border border-gray-200 bg-white text-[#1E2732] hover:bg-gray-50 transition-colors"
          aria-label="Notificações da plataforma"
          title="Notificações Push e Alertas"
        >
          {unreadCount > 0 ? (
            <BellRing size={17} className="text-[#F47B20]" />
          ) : (
            <Bell size={17} className="text-gray-600" />
          )}
          {unreadCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-xs">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>

        {isOpen && (
          <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-xl shadow-xl border border-gray-200 z-50 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/80 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#1E2732]">
                  Notificações da Plataforma
                </h3>
                <p className="text-[11px] text-gray-500">
                  Alertas automáticos de vencimentos (5 dias)
                </p>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F47B20] hover:underline"
                >
                  <CheckCheck size={13} />
                  <span>Ler todas</span>
                </button>
              )}
            </div>

            {pushSupported && !pushSubscribed && (
              <div className="px-4 py-2.5 bg-blue-50/80 border-b border-blue-100 flex items-center justify-between gap-2">
                <span className="text-[11px] text-blue-900 font-medium leading-tight">
                  Ative notificações push do navegador para receber avisos em tempo real.
                </span>
                <button
                  type="button"
                  disabled={pushLoading || pushPermission === 'denied'}
                  onClick={handleEnableBrowserPush}
                  className="px-2.5 py-1 text-[11px] font-bold bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors shrink-0 disabled:opacity-50"
                >
                  {pushLoading ? 'Ativando...' : pushPermission === 'denied' ? 'Bloqueado' : 'Ativar Push'}
                </button>
              </div>
            )}

            {pushFeedback && (
              <div className="px-4 py-2 bg-gray-50 border-b border-gray-100 text-[11px] text-gray-700">
                {pushFeedback}
              </div>
            )}

            <div className="max-h-80 overflow-y-auto divide-y divide-gray-100">
              {notifications.length === 0 ? (
                <div className="p-6 text-center text-xs text-gray-500 space-y-1">
                  <Bell size={24} className="mx-auto text-gray-300" />
                  <p className="font-medium text-[#1E2732]">Nenhuma notificação recente</p>
                  <p>Os alertas diários de contratos, condomínio e IPTU aparecerão aqui.</p>
                </div>
              ) : (
                notifications.slice(0, 25).map((item) => {
                  const Icon = getCategoryIcon(item.category);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleMarkRead(item)}
                      className={cn(
                        'w-full text-left px-4 py-3 hover:bg-gray-50 transition-colors flex items-start gap-3',
                        !item.read && 'bg-orange-50/35'
                      )}
                    >
                      <div className="p-2 rounded-lg bg-gray-100 text-[#1E2732] shrink-0 mt-0.5">
                        <Icon size={14} />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              'text-[10px] font-bold px-1.5 py-0.5 rounded border',
                              getCategoryBadgeClass(item.category)
                            )}
                          >
                            {getCategoryLabel(item.category)}
                          </span>
                          <span className="text-[10px] text-gray-400 tabular-nums">
                            {new Date(item.createdAt).toLocaleString('pt-BR', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className={cn('text-xs text-[#1E2732] leading-snug', !item.read ? 'font-bold' : 'font-medium')}>
                          {item.title}
                        </p>
                        <p className="text-[11px] text-gray-500 line-clamp-2">{item.body}</p>
                      </div>
                      {!item.read && <span className="w-2 h-2 rounded-full bg-[#F47B20] shrink-0 mt-2" />}
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-gray-100 bg-gray-50/70 text-center">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  navigate('/alertas');
                }}
                className="text-xs font-bold text-[#F47B20] hover:underline"
              >
                Abrir Gestão de Alertas e Agendador
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Push Toast em tempo real na plataforma */}
      {toastNotification && (
        <div className="fixed bottom-4 right-4 z-50 w-80 sm:w-96 bg-[#1E2732] text-white rounded-xl shadow-2xl border border-white/10 p-4 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-[#F47B20] text-white shrink-0">
            <BellRing size={16} />
          </div>
          <div className="flex-1 min-w-0 space-y-1">
            <p className="text-xs font-bold leading-snug">{toastNotification.title}</p>
            <p className="text-[11px] text-gray-300 leading-snug">{toastNotification.body}</p>
            <button
              type="button"
              onClick={() => {
                const target = toastNotification;
                setToastNotification(null);
                void handleMarkRead(target);
              }}
              className="text-[11px] font-bold text-[#F47B20] hover:underline pt-0.5"
            >
              Ver em Gestão de Alertas &rarr;
            </button>
          </div>
          <button
            type="button"
            onClick={() => setToastNotification(null)}
            className="text-gray-400 hover:text-white p-0.5"
            aria-label="Fechar notificação"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </>
  );
}
