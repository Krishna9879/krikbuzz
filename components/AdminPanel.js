'use client';

import { useState } from 'react';
import { apiFetch } from '../lib/auth';

export default function AdminPanel({ matchId = 'demo' }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function runAction(action) {
    setBusy(true);
    setMsg('');
    const { ok, data } = await apiFetch(`/api/matches/${matchId}/simulate`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    if (ok) {
      setMsg(`Executed: ${action}`);
    } else {
      setMsg(data.error || `Failed: ${action}`);
    }
    setBusy(false);
  }

  return (
    <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
          Admin Simulator Controls
        </p>
        {msg && <span className="text-[11px] text-amber-200">{msg}</span>}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {[
          { action: 'step', label: 'Next Ball' },
          { action: 'wicket', label: 'Force Wicket' },
          { action: 'pause', label: 'Pause 30s' },
          { action: 'restart', label: 'Restart Match' },
        ].map((btn) => (
          <button
            key={btn.action}
            type="button"
            disabled={busy}
            onClick={() => runAction(btn.action)}
            className="rounded-lg border border-amber-500/40 bg-[#0f172f] px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
          >
            {btn.label}
          </button>
        ))}
      </div>
    </div>
  );
}

