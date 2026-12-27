import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { User, Match, ChatMessage } from '../../server/models/index.js';
import { createApiApp } from '../../server/app.js';
import { createInMemoryBus } from '../../server/bus.js';
import { createModerator } from '../../server/services/moderation.js';
import { createChatService } from '../../server/services/chat.js';

const JWT_SECRET = 'chat-test-secret';
let mongod;
let app;
let bus;
let chatService;
let chatEvents;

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
  await Promise.all([User.deleteMany({}), Match.deleteMany({}), ChatMessage.deleteMany({})]);
  await Match.create({ matchId: 'demo', cycle: 1, lastSeq: 0, snapshot: {} });
  chatEvents = [];
  if (bus) await bus.close();
  bus = createInMemoryBus();
  await bus.subscribe('match:demo:event', (ev) => {
    if (ev.type === 'chat') chatEvents.push(ev.message);
  });
  const moderator = createModerator({ llmClient: null });
  chatService = createChatService({ moderator, bus });
  app = createApiApp({ jwtSecret: JWT_SECRET, bus, chatService });
});

async function signup(name, email) {
  const res = await request(app).post('/api/auth/signup').send({
    name,
    email,
    password: 'password123',
  });
  return res.body.token;
}

describe('fan chat API contract', () => {
  it('requires auth, saves valid messages, broadcasts live, and returns last 50', async () => {
    const unauth = await request(app).post('/api/matches/demo/chat').send({ text: 'Hello' });
    expect(unauth.status).toBe(401);

    const token = await signup('Ravi', 'ravi@example.com');
    const empty = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: '   ' });
    expect(empty.status).toBe(400);

    const tooLong = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'a'.repeat(201) });
    expect(tooLong.status).toBe(400);

    const ok = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'What a massive six!' });
    expect(ok.status).toBe(201);
    expect(ok.body.message.text).toBe('What a massive six!');
    expect(chatEvents).toHaveLength(1);

    const list = await request(app).get('/api/matches/demo/chat');
    expect(list.status).toBe(200);
    expect(list.body.messages).toHaveLength(1);
    expect(list.body.messages[0].name).toBe('Ravi');
  });

  it('blocks abusive messages with HTTP 422 without saving or broadcasting', async () => {
    const token = await signup('Troll', 'troll@example.com');
    const res = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'you are an id10t chutiya' });
    expect(res.status).toBe(422);
    expect(res.body.error).toBeTruthy();

    expect(await ChatMessage.countDocuments({ matchId: 'demo' })).toBe(0);
    expect(chatEvents).toHaveLength(0);
  });

  it('rate limits the 6th message within 10 seconds with HTTP 429', async () => {
    const token = await signup('Spammer', 'spam@example.com');
    for (let i = 1; i <= 5; i++) {
      const res = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: `Go team ${i}!` });
      expect(res.status).toBe(201);
    }

    const sixth = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Message 6 too fast!' });
    expect(sixth.status).toBe(429);
  });
});

