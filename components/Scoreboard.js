'use client';

import Link from 'next/link';

export function ballChipStyle(ball) {
  if (ball.wicket) return 'bg-red-500/20 text-red-300 border-red-500/50';
  if (ball.runsOffBat === 6) return 'bg-purple-500/20 text-purple-300 border-purple-500/50';
  if (ball.runsOffBat === 4) return 'bg-blue-500/20 text-blue-300 border-blue-500/50';
  if (ball.extraType) return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  return 'bg-slate-800/90 text-slate-200 border-slate-700';
}

export function formatBallChip(ball) {
  if (ball.label) return ball.label;
  if (ball.wicket) return 'W';
  if (ball.extraType === 'wide') return ball.extraRuns > 1 ? `${ball.extraRuns}wd` : 'wd';
  if (ball.extraType === 'noball') return ball.runsOffBat > 0 ? `${ball.runsOffBat}nb` : 'nb';
  if (ball.extraType === 'bye') return `${ball.extraRuns}b`;
  if (ball.extraType === 'legbye') return `${ball.extraRuns}lb`;
  return String(ball.totalRuns ?? 0);
}

export default function Scoreboard({
  match,
  streamStatus,
  loading,
  user,
  onLogout,
  celebration,
  recentBalls = [],
}) {
  const badgeStyle =
    streamStatus === 'live'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : streamStatus === 'offline'
      ? 'border-red-500/40 bg-red-500/15 text-red-300'
      : 'border-amber-500/40 bg-amber-500/15 text-amber-300';

  const badgeLabel =
    streamStatus === 'live'
      ? 'LIVE'
      : streamStatus === 'offline'
      ? 'OFFLINE'
      : 'RECONNECTING';

  const currentOverNum =
    recentBalls[0]?.over ?? match?.currentOver ?? Math.floor((match?.legalBalls || 0) / 6) + 1;
  const currentInningsNum = recentBalls[0]?.innings ?? match?.innings ?? 1;
  const overBalls = recentBalls
    .filter((b) => b.innings === currentInningsNum && b.over === currentOverNum)
    .slice()
    .reverse();

  return (
    <header className="sticky top-0 z-20 border-b border-[#1e2948] bg-[#070d1f]/90 backdrop-blur-md">
      <div className="mx-auto max-w-6xl px-3 py-3 sm:px-4">
        {/* Top bar: brand + live badge + auth */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500 text-xs font-black text-slate-950"
              aria-hidden="true"
            >
              KB
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold uppercase tracking-wider text-white">
                Krikbuzz Live
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {match?.battingTeam || 'Mumbai Mavericks'} vs{' '}
                {match?.bowlingTeam || 'Bengaluru Blazers'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide sm:text-xs ${badgeStyle}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full bg-current ${
                  streamStatus === 'live' ? 'animate-pulse' : ''
                }`}
                aria-hidden="true"
              />
              {badgeLabel}
            </span>

            {user ? (
              <div className="flex items-center gap-1.5">
                <span className="hidden text-xs font-semibold text-slate-300 sm:inline">
                  {user.name}
                  {user.role === 'admin' ? ' (Admin)' : ''}
                </span>
                <button
                  type="button"
                  onClick={onLogout}
                  className="rounded-lg border border-[#1e2948] bg-[#0f172f] px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:bg-[#162040] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  Log out
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                Log in
              </Link>
            )}
          </div>
        </div>

        {/* Main score strip */}
        <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2" aria-live="polite">
          {loading && !match ? (
            <div className="h-9 w-48 animate-pulse rounded-lg bg-slate-800" />
          ) : (
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="text-3xl font-black tracking-tight text-white tabular-nums sm:text-4xl">
                {match?.battingCode ? `${match.battingCode} ` : ''}
                {match?.runs ?? 0}/{match?.wickets ?? 0}
              </span>
              <span className="text-sm font-semibold text-slate-300 tabular-nums sm:text-base">
                ({match?.overs ?? '0.0'} ov)
              </span>
              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 tabular-nums">
                CRR {Number(match?.runRate ?? 0).toFixed(2)}
              </span>
              {match?.target ? (
                <span className="rounded-md bg-blue-500/15 px-2 py-0.5 text-[11px] font-semibold text-blue-300 tabular-nums">
                  Target {match.target} · RRR {Number(match.requiredRate ?? 0).toFixed(2)}
                </span>
              ) : null}
            </div>
          )}

          {/* Celebration pill on 4 / 6 / W */}
          {celebration && (
            <div
              key={celebration.key}
              className={`animate-celebrate rounded-full border px-3 py-0.5 text-xs font-black tracking-wide ${
                celebration.type === 'wicket'
                  ? 'border-red-400/60 bg-red-500/25 text-red-200'
                  : celebration.type === 'six'
                  ? 'border-purple-400/60 bg-purple-500/25 text-purple-200'
                  : 'border-blue-400/60 bg-blue-500/25 text-blue-200'
              }`}
            >
              {celebration.text}
            </div>
          )}
        </div>

        {/* Crease & This Over row */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {match?.striker ? (
              <span>
                <span className="font-semibold text-white">{match.striker}*</span>
                <span className="text-slate-500"> &amp; </span>
                <span>{match.nonStriker}</span>
              </span>
            ) : null}
            {match?.bowler ? (
              <span className="text-slate-400">
                Bowl: <span className="font-semibold text-slate-200">{typeof match.bowler === 'string' ? match.bowler : match.bowler.name}</span>
              </span>
            ) : null}
          </div>

          {overBalls.length > 0 && (
            <div className="flex items-center gap-1" aria-label={`This over: over ${currentOverNum}`}>
              <span className="mr-1 text-[10px] font-semibold uppercase text-slate-500">
                Ov {currentOverNum}:
              </span>
              {overBalls.slice(-8).map((b) => (
                <span
                  key={b.seq}
                  className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md border px-1 text-[10px] font-bold tabular-nums ${ballChipStyle(b)}`}
                >
                  {formatBallChip(b)}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

