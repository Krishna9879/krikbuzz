import { Router } from 'express';
import { z } from 'zod';

const subscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

export function createPushRouter({ pushService, requireAuth }) {
  const router = Router();

  router.get('/public-key', (_req, res) => {
    res.status(200).json({
      enabled: pushService.enabled,
      publicKey: pushService.getPublicKey(),
    });
  });

  router.post('/subscribe', requireAuth, async (req, res, next) => {
    try {
      if (!pushService.enabled) {
        return res.status(503).json({ error: 'Push notifications are not configured on this server.' });
      }
      const parsed = subscribeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid push subscription object' });
      }
      await pushService.subscribe({ userId: req.user.id, subscription: parsed.data });
      return res.status(201).json({ subscribed: true });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/subscribe', requireAuth, async (req, res, next) => {
    try {
      const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : null;
      const deleted = await pushService.unsubscribe({ userId: req.user.id, endpoint });
      return res.status(200).json({ unsubscribed: true, deleted });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

