import { Match, Prediction, Ball, User } from '../models/index.js';

export const BUCKETS = ['0-5', '6-10', '11+'];

export function bucketForRuns(runs) {
  const total = Math.max(0, Number(runs) || 0);
  if (total <= 5) return '0-5';
  if (total <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = bucketForRuns(actualRuns);
  if (predictedBucket === actualBucket) return { points: 10, exact: true, actualBucket };
  const pIdx = BUCKETS.indexOf(predictedBucket);
  const aIdx = BUCKETS.indexOf(actualBucket);
  if (pIdx !== -1 && aIdx !== -1 && Math.abs(pIdx - aIdx) === 1) {
    return { points: 3, exact: false, actualBucket };
  }
  return { points: 0, exact: false, actualBucket };
}

/**
 * Determine whether (targetInnings, targetOver) has already started (locked).
 */
export function isOverLocked(startedOver, targetInnings, targetOver) {
  if (!startedOver) return false;
  const sInn = startedOver.innings || 1;
  const sOver = startedOver.over || 0;
  if (targetInnings < sInn) return true;
  if (targetInnings === sInn && targetOver <= sOver) return true;
  return false;
}

/**
 * Return the list of currently open predictable overs for a match doc.
 * Each option is { cycle, innings, over }.
 */
export function getPredictableOvers(matchDoc) {
  const cycle = matchDoc.cycle || 1;
  const snap = matchDoc.snapshot || {};
  const curInnings = snap.innings || 1;
  const curOver = snap.currentOver || 1;
  const wickets = snap.wickets || 0;
  const remainingRuns = snap.remainingRuns;

  const options = [];
  const startedOver = matchDoc.startedOver || { innings: 1, over: 0 };

  // Before the first ball of the match is bowled, over 1 of innings 1 is open
  if (startedOver.innings === 1 && startedOver.over === 0) {
    options.push({ cycle, innings: 1, over: 1 });
    return options;
  }

  // Next over in current innings (if not past over 20)
  if (curOver < 20) {
    const nextOver = curOver + 1;
    if (!isOverLocked(startedOver, curInnings, nextOver)) {
      options.push({ cycle, innings: curInnings, over: nextOver });
    }
  }

  // Early opening of next innings / next match when current innings may end soon
  const endingSoonInnings1 = curInnings === 1 && (curOver >= 19 || wickets >= 9);
  if (endingSoonInnings1 && !isOverLocked(startedOver, 2, 1)) {
    options.push({ cycle, innings: 2, over: 1 });
  }

  const endingSoonInnings2 =
    curInnings === 2 &&
    (curOver >= 19 || wickets >= 9 || (remainingRuns !== null && remainingRuns <= 12));
  if (endingSoonInnings2) {
    options.push({ cycle: cycle + 1, innings: 1, over: 1 });
  }

  return options;
}

export async function placePrediction({ matchId, userId, innings, over, bucket }) {
  const matchDoc = await Match.findOne({ matchId }).lean();
  if (!matchDoc) {
    const err = new Error('Match not found');
    err.status = 404;
    throw err;
  }

  const options = getPredictableOvers(matchDoc);
  const chosen = options.find((o) => o.innings === innings && o.over === over);
  if (!chosen) {
    // Give a helpful message if already locked
    if (isOverLocked(matchDoc.startedOver, innings, over)) {
      const err = new Error(`Over ${over} of innings ${innings} is already locked`);
      err.status = 409;
      throw err;
    }
    const err = new Error(
      `Only the next over can be predicted right now`
    );
    err.status = 400;
    throw err;
  }

  let doc;
  try {
    doc = await Prediction.create({
      matchId,
      cycle: chosen.cycle,
      innings: chosen.innings,
      over: chosen.over,
      userId,
      bucket,
      points: 0,
      status: 'open',
    });
  } catch (err) {
    if (err?.code === 11000) {
      const conflict = new Error('You already placed a prediction for this over');
      conflict.status = 409;
      throw conflict;
    }
    throw err;
  }

  // Race-condition re-check: if the over started while we inserted, delete and return 409
  if (chosen.cycle === matchDoc.cycle) {
    const latestMatch = await Match.findOne({ matchId }).select('cycle startedOver').lean();
    if (
      latestMatch &&
      latestMatch.cycle === chosen.cycle &&
      isOverLocked(latestMatch.startedOver, chosen.innings, chosen.over)
    ) {
      await Prediction.deleteOne({ _id: doc._id });
      const err = new Error(`Over ${over} of innings ${innings} has already started`);
      err.status = 409;
      throw err;
    }
  }

  return doc.toObject();
}

export async function getLeaderboard(matchId, limit = 50) {
  const rows = await Prediction.aggregate([
    { $match: { matchId, status: 'scored' } },
    {
      $group: {
        _id: '$userId',
        points: { $sum: '$points' },
        correct: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
      },
    },
    { $sort: { points: -1, correct: -1, _id: 1 } },
    { $limit: limit },
  ]);

  if (rows.length === 0) return [];

  const userIds = rows.map((r) => r._id);
  const users = await User.find({ _id: { $in: userIds } }).select('name').lean();
  const nameMap = new Map(users.map((u) => [String(u._id), u.name]));

  return rows.map((r, idx) => ({
    rank: idx + 1,
    userId: String(r._id),
    name: nameMap.get(String(r._id)) || 'Fan',
    points: r.points,
    correct: r.correct,
  }));
}

/**
 * Score all open predictions for a completed (or cut-short) over.
 * Idempotent: only updates rows where status === 'open'.
 */
export async function scoreOver({ matchId, cycle, innings, over, bus = null }) {
  const openPreds = await Prediction.find({
    matchId,
    cycle,
    innings,
    over,
    status: 'open',
  }).lean();

  if (openPreds.length === 0) return { scored: 0, runs: null };

  const overBalls = await Ball.find({ matchId, cycle, innings, over })
    .select('totalRuns')
    .lean();

  if (overBalls.length === 0) {
    // Over never started -> void
    await Prediction.updateMany(
      { matchId, cycle, innings, over, status: 'open' },
      { $set: { status: 'void', points: 0 } }
    );
    return { scored: 0, voided: openPreds.length, runs: 0 };
  }

  const totalRuns = overBalls.reduce((sum, b) => sum + (b.totalRuns || 0), 0);

  let scoredCount = 0;
  for (const pred of openPreds) {
    const { points } = scorePrediction(pred.bucket, totalRuns);
    const res = await Prediction.updateOne(
      { _id: pred._id, status: 'open' },
      { $set: { status: 'scored', points } }
    );
    if (res.modifiedCount > 0) scoredCount += 1;
  }

  if (scoredCount > 0 && bus) {
    const leaderboard = await getLeaderboard(matchId);
    await bus.publish(`match:${matchId}:event`, {
      type: 'leaderboard',
      leaderboard,
    });
  }

  return { scored: scoredCount, runs: totalRuns, bucket: bucketForRuns(totalRuns) };
}

/**
 * Void any open predictions for overs in this innings that never started
 * (for example, when an innings ends early due to all-out or target chased).
 */
export async function voidUnplayedOvers({ matchId, cycle, innings }) {
  const openPreds = await Prediction.find({
    matchId,
    cycle,
    innings,
    status: 'open',
  }).lean();

  if (openPreds.length === 0) return 0;

  let voided = 0;
  const distinctOvers = [...new Set(openPreds.map((p) => p.over))];
  for (const over of distinctOvers) {
    const count = await Ball.countDocuments({ matchId, cycle, innings, over });
    if (count === 0) {
      const res = await Prediction.updateMany(
        { matchId, cycle, innings, over, status: 'open' },
        { $set: { status: 'void', points: 0 } }
      );
      voided += res.modifiedCount || 0;
    } else {
      // Score cut-short over that did have deliveries
      await scoreOver({ matchId, cycle, innings, over });
    }
  }
  return voided;
}

