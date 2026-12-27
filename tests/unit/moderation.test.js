import { describe, it, expect } from 'vitest';
import { createSlidingWindowLimiter } from '../../server/services/rateLimit.js';
import { checkWordList, createModerator } from '../../server/services/moderation.js';

describe('rate limiter', () => {
  it('allows up to 5 requests in 10 seconds and blocks the 6th', () => {
    const limiter = createSlidingWindowLimiter({ maxRequests: 5, windowMs: 10000 });
    const t0 = 100000;
    for (let i = 0; i < 5; i++) {
      expect(limiter.check('user1', t0 + i * 500).allowed).toBe(true);
    }
    const sixth = limiter.check('user1', t0 + 3000);
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterMs).toBeGreaterThan(0);

    // After window slides past t0, allowed again
    expect(limiter.check('user1', t0 + 10001).allowed).toBe(true);
  });
});

describe('chat moderation', () => {
  it('blocks English, Hindi, Hinglish, leetspeak, repeated, and spaced abuse', () => {
    expect(checkWordList('you are an idiot').blocked).toBe(true);
    expect(checkWordList('you are an idiiiioooot').blocked).toBe(true);
    expect(checkWordList('you are a 1d10t').blocked).toBe(true);
    expect(checkWordList('i d i o t').blocked).toBe(true);
    expect(checkWordList('kya chutiya bowler hai').blocked).toBe(true);
    expect(checkWordList('bahut bewakoof shot').blocked).toBe(true);
  });

  it('does not block normal words containing abusive substrings', () => {
    expect(checkWordList('What a classic cover drive!').blocked).toBe(false);
    expect(checkWordList('Great pass from the fielder').blocked).toBe(false);
    expect(checkWordList('He plays with class and assessment').blocked).toBe(false);
    expect(checkWordList('Come on Mumbai Mavericks! 6 needed!').blocked).toBe(false);
  });

  it('calls LLM moderator when word list passes and caches verdict', async () => {
    let calls = 0;
    const mockLlm = {
      hasAnyProvider: () => true,
      generate: async () => {
        calls += 1;
        return 'block';
      },
    };
    const mod = createModerator({ llmClient: mockLlm });
    const first = await mod.moderate('go disappear forever you clown');
    const second = await mod.moderate('go disappear forever you clown');
    expect(first.allowed).toBe(false);
    expect(second.allowed).toBe(false);
    expect(calls).toBe(1); // second served from cache
  });

  it('allows message if LLM fails/times out after word list passed', async () => {
    const failingLlm = {
      hasAnyProvider: () => true,
      generate: async () => null,
    };
    const mod = createModerator({ llmClient: failingLlm });
    const res = await mod.moderate('What a thrilling over!');
    expect(res.allowed).toBe(true);
    expect(res.source).toBe('fallback');
  });
});

