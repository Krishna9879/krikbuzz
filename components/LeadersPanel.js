'use client';

import { useEffect, useState, useCallback } from 'react';
import { apiFetch } from '../lib/auth';

export default function LeadersPanel({ matchId = 'demo', user, liveLeaderboard = null }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadLeaderboard = useCallback(async () => {
    setLoading(true);
    setError('');
    const { ok, data } = await apiFetch(`/api/matches/${matchId}/leaderboard`);
    if (ok) setRows(data.leaderboard || []);
    else setError(data.error || 'Could not load leaderboard');
    setLoading(false);
  }, [matchId]);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  useEffect(() => {
    if (Array.isArray(liveLeaderboard)) {
      setRows(liveLeaderboard);
    }
  }, [liveLeaderboard]);

  return (
    <div className="rounded-2xl border border-[#1e2948] bg-[#0f172f] p-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Prediction Leaderboard</h2>
          <p className="text-[11px] text-slate-400">Updates live after every over</p>
        </div>
        <button
          type="button"
          onClick={loadLeaderboard}
          className="rounded-lg border border-[#1e2948] bg-[#070d1f] px-2 py-1 text-[10px] font-semibold text-slate-300 hover:bg-[#162040]"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
          {error}{' '}
          <button type="button" onClick={loadLeaderboard} className="underline">
            Retry
          </button>
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="mt-3 space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-xl bg-slate-800" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-4 rounded-xl bg-[#070d1f] p-5 text-center text-xs text-slate-500">
          No scored predictions yet. Be the first on the board!
        </p>
      ) : (
        <ul className="slim-scroll mt-3 max-h-80 space-y-1.5 overflow-y-auto">
          {rows.map((r) => {
            const isMe = user && r.userId === user.id;
            return (
              <li
                key={r.userId}
                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                  isMe
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-white'
                    : 'border-[#1e2948] bg-[#070d1f] text-slate-200'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-800 text-[11px] font-black tabular-nums text-emerald-300">
                    {r.rank}
                  </span>
                  <span className="truncate font-semibold">{r.name}</span>
                  {isMe && (
                    <span className="rounded bg-emerald-500 px-1.5 py-0.5 text-[9px] font-black text-slate-950">
                      YOU
                    </span>
                  )}
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <span className="font-black text-white">{r.points} pts</span>
                  <span className="ml-2 text-[10px] text-slate-400">{r.correct} exact</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

