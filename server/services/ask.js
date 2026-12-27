import { z } from 'zod';
import { Match, Ball } from '../models/index.js';
import { formatOvers, calcRunRate } from '../engine/rules.js';
import { createSlidingWindowLimiter } from './rateLimit.js';

export const ASK_INTENTS = [
  'score',
  'run_rate',
  'overs',
  'wickets',
  'target',
  'top_scorer',
  'top_wicket_taker',
  'player_runs',
  'player_strike_rate',
  'bowler_figures',
  'fours',
  'sixes',
  'extras',
  'last_wicket',
  'runs_in_over',
  'current_batters',
  'current_bowler',
  'unsupported',
];

const llmIntentSchema = z.object({
  intent: z.enum(ASK_INTENTS),
  player: z.string().nullable().optional(),
  over: z.number().int().min(1).max(20).nullable().optional(),
});

const REFUSAL =
  'Sorry, the current match data cannot answer that. Try asking about the score, run rate, top scorer, top wicket-taker, a player\'s runs, bowler figures, extras, or runs in an over.';

/**
 * Compute grounded stats strictly from the current cycle's stored Ball documents.
 */
export function computeMatchStats(balls, matchDoc) {
  const snap = matchDoc?.snapshot || {};
  const currentInnings = snap.innings || 1;
  const activeBalls = balls.filter((b) => b.innings === currentInnings);
  const allBatters = new Map();
  const allBowlers = new Map();
  const overRuns = new Map(); // `${innings}:${over}` -> totalRuns

  let fours = 0;
  let sixes = 0;
  let extras = { wide: 0, noball: 0, bye: 0, legbye: 0, total: 0 };
  let lastWicket = null;

  for (const b of balls) {
    const oKey = `${b.innings}:${b.over}`;
    overRuns.set(oKey, (overRuns.get(oKey) || 0) + (b.totalRuns || 0));

    if (b.innings === currentInnings) {
      if (b.runsOffBat === 4) fours += 1;
      if (b.runsOffBat === 6) sixes += 1;
      if (b.extraType) {
        extras[b.extraType] = (extras[b.extraType] || 0) + (b.extraRuns || 0);
        extras.total += b.extraRuns || 0;
      }
      if (b.wicket) {
        lastWicket = {
          playerOut: b.wicket.playerOut || b.batter,
          kind: b.wicket.kind,
          bowler: b.bowler,
          over: b.over,
          ball: b.ball,
        };
      }
    }

    // Batter aggregate across current match cycle
    if (!allBatters.has(b.batter)) {
      allBatters.set(b.batter, { name: b.batter, runs: 0, balls: 0, fours: 0, sixes: 0 });
    }
    const bs = allBatters.get(b.batter);
    if (b.extraType !== 'wide') bs.balls += 1;
    if (b.extraType !== 'wide' && b.extraType !== 'bye' && b.extraType !== 'legbye') {
      bs.runs += b.runsOffBat || 0;
      if (b.runsOffBat === 4) bs.fours += 1;
      if (b.runsOffBat === 6) bs.sixes += 1;
    }

    // Bowler aggregate across current match cycle
    if (!allBowlers.has(b.bowler)) {
      allBowlers.set(b.bowler, { name: b.bowler, legalBalls: 0, runsConceded: 0, wickets: 0 });
    }
    const bw = allBowlers.get(b.bowler);
    if (b.legal) bw.legalBalls += 1;
    if (b.extraType !== 'bye' && b.extraType !== 'legbye') {
      bw.runsConceded += b.totalRuns || 0;
    }
    if (b.wicket && b.wicket.kind !== 'run out') {
      bw.wickets += 1;
    }
  }

  const runs = activeBalls.reduce((s, b) => s + (b.totalRuns || 0), 0);
  const wickets = activeBalls.filter((b) => Boolean(b.wicket)).length;
  const legalBalls = activeBalls.filter((b) => b.legal).length;

  return {
    battingTeam: snap.battingTeam || 'Batting side',
    bowlingTeam: snap.bowlingTeam || 'Bowling side',
    currentInnings,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calcRunRate(runs, legalBalls),
    target: snap.target ?? null,
    remainingRuns: snap.remainingRuns ?? null,
    requiredRate: snap.requiredRate ?? 0,
    batters: snap.batters || [],
    bowler: snap.bowler || null,
    allBatters,
    allBowlers,
    overRuns,
    fours,
    sixes,
    extras,
    lastWicket,
    totalBalls: balls.length,
  };
}

