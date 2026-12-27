'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/auth';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

export default function PwaManager({ user }) {
  const [offlineTime, setOfflineTime] = useState(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [pushMsg, setPushMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    // Register service worker only in production
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const updateOnline = () => {
      if (!navigator.onLine) {
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        setOfflineTime(`${hh}:${mm}`);
      } else {
        setOfflineTime(null);
      }
    };
    updateOnline();
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);

    // Check if push is enabled on server
    fetch('/api/push/public-key')
      .then((r) => r.json())
      .then((d) => setPushEnabled(Boolean(d.enabled && d.publicKey)))
      .catch(() => {});

    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  async function handleSubscribe() {
    if (!user) {
      setPushMsg('Log in first to enable wicket alerts.');
      return;
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushMsg('Push notifications are not supported in this browser.');
      return;
    }
    setBusy(true);
    setPushMsg('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPushMsg('Notification permission was denied.');
        return;
      }
      const keyRes = await fetch('/api/push/public-key').then((r) => r.json());
      if (!keyRes.publicKey) {
        setPushMsg('Push is not configured on this server yet.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey),
      });
      const { ok, data } = await apiFetch('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify(sub.toJSON()),
      });
      if (ok) {
        setSubscribed(true);
        setPushMsg('Wicket alerts enabled (max 1 per minute).');
      } else {
        setPushMsg(data.error || 'Could not subscribe.');
      }
    } catch {
      setPushMsg('Could not enable push alerts here.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUnsubscribe() {
    setBusy(true);
    setPushMsg('');
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      const endpoint = sub?.endpoint;
      if (sub) await sub.unsubscribe();
      await apiFetch('/api/push/subscribe', {
        method: 'DELETE',
        body: JSON.stringify({ endpoint }),
      });
      setSubscribed(false);
      setPushMsg('Wicket alerts turned off.');
    } catch {
      setPushMsg('Could not turn off alerts.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      {offlineTime && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-center text-xs font-semibold text-amber-200"
        >
          Offline, last updated {offlineTime}
        </div>
      )}

      {pushEnabled && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1e2948] bg-[#0f172f] px-3 py-2 text-[11px]">
          <div className="text-slate-300">
            <span className="font-semibold text-white">Wicket Push Alerts</span>
            <span className="ml-2 text-slate-400">iPhone requires Add to Home Screen.</span>
          </div>
          <div className="flex items-center gap-2">
            {pushMsg && <span className="text-emerald-300">{pushMsg}</span>}
            {subscribed ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleUnsubscribe}
                className="rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 py-1 font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-50"
              >
                Turn off alerts
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleSubscribe}
                className="rounded-lg bg-emerald-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                Alert me on wickets
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

