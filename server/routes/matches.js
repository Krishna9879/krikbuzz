import { Router } from 'express';
import { z } from 'zod';
import { Match, Ball } from '../models/index.js';

const simulateSchema = z.object({
  action: z.enum(['step', 'wicket', 'restart', 'pause']).default('step'),
});

export function createMatchesRouter({
  ballStore,
  simulator,
  bus,
  summaryService = null,
  requireAuth,
  requireAdmin,
}) {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const docs = await Match.find({}).sort({ matchId: 1 }).lean();
      const matches = docs.map((m) => ({
        matchId: m.matchId,
        cycle: m.cycle,
        lastSeq: Math.max(m.lastSeq || 0, ballStore ? ballStore.getLastSeq(m.matchId) : 0),
        ...(m.snapshot || {}),
      }));
      return res.status(200).json({ matches });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const doc = await Match.findOne({ matchId }).lean();
      if (!doc) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const lastBalls = ballStore
        ? ballStore.getLatest(matchId, 30)
        : (await Ball.find({ matchId }).sort({ seq: -1 }).limit(30).lean()).reverse();

      const lastSeq = Math.max(
        doc.lastSeq || 0,
        ballStore ? ballStore.getLastSeq(matchId) : lastBalls[lastBalls.length - 1]?.seq || 0
      );

      return res.status(200).json({
        matchId: doc.matchId,
        cycle: doc.cycle,
        lastSeq,
        startedOver: doc.startedOver,
        ...(doc.snapshot || {}),
        balls: lastBalls,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/balls', async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const matchExists =
        (ballStore && ballStore.hasMatch(matchId)) ||
        Boolean(await Match.exists({ matchId }));

      if (!matchExists) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const rawSince = req.query.since;
      let since = 0;
      if (rawSince !== undefined && rawSince !== '') {
        since = Number.parseInt(String(rawSince), 10);
        if (!Number.isFinite(since) || since < 0) {
          return res.status(400).json({ error: 'Query param "since" must be a non-negative integer' });
        }
      }

      const balls = ballStore
        ? ballStore.getSince(matchId, since)
        : await Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 }).lean();

      return res.status(200).json({ balls });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/summary', async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const matchExists = Boolean(await Match.exists({ matchId }));
      if (!matchExists) {
        return res.status(404).json({ error: 'Match not found' });
      }
      const summaries = summaryService
        ? await summaryService.getLatestSummaries(matchId, 4)
        : [];
      return res.status(200).json({ summaries });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const matchExists = Boolean(await Match.exists({ matchId }));
      if (!matchExists) {
        return res.status(404).json({ error: 'Match not found' });
      }

      const body = req.body && Object.keys(req.body).length > 0 ? req.body : { action: 'step' };
      const parsed = simulateSchema.safeParse(body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'action must be one of: step, wicket, restart, pause',
        });
      }

      const { action } = parsed.data;

      if (simulator && (simulator.isLeader() || (bus && bus.type === 'memory'))) {
        if (action === 'step') {
          const ball = await simulator.step();
          return res.status(200).json({ action, ball });
        }
        if (action === 'wicket') {
          const ball = await simulator.forceWicket();
          return res.status(200).json({ action, ball });
        }
        if (action === 'restart') {
          const snapshot = await simulator.restart();
          return res.status(200).json({ action, snapshot });
        }
        if (action === 'pause') {
          const result = simulator.pause();
          return res.status(200).json({ action, ...result });
        }
      }

      // Follower instance forwards command to leader over bus (Phase 8 multi-instance)
      if (bus) {
        await bus.publish('sim:cmd', { matchId, action, requestedBy: req.user.id });
        return res.status(202).json({ action, forwarded: true });
      }

      return res.status(503).json({ error: 'Simulator unavailable' });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