function findPlayerInQuestion(question, knownNames) {
  const lower = question.toLowerCase();
  // Prefer full name match first
  for (const name of knownNames) {
    if (lower.includes(name.toLowerCase())) return name;
  }
  // Then unique first or last name match
  for (const name of knownNames) {
    const parts = name.toLowerCase().split(' ').filter((p) => p.length >= 3);
    for (const part of parts) {
      const rx = new RegExp(`\\b${part}\\b`, 'i');
      if (rx.test(question)) return name;
    }
  }
  return null;
}

function extractOverNumber(question) {
  const m =
    question.match(/\bover\s*(\d{1,2})\b/i) ||
    question.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*over\b/i);
  if (!m) return null;
  const n = Number.parseInt(m[1], 10);
  return n >= 1 && n <= 20 ? n : null;
}

export function classifyByRules(question, knownPlayers = []) {
  const q = question.toLowerCase().trim();

  // Immediately refuse predictions, opinions, world cup / other matches
  if (
    /\b(who will win|will win|predict|prediction|world cup|ipl|weather|opinion|best ever|goat|chance|odds|bet|tomorrow|yesterday|virat|kohli|rohit|dhoni|bumrah|sachin)\b/i.test(
      q
    )
  ) {
    return { intent: 'unsupported', player: null, over: null };
  }

  const player = findPlayerInQuestion(question, knownPlayers);
  const over = extractOverNumber(question);

  if (/\b(top scorer|highest scorer|most runs|leading run)\b/i.test(q)) {
    return { intent: 'top_scorer', player: null, over: null };
  }
  if (/\b(top wicket|most wickets|leading wicket|best bowler)\b/i.test(q)) {
    return { intent: 'top_wicket_taker', player: null, over: null };
  }
  if (/\b(strike rate|sr)\b/i.test(q)) {
    return { intent: 'player_strike_rate', player, over: null };
  }
  if (/\b(bowler figures|bowling figures|figures|economy)\b/i.test(q)) {
    return { intent: 'bowler_figures', player, over: null };
  }
  if (/\b(current batters|who is batting|at the crease|on strike|batters batting)\b/i.test(q)) {
    return { intent: 'current_batters', player: null, over: null };
  }
  if (/\b(current bowler|who is bowling|bowling right now)\b/i.test(q)) {
    return { intent: 'current_bowler', player: null, over: null };
  }
  if (/\b(last wicket|who got out|latest wicket|recent wicket)\b/i.test(q)) {
    return { intent: 'last_wicket', player: null, over: null };
  }
  if (over !== null && /\b(runs|scored|how many|over)\b/i.test(q)) {
    return { intent: 'runs_in_over', player: null, over };
  }
  if (player && /\b(runs|score|scored|batting)\b/i.test(q)) {
    return { intent: 'player_runs', player, over: null };
  }
  if (player && /\b(wickets|bowling|conceded|overs)\b/i.test(q)) {
    return { intent: 'bowler_figures', player, over: null };
  }
  if (/\b(target|need to win|chasing|required rate|rrr)\b/i.test(q)) {
    return { intent: 'target', player: null, over: null };
  }
  if (/\b(run rate|crr|scoring rate)\b/i.test(q)) {
    return { intent: 'run_rate', player: null, over: null };
  }
  if (/\b(how many fours|total fours|boundaries|\b4s\b)\b/i.test(q)) {
    return { intent: 'fours', player: null, over: null };
  }
  if (/\b(how many sixes|total sixes|\b6s\b)\b/i.test(q)) {
    return { intent: 'sixes', player: null, over: null };
  }
  if (/\b(extras|wides|no.?balls|byes)\b/i.test(q)) {
    return { intent: 'extras', player: null, over: null };
  }
  if (/\b(how many wickets|wickets fallen|wickets down)\b/i.test(q)) {
    return { intent: 'wickets', player: null, over: null };
  }
  if (/\b(how many overs|current over|what over)\b/i.test(q)) {
    return { intent: 'overs', player: null, over: null };
  }
  if (/\b(score|what is the score|current score)\b/i.test(q)) {
    return { intent: 'score', player: null, over: null };
  }

  return null; // Unclear -> try LLM intent classifier
}

