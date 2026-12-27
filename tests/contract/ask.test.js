import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { User, Match, Ball } from '../../server/models/index.js';
import { createApiApp } from '../../server/app.js';
import { createInMemoryBus } from '../../server/bus.js';
import { createBallStore } from '../../server/engine/ballStore.js';
import { createSimulator } from '../../server/engine/simulator.js';
import { createAskService } from '../../server/services/ask.js';

const JWT_SECRET = 'ask-test-secret';
let mongod;
let app;
let bus;
let simulator;
let askService;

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
  await Promise.all([User.deleteMany({}), Match.deleteMany({}), Ball.deleteMany({})]);
  if (bus) await bus.close();
  bus = createInMemoryBus();
  const ballStore = createBallStore({ keepMatches: 20 });
  ballStore.ensureMatch('demo');
  simulator = createSimulator({
    matchId: 'demo',
    intervalMs: 2500,
    keepMatches: 20,
    bus,
    rng: () => 0.5, // single run every ball
  });
  await simulator.loadOrInitState();
  askService = createAskService({ llmClient: null });
  app = createApiApp({ jwtSecret: JWT_SECRET, ballStore, simulator, bus, askService });
});

async function signup(email) {
  const res = await request(app).post('/api/auth/signup').send({
    name: 'Fan',
    email,
    password: 'password123',
  });
  return res.body.token;
}

describe('POST /api/matches/:id/ask contract', () => {
  it('requires auth, computes grounded answers from stored balls, and refuses off-topic', async () => {
    const unauth = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the score?' });
    expect(unauth.status).toBe(401);

    await simulator.step();
    await simulator.step();

    const token = await signup('ask@example.com');
    const scoreRes = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', `Bearer ${token}`)
      .send({ question: 'What is the score?' });
    expect(scoreRes.status).toBe(200);
    expect(scoreRes.body.answer).toContain('2/0 in 0.2 overs');

    const refuseRes = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', `Bearer ${token}`)
      .send({ question: 'Who will win the world cup?' });
    expect(refuseRes.status).toBe(200);
    expect(refuseRes.body.answer).toMatch(/cannot answer/i);
  });

  it('rate limits after 10 questions per minute per user', async () => {
    const token = await signup('asklimit@example.com');
    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${token}`)
        .send({ question: 'What is the score?' });
      expect(res.status).toBe(200);
    }
    const eleventh = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', `Bearer ${token}`)
      .send({ question: 'What is the score?' });
    expect(eleventh.status).toBe(429);
  });
});

