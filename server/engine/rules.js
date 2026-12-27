import { TEAMS } from './teams.js';

export const MAX_OVERS = 20;
export const BALLS_PER_OVER = 6;
export const MAX_BALLS = MAX_OVERS * BALLS_PER_OVER; // 120
export const MAX_WICKETS = 10;
export const MAX_OVERS_PER_BOWLER = 4;
export const WICKET_KINDS = ['bowled', 'caught', 'lbw', 'run out'];

export function formatOvers(legalBalls) {
  const balls = Math.max(0, Math.floor(legalBalls || 0));
  return `${Math.floor(balls / BALLS_PER_OVER)}.${balls % BALLS_PER_OVER}`;
}

export function calcRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((runs * BALLS_PER_OVER) / legalBalls).toFixed(2));
}

function createEmptyBatterStats(name) {
  return { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: null };
}

function createEmptyBowlerStats(name) {
  return { name, legalBalls: 0, runsConceded: 0, wickets: 0, wides: 0, noBalls: 0 };
}

function createInningsState(inningsNumber, battingTeam, bowlingTeam) {
  return {
    innings: inningsNumber,
    battingTeam: battingTeam.name,
    battingCode: battingTeam.code,
    bowlingTeam: bowlingTeam.name,
    bowlingCode: bowlingTeam.code,
    battingOrder: [...battingTeam.players],
    bowlerPool: [...bowlingTeam.bowlers],
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0, total: 0 },
    fours: 0,
    sixes: 0,
    striker: battingTeam.players[0],
    nonStriker: battingTeam.players[1],
    nextBatterIdx: 2,
    currentBowler: bowlingTeam.bowlers[0],
    lastBowler: null,
    batters: {
      [battingTeam.players[0]]: createEmptyBatterStats(battingTeam.players[0]),
      [battingTeam.players[1]]: createEmptyBatterStats(battingTeam.players[1]),
    },
    bowlers: {
      [bowlingTeam.bowlers[0]]: createEmptyBowlerStats(bowlingTeam.bowlers[0]),
    },
    overRuns: {}, // { [overNumber]: runs }
    thisOver: [],
    lastWicket: null,
    complete: false,
  };
}

export function createInitialMatchState(matchId = 'demo', cycle = 1, lastSeq = 0, teams = TEAMS) {
  const [teamA, teamB] = cycle % 2 === 1 ? [teams[0], teams[1]] : [teams[1], teams[0]];
  return {
    matchId,
    cycle,
    lastSeq,
    teams: [teamA, teamB],
    innings: 1,
    target: null,
    inningsData: {
      1: createInningsState(1, teamA, teamB),
      2: createInningsState(2, teamB, teamA),
    },
    matchOver: false,
    result: null,
  };
}

function cloneState(state) {
  return structuredClone(state);
}

export function getEligibleBowlers(inn) {
  const maxBalls = MAX_OVERS_PER_BOWLER * BALLS_PER_OVER;
  return inn.bowlerPool.filter((name) => {
    const stats = inn.bowlers[name];
    const bowled = stats ? stats.legalBalls : 0;
    return bowled < maxBalls && name !== inn.lastBowler;
  });
}

export function pickBowler(inn, rng = Math.random) {
  const eligible = getEligibleBowlers(inn);
  if (eligible.length === 0) {
    // Fallback shouldn't happen in a valid 5-bowler T20 side
    return inn.bowlerPool.find((b) => b !== inn.lastBowler) || inn.bowlerPool[0];
  }
  const idx = Math.floor(rng() * eligible.length);
  return eligible[Math.min(idx, eligible.length - 1)];
}

/**
 * Generate a realistic delivery outcome.
 * Wickets are never generated on wides or no-balls.
 */
export function pickDelivery(state, rng = Math.random, options = {}) {
  const inn = state.inningsData[state.innings];
  const bowler = inn.currentBowler || pickBowler(inn, rng);

  if (options.forceWicket) {
    const kind = WICKET_KINDS[Math.floor(rng() * WICKET_KINDS.length)];
    return {
      bowler,
      runsOffBat: 0,
      extraType: null,
      extraRuns: 0,
      wicket: { kind, playerOut: inn.striker },
    };
  }

  const roll = rng();
  if (roll < 0.045) {
    // Wide
    return { bowler, runsOffBat: 0, extraType: 'wide', extraRuns: 1, wicket: null };
  }
  if (roll < 0.065) {
    // No-ball (can have runs off the bat)
    const batRoll = rng();
    const runsOffBat = batRoll < 0.55 ? 0 : batRoll < 0.78 ? 1 : batRoll < 0.88 ? 2 : batRoll < 0.96 ? 4 : 6;
    return { bowler, runsOffBat, extraType: 'noball', extraRuns: 1, wicket: null };
  }
  if (roll < 0.085) {
    // Bye or leg bye
    const extraType = rng() < 0.4 ? 'bye' : 'legbye';
    const extraRuns = rng() < 0.8 ? 1 : 2;
    return { bowler, runsOffBat: 0, extraType, extraRuns, wicket: null };
  }
  if (roll < 0.135) {
    // Wicket (0 runs)
    const kind = WICKET_KINDS[Math.floor(rng() * WICKET_KINDS.length)];
    return {
      bowler,
      runsOffBat: 0,
      extraType: null,
      extraRuns: 0,
      wicket: { kind, playerOut: inn.striker },
    };
  }

  // Normal legal delivery
  const runRoll = rng();
  let runsOffBat = 0;
  if (runRoll < 0.34) runsOffBat = 0;
  else if (runRoll < 0.68) runsOffBat = 1;
  else if (runRoll < 0.80) runsOffBat = 2;
  else if (runRoll < 0.82) runsOffBat = 3;
  else if (runRoll < 0.93) runsOffBat = 4;
  else runsOffBat = 6;

  return { bowler, runsOffBat, extraType: null, extraRuns: 0, wicket: null };
}