/**
 * Pure answer formatter: ALL numbers come directly from computed stats.
 */
export function buildAnswerFromStats(parsed, stats) {
  const { intent, player, over } = parsed;

  if (intent === 'unsupported') return REFUSAL;
  if (stats.totalBalls === 0) {
    return 'No balls have been bowled in the current match yet.';
  }

  switch (intent) {
    case 'score':
      return `${stats.battingTeam} are ${stats.runs}/${stats.wickets} in ${stats.overs} overs.`;

    case 'run_rate':
      return `${stats.battingTeam}'s current run rate is ${stats.runRate.toFixed(2)} runs per over (${stats.runs}/${stats.wickets} in ${stats.overs} overs).`;

    case 'overs':
      return `${stats.overs} overs have been bowled in innings ${stats.currentInnings}.`;

    case 'wickets':
      return `${stats.battingTeam} have lost ${stats.wickets} wicket${stats.wickets === 1 ? '' : 's'} so far.`;

    case 'target':
      if (stats.target === null) {
        return `This is innings 1, so there is no target yet. ${stats.battingTeam} are ${stats.runs}/${stats.wickets}.`;
      }
      return `The target is ${stats.target}. ${stats.battingTeam} need ${stats.remainingRuns} more run${stats.remainingRuns === 1 ? '' : 's'} (required run rate ${stats.requiredRate.toFixed(2)}).`;

    case 'top_scorer': {
      const batters = [...stats.allBatters.values()].sort((a, b) => b.runs - a.runs);
      if (batters.length === 0) return 'No batting data is available yet.';
      const topRuns = batters[0].runs;
      const leaders = batters.filter((b) => b.runs === topRuns);
      if (leaders.length > 1) {
        return `Tied at the top: ${leaders.map((l) => l.name).join(' and ')} with ${topRuns} run${topRuns === 1 ? '' : 's'} each.`;
      }
      const b = leaders[0];
      return `${b.name} is the top scorer with ${b.runs} run${b.runs === 1 ? '' : 's'} off ${b.balls} ball${b.balls === 1 ? '' : 's'}.`;
    }

    case 'top_wicket_taker': {
      const bowlers = [...stats.allBowlers.values()].sort((a, b) => b.wickets - a.wickets);
      if (bowlers.length === 0 || bowlers[0].wickets === 0) {
        return 'No bowler has taken a wicket yet in this match.';
      }
      const topW = bowlers[0].wickets;
      const leaders = bowlers.filter((bw) => bw.wickets === topW);
      if (leaders.length > 1) {
        return `Tied for most wickets: ${leaders.map((l) => l.name).join(' and ')} with ${topW} wicket${topW === 1 ? '' : 's'} each.`;
      }
      const bw = leaders[0];
      return `${bw.name} is the top wicket-taker with ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} for ${bw.runsConceded} runs (${formatOvers(bw.legalBalls)} ov).`;
    }

    case 'player_runs': {
      if (!player || !stats.allBatters.has(player)) {
        return 'Sorry, I could not find batting data for that player in the current match.';
      }
      const b = stats.allBatters.get(player);
      return `${b.name} has scored ${b.runs} run${b.runs === 1 ? '' : 's'} off ${b.balls} ball${b.balls === 1 ? '' : 's'} (${b.fours} fours, ${b.sixes} sixes).`;
    }

    case 'player_strike_rate': {
      if (!player || !stats.allBatters.has(player)) {
        return 'Sorry, I could not find batting data for that player in the current match.';
      }
      const b = stats.allBatters.get(player);
      if (b.balls === 0) return `${b.name} has not faced a legal delivery yet.`;
      const sr = ((b.runs * 100) / b.balls).toFixed(2);
      return `${b.name}'s strike rate is ${sr} (${b.runs} runs off ${b.balls} balls).`;
    }

    case 'bowler_figures': {
      if (!player || !stats.allBowlers.has(player)) {
        return 'Sorry, I could not find bowling figures for that player in the current match.';
      }
      const bw = stats.allBowlers.get(player);
      return `${bw.name}'s figures: ${bw.wickets}/${bw.runsConceded} in ${formatOvers(bw.legalBalls)} overs (economy ${calcRunRate(bw.runsConceded, bw.legalBalls).toFixed(2)}).`;
    }

    case 'fours':
      return `There have been ${stats.fours} four${stats.fours === 1 ? '' : 's'} hit in the current innings.`;

    case 'sixes':
      return `There have been ${stats.sixes} six${stats.sixes === 1 ? '' : 'es'} hit in the current innings.`;

    case 'extras':
      return `Extras so far in this innings: ${stats.extras.total} (${stats.extras.wide} wide, ${stats.extras.noball} no-ball, ${stats.extras.bye} bye, ${stats.extras.legbye} leg bye).`;

    case 'last_wicket':
      if (!stats.lastWicket) return 'No wickets have fallen yet in the current innings.';
      return `Last wicket: ${stats.lastWicket.playerOut} (${stats.lastWicket.kind}) off ${stats.lastWicket.bowler} in over ${stats.lastWicket.over}.${stats.lastWicket.ball}.`;

    case 'runs_in_over': {
      if (!over) return REFUSAL;
      const key = `${stats.currentInnings}:${over}`;
      if (!stats.overRuns.has(key)) {
        return `Over ${over} of innings ${stats.currentInnings} has not been bowled yet.`;
      }
      const r = stats.overRuns.get(key);
      return `${r} run${r === 1 ? '' : 's'} were scored in over ${over} of innings ${stats.currentInnings}.`;
    }

    case 'current_batters': {
      if (!stats.batters || stats.batters.length === 0) return 'No batter data available yet.';
      const text = stats.batters
        .map((b) => `${b.name}${b.onStrike ? '*' : ''} (${b.runs} off ${b.balls})`)
        .join(' and ');
      return `Currently batting: ${text}.`;
    }

    case 'current_bowler':
      if (!stats.bowler) return 'No current bowler data available yet.';
      return `Current bowler: ${stats.bowler.name} (${stats.bowler.wickets}/${stats.bowler.runsConceded} in ${stats.bowler.overs} overs).`;

    default:
      return REFUSAL;
  }
}

