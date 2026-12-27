'use client';

import { useEffect, useState, useCallback } from 'react';
import { useMatchStream } from '../lib/useMatchStream';

function chipClass(ball) {
  if (ball.wicket) return 'bg-red-500/20 text-red-300 border-red-500/40';
  if (ball.runsOffBat === 6) return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
  if (ball.runsOffBat === 4) return 'bg-blue-500/20 text-blue-300 border-blue-500/40';
  if (ball.extraType) return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  return 'bg-slate-800 text-slate-200 border-slate-700';
}

function ballLabel(ball) {
  if (ball.wicket) return 'W';
  if (ball.extraType === 'wide') return ball.extraRuns > 1 ? `${ball.extraRuns}wd` : 'WD';
  if (ball.extraType === 'noball') return ball.runsOffBat > 0 ? `${ball.runsOffBat}nb` : 'NB';
  if (ball.extraType === 'bye') return `${ball.extraRuns}b`;
  if (ball.extraType === 'legbye') return `${ball.extraRuns}lb`;
  return String(ball.totalRuns);
}

export default function HomePage() {
  const [match, setMatch] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const stream = useMatchStream('demo');

  const fetchMatch = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/matches/demo');
      if (!res.ok) throw new Error(`Failed to load match (${res.status})`);
      const data = await res.json();
      setMatch(data);
      stream.seedInitialBalls(data.balls || [], data.lastSeq || 0);
    } catch (err) {
      setError(err.message || 'Could not load live match');
    } finally {
      setLoading(false);
    }
  }, [stream.seedInitialBalls]);

  useEffect(() => {
    fetchMatch();
  }, [fetchMatch]);

  const live = stream.score || match;
  const badgeColor =
    stream.status === 'live'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
      : stream.status === 'offline'
      ? 'border-red-500/40 bg-red-500/10 text-red-400'
      : 'border-amber-500/40 bg-amber-500/10 text-amber-300';

  const badgeText =
    stream.status === 'live'
      ? 'LIVE'
      : stream.status === 'offline'
      ? 'OFFLINE'
      : 'RECONNECTING';

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-4 pb-16 pt-4">
      <header className="sticky top-0 z-10 rounded-2xl border border-slate-800 bg-[#0f172f]/95 p-4 shadow-lg backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Krikbuzz Live · Match Centre
            </p>
            <h1 className="text-lg font-bold text-white">
              {live?.battingTeam || 'Mumbai Mavericks'} vs{' '}
              {live?.bowlingTeam || 'Bengaluru Blazers'}
            </h1>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${badgeColor}`}
          >
            <span className="h-2 w-2 rounded-full bg-current" aria-hidden="true" />
            {badgeText}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-baseline gap-3" aria-live="polite">
          {loading && !live ? (
            <div className="h-9 w-40 animate-pulse rounded-lg bg-slate-800" />
          ) : (
            <>
              <span className="text-4xl font-extrabold tabular-nums text-white">
                {live?.runs ?? 0}/{live?.wickets ?? 0}
              </span>
              <span className="text-base font-semibold text-slate-300 tabular-nums">
                ({live?.overs ?? '0.0'} ov)
              </span>
              <span className="rounded-lg bg-slate-800 px-2 py-0.5 text-xs font-medium text-emerald-300 tabular-nums">
                CRR {Number(live?.runRate ?? 0).toFixed(2)}
              </span>
              {live?.target ? (
                <span className="rounded-lg bg-slate-800 px-2 py-0.5 text-xs font-medium text-blue-300 tabular-nums">
                  Target {live.target} · RRR {Number(live.requiredRate ?? 0).toFixed(2)}
                </span>
              ) : null}
            </>
          )}
        </div>

        {live?.striker && (
          <p className="mt-2 text-xs text-slate-400">
            Batting: <span className="font-semibold text-slate-200">{live.striker}*</span> &amp;{' '}
            <span>{live.nonStriker}</span> · Bowling:{' '}
            <span className="font-semibold text-slate-200">{live.bowler}</span>
          </p>
        )}
      </header>

      <section className="mt-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
            Live Ball-by-Ball Feed
          </h2>
          <span className="text-xs text-slate-500 tabular-nums">
            Last seq #{stream.lastSeqRef.current}
          </span>
        </div>

        {error && (
          <div className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
            <p>{error}</p>
            <button
              type="button"
              onClick={fetchMatch}
              className="mt-2 rounded-lg bg-red-500/20 px-3 py-1 text-xs font-semibold text-red-100 hover:bg-red-500/30"
            >
              Retry
            </button>
          </div>
        )}

        {loading && stream.balls.length === 0 ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-900" />
            ))}
          </div>
        ) : stream.balls.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0f172f] p-6 text-center text-sm text-slate-400">
            Waiting for the next delivery...
          </div>
        ) : (
          <ul className="space-y-2">
            {stream.balls.map((ball) => (
              <li
                key={ball.seq}
                className="flex items-start gap-3 rounded-xl border border-slate-800 bg-[#0f172f] p-3"
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-xs font-bold ${chipClass(ball)}`}
                >
                  {ballLabel(ball)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="font-semibold text-slate-200">
                      Ov {ball.over}.{ball.ball} · {ball.bowler} to {ball.batter}
                    </span>
                    <span className="tabular-nums text-slate-500">#{ball.seq}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-300">
                    {ball.commentary ||
                      (ball.wicket
                        ? `WICKET! ${ball.wicket.playerOut} (${ball.wicket.kind})`
                        : ball.extraType
                        ? `${ball.extraType} (${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'})`
                        : `${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'}`)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