function buildScoreAfter(state, inn, overCompleted, inningsEnded, matchEnded) {
  const remainingRuns =
    state.innings === 2 && state.target !== null
      ? Math.max(0, state.target - inn.runs)
      : null;
  const remainingBalls = Math.max(0, MAX_BALLS - inn.legalBalls);
  const requiredRate =
    state.innings === 2 && state.target !== null && remainingRuns > 0 && remainingBalls > 0
      ? calcRunRate(remainingRuns, remainingBalls)
      : 0;

  return {
    innings: state.innings,
    battingTeam: inn.battingTeam,
    battingCode: inn.battingCode,
    bowlingTeam: inn.bowlingTeam,
    bowlingCode: inn.bowlingCode,
    runs: inn.runs,
    wickets: inn.wickets,
    legalBalls: inn.legalBalls,
    overs: formatOvers(inn.legalBalls),
    runRate: calcRunRate(inn.runs, inn.legalBalls),
    target: state.target,
    requiredRate,
    remainingRuns,
    remainingBalls,
    striker: inn.striker,
    nonStriker: inn.nonStriker,
    bowler: inn.currentBowler || inn.lastBowler,
    overCompleted,
    inningsEnded,
    matchEnded,
    result: state.result,
  };
}

/**
 * Pure function: apply one delivery to a match state.
 * Returns { state: nextState, ballRecord, overCompleted, inningsEnded, matchEnded }.
 */
