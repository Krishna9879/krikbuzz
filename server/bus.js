import { EventEmitter } from 'node:events';

/**
 * In-memory event bus with the same interface as the Redis bus (Phase 8).
 * Works cleanly with zero Redis dependency for single-instance runs and tests.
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

