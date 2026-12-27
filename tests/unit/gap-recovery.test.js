import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Ball } from '../../server/models/index.js';
import { createBallStore } from '../../server/engine/ballStore.js';

let mongod;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await Ball.deleteMany({});
});

function makeBall(seq, runs = 1) {
  return {
    matchId: 'demo',
    seq,
    cycle: 1,
    innings: 1,
    over: 1,
    ball: seq,
    batter: 'Aarav Kulkarni',
    nonStriker: 'Rohan Deshmukh',
    bowler: 'Raghav Murthy',
    runsOffBat: runs,
    extraType: null,
    extraRuns: 0,
    totalRuns: runs,
    legal: true,
    wicket: null,
    scoreAfter: { runs: seq, wickets: 0, overs: `0.${seq}`, runRate: 6 },
    commentary: `Ball ${seq}`,
  };
}

describe('ball seq gap recovery', () => {
  it('loads missing balls from MongoDB in ascending order before broadcasting the new ball', async () => {
    const ballStore = createBallStore({ keepMatches: 20 });
    ballStore.ensureMatch('demo');
    const broadcastSeqs = [];
    const wsHub = {
      broadcastBall: (msg) => broadcastSeqs.push(msg.seq),
    };

    // Simulate server/index.js subscriber queue logic
    let ballQueue = Promise.resolve();
    const handleBall = (ball) => {
      ballQueue = ballQueue.then(async () => {
        try {
          const lastSeq = ballStore.getLastSeq('demo');
          if (lastSeq > 0 && Number.isFinite(ball?.seq) && ball.seq > lastSeq + 1) {
            const missing = await Ball.find({
              matchId: 'demo',
              seq: { $gt: lastSeq, $lt: ball.seq },
            })
              .sort({ seq: 1 })
              .lean();
            for (const m of missing) {
              const missingMsg = ballStore.append(m);
              if (missingMsg) wsHub.broadcastBall(missingMsg);
            }
          }
          const ballMsg = ballStore.append(ball);
          if (ballMsg) wsHub.broadcastBall(ballMsg);
        } catch {
          // caught
        }
      });
      return ballQueue;
    };

    // Ball 1 arrives normally
    await Ball.create(makeBall(1));
    await handleBall(makeBall(1));

    // Balls 2 and 3 were written to MongoDB by another instance during deploy
    await Ball.create(makeBall(3));
    await Ball.create(makeBall(2));
    await Ball.create(makeBall(4));

    // Ball 4 arrives on the bus (gap: 1 -> 4)
    await handleBall(makeBall(4));

    expect(broadcastSeqs).toEqual([1, 2, 3, 4]);
    expect(ballStore.getSince('demo', 0).map((b) => b.seq)).toEqual([1, 2, 3, 4]);
  });

  it('client gap retry reconnects only once for the same lastSeq then accepts the ball', () => {
    let lastSeq = 3543;
    let retriedGapForSeq = null;
    const actions = [];

    const onBall = (seq) => {
      if (seq <= lastSeq) return;
      if (lastSeq > 0 && seq > lastSeq + 1) {
        if (retriedGapForSeq !== lastSeq) {
          retriedGapForSeq = lastSeq;
          actions.push(`reconnect:${lastSeq}`);
          return;
        }
      }
      retriedGapForSeq = null;
      lastSeq = seq;
      actions.push(`accept:${seq}`);
    };

    // First time gap is seen (3543 -> 3545): triggers one reconnect
    onBall(3545);
    // Same gap still present after reconnect: accepts 3545 instead of looping forever
    onBall(3545);
    // Next normal ball continues cleanly
    onBall(3546);

    expect(actions).toEqual(['reconnect:3543', 'accept:3545', 'accept:3546']);
  });
});
