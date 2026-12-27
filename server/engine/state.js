import {
  createInitialMatchState,
  applyBall,
  formatOvers,
  calcRunRate,
  MAX_BALLS,
} from './rules.js';

/**
 * Rebuild in-memory match state from stored balls of the current cycle.
 */
export function replayCycleBalls(matchId, cycle, balls, lastSeq = 0) {
  let state = createInitialMatchState(matchId, cycle, lastSeq);
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  for (const b of sorted) {
    if (state.matchOver) break;
    const res = applyBall(
      state,
      {
        bowler: b.bowler,
        runsOffBat: b.runsOffBat,
        extraType: b.extraType || null,
        extraRuns: b.extraRuns || 0,
        wicket: b.wicket || null,
      },
      b.seq
    );
    state = res.state;
  }
  if (lastSeq > state.lastSeq) {
    state.lastSeq = lastSeq;
  }
  return state;
}

/**
 * Build a clean public scoreboard snapshot for API responses and match list.
 */
export function buildMatchSnapshot(state) {
  const activeInnings = state.inningsData[state.innings];
  const currentOver = Math.floor(activeInnings.legalBalls / 6) + 1;
  const remainingRuns =
    state.innings === 2 && state.target !== null
      ? Math.max(0, state.target - activeInnings.runs)
      : null;
  const remainingBalls = Math.max(0, MAX_BALLS - activeInnings.legalBalls);
  const requiredRate =
    state.innings === 2 && state.target !== null && remainingRuns > 0 && remainingBalls > 0
      ? calcRunRate(remainingRuns, remainingBalls)
      : 0;

  const strikerStats = activeInnings.batters[activeInnings.striker] || {
    name: activeInnings.striker,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
  };
  const nonStrikerStats = activeInnings.batters[activeInnings.nonStriker] || {
    name: activeInnings.nonStriker,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
  };
  const bowlerKey = activeInnings.currentBowler || activeInnings.lastBowler;
  const bowlerStats = bowlerKey
    ? activeInnings.bowlers[bowlerKey] || {
        name: bowlerKey,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
      }
    : null;

  return {
    matchId: state.matchId,
    cycle: state.cycle,
    lastSeq: state.lastSeq,
    status: state.matchOver ? 'completed' : 'live',
    result: state.result,
    innings: state.innings,
    currentOver,
    teams: state.teams.map((t) => ({ code: t.code, name: t.name })),
    battingTeam: activeInnings.battingTeam,
    battingCode: activeInnings.battingCode,
    bowlingTeam: activeInnings.bowlingTeam,
    bowlingCode: activeInnings.bowlingCode,
    runs: activeInnings.runs,
    wickets: activeInnings.wickets,
    legalBalls: activeInnings.legalBalls,
    overs: formatOvers(activeInnings.legalBalls),
    runRate: calcRunRate(activeInnings.runs, activeInnings.legalBalls),
    target: state.target,
    remainingRuns,
    remainingBalls,
    requiredRate,
    innings1: {
      battingTeam: state.inningsData[1].battingTeam,
      battingCode: state.inningsData[1].battingCode,
      runs: state.inningsData[1].runs,
      wickets: state.inningsData[1].wickets,
      overs: formatOvers(state.inningsData[1].legalBalls),
    },
    batters: [
      { ...strikerStats, onStrike: true },
      { ...nonStrikerStats, onStrike: false },
    ],
    bowler: bowlerStats
      ? {
          ...bowlerStats,
          overs: formatOvers(bowlerStats.legalBalls),
          economy: calcRunRate(bowlerStats.runsConceded, bowlerStats.legalBalls),
        }
      : null,
    thisOver: activeInnings.thisOver,
  };
}

