import http from 'node:http';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import WebSocket from 'ws';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Match, Ball } from '../../server/models/index.js';
import { createInMemoryBus } from '../../server/bus.js';
import { createBallStore } from '../../server/engine/ballStore.js';
import { createSimulator } from '../../server/engine/simulator.js';
import { createWsHub } from '../../server/ws.js';

let mongod;
let server;
let port;
let bus;
let ballStore;
let simulator;
let wsHub;

function openWs(path) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function collectMessages(ws, count, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const msgs = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${count} messages (got ${msgs.length})`));
    }, timeoutMs);
    const onMsg = (raw) => {
      msgs.push(JSON.parse(raw.toString()));
      if (msgs.length >= count) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msgs);
      }
    };
    ws.on('message', onMsg);
  });
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  bus = createInMemoryBus();
  ballStore = createBallStore({ keepMatches: 20 });
  ballStore.ensureMatch('demo');
  wsHub = createWsHub({
    ballStore,
    isKnownMatch: (id) => id === 'demo',
  });

  await bus.subscribe('match:demo:ball', (ball) => {
    const msg = ballStore.append(ball);
    if (msg) wsHub.broadcastBall(msg);
  });
  await bus.subscribe('match:demo:event', (msg) => {
    wsHub.broadcastMessage('demo', msg);
  });

  server = http.createServer();
  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    if (pathname === '/ws') return wsHub.handleUpgrade(req, socket, head);
    socket.destroy();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

afterAll(async () => {
  await wsHub.close();
  await bus.close();
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([Match.deleteMany({}), Ball.deleteMany({})]);
  ballStore.clear();
  ballStore.ensureMatch('demo');
  simulator = createSimulator({
    matchId: 'demo',
    intervalMs: 2500,
    keepMatches: 20,
    bus,
    rng: () => 0.5,
  });
  await simulator.loadOrInitState();
});

describe('WebSocket hub contract', () => {
  it('closes with code 4004 for an unknown matchId', async () => {
    const closeCode = await new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=unknown`);
      ws.once('close', (code) => resolve(code));
    });
    expect(closeCode).toBe(4004);
  });

  it('replays missed balls in order before live balls with zero gaps or duplicates', async () => {
    await simulator.step(); // seq 1
    await simulator.step(); // seq 2
    await simulator.step(); // seq 3
    await simulator.step(); // seq 4
    await simulator.step(); // seq 5

    // Client reconnects with last seen seq=2 (attach message listener before open)
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=2`);
    const wait4 = collectMessages(ws, 4);
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });

    // Emit live ball seq 6 immediately
    await simulator.step(); // seq 6

    const received = await wait4;
    expect(received.every((m) => m.type === 'ball')).toBe(true);
    expect(received.map((m) => m.seq)).toEqual([3, 4, 5, 6]);
    expect(received[0].scoreAfter).toBeDefined();
    expect(typeof received[0].ts).toBe('number');
    ws.close();
  });

  it('sends live-only balls when no since query param is supplied', async () => {
    await simulator.step(); // seq 1
    await simulator.step(); // seq 2

    const ws = await openWs('/ws?matchId=demo');
    const wait1 = collectMessages(ws, 1);
    await simulator.step(); // seq 3

    const [msg] = await wait1;
    expect(msg.type).toBe('ball');
    expect(msg.seq).toBe(3);
    ws.close();
  });

  it('broadcasts non-ball messages like commentary, chat, leaderboard, and summary', async () => {
    const ws = await openWs('/ws?matchId=demo');
    const wait1 = collectMessages(ws, 1);
    await bus.publish('match:demo:event', {
      type: 'commentary',
      ballSeq: 1,
      text: 'Crunched through the covers!',
    });
    const [msg] = await wait1;
    expect(msg).toEqual({
      type: 'commentary',
      ballSeq: 1,
      text: 'Crunched through the covers!',
    });
    ws.close();
  });
});
