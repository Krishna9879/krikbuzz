import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { User, Match, Ball, Prediction } from '../../server/models/index.js';
import { createApiApp } from '../../server/app.js';
import { createInMemoryBus } from '../../server/bus.js';
import { createBallStore } from '../../server/engine/ballStore.js';
import { createSimulator } from '../../server/engine/simulator.js';
import { scoreOver, voidUnplayedOvers } from '../../server/services/predictions.js';

const JWT_SECRET = 'predictions-test-secret';
let mongod;
let app;
let bus;
let ballStore;
let simulator;
let leaderboardEvents;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  if (bus) await bus.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Match.deleteMany({}),
    Ball.deleteMany({}),
    Prediction.deleteMany({}),
  ]);
  leaderboardEvents = [];
  if (bus) await bus.close();
  bus = createInMemoryBus();
  await bus.subscribe('match:demo:event', (ev) => {
    if (ev.type === 'leaderboard') leaderboardEvents.push(ev);
  });
  ballStore = createBallStore({ keepMatches: 20 });
  ballStore.ensureMatch('demo');
  simulator = createSimulator({
    matchId: 'demo',
    intervalMs: 2500,
    keepMatches: 20,
    bus,
    rng: () => 0.5, // normal single (6 runs per over -> bucket '6-10')
    onOverCompleted: async ({ matchId, cycle, innings, over }) => {
      await scoreOver({ matchId, cycle, innings, over, bus });
    },
    onInningsEnded: async ({ matchId, cycle, innings }) => {
      await voidUnplayedOvers({ matchId, cycle, innings });
    },
  });
  await simulator.loadOrInitState();
  app = createApiApp({ jwtSecret: JWT_SECRET, ballStore, simulator, bus });
});

async function signup(name, email) {
  const res = await request(app).post('/api/auth/signup').send({
    name,
    email,
    password: 'password123',
  });
  return res.body.token;
}

describe('predictions and leaderboard API contract', () => {
  it('allows predicting the next over, blocks double and locked predictions', async () => {
    const token = await signup('Virat Fan', 'fan1@example.com');

    // Requires auth
    const unauth = await request(app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(unauth.status).toBe(401);

    // Before ball 1, over 1 is open
    const p1 = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(p1.status).toBe(201);

    // Duplicate prediction -> 409
    const dup = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(dup.status).toBe(409);

    // Start over 1 -> over 1 is now locked, over 2 opens
    await simulator.step();

    const token2 = await signup('Another Fan', 'fan2@example.com');
    const locked = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token2}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(locked.status).toBe(409);

    // Cannot skip ahead to over 4
    const skipAhead = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token2}`)
      .send({ innings: 1, over: 4, bucket: '6-10' });
    expect(skipAhead.status).toBe(400);
  });

  it('scores predictions accurately (10/3/0), is idempotent, and updates leaderboard', async () => {
    const exactToken = await signup('Exact', 'exact@example.com');
    const nearToken = await signup('Near', 'near@example.com');

    // Place predictions on over 1 (rng=0.5 gives 1 run/ball -> 6 runs -> bucket '6-10')
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${exactToken}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });

    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${nearToken}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });

    // Play 6 balls to complete over 1
    for (let i = 0; i < 6; i++) {
      await simulator.step();
    }

    // Re-scoring must change nothing (idempotent)
    await scoreOver({ matchId: 'demo', cycle: 1, innings: 1, over: 1, bus });

    const lb = await request(app).get('/api/matches/demo/leaderboard');
    expect(lb.status).toBe(200);
    expect(lb.body.leaderboard).toHaveLength(2);
    expect(lb.body.leaderboard[0]).toMatchObject({ rank: 1, name: 'Exact', points: 10, correct: 1 });
    expect(lb.body.leaderboard[1]).toMatchObject({ rank: 2, name: 'Near', points: 3, correct: 0 });
    expect(leaderboardEvents.length).toBeGreaterThanOrEqual(1);

    const mine = await request(app)
      .get('/api/matches/demo/predictions/mine')
      .set('Authorization', `Bearer ${exactToken}`);
    expect(mine.status).toBe(200);
    expect(mine.body.predictions[0].status).toBe('scored');
    expect(mine.body.predictions[0].points).toBe(10);
  });

  it('voids open predictions for overs that never start', async () => {
    const token = await signup('Void Test', 'void@example.com');
    await simulator.step(); // ball 1 of over 1

    const pred = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${token}`)
      .send({ innings: 1, over: 2, bucket: '6-10' });
    expect(pred.status).toBe(201);

    // Void unplayed overs in innings 1 (over 2 has 0 balls)
    const voided = await voidUnplayedOvers({ matchId: 'demo', cycle: 1, innings: 1 });
    expect(voided).toBe(1);

    const stored = await Prediction.findById(pred.body.prediction._id).lean();
    expect(stored.status).toBe('void');
    expect(stored.points).toBe(0);
  });
});

