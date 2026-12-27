import { Ball } from '../models/index.js';

/**
 * In-memory store of retained balls per matchId.
 * Replay on /ws and GET /api/matches/:id/balls reads from memory, not MongoDB.
 */
export function createBallStore({ keepMatches = 20 } = {}) {
  const byMatch = new Map(); // matchId -> Array<plainBall> sorted by seq ascending

  function formatBallMessage(ball) {
    const plain = ball.toObject ? ball.toObject() : ball;
    return {
      type: 'ball',
      matchId: plain.matchId,
      seq: plain.seq,
      cycle: plain.cycle,
      innings: plain.innings,
      over: plain.over,
      ball: plain.ball,
      batter: plain.batter,
      nonStriker: plain.nonStriker,
      bowler: plain.bowler,
      runsOffBat: plain.runsOffBat,
      extraType: plain.extraType ?? null,
      extraRuns: plain.extraRuns ?? 0,
      totalRuns: plain.totalRuns,
      legal: plain.legal,
      wicket: plain.wicket ?? null,
      scoreAfter: plain.scoreAfter,
      commentary: plain.commentary || '',
      ts: plain.ts || (plain.createdAt ? new Date(plain.createdAt).getTime() : Date.now()),
    };
  }

  async function loadMatch(matchId) {
    const docs = await Ball.find({ matchId }).sort({ seq: 1 }).lean();
    const messages = docs.map(formatBallMessage);
    byMatch.set(matchId, messages);
    return messages;
  }

  function append(ball) {
    const msg = formatBallMessage(ball);
    let list = byMatch.get(msg.matchId);
    if (!list) {
      list = [];
      byMatch.set(msg.matchId, list);
    }

    const last = list[list.length - 1];
    if (last && msg.seq <= last.seq) {
      // Ignore duplicate or older seq
      return null;
    }

    list.push(msg);

    // Trim cycles older than keepMatches
    const minCycle = msg.cycle - keepMatches + 1;
    if (minCycle > 1 && list.length > 0 && list[0].cycle < minCycle) {
      const idx = list.findIndex((b) => b.cycle >= minCycle);
      if (idx > 0) {
        list.splice(0, idx);
      }
    }

    return msg;
  }

  function updateCommentary(matchId, ballSeq, commentary) {
    const list = byMatch.get(matchId);
    if (!list) return false;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].seq === ballSeq) {
        list[i].commentary = commentary;
        return true;
      }
      if (list[i].seq < ballSeq) break;
    }
    return false;
  }

  function getSince(matchId, sinceSeq = 0) {
    const list = byMatch.get(matchId) || [];
    const since = Number.isFinite(sinceSeq) ? sinceSeq : 0;
    if (since <= 0) return list.slice();
    // Binary search for first element with seq > since
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].seq <= since) lo = mid + 1;
      else hi = mid;
    }
    return list.slice(lo);
  }

  function getLatest(matchId, count = 30) {
    const list = byMatch.get(matchId) || [];
    return list.slice(-count);
  }

  function getLastSeq(matchId) {
    const list = byMatch.get(matchId);
    if (!list || list.length === 0) return 0;
    return list[list.length - 1].seq;
  }

  function hasMatch(matchId) {
    return byMatch.has(matchId);
  }

  function ensureMatch(matchId) {
    if (!byMatch.has(matchId)) {
      byMatch.set(matchId, []);
    }
  }

  function clear(matchId) {
    if (matchId) byMatch.delete(matchId);
    else byMatch.clear();
  }

  return {
    formatBallMessage,
    loadMatch,
    append,
    updateCommentary,
    getSince,
    getLatest,
    getLastSeq,
    hasMatch,
    ensureMatch,
    clear,
  };
}

