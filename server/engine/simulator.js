import crypto from 'node:crypto';
import { Match, Ball } from '../models/index.js';
import { DEMO_MATCH_ID } from './teams.js';
import { createInitialMatchState, pickDelivery, applyBall } from './rules.js';
import { replayCycleBalls, buildMatchSnapshot } from './state.js';

const LOCK_KEY = 'krikbuzz:sim:leader';
const LOCK_TTL_MS = 8000;
const LOCK_RENEW_MS = 2000;
const PAUSE_AUTO_RESUME_MS = 30000;

export function createSimulator({
  matchId = DEMO_MATCH_ID,
  intervalMs = 2500,
  keepMatches = 20,
  bus,
  rng = Math.random,
  attachCommentary = null,
  onBall = null,
  onOverCompleted = null,
  onInningsEnded = null,
  onMatchEnded = null,
}) {
  const ownerId = crypto.randomUUID();
  let state = null;
  let timer = null;
  let renewTimer = null;
  let pauseTimer = null;
  let isLeader = false;
  let paused = false;
  let stepping = false;
  let stopped = false;

  async function loadOrInitState() {
    let matchDoc = await Match.findOne({ matchId });
    if (!matchDoc) {
      const initial = createInitialMatchState(matchId, 1, 0);
      const snapshot = buildMatchSnapshot(initial);
      matchDoc = await Match.create({
        matchId,
        cycle: 1,
        lastSeq: 0,
        startedOver: { innings: 1, over: 0 },
        snapshot,
      });
      state = initial;
      return state;
    }

    const cycleBalls = await Ball.find({ matchId, cycle: matchDoc.cycle })
      .sort({ seq: 1 })
      .lean();
    const lastBallDoc = await Ball.findOne({ matchId }).sort({ seq: -1 }).select('seq').lean();
    const trueLastSeq = Math.max(matchDoc.lastSeq || 0, lastBallDoc?.seq || 0);

    state = replayCycleBalls(matchId, matchDoc.cycle, cycleBalls, trueLastSeq);
    return state;
  }

  async function startNewCycle() {
    const nextCycle = (state?.cycle || 0) + 1;
    const lastSeq = state?.lastSeq || 0;
    state = createInitialMatchState(matchId, nextCycle, lastSeq);

    // Keep last KEEP_MATCHES cycles of balls; never delete predictions
    const minCycleToKeep = nextCycle - keepMatches + 1;
    if (minCycleToKeep > 1) {
      await Ball.deleteMany({ matchId, cycle: { $lt: minCycleToKeep } });
    }

    const snapshot = buildMatchSnapshot(state);
    await Match.findOneAndUpdate(
      { matchId },
      {
        $set: {
          cycle: nextCycle,
          lastSeq,
          startedOver: { innings: 1, over: 0 },
          snapshot,
        },
      },
      { upsert: true }
    );
    return state;
  }

  async function step(options = {}) {
    if (stepping) return null;
    stepping = true;
    try {
      if (!state) {
        await loadOrInitState();
      }
      if (state.matchOver) {
        await startNewCycle();
      }

      const nextSeq = state.lastSeq + 1;
      const delivery = pickDelivery(state, rng, options);
      const { state: nextState, ballRecord, overCompleted, inningsEnded, matchEnded } =
        applyBall(state, delivery, nextSeq);

      // Attach cached or template commentary immediately (never blocks live feed on LLM)
      if (attachCommentary) {
        try {
          ballRecord.commentary = (await attachCommentary(ballRecord)) || '';
        } catch {
          ballRecord.commentary = '';
        }
      }

      const snapshot = buildMatchSnapshot(nextState);

      // IMPORTANT: Record startedOver BEFORE publishing the ball (for prediction lock safety)
      await Match.updateOne(
        { matchId },
        {
          $set: {
            cycle: nextState.cycle,
            lastSeq: nextSeq,
            startedOver: { innings: ballRecord.innings, over: ballRecord.over },
            snapshot,
          },
        }
      );

      let saved;
      try {
        saved = await Ball.create(ballRecord);
      } catch (err) {
        if (err?.code === 11000) {
          // Duplicate seq: reload state instead of crashing
          console.warn('[sim] Duplicate seq detected, reloading state...');
          await loadOrInitState();
          return null;
        }
        throw err;
      }

      state = nextState;
      const plainBall = saved.toObject ? saved.toObject() : ballRecord;
      plainBall.ts = Date.now();

      if (bus) {
        await bus.publish(`match:${matchId}:ball`, plainBall);
      }
      if (onBall) {
        await onBall(plainBall, state);
      }
      if (overCompleted && onOverCompleted) {
        await onOverCompleted({
          matchId,
          cycle: plainBall.cycle,
          innings: plainBall.innings,
          over: plainBall.over,
          inningsEnded,
        });
      }
      if (inningsEnded && onInningsEnded) {
        await onInningsEnded({
          matchId,
          cycle: plainBall.cycle,
          innings: plainBall.innings,
          state,
        });
      }
      if (matchEnded && onMatchEnded) {
        await onMatchEnded({ matchId, cycle: plainBall.cycle, state });
      }

      return plainBall;
    } catch (err) {
      // A loop error must be logged and must never stop the simulator
      console.error('[sim] Step error:', err?.message || err);
      return null;
    } finally {
      stepping = false;
    }
  }

  async function restart() {
    paused = false;
    if (pauseTimer) {
      clearTimeout(pauseTimer);
      pauseTimer = null;
    }
    await startNewCycle();
    return buildMatchSnapshot(state);
  }

  function pause() {
    paused = true;
    if (pauseTimer) clearTimeout(pauseTimer);
    pauseTimer = setTimeout(() => {
      paused = false;
      pauseTimer = null;
      console.log('[sim] Auto-resumed after 30s pause');
    }, PAUSE_AUTO_RESUME_MS);
    if (pauseTimer.unref) pauseTimer.unref();
    return { paused: true, autoResumeMs: PAUSE_AUTO_RESUME_MS };
  }

  async function runTick() {
    if (stopped || !isLeader || paused) return;
    await step();
  }

  async function tryAcquireAndRun() {
    if (stopped) return;
    const got = bus ? await bus.acquireLock(LOCK_KEY, ownerId, LOCK_TTL_MS) : true;
    if (got && !isLeader) {
      isLeader = true;
      await loadOrInitState();
      console.log(`[sim] Acquired leader lock (${ownerId.slice(0, 8)}), interval ${intervalMs}ms`);
    } else if (!got && isLeader) {
      isLeader = false;
      console.log('[sim] Lost leader lock');
    }
  }

  async function start() {
    stopped = false;
    await tryAcquireAndRun();

    renewTimer = setInterval(async () => {
      if (stopped) return;
      try {
        if (isLeader && bus) {
          const ok = await bus.renewLock(LOCK_KEY, ownerId, LOCK_TTL_MS);
          if (!ok) {
            isLeader = false;
            console.log('[sim] Lock renewal failed; stepping down');
          }
        } else {
          await tryAcquireAndRun();
        }
      } catch (err) {
        console.error('[sim] Lock error:', err?.message || err);
      }
    }, LOCK_RENEW_MS);
    if (renewTimer.unref) renewTimer.unref();

    timer = setInterval(() => {
      runTick().catch((err) => console.error('[sim] Tick error:', err?.message || err));
    }, intervalMs);
    if (timer.unref) timer.unref();
  }

  async function stop() {
    stopped = true;
    if (timer) clearInterval(timer);
    if (renewTimer) clearInterval(renewTimer);
    if (pauseTimer) clearTimeout(pauseTimer);
    timer = null;
    renewTimer = null;
    pauseTimer = null;
    if (isLeader && bus) {
      await bus.releaseLock(LOCK_KEY, ownerId);
      isLeader = false;
    }
  }

  return {
    start,
    stop,
    step,
    forceWicket: () => step({ forceWicket: true }),
    restart,
    pause,
    loadOrInitState,
    getState: () => state,
    isLeader: () => isLeader,
    isPaused: () => paused,
  };
}

