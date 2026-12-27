'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useMatchStream } from '../lib/useMatchStream';
import { getStoredAuth, clearStoredAuth } from '../lib/auth';
import Scoreboard, { ballChipStyle, formatBallChip } from '../components/Scoreboard';
import PredictPanel from '../components/PredictPanel';
import ChatPanel from '../components/ChatPanel';
import AskPanel from '../components/AskPanel';
import LeadersPanel from '../components/LeadersPanel';
import AdminPanel from '../components/AdminPanel';
import PwaManager from '../components/PwaManager';

const MOBILE_TABS = [
  { id: 'live', label: 'Live' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
  { id: 'leaders', label: 'Leaders' },
];

const DESKTOP_TABS = [
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
  { id: 'leaders', label: 'Leaders' },
];

export default function MatchCentrePage() {
  const [user, setUser] = useState(null);
  const [match, setMatch] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mobileTab, setMobileTab] = useState('live');
  const [desktopTab, setDesktopTab] = useState('predict');
  const [liveChat, setLiveChat] = useState([]);
  const [liveLeaderboard, setLiveLeaderboard] = useState(null);
  const [predictRefresh, setPredictRefresh] = useState(0);
  const [celebration, setCelebration] = useState(null);
  const lastOverRef = useRef(null);

  useEffect(() => {
    const auth = getStoredAuth();
    setUser(auth.user);
  }, []);

  const stream = useMatchStream('demo', 0, {
    onBall: (ball) => {
      if (ball.wicket) {
        setCelebration({ type: 'wicket', text: 'WICKET!', key: ball.seq });
      } else if (ball.runsOffBat === 6) {
        setCelebration({ type: 'six', text: 'SIX!', key: ball.seq });
      } else if (ball.runsOffBat === 4) {
        setCelebration({ type: 'four', text: 'FOUR!', key: ball.seq });
      }
      if (lastOverRef.current !== null && ball.over !== lastOverRef.current) {
        setPredictRefresh((n) => n + 1);
      }
      lastOverRef.current = ball.over;
    },
    onChat: (ev) => {
      if (ev.message) {
        setLiveChat((prev) => [...prev.slice(-40), ev.message]);
      }
    },
    onLeaderboard: (ev) => {
      if (Array.isArray(ev.leaderboard)) {
        setLiveLeaderboard(ev.leaderboard);
      }
    },
  });

  const fetchMatch = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/matches/demo');
      if (!res.ok) throw new Error(`Failed to load match (${res.status})`);
      const data = await res.json();
      setMatch(data);
      lastOverRef.current = data.currentOver ?? null;
      stream.seedInitialBalls(data.balls || [], data.lastSeq || 0);
    } catch (err) {
      setError(err.message || 'Could not load match');
    } finally {
      setLoading(false);
    }
  }, [stream.seedInitialBalls]);

  useEffect(() => {
    fetchMatch();
  }, [fetchMatch]);

  function handleLogout() {
    clearStoredAuth();
    setUser(null);
  }

  const liveMatch = stream.score ? { ...match, ...stream.score } : match;

  function renderBallFeed() {
    return (
      <section aria-label="Live ball-by-ball feed">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Ball-by-Ball Commentary
          </h2>
          <span className="text-[11px] text-slate-500 tabular-nums">
            Last seq #{stream.lastSeqRef.current}
          </span>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200"
          >
            <p>{error}</p>
            <button
              type="button"
              onClick={fetchMatch}
              className="mt-2 rounded-lg bg-red-500/20 px-3 py-1 font-semibold hover:bg-red-500/30"
            >
              Retry
            </button>
          </div>
        )}

        {loading && stream.balls.length === 0 ? (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-[#0f172f]" />
            ))}
          </div>
        ) : stream.balls.length === 0 ? (
          <div className="rounded-2xl border border-[#1e2948] bg-[#0f172f] p-8 text-center text-xs text-slate-400">
            Waiting for the next delivery...
          </div>
        ) : (
          <ul className="space-y-2">
            {stream.balls.map((ball) => (
              <li
                key={ball.seq}
                className="flex items-start gap-3 rounded-2xl border border-[#1e2948] bg-[#0f172f] p-3 transition hover:bg-[#141e3c]"
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-black tabular-nums ${ballChipStyle(ball)}`}
                >
                  {formatBallChip(ball)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="truncate font-semibold text-slate-200">
                      {ball.over}.{ball.ball} · {ball.bowler} to {ball.batter}
                    </span>
                    <span className="shrink-0 tabular-nums text-slate-500">
                      {ball.scoreAfter ? `${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}` : ''}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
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
    );
  }

  function renderInteractivePanel(tabId) {
    if (tabId === 'predict') {
      return <PredictPanel matchId="demo" user={user} refreshTrigger={predictRefresh} />;
    }
    if (tabId === 'chat') {
      return <ChatPanel matchId="demo" user={user} liveMessages={liveChat} />;
    }
    if (tabId === 'ask') {
      return <AskPanel matchId="demo" user={user} />;
    }
    return <LeadersPanel matchId="demo" user={user} liveLeaderboard={liveLeaderboard} />;
  }

  return (
    <div className="stadium-bg min-h-screen pb-20 lg:pb-10">
      <Scoreboard
        match={liveMatch}
        streamStatus={stream.status}
        loading={loading}
        user={user}
        onLogout={handleLogout}
        celebration={celebration}
        recentBalls={stream.balls}
      />

      <main className="mx-auto max-w-6xl px-3 pt-4 sm:px-4">
        <div className="mb-3 space-y-2.5">
          <PwaManager user={user} />
          {user?.role === 'admin' && <AdminPanel matchId="demo" />}
        </div>
        {/* Desktop two-column layout */}
        <div className="hidden lg:grid lg:grid-cols-12 lg:gap-6">
          <div className="lg:col-span-7">{renderBallFeed()}</div>
          <div className="lg:col-span-5">
            <div className="sticky top-[148px]">
              <div
                role="tablist"
                aria-label="Match centre panels"
                className="mb-3 grid grid-cols-4 gap-1 rounded-xl border border-[#1e2948] bg-[#0f172f] p-1"
              >
                {DESKTOP_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={desktopTab === t.id}
                    onClick={() => setDesktopTab(t.id)}
                    className={`rounded-lg py-2 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                      desktopTab === t.id
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-300 hover:bg-[#162040] hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {renderInteractivePanel(desktopTab)}
            </div>
          </div>
        </div>

        {/* Mobile single-column tabbed view */}
        <div className="lg:hidden">
          {mobileTab === 'live' ? renderBallFeed() : renderInteractivePanel(mobileTab)}
        </div>
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#1e2948] bg-[#070d1f]/95 backdrop-blur-md lg:hidden"
      >
        <div role="tablist" className="mx-auto grid max-w-lg grid-cols-5">
          {MOBILE_TABS.map((t) => {
            const active = mobileTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMobileTab(t.id)}
                className={`py-3 text-[11px] font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 ${
                  active ? 'text-emerald-400 border-t-2 border-emerald-400' : 'text-slate-400 border-t-2 border-transparent'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
