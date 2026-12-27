import { Router } from 'express';
import { z } from 'zod';

const askBodySchema = z.object({
  question: z.string().trim().min(2, 'Please enter a question').max(200, 'Question is too long'),
});

export function createAskRouter({ askService, requireAuth }) {
  const router = Router({ mergeParams: true });

  router.post('/:id/ask', requireAuth, async (req, res, next) => {
    try {
      const parsed = askBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid question',
        });
      }

      const result = await askService.ask({
        matchId: req.params.id,
        userId: req.user.id,
        question: parsed.data.question,
      });
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

