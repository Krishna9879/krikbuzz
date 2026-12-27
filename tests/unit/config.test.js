import { describe, it, expect } from 'vitest';
import { loadConfig } from '../../server/config.js';

describe('loadConfig', () => {
  it('throws a clear error when MONGODB_URI and JWT_SECRET are missing', () => {
    expect(() => loadConfig({})).toThrow(/MONGODB_URI/);
    expect(() => loadConfig({})).toThrow(/JWT_SECRET/);
  });

  it('throws when only JWT_SECRET is missing', () => {
    expect(() =>
      loadConfig({ MONGODB_URI: 'mongodb://localhost:27017/test' })
    ).toThrow(/JWT_SECRET/);
  });

  it('returns parsed defaults when required vars are set', () => {
    const cfg = loadConfig({
      MONGODB_URI: 'mongodb://localhost:27017/test',
      JWT_SECRET: 'super-secret-value',
    });

    expect(cfg.port).toBe(3000);
    expect(cfg.ballIntervalMs).toBe(2500);
    expect(cfg.keepMatches).toBe(20);
    expect(cfg.groqModel).toBe('openai/gpt-oss-20b');
    expect(cfg.redisUrl).toBe('');
  });

  it('caps BALL_INTERVAL_MS below 3000 ms', () => {
    const cfg = loadConfig({
      MONGODB_URI: 'mongodb://localhost:27017/test',
      JWT_SECRET: 'super-secret-value',
      BALL_INTERVAL_MS: '5000',
    });
    expect(cfg.ballIntervalMs).toBeLessThan(3000);
  });
});

