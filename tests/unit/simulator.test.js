import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Match, Ball, Prediction, User } from '../../server/models/index.js';
import { createInMemoryBus } from '../../server/bus.js';
import { createSimulator } from '../../server/engine/simulator.js';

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
  await Promise.all([
    Match.deleteMany({}),
    Ball.deleteMany({}),
    Prediction.deleteMany({}),
    User.deleteMany({}),
  ]);
});

describe('simulator persistence and lifecycle', () => {
  it('saves balls with monotonically increasing seq and resumes state on restart', async () => {
    const bus = createInMemoryBus();
    const published = [];
    await bus.subscribe('match:demo:ball', (b) => published.push(b));

    const sim1 = createSimulator({
      matchId: 'demo',
      intervalMs: 2500,
      keepMatches: 2,
      bus,
      rng: () => 0.5, // normal single
    });
    await sim1.loadOrInitState();
    const b1 = await sim1.step();
    const b2 = await sim1.step();
    const b3 = await sim1.step();

    expect([b1.seq, b2.seq, b3.seq]).toEqual([1, 2, 3]);
    expect(published.map((p) => p.seq)).toEqual([1, 2, 3]);

    // Simulate server restart: new simulator instance reloads from DB
    const sim2 = createSimulator({
      matchId: 'demo',
      intervalMs: 2500,
      keepMatches: 2,
      bus,
      rng: () => 0.5,
    });
    await sim2.loadOrInitState();
    const b4 = await sim2.step();

    expect(b4.seq).toBe(4);
    expect(b4.cycle).toBe(1);
    const totalBalls = await Ball.countDocuments({ matchId: 'demo' });
    expect(totalBalls).toBe(4);

    // Match doc tracks startedOver
    const matchDoc = await Match.findOne({ matchId: 'demo' }).lean();
    expect(matchDoc.startedOver).toEqual({ innings: 1, over: 1 });
    expect(matchDoc.lastSeq).toBe(4);
    await bus.close();
  });

  it('increments cycle on restart without resetting seq and trims old balls but never predictions', async () => {
    const bus = createInMemoryBus();
    const user = await User.create({
      name: 'Fan One',
      email: 'fan1@example.com',
      passwordHash: 'hash',
      role: 'fan',
    });

    const sim = createSimulator({
      matchId: 'demo',
      intervalMs: 2500,
      keepMatches: 2,
      bus,
      rng: () => 0.5,
    });

    await sim.loadOrInitState();
    await sim.step(); // cycle 1, seq 1
    await Prediction.create({
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 2,
      userId: user._id,
      bucket: '6-10',
    });

    await sim.restart(); // cycle 2
    await sim.step(); // cycle 2, seq 2
    await sim.restart(); // cycle 3 -> deletes cycle 1 balls
    const b3 = await sim.step(); // cycle 3, seq 3

    expect(b3.cycle).toBe(3);
    expect(b3.seq).toBe(3);

    const cycle1Balls = await Ball.countDocuments({ matchId: 'demo', cycle: 1 });
    expect(cycle1Balls).toBe(0);
    const preds = await Prediction.countDocuments({ matchId: 'demo', cycle: 1 });
    expect(preds).toBe(1);
    await bus.close();
  });

  it('supports forceWicket action', async () => {
    const bus = createInMemoryBus();
    const sim = createSimulator({ matchId: 'demo', bus, rng: () => 0.1 });
    await sim.loadOrInitState();
    const b = await sim.forceWicket();
    expect(b.wicket).not.toBeNull();
    expect(b.totalRuns).toBe(0);
    expect(b.scoreAfter.wickets).toBe(1);
    await bus.close();
  });
});

