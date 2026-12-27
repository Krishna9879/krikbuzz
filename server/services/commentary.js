import { Ball, CommentaryCache } from '../models/index.js';
import { TEAMS } from '../engine/teams.js';

const MAX_LINE_LENGTH = 100;
const BATCH_INTERVAL_MS = 10000;
const ALL_PLAYER_NAMES = TEAMS.flatMap((t) => t.players);

export function getOutcomeKey(ball) {
  if (ball.wicket) return `wicket:${ball.wicket.kind}`;
  if (ball.extraType === 'wide') return `wide:${ball.extraRuns || 1}`;
  if (ball.extraType === 'noball') return `noball:${ball.runsOffBat || 0}`;
  if (ball.extraType === 'bye') return `bye:${ball.extraRuns || 1}`;
  if (ball.extraType === 'legbye') return `legbye:${ball.extraRuns || 1}`;
  return `runs:${ball.runsOffBat || 0}`;
}

export function getCommentaryCacheKey(ball) {
  const outcome = getOutcomeKey(ball);
  if (ball.extraType === 'wide' || ball.extraType === 'noball') {
    return `${outcome}|${ball.bowler}`;
  }
  return `${outcome}|${ball.batter}|${ball.bowler}`;
}

export function templateCommentary(ball) {
  const { batter, bowler, runsOffBat = 0, extraType, extraRuns = 0, wicket } = ball;
  if (wicket) {
    if (wicket.kind === 'bowled') return `WICKET! ${bowler} rattles the stumps and ${batter} has to go!`;
    if (wicket.kind === 'caught') return `WICKET! ${batter} holes out off ${bowler} — smartly taken!`;
    if (wicket.kind === 'lbw') return `WICKET! Plumb in front! ${bowler} traps ${batter} lbw.`;
    return `WICKET! Direct hit chaos — ${wicket.playerOut || batter} is run out!`;
  }
  if (extraType === 'wide') return `Wide ball from ${bowler}, ${extraRuns} extra run added.`;
  if (extraType === 'noball') {
    return runsOffBat > 0
      ? `No-ball by ${bowler} and ${batter} takes ${runsOffBat} off the bat!`
      : `No-ball from ${bowler}, free extra run to the batting side.`;
  }
  if (extraType === 'bye') return `${extraRuns} bye${extraRuns === 1 ? '' : 's'} sneaked through as the keeper misses.`;
  if (extraType === 'legbye') return `Off the pads from ${bowler}, ${extraRuns} leg bye taken.`;
  if (runsOffBat === 0) return `Dot ball — tight line from ${bowler} to ${batter}.`;
  if (runsOffBat === 1) return `${batter} rotates strike with a tidy single off ${bowler}.`;
  if (runsOffBat === 2) return `Good running! ${batter} comes back for 2 off ${bowler}.`;
  if (runsOffBat === 3) return `Placed into the deep gap by ${batter}, they push hard for 3.`;
  if (runsOffBat === 4) return `FOUR! ${batter} cracks ${bowler} cleanly to the boundary!`;
  if (runsOffBat === 6) return `SIX! ${batter} launches ${bowler} way over the ropes!`;
  return `${runsOffBat} runs scored by ${batter} off ${bowler}.`;
}

/**
 * Validate AI-generated commentary against the ball facts ONLY:
 * - max 100 characters
 * - must NOT mention any other player from the match squads
 * - must NOT contain any number not supported by the ball facts
 */
export function validateCommentaryLine(line, ball) {
  if (typeof line !== 'string') return false;
  const cleaned = line.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > MAX_LINE_LENGTH) return false;

  const lower = cleaned.toLowerCase();
  const allowedLower = new Set(
    [ball.batter, ball.bowler, ball.wicket?.playerOut]
      .filter(Boolean)
      .map((n) => n.toLowerCase())
  );

  // Reject any mention of other players' full names or last names
  for (const player of ALL_PLAYER_NAMES) {
    if (allowedLower.has(player.toLowerCase())) continue;
    const parts = player.toLowerCase().split(' ');
    const lastName = parts[parts.length - 1];
    if (lower.includes(player.toLowerCase())) return false;
    const lastNameRegex = new RegExp(`\\b${lastName}\\b`, 'i');
    if (lastName.length >= 4 && lastNameRegex.test(cleaned)) {
      // Make sure it isn't actually part of an allowed player's name
      const inAllowed = [...allowedLower].some((a) => a.includes(lastName));
      if (!inAllowed) return false;
    }
  }

  // Reject unsupported numbers
  const allowedNumbers = new Set([
    String(ball.runsOffBat ?? 0),
    String(ball.totalRuns ?? 0),
    String(ball.extraRuns ?? 0),
  ]);
  const foundNumbers = cleaned.match(/\b\d+\b/g) || [];
  for (const num of foundNumbers) {
    if (!allowedNumbers.has(num)) return false;
  }

  return true;
}

