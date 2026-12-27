import express from 'express';
import { createAuthMiddleware } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createMatchesRouter } from './routes/matches.js';
import { createPredictionsRouter } from './routes/predictions.js';
import { createChatRouter } from './routes/chat.js';
import { createAskRouter } from './routes/ask.js';
import { createPushRouter } from './routes/push.js';

/**
 * Create the Express app mounted for /api routes only.
 * Kept separate from the custom HTTP/Next.js server so contract tests
 * can exercise endpoints cleanly with Supertest.
 */
export function createApiApp(deps = {}) {
  const {
    jwtSecret = process.env.JWT_SECRET || 'test-secret',
    ballStore = null,
    simulator = null,
    bus = null,
    chatService = null,
    askService = null,
    summaryService = null,
    pushService = null,
  } = deps;

  const app = express();
  const { requireAuth, requireAdmin } = createAuthMiddleware(jwtSecret);

  app.disable('x-powered-by');
  app.use('/api', express.json({ limit: '10kb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use('/api/auth', createAuthRouter({ jwtSecret }));
  app.use(
    '/api/matches',
    createMatchesRouter({
      ballStore,
      simulator,
      bus,
      summaryService,
      requireAuth,
      requireAdmin,
    })
  );
  app.use('/api/matches', createPredictionsRouter({ requireAuth }));
  if (chatService) {
    app.use('/api/matches', createChatRouter({ chatService, requireAuth }));
  }
  if (askService) {
    app.use('/api/matches', createAskRouter({ askService, requireAuth }));
  }
  if (pushService) {
    app.use('/api/push', createPushRouter({ pushService, requireAuth }));
  }

  // Unknown /api/* routes always return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Central error handler - never leak stack traces
  app.use((err, _req, res, _next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON body' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body too large' });
    }
    const status =
      Number.isInteger(err?.status) && err.status >= 400 && err.status < 600
        ? err.status
        : 500;
    const message =
      status >= 500 ? 'Internal server error' : err.message || 'Request failed';
    if (status >= 500) {
      console.error('[api] Unhandled error:', err?.message || err);
    }
    return res.status(status).json({ error: message });
  });

  return app;
}
