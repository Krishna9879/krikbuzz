import { EventEmitter } from 'node:events';
import Redis from 'ioredis';

const RENEW_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
else
  return 0
end
`;

const RELEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

/**
 * In-memory event bus with the same interface as the Redis bus.
 * Used when REDIS_URL is empty or in unit/contract tests.
 */
export function createInMemoryBus() {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(50);

  let lockOwner = null;

  return {
    type: 'memory',

    async publish(channel, payload) {
      emitter.emit(channel, payload);
    },

    async subscribe(channel, handler) {
      emitter.on(channel, handler);
      return () => emitter.off(channel, handler);
    },

    async acquireLock(_key, ownerId, _ttlMs) {
      if (!lockOwner || lockOwner === ownerId) {
        lockOwner = ownerId;
        return true;
      }
      return false;
    },

    async renewLock(_key, ownerId, _ttlMs) {
      return lockOwner === ownerId;
    },

    async releaseLock(_key, ownerId) {
      if (lockOwner === ownerId) {
        lockOwner = null;
      }
    },

    async close() {
      emitter.removeAllListeners();
      lockOwner = null;
    },
  };
}

/**
 * Redis pub/sub + atomic distributed lock bus using ioredis.
 * Enables horizontal scaling of WebSocket hubs across 2+ instances
 * with exactly one simulator leader.
 */
export function createRedisBus(redisUrl) {
  const opts = {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
  };
  const pub = new Redis(redisUrl, opts);
  const sub = new Redis(redisUrl, opts);

  pub.on('error', (err) => console.error('[redis:pub] Error:', err?.message || err));
  sub.on('error', (err) => console.error('[redis:sub] Error:', err?.message || err));

  const handlers = new Map(); // channel -> Set<Function>

  sub.on('message', (channel, raw) => {
    const set = handlers.get(channel);
    if (!set || set.size === 0) return;
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return;
    }
    for (const fn of set) {
      try {
        fn(payload);
      } catch (err) {
        console.error('[redis] Handler error:', err?.message || err);
      }
    }
  });

  return {
    type: 'redis',

    async publish(channel, payload) {
      await pub.publish(channel, JSON.stringify(payload));
    },

    async subscribe(channel, handler) {
      let set = handlers.get(channel);
      if (!set) {
        set = new Set();
        handlers.set(channel, set);
        await sub.subscribe(channel);
      }
      set.add(handler);
      return async () => {
        set.delete(handler);
        if (set.size === 0) {
          handlers.delete(channel);
          await sub.unsubscribe(channel);
        }
      };
    },

    async acquireLock(key, ownerId, ttlMs) {
      const res = await pub.set(key, ownerId, 'PX', ttlMs, 'NX');
      return res === 'OK';
    },

    async renewLock(key, ownerId, ttlMs) {
      const res = await pub.eval(RENEW_SCRIPT, 1, key, ownerId, String(ttlMs));
      return res === 1;
    },

    async releaseLock(key, ownerId) {
      await pub.eval(RELEASE_SCRIPT, 1, key, ownerId);
    },

    async close() {
      handlers.clear();
      await Promise.allSettled([sub.quit(), pub.quit()]);
    },
  };
}

export function createBus(redisUrl = '') {
  if (redisUrl && redisUrl.trim()) {
    console.log('[bus] Using Redis pub/sub bus');
    return createRedisBus(redisUrl.trim());
  }
  console.log('[bus] Using in-memory bus (REDIS_URL not set)');
  return createInMemoryBus();
}
