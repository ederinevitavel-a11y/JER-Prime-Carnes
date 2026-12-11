import { useState } from 'react';
import { AlertTriangle, Bell, BellRing, Check, PackagePlus, Volume2, X } from 'lucide-react';
import { formatQuantityByUnit, normalizePricingUnit } from '../../constants/catalogDefaults';
import {
  acknowledgeNotification,
  type ActivePartnerActor,
} from '../../services/firestoreService';
import type { DashboardTab, PricingUnit, Product, StockNotification } from '../../types';

interface NotificationsPanelProps {
  open: boolean;
  onClose: () => void;
  notifications: StockNotification[];
  products?: Product[];
  actor: ActivePartnerActor;
  onGoToInventory: (tab: DashboardTab) => void;
  orderAlerts?: {
    enabled: boolean;
    permission: NotificationPermission;
    supported: boolean;
    onToggle: () => Promise<void>;
  };
}

export function NotificationsPanel({
  open,
  onClose,
  notifications,
  products = [],
  actor,
  onGoToInventory,
  orderAlerts,
}: NotificationsPanelProps) {
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [ackError, setAckError] = useState<string | null>(null);

  if (!open) return null;

  const productUnitMap = new Map<string, PricingUnit>();
  for (const p of products) {
    productUnitMap.set(p.id, normalizePricingUnit(p.unitLabel));
  }

  const sorted = [...notifications].sort((a, b) => {
    const order = { unread: 0, acknowledged: 1, resolved: 2 };
    return order[a.status] - order[b.status];
  });

  const handleAcknowledge = async (notif: StockNotification) => {
    setAckError(null);
    setAcknowledgingId(notif.id);
    try {
      await acknowledgeNotification(notif, actor);
    } catch (err) {
      setAckError(
        err instanceof Error ? err.message : 'Não foi possível marcar o alerta como ciente.'
      );
    } finally {
      setAcknowledgingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-stone-900 border-l border-stone-200 dark:border-stone-800 h-[100dvh] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="w-4 h-4 text-red-800 dark:text-red-400 shrink-0" />
            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-50 break-words leading-snug">
              Alertas de Estoque Mínimo
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar notificações"
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {orderAlerts && (
            <div className="p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/80 dark:bg-stone-950/60 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  {orderAlerts.enabled ? (
                    <BellRing className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-stone-500 dark:text-stone-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-stone-900 dark:text-stone-100 break-words">
                      Avisos de Novas Encomendas
                    </p>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-snug mt-0.5 break-words">
                      {orderAlerts.enabled
                        ? 'Ativado: toca um aviso e notifica na tela quando chegar um novo pedido da vitrine ou encomenda.'
                        : 'Ative para receber notificação na tela e som quando chegar uma encomenda com o app aberto.'}
                    </p>
                  </div>
                </div>
              </div>

              {orderAlerts.enabled && orderAlerts.supported && orderAlerts.permission === 'denied' && (
                <p className="text-[11px] text-amber-800 dark:text-amber-300">
                  As notificações estão bloqueadas no navegador. O aviso sonoro continua funcionando; para ver na tela, libere as notificações nas configurações do navegador.
                </p>
              )}

              <button
                type="button"
                onClick={() => void orderAlerts.onToggle()}
                className={`w-full min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  orderAlerts.enabled
                    ? 'border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800'
                    : 'bg-red-800 hover:bg-red-700 text-stone-50'
                }`}
              >
                {orderAlerts.enabled
                  ? 'Desativar Avisos no Dispositivo'
                  : 'Ativar Avisos de Encomendas'}
              </button>
            </div>
          )}

          {ackError && (
            <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {ackError}
            </div>
          )}

          {sorted.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Bell className="w-8 h-8 text-stone-300 dark:text-stone-700 mx-auto" />
              <p className="text-sm text-stone-500 dark:text-stone-400">
                Todos os cortes estão acima do estoque mínimo de segurança.
              </p>
            </div>
          ) : (
            sorted.map((notif) => (
              <div
                key={notif.id}
                className={`p-4 rounded-xl border space-y-2.5 ${
                  notif.status === 'resolved'
                    ? 'border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/40 opacity-75'
                    : notif.severity === 'critical'
                    ? 'border-red-300 dark:border-red-800 bg-red-50/60 dark:bg-red-950/25'
                    : 'border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/25'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 ${
                        notif.status === 'resolved'
                          ? 'text-emerald-600'
                          : notif.severity === 'critical'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    />
                    <span className="text-xs font-bold text-stone-900 dark:text-stone-100 break-words">
                      {notif.productName}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 shrink-0">
                    {notif.status === 'unread'
                      ? 'Não lido'
                      : notif.status === 'acknowledged'
                      ? 'Ciente'
                      : 'Normalizado'}
                  </span>
                </div>

                <p className="text-xs text-stone-700 dark:text-stone-300 leading-relaxed break-words">
                  {notif.message}
                </p>

                <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 font-mono-tabular">
                  <span>
                    Atual: {formatQuantityByUnit(notif.currentStockKg, productUnitMap.get(notif.productId))}
                  </span>
                  <span>
                    Segurança: {formatQuantityByUnit(notif.minStockKg, productUnitMap.get(notif.productId))}
                  </span>
                </div>

                {notif.status !== 'resolved' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {notif.status === 'unread' && (
                      <button
                        type="button"
                        disabled={acknowledgingId === notif.id}
                        onClick={() => handleAcknowledge(notif)}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-0 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 text-xs font-medium hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap disabled:opacity-60"
                      >
                        <Check className="w-3.5 h-3.5" />
                        {acknowledgingId === notif.id ? 'Salvando...' : 'Marcar Ciente'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onGoToInventory('inventory');
                      }}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-0 py-1.5 rounded-lg bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <PackagePlus className="w-3.5 h-3.5" />
                      Repor Estoque
                    </button>
                  </div>
                )}

                {notif.acknowledgedByName && (
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    Confirmado por {notif.acknowledgedByName}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
