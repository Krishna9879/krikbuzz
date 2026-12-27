import dotenv from 'dotenv';

dotenv.config();

/**
 * Parse and validate environment configuration.
 * Fails loudly if required variables (MONGODB_URI, JWT_SECRET) are missing.
 */
export function loadConfig(env = process.env) {
  const missing = [];
  if (!env.MONGODB_URI || !env.MONGODB_URI.trim()) {
    missing.push('MONGODB_URI');
  }
  if (!env.JWT_SECRET || !env.JWT_SECRET.trim()) {
    missing.push('JWT_SECRET');
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')}. ` +
        'Copy .env.example to .env and fill in the required values.'
    );
  }

  const port = Number.parseInt(env.PORT || '3000', 10);
  const ballIntervalMs = Number.parseInt(env.BALL_INTERVAL_MS || '2500', 10);
  const keepMatches = Number.parseInt(env.KEEP_MATCHES || '20', 10);

  const rawVapidSubject = (env.VAPID_SUBJECT || 'mailto:admin@krikbuzz.local').trim();
  const vapidSubject =
    rawVapidSubject &&
    !rawVapidSubject.startsWith('mailto:') &&
    !rawVapidSubject.startsWith('http://') &&
    !rawVapidSubject.startsWith('https://')
      ? `mailto:${rawVapidSubject}`
      : rawVapidSubject;

  return {
    nodeEnv: env.NODE_ENV || 'development',
    isDev: (env.NODE_ENV || 'development') !== 'production',
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    mongodbUri: env.MONGODB_URI.trim(),
    jwtSecret: env.JWT_SECRET.trim(),
    adminEmail: (env.ADMIN_EMAIL || '').trim().toLowerCase(),
    adminPassword: env.ADMIN_PASSWORD || '',
    redisUrl: (env.REDIS_URL || '').trim(),
    groqApiKey: (env.GROQ_API_KEY || '').trim(),
    groqModel: (env.GROQ_MODEL || 'openai/gpt-oss-20b').trim(),
    geminiApiKey: (env.GEMINI_API_KEY || '').trim(),
    geminiModel: (env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
    vapidPublicKey: (env.VAPID_PUBLIC_KEY || '').trim(),
    vapidPrivateKey: (env.VAPID_PRIVATE_KEY || '').trim(),
    vapidSubject,
    ballIntervalMs:
      Number.isFinite(ballIntervalMs) && ballIntervalMs >= 500
        ? Math.min(ballIntervalMs, 2900)
        : 2500,
    keepMatches: Number.isFinite(keepMatches) && keepMatches >= 1 ? keepMatches : 20,
  };
}