export function applyBall(prevState, delivery, seq) {
  const state = cloneState(prevState);
  if (state.matchOver) {
    throw new Error('Cannot apply ball: match is already over');
  }

  const inn = state.inningsData[state.innings];
  const bowlerName = delivery.bowler || inn.currentBowler || pickBowler(inn);
  const extraType = delivery.extraType || null;
  const isWide = extraType === 'wide';
  const isNoBall = extraType === 'noball';
  const isBye = extraType === 'bye';
  const isLegBye = extraType === 'legbye';

  // Enforce rule: no wickets on wides or no-balls
  const wicket = !isWide && !isNoBall && delivery.wicket ? { ...delivery.wicket } : null;
  const runsOffBat = isWide || isBye || isLegBye || wicket ? 0 : Math.max(0, delivery.runsOffBat || 0);
  const extraRuns = isWide || isNoBall ? Math.max(1, delivery.extraRuns || 1) : isBye || isLegBye ? Math.max(1, delivery.extraRuns || 1) : 0;
  const totalRuns = runsOffBat + extraRuns;
  const legal = !isWide && !isNoBall;

  // 1-based over number before this delivery completes
  const over = Math.floor(inn.legalBalls / BALLS_PER_OVER) + 1;
  const ballNumber = (inn.legalBalls % BALLS_PER_OVER) + 1;

  // Reset thisOver visual chips at the start of a new over
  if (inn.legalBalls % BALLS_PER_OVER === 0 && inn.thisOver.length > 0 && inn.thisOver.every((c) => c.over !== over)) {
    inn.thisOver = [];
  }

  const batter = inn.striker;
  const nonStriker = inn.nonStriker;

  if (!inn.batters[batter]) inn.batters[batter] = createEmptyBatterStats(batter);
  if (!inn.batters[nonStriker]) inn.batters[nonStriker] = createEmptyBatterStats(nonStriker);
  if (!inn.bowlers[bowlerName]) inn.bowlers[bowlerName] = createEmptyBowlerStats(bowlerName);

  const batterStats = inn.batters[batter];
  const bowlerStats = inn.bowlers[bowlerName];
  inn.currentBowler = bowlerName;

  // Update team totals
  inn.runs += totalRuns;
  inn.overRuns[over] = (inn.overRuns[over] || 0) + totalRuns;

  if (extraType) {
    inn.extras[extraType] = (inn.extras[extraType] || 0) + extraRuns;
    inn.extras.total += extraRuns;
  }

  // Update batter stats (byes/legbyes/wides do NOT count as batter runs or balls faced)
  if (!isWide) {
    batterStats.balls += 1;
  }
  if (!isWide && !isBye && !isLegBye) {
    batterStats.runs += runsOffBat;
    if (runsOffBat === 4) {
      batterStats.fours += 1;
      inn.fours += 1;
    } else if (runsOffBat === 6) {
      batterStats.sixes += 1;
      inn.sixes += 1;
    }
  }

  // Update bowler stats (byes/legbyes do NOT count against the bowler)
  if (legal) {
    inn.legalBalls += 1;
    bowlerStats.legalBalls += 1;
  }
  if (!isBye && !isLegBye) {
    bowlerStats.runsConceded += totalRuns;
  }
  if (isWide) bowlerStats.wides += 1;
  if (isNoBall) bowlerStats.noBalls += 1;

  // Handle wicket
  if (wicket) {
    inn.wickets += 1;
    if (wicket.kind !== 'run out') {
      bowlerStats.wickets += 1;
    }
    const playerOut = wicket.playerOut || batter;
    if (!inn.batters[playerOut]) {
      inn.batters[playerOut] = createEmptyBatterStats(playerOut);
    }
    inn.batters[playerOut].out = true;
    inn.batters[playerOut].dismissal = `${wicket.kind} b ${bowlerName}`;
    inn.lastWicket = {
      playerOut,
      kind: wicket.kind,
      bowler: bowlerName,
      runsAtFall: inn.runs,
      wicketsAtFall: inn.wickets,
      over,
      overs: formatOvers(inn.legalBalls),
    };

    // New batter takes the dismissed batter's end
    if (inn.nextBatterIdx < inn.battingOrder.length) {
      const incoming = inn.battingOrder[inn.nextBatterIdx++];
      inn.batters[incoming] = createEmptyBatterStats(incoming);
      if (playerOut === inn.nonStriker) {
        inn.nonStriker = incoming;
      } else {
        inn.striker = incoming;
      }
    }
  } else {
    // Swap strike on odd runs run (bat, bye, leg bye)
    const runsRun = isBye || isLegBye ? extraRuns : runsOffBat;
    if (runsRun % 2 === 1) {
      [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
    }
  }

  // Push chip for "this over" display
  let label = String(totalRuns);
  if (wicket) label = 'W';
  else if (isWide) label = extraRuns > 1 ? `${extraRuns}wd` : 'wd';
  else if (isNoBall) label = runsOffBat > 0 ? `${runsOffBat}nb` : 'nb';
  else if (isBye) label = `${extraRuns}b`;
  else if (isLegBye) label = `${extraRuns}lb`;
  inn.thisOver.push({ over, label, totalRuns, legal, wicket: Boolean(wicket), extraType, runsOffBat });

  // Check innings end
  const targetChased = state.innings === 2 && state.target !== null && inn.runs >= state.target;
  const overCompleted = legal && inn.legalBalls % BALLS_PER_OVER === 0;
  const inningsEnded = inn.wickets >= MAX_WICKETS || inn.legalBalls >= MAX_BALLS || targetChased;
  let matchEnded = false;

  if (overCompleted && !inningsEnded) {
    // End-of-over strike swap
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
    inn.lastBowler = bowlerName;
    inn.currentBowler = null;
  }

  if (inningsEnded) {
    inn.complete = true;
    if (state.innings === 1) {
      state.target = inn.runs + 1;
    } else {
      matchEnded = true;
      state.matchOver = true;
      const inn1 = state.inningsData[1];
      if (inn.runs >= state.target) {
        const wicketsLeft = MAX_WICKETS - inn.wickets;
        state.result = `${inn.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
      } else if (inn.runs === inn1.runs) {
        state.result = 'Match tied';
      } else {
        const margin = inn1.runs - inn.runs;
        state.result = `${inn1.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
  }

  const scoreAfter = buildScoreAfter(state, inn, overCompleted, inningsEnded, matchEnded);

  // Move to innings 2 after recording innings 1's final ball scoreAfter
  if (inningsEnded && state.innings === 1) {
    state.innings = 2;
  }

  state.lastSeq = seq;

  const ballRecord = {
    matchId: state.matchId,
    seq,
    cycle: state.cycle,
    innings: inn.innings,
    over,
    ball: ballNumber,
    batter,
    nonStriker,
    bowler: bowlerName,
    runsOffBat,
    extraType,
    extraRuns,
    totalRuns,
    legal,
    wicket,
    scoreAfter,
    commentary: '',
    createdAt: new Date(),
  };

  return { state, ballRecord, overCompleted, inningsEnded, matchEnded };
}