export function createCommentaryService({
  llmClient = null,
  bus = null,
  ballStore = null,
  getClientCount = () => 1,
} = {}) {
  const memoryCache = new Map(); // key -> text
  const pendingMisses = new Map(); // key -> { ball, ballSeq, matchId }
  let flushTimer = null;
  let flushing = false;

  async function loadCache() {
    const docs = await CommentaryCache.find({}).select('key text').lean();
    for (const d of docs) {
      memoryCache.set(d.key, d.text);
    }
    return memoryCache.size;
  }

  function getLineForBall(ball) {
    const key = getCommentaryCacheKey(ball);
    if (memoryCache.has(key)) {
      return { text: memoryCache.get(key), cached: true, key };
    }
    return { text: templateCommentary(ball), cached: false, key };
  }

  async function queueMissIfNeeded(ball, key) {
    if (!llmClient || !llmClient.hasAnyProvider()) return;
    if (memoryCache.has(key) || pendingMisses.has(key)) return;
    pendingMisses.set(key, { ball, ballSeq: ball.seq, matchId: ball.matchId });
  }

  async function attachCommentary(ball) {
    const { text, cached, key } = getLineForBall(ball);
    if (!cached) {
      await queueMissIfNeeded(ball, key);
    }
    return text;
  }

  async function flushPendingBatch() {
    if (flushing || pendingMisses.size === 0) return;
    if (!llmClient || !llmClient.hasAnyProvider()) return;
    if (getClientCount() <= 0) return;

    flushing = true;
    const batch = [...pendingMisses.entries()].slice(0, 15);
    for (const [k] of batch) pendingMisses.delete(k);

    try {
      const items = batch.map(([key, entry]) => ({
        key,
        outcome: getOutcomeKey(entry.ball),
        batter: entry.ball.extraType === 'wide' || entry.ball.extraType === 'noball' ? null : entry.ball.batter,
        bowler: entry.ball.bowler,
        runsOffBat: entry.ball.runsOffBat ?? 0,
        extraRuns: entry.ball.extraRuns ?? 0,
        wicket: entry.ball.wicket?.kind || null,
      }));

      const system =
        'You write crisp, exciting one-line cricket commentary. Rules: ONLY use the exact facts provided for each item. Max 100 characters per line. Never mention any other player names, scores, overs, or unsupported numbers. Respond with a valid JSON object mapping each "key" to its commentary line string.';

      const raw = await llmClient.generate({
        system,
        user: JSON.stringify(items),
        timeoutMs: 4000,
        maxTokens: 600,
        json: true,
      });

      if (!raw) return;

      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return;
      }

      for (const [key, entry] of batch) {
        const line = parsed[key];
        if (!validateCommentaryLine(line, entry.ball)) continue;
        const clean = line.replace(/\s+/g, ' ').trim();
        memoryCache.set(key, clean);

        await CommentaryCache.updateOne(
          { key },
          { $set: { text: clean } },
          { upsert: true }
        );
        await Ball.updateOne(
          { matchId: entry.matchId, seq: entry.ballSeq },
          { $set: { commentary: clean } }
        );
        if (ballStore) {
          ballStore.updateCommentary(entry.matchId, entry.ballSeq, clean);
        }
        if (bus) {
          await bus.publish(`match:${entry.matchId}:event`, {
            type: 'commentary',
            ballSeq: entry.ballSeq,
            text: clean,
          });
        }
      }
    } catch (err) {
      console.error('[commentary] Batch error:', err?.message || err);
    } finally {
      flushing = false;
    }
  }

  function startBackgroundFlush() {
    if (flushTimer) return;
    flushTimer = setInterval(() => {
      flushPendingBatch().catch(() => {});
    }, BATCH_INTERVAL_MS);
    if (flushTimer.unref) flushTimer.unref();
  }

  function stop() {
    if (flushTimer) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
  }

  return {
    loadCache,
    getLineForBall,
    attachCommentary,
    flushPendingBatch,
    startBackgroundFlush,
    stop,
  };
}

