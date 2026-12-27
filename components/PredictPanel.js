'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { apiFetch } from '../lib/auth';

const BUCKETS = [
  { id: '0-5', label: '0–5', desc: 'Quiet over' },
  { id: '6-10', label: '6–10', desc: 'Steady over' },
  { id: '11+', label: '11+', desc: 'Big over!' },
];

export default function PredictPanel({ matchId = 'demo', user, refreshTrigger = 0 }) {
  const [openOvers, setOpenOvers] = useState([]);
  const [history, setHistory] = useState([]);
  const [selectedOver, setSelectedOver] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'ok'|'err', text }

  const loadMine = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const { ok, data } = await apiFetch(`/api/matches/${matchId}/predictions/mine`);
    if (ok) {
      setOpenOvers(data.openOvers || []);
      setHistory(data.predictions || []);
      if ((data.openOvers || []).length > 0) {
        setSelectedOver((prev) => {
          const stillOpen = data.openOvers.find(
            (o) => prev && o.innings === prev.innings && o.over === prev.over
          );
          return stillOpen || data.openOvers[0];
        });
      } else {
        setSelectedOver(null);
      }
    }
    setLoading(false);
  }, [matchId, user]);

  useEffect(() => {
    loadMine();
  }, [loadMine, refreshTrigger]);

  async function submitPick(bucket) {
    if (!selectedOver) return;
    setSubmitting(true);
    setFeedback(null);
    const { ok, data } = await apiFetch(`/api/matches/${matchId}/predictions`, {
      method: 'POST',
      body: JSON.stringify({
        innings: selectedOver.innings,
        over: selectedOver.over,
        bucket,
      }),
    });
    if (ok) {
      setFeedback({
        type: 'ok',
        text: `Locked in "${bucket}" for Innings ${selectedOver.innings}, Over ${selectedOver.over}!`,
      });
      await loadMine();
    } else {
      setFeedback({ type: 'err', text: data.error || 'Could not place prediction' });
    }
    setSubmitting(false);
  }

  if (!user) {
    return (
      <div className="rounded-2xl border border-[#1e2948] bg-[#0f172f] p-6 text-center">
        <p className="text-sm font-semibold text-white">Predict the next over</p>
        <p className="mt-1 text-xs text-slate-400">
          Log in to pick 0–5, 6–10, or 11+ runs. Exact = 10 pts, neighbour = 3 pts.
        </p>
        <Link
          href="/login"
          className="mt-4 inline-block rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
        >
          Log in to play
        </Link>
      </div>
    );
  }

  const alreadyPickedForSelected =
    selectedOver &&
    history.find(
      (h) =>
        h.cycle === selectedOver.cycle &&
        h.innings === selectedOver.innings &&
        h.over === selectedOver.over
    );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#1e2948] bg-[#0f172f] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">Predict Next Over</h2>
            <p className="text-xs text-slate-400">
              Exact bucket: <span className="text-emerald-300 font-semibold">10 pts</span> ·
              Neighbour: <span className="text-blue-300 font-semibold">3 pts</span>
            </p>
          </div>
          {openOvers.length > 1 && (
            <div className="flex gap-1">
              {openOvers.map((o) => {
                const active =
                  selectedOver &&
                  selectedOver.innings === o.innings &&
                  selectedOver.over === o.over;
                return (
                  <button
                    key={`${o.cycle}-${o.innings}-${o.over}`}
                    type="button"
                    onClick={() => setSelectedOver(o)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      active
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    Inn {o.innings} · Ov {o.over}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {loading && !selectedOver ? (
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-800" />
            ))}
          </div>
        ) : !selectedOver ? (
          <p className="mt-4 rounded-xl bg-[#070d1f] p-3 text-center text-xs text-slate-400">
            Waiting for the next predictable over...
          </p>
        ) : (
          <>
            <p className="mt-3 text-xs font-semibold text-emerald-400">
              Open: Innings {selectedOver.innings}, Over {selectedOver.over}
              {alreadyPickedForSelected ? ' (You picked!)' : ''}
            </p>

            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {BUCKETS.map((b) => {
                const picked = alreadyPickedForSelected?.bucket === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    disabled={submitting || Boolean(alreadyPickedForSelected)}
                    onClick={() => submitPick(b.id)}
                    className={`flex flex-col items-center justify-center rounded-xl border p-3 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:cursor-not-allowed ${
                      picked
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                        : 'border-[#1e2948] bg-[#070d1f] text-white hover:border-emerald-500/60 hover:bg-[#162040] disabled:opacity-50'
                    }`}
                  >
                    <span className="text-lg font-black tabular-nums">{b.label}</span>
                    <span className="mt-0.5 text-[10px] text-slate-400">{b.desc}</span>
                    {picked && (
                      <span className="mt-1 rounded bg-emerald-500/30 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-200">
                        Picked
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-3 rounded-xl px-3 py-2 text-xs font-medium ${
              feedback.type === 'ok'
                ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border border-red-500/30 bg-red-500/10 text-red-200'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-[#1e2948] bg-[#0f172f] p-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          My Predictions
        </h3>
        {history.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">No predictions yet. Pick an over above!</p>
        ) : (
          <ul className="mt-2.5 space-y-1.5 max-h-60 overflow-y-auto slim-scroll">
            {history.slice(0, 20).map((h) => (
              <li
                key={h._id}
                className="flex items-center justify-between rounded-xl border border-[#1e2948] bg-[#070d1f] px-3 py-2 text-xs"
              >
                <span className="text-slate-300">
                  Inn {h.innings} · Ov {h.over} ·{' '}
                  <strong className="text-white">{h.bucket}</strong>
                </span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                    h.status === 'scored'
                      ? h.points === 10
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : h.points === 3
                        ? 'bg-blue-500/20 text-blue-300'
                        : 'bg-slate-800 text-slate-400'
                      : h.status === 'void'
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {h.status === 'scored' ? `+${h.points} pts` : h.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

