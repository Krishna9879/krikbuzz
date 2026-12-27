import { Match, ChatMessage } from '../models/index.js';
import { createSlidingWindowLimiter } from './rateLimit.js';

const CHAT_RATE_LIMIT = { maxRequests: 5, windowMs: 10000 }; // 5 msgs / 10s

export function createChatService({ moderator, bus = null }) {
  const limiter = createSlidingWindowLimiter(CHAT_RATE_LIMIT);

  async function listMessages(matchId, limit = 50) {
    const docs = await ChatMessage.find({ matchId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    return docs.reverse().map((d) => ({
      id: String(d._id),
      matchId: d.matchId,
      userId: String(d.userId),
      name: d.name,
      text: d.text,
      createdAt: d.createdAt,
    }));
  }

  async function postMessage({ matchId, user, text }) {
    const matchExists = Boolean(await Match.exists({ matchId }));
    if (!matchExists) {
      const err = new Error('Match not found');
      err.status = 404;
      throw err;
    }

    // 1. Check rate limit FIRST (5 messages per 10s per user)
    const rate = limiter.check(String(user.id));
    if (!rate.allowed) {
      const err = new Error('Slow down! You can send at most 5 messages every 10 seconds.');
      err.status = 429;
      throw err;
    }

    // 2. Moderate (word list -> LLM)
    const verdict = await moderator.moderate(text);
    if (!verdict.allowed) {
      const err = new Error(verdict.reason || 'Message blocked by moderation.');
      err.status = 422;
      throw err;
    }

    // 3. Save plain text message
    const doc = await ChatMessage.create({
      matchId,
      userId: user.id,
      name: user.name,
      text,
    });

    const message = {
      id: String(doc._id),
      matchId: doc.matchId,
      userId: String(doc.userId),
      name: doc.name,
      text: doc.text,
      createdAt: doc.createdAt,
    };

    // 4. Broadcast live on bus
    if (bus) {
      await bus.publish(`match:${matchId}:event`, {
        type: 'chat',
        message,
      });
    }

    return message;
  }

  return {
    listMessages,
    postMessage,
    resetLimiter: () => limiter.reset(),
  };
}