export function createAskService({ llmClient = null } = {}) {
  const limiter = createSlidingWindowLimiter({ maxRequests: 10, windowMs: 60000 }); // 10 / min / user

  async function ask({ matchId, userId, question }) {
    const rate = limiter.check(String(userId));
    if (!rate.allowed) {
      const err = new Error('Too many questions. Please wait a moment (limit: 10 per minute).');
      err.status = 429;
      throw err;
    }

    const matchDoc = await Match.findOne({ matchId }).lean();
    if (!matchDoc) {
      const err = new Error('Match not found');
      err.status = 404;
      throw err;
    }

    const balls = await Ball.find({ matchId, cycle: matchDoc.cycle }).sort({ seq: 1 }).lean();
    const stats = computeMatchStats(balls, matchDoc);
    const knownPlayers = [
      ...new Set([...stats.allBatters.keys(), ...stats.allBowlers.keys()]),
    ];

    let parsed = classifyByRules(question, knownPlayers);

    if (!parsed && llmClient && llmClient.hasAnyProvider()) {
      const system = `Classify the cricket question into JSON: {"intent": one of [${ASK_INTENTS.join(
        ', '
      )}], "player": exact name from [${knownPlayers.join(
        ', '
      )}] or null, "over": integer 1-20 or null}. If the question asks for opinions, predictions, future events, or anything outside this single match, use intent "unsupported". Return JSON only.`;
      const raw = await llmClient.generate({
        system,
        user: question.slice(0, 200),
        timeoutMs: 3500,
        maxTokens: 100,
        json: true,
      });
      if (raw) {
        try {
          const obj = JSON.parse(raw);
          const validated = llmIntentSchema.safeParse(obj);
          if (validated.success) {
            parsed = validated.data;
          }
        } catch {
          // fall through to unsupported
        }
      }
    }

    if (!parsed) {
      parsed = { intent: 'unsupported', player: null, over: null };
    }

    const answer = buildAnswerFromStats(parsed, stats);
    return { answer, intent: parsed.intent };
  }

  return { ask, resetLimiter: () => limiter.reset() };
}

