import { useCallback, useEffect, useRef, useState } from 'react';
import { formatBRL, formatQuantityByUnit } from '../constants/catalogDefaults';
import type { StoreOrder } from '../types';

const STORAGE_KEY = 'jer_prime_order_alerts_enabled';

function playOrderChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880]; // D5 -> A5 subtle clean alert
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.25);
    });
  } catch {
    // Ignore audio context restrictions before gesture
  }
}

async function dispatchNativeNotification(title: string, body: string, tag: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
        });
        return;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
    });
  } catch {
    // Fallback silently if notifications are blocked by OS/webview
  }
}

export function useOrderPushAlerts(orders: StoreOrder[], dataLoading: boolean) {
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [permission, setPermission] = useState<NotificationPermission>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'default';
  });

  const initializedRef = useRef(false);
  const seenOrderIdsRef = useRef<Set<string>>(new Set());

  const notificationsSupported = typeof window !== 'undefined' && 'Notification' in window;

  const toggleAlerts = useCallback(async () => {
    if (alertsEnabled) {
      setAlertsEnabled(false);
      try {
        localStorage.setItem(STORAGE_KEY, 'false');
      } catch {
        // ignore storage errors
      }
      return;
    }

    if (notificationsSupported && Notification.permission === 'default') {
      try {
        const result = await Notification.requestPermission();
        setPermission(result);
      } catch {
        // ignore permission prompt errors
      }
    } else if (notificationsSupported) {
      setPermission(Notification.permission);
    }

    setAlertsEnabled(true);
    try {
      localStorage.setItem(STORAGE_KEY, 'true');
    } catch {
      // ignore storage errors
    }

    playOrderChime();
    if (notificationsSupported && Notification.permission === 'granted') {
      void dispatchNativeNotification(
        'Alertas ativados · JER PRIME',
        'Você receberá um aviso sempre que surgir um novo pedido ou encomenda.',
        'jer-alerts-test'
      );
    }
  }, [alertsEnabled, notificationsSupported]);

  useEffect(() => {
    if (dataLoading && orders.length === 0) return;

    if (!initializedRef.current) {
      for (const o of orders) {
        seenOrderIdsRef.current.add(o.id);
      }
      initializedRef.current = true;
      return;
    }

    const newlyArrived = orders.filter(
      (o) =>
        !seenOrderIdsRef.current.has(o.id) &&
        (o.status === 'pending' || o.status === 'reserved')
    );

    for (const o of orders) {
      seenOrderIdsRef.current.add(o.id);
    }

    if (!alertsEnabled || newlyArrived.length === 0) return;

    playOrderChime();

    for (const order of newlyArrived.slice(0, 3)) {
      const originTitle =
        order.source === 'storefront'
          ? 'Novo Pedido na Vitrine · JER PRIME'
          : 'Nova Encomenda Registrada · JER PRIME';
      const summary =
        order.itemsSummary ||
        (order.items.length > 0
          ? order.items
              .map((i) => `${formatQuantityByUnit(i.quantityKg, i.unitLabel)} ${i.productName}`)
              .join(' + ')
          : `${formatQuantityByUnit(order.totalPackages, 'pacote')} selecionados`);
      const body = `${order.orderCode} · ${order.customerName}\n${summary} (${formatBRL(order.estimatedTotal)})`;
      void dispatchNativeNotification(originTitle, body, `order-${order.id}`);
    }
  }, [orders, dataLoading, alertsEnabled]);

  return {
    alertsEnabled,
    permission,
    notificationsSupported,
    toggleAlerts,
  };
}
