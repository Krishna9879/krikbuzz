import { Router } from 'express';
import { z } from 'zod';
import { Match } from '../models/index.js';

const chatBodySchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(200, 'Message must be 200 characters or fewer'),
});

export function createChatRouter({ chatService, requireAuth }) {
  const router = Router({ mergeParams: true });

  router.get('/:id/chat', async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const exists = Boolean(await Match.exists({ matchId }));
      if (!exists) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const messages = await chatService.listMessages(matchId, 50);
      return res.status(200).json({ messages });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/chat', requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const parsed = chatBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Message must be 1 to 200 characters',
        });
      }
      const message = await chatService.postMessage({
        matchId,
        user: req.user,
        text: parsed.data.text,
      });
      return res.status(201).json({ message });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

