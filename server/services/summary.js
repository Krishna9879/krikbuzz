import { Ball, Summary } from '../models/index.js';
import { formatOvers } from '../engine/rules.js';

export function computeInningsFacts(balls, inningsNumber) {
  const innBalls = balls.filter((b) => b.innings === inningsNumber);
  if (innBalls.length === 0) return null;

  const runs = innBalls.reduce((s, b) => s + (b.totalRuns || 0), 0);
  const wickets = innBalls.filter((b) => Boolean(b.wicket)).length;
  const legalBalls = innBalls.filter((b) => b.legal).length;
  const fours = innBalls.filter((b) => b.runsOffBat === 4).length;
  const sixes = innBalls.filter((b) => b.runsOffBat === 6).length;
  const extras = innBalls.reduce((s, b) => s + (b.extraRuns || 0), 0);
  const battingTeam = innBalls[0].scoreAfter?.battingTeam || 'Batting side';

  const batters = new Map();
  const bowlers = new Map();
  for (const b of innBalls) {
    if (!batters.has(b.batter)) batters.set(b.batter, { name: b.batter, runs: 0, balls: 0 });
    const bs = batters.get(b.batter);
    if (b.extraType !== 'wide') bs.balls += 1;
    if (b.extraType !== 'wide' && b.extraType !== 'bye' && b.extraType !== 'legbye') {
      bs.runs += b.runsOffBat || 0;
    }

    if (!bowlers.has(b.bowler)) bowlers.set(b.bowler, { name: b.bowler, wickets: 0, runs: 0 });
    const bw = bowlers.get(b.bowler);
    if (b.extraType !== 'bye' && b.extraType !== 'legbye') bw.runs += b.totalRuns || 0;
    if (b.wicket && b.wicket.kind !== 'run out') bw.wickets += 1;
  }

  const topBatter = [...batters.values()].sort((a, b) => b.runs - a.runs)[0] || null;
  const topBowler = [...bowlers.values()].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] || null;

  return {
    innings: inningsNumber,
    battingTeam,
    runs,
    wickets,
    overs: formatOvers(legalBalls),
    fours,
    sixes,
    extras,
    topBatter,
    topBowler,
  };
}

export function buildTemplateHighlights(facts) {
  const h1 = `${facts.battingTeam} finished on ${facts.runs}/${facts.wickets} in ${facts.overs} overs.`;
  const h2 = facts.topBatter
    ? `${facts.topBatter.name} led the batting with ${facts.topBatter.runs} runs off ${facts.topBatter.balls} balls.`
    : `Boundary count reached ${facts.fours} fours and ${facts.sixes} sixes.`;
  const h3 =
    facts.topBowler && facts.topBowler.wickets > 0
      ? `${facts.topBowler.name} topped the bowling with ${facts.topBowler.wickets} wicket${
          facts.topBowler.wickets === 1 ? '' : 's'
        } for ${facts.topBowler.runs} runs.`
      : `The innings included ${facts.fours} fours, ${facts.sixes} sixes, and ${facts.extras} extras.`;
  return [h1, h2, h3];
}

/**
 * Reject any AI summary that doesn't have exactly 3 non-empty lines or
 * contains any number not present in the computed facts.
 */
export function validateSummaryHighlights(highlights, facts) {
  if (!Array.isArray(highlights) || highlights.length !== 3) return false;
  const allowed = new Set([
    String(facts.innings),
    String(facts.runs),
    String(facts.wickets),
    String(facts.fours),
    String(facts.sixes),
    String(facts.extras),
    ...facts.overs.split('.'),
  ]);
  if (facts.topBatter) {
    allowed.add(String(facts.topBatter.runs));
    allowed.add(String(facts.topBatter.balls));
  }
  if (facts.topBowler) {
    allowed.add(String(facts.topBowler.wickets));
    allowed.add(String(facts.topBowler.runs));
  }

  for (const line of highlights) {
    if (typeof line !== 'string' || !line.trim() || line.trim().length > 160) return false;
    const nums = line.match(/\b\d+\b/g) || [];
    for (const n of nums) {
      if (!allowed.has(n)) return false;
    }
  }
  return true;
}

export function createSummaryService({ llmClient = null, bus = null } = {}) {
  async function generateForInnings({ matchId, cycle, innings }) {
    const existing = await Summary.findOne({ matchId, cycle, innings }).lean();
    if (existing) return existing;

    const balls = await Ball.find({ matchId, cycle, innings }).sort({ seq: 1 }).lean();
    const facts = computeInningsFacts(balls, innings);
    if (!facts) return null;

    let highlights = null;

    if (llmClient && llmClient.hasAnyProvider()) {
      const system =
        'Write exactly 3 concise cricket innings highlights as JSON: {"highlights": ["...", "...", "..."]}. Use ONLY the exact facts and numbers provided. Never invent any stat or number.';
      const raw = await llmClient.generate({
        system,
        user: JSON.stringify(facts),
        timeoutMs: 4000,
        maxTokens: 250,
        json: true,
      });
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (validateSummaryHighlights(parsed.highlights, facts)) {
            highlights = parsed.highlights.map((h) => h.trim());
          }
        } catch {
          highlights = null;
        }
      }
    }

    if (!highlights) {
      highlights = buildTemplateHighlights(facts);
    }

    const doc = await Summary.findOneAndUpdate(
      { matchId, cycle, innings },
      { $set: { highlights } },
      { upsert: true, new: true }
    ).lean();

    if (bus) {
      await bus.publish(`match:${matchId}:event`, {
        type: 'summary',
        summary: doc,
      });
    }

    return doc;
  }

  async function getLatestSummaries(matchId, limit = 4) {
    return Summary.find({ matchId }).sort({ cycle: -1, innings: -1 }).limit(limit).lean();
  }

  return { generateForInnings, getLatestSummaries };
}

