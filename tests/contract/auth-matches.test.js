import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { User, Match, Ball } from '../../server/models/index.js';
import { createApiApp } from '../../server/app.js';
import { createInMemoryBus } from '../../server/bus.js';
import { createBallStore } from '../../server/engine/ballStore.js';
import { createSimulator } from '../../server/engine/simulator.js';
import { ensureAdminUser } from '../../server/services/auth.js';

const JWT_SECRET = 'contract-test-secret';
let mongod;
let app;
let bus;
let ballStore;
let simulator;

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
  ballStore = createBallStore({ keepMatches: 20 });
  await bus.subscribe('match:demo:ball', (b) => ballStore.append(b));
  simulator = createSimulator({
    matchId: 'demo',
    intervalMs: 2500,
    keepMatches: 20,
    bus,
    rng: () => 0.5,
  });
  await simulator.loadOrInitState();
  ballStore.ensureMatch('demo');
  app = createApiApp({ jwtSecret: JWT_SECRET, ballStore, simulator, bus });
});

describe('auth and matches API contract', () => {
  it('signs up as fan (ignoring role in body), blocks duplicates, and logs in', async () => {
    const signup = await request(app).post('/api/auth/signup').send({
      name: 'Rohit',
      email: 'Rohit@Example.com',
      password: 'password123',
      role: 'admin',
    });
    expect(signup.status).toBe(201);
    expect(signup.body.token).toBeTruthy();
    expect(signup.body.user.role).toBe('fan');
    expect(signup.body.user.email).toBe('rohit@example.com');

    const dup = await request(app).post('/api/auth/signup').send({
      name: 'Duplicate',
      email: 'rohit@example.com',
      password: 'password123',
    });
    expect(dup.status).toBe(409);

    const shortPw = await request(app).post('/api/auth/signup').send({
      name: 'Short',
      email: 'short@example.com',
      password: '123',
    });
    expect(shortPw.status).toBe(400);

    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'rohit@example.com',
      password: 'wrong',
    });
    expect(badLogin.status).toBe(401);

    const login = await request(app).post('/api/auth/login').send({
      email: 'rohit@example.com',
      password: 'password123',
    });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();
    expect(login.body.user.role).toBe('fan');
  });

  it('lists matches, returns match snapshot, and replays balls since seq', async () => {
    await simulator.step();
    await simulator.step();
    await simulator.step();

    const list = await request(app).get('/api/matches');
    expect(list.status).toBe(200);
    expect(list.body.matches).toHaveLength(1);
    expect(list.body.matches[0].matchId).toBe('demo');

    const detail = await request(app).get('/api/matches/demo');
    expect(detail.status).toBe(200);
    expect(detail.body.lastSeq).toBe(3);
    expect(detail.body.balls).toHaveLength(3);

    const missing = await request(app).get('/api/matches/nope');
    expect(missing.status).toBe(404);

    const since = await request(app).get('/api/matches/demo/balls?since=1');
    expect(since.status).toBe(200);
    expect(since.body.balls.map((b) => b.seq)).toEqual([2, 3]);

    const badSince = await request(app).get('/api/matches/demo/balls?since=-5');
    expect(badSince.status).toBe(400);
  });

  it('enforces auth and admin role on POST /api/matches/:id/simulate', async () => {
    const noAuth = await request(app).post('/api/matches/demo/simulate').send({});
    expect(noAuth.status).toBe(401);

    const badAuth = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', 'Bearer not-a-real-token')
      .send({});
    expect(badAuth.status).toBe(401);

    const fan = await request(app).post('/api/auth/signup').send({
      name: 'Fan',
      email: 'fan@example.com',
      password: 'password123',
    });
    const fanAttempt = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fan.body.token}`)
      .send({});
    expect(fanAttempt.status).toBe(403);

    await ensureAdminUser({
      adminEmail: 'admin@krikbuzz.local',
      adminPassword: 'admin-secret-password',
    });
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@krikbuzz.local',
      password: 'admin-secret-password',
    });
    const adminToken = adminLogin.body.token;

    // Empty body defaults to step
    const stepRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(stepRes.status).toBe(200);
    expect(stepRes.body.action).toBe('step');
    expect(stepRes.body.ball.seq).toBe(1);

    const wicketRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'wicket' });
    expect(wicketRes.status).toBe(200);
    expect(wicketRes.body.ball.wicket).not.toBeNull();

    const badAction = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'explode' });
    expect(badAction.status).toBe(400);

    const pauseRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'pause' });
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.paused).toBe(true);

    const restartRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'restart' });
    expect(restartRes.status).toBe(200);
    expect(restartRes.body.snapshot.cycle).toBe(2);
  });
});

