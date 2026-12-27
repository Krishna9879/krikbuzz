/**
 * Simple sliding-window rate limiter.
 * Reusable across chat (5 / 10s) and ask (10 / 60s).
 */
export function createSlidingWindowLimiter({ maxRequests, windowMs }) {
  // key -> Array<timestampMs>
  const buckets = new Map();

  function check(key, now = Date.now()) {
    const cutoff = now - windowMs;
    const arr = buckets.get(key) || [];
    const recent = arr.filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      buckets.set(key, recent);
      const retryAfterMs = Math.max(100, recent[0] + windowMs - now);
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    recent.push(now);
    buckets.set(key, recent);

    // Occasional cleanup if map grows large
    if (buckets.size > 5000) {
      for (const [k, list] of buckets.entries()) {
        const filtered = list.filter((ts) => ts > cutoff);
        if (filtered.length === 0) buckets.delete(k);
        else buckets.set(k, filtered);
      }
    }

    return {
      allowed: true,
      remaining: maxRequests - recent.length,
      retryAfterMs: 0,
    };
  }

  function reset(key) {
    if (key) buckets.delete(key);
    else buckets.clear();
  }

  return { check, reset };
}

