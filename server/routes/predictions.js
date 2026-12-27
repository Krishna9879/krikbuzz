import { Router } from 'express';
import { z } from 'zod';
import { Prediction, Match } from '../models/index.js';
import {
  placePrediction,
  getLeaderboard,
  getPredictableOvers,
} from '../services/predictions.js';

const createPredictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(20),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

export function createPredictionsRouter({ requireAuth }) {
  const router = Router({ mergeParams: true });

  router.post('/:id/predictions', requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const parsed = createPredictionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Provide valid innings (1-2), over (1-20), and bucket (0-5, 6-10, 11+)',
        });
      }

      const prediction = await placePrediction({
        matchId,
        userId: req.user.id,
        ...parsed.data,
      });

      return res.status(201).json({ prediction });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/predictions/mine', requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const matchDoc = await Match.findOne({ matchId }).lean();
      if (!matchDoc) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const predictions = await Prediction.find({ matchId, userId: req.user.id })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();
      const openOvers = getPredictableOvers(matchDoc);
      return res.status(200).json({ predictions, openOvers });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/leaderboard', async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const matchExists = Boolean(await Match.exists({ matchId }));
      if (!matchExists) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const leaderboard = await getLeaderboard(matchId, 50);
      return res.status(200).json({ leaderboard });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

