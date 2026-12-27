import http from 'node:http';
import next from 'next';
import { loadConfig } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { createApiApp } from './app.js';
import { createBus } from './bus.js';
import { createBallStore } from './engine/ballStore.js';
import { createSimulator } from './engine/simulator.js';
import { DEMO_MATCH_ID } from './engine/teams.js';
import { ensureAdminUser } from './services/auth.js';
import { scoreOver, voidUnplayedOvers } from './services/predictions.js';
import { createLlmClient } from './services/llm.js';
import { createModerator } from './services/moderation.js';
import { createChatService } from './services/chat.js';
import { createCommentaryService } from './services/commentary.js';
import { createAskService } from './services/ask.js';
import { createSummaryService } from './services/summary.js';
import { createPushService } from './services/push.js';
import { createWsHub } from './ws.js';
import { Ball } from './models/index.js';

async function main() {
  const config = loadConfig();

  await connectDb(config.mongodbUri);
  await ensureAdminUser(config);

  const bus = createBus(config.redisUrl);
  const ballStore = createBallStore({ keepMatches: config.keepMatches });
  await ballStore.loadMatch(DEMO_MATCH_ID);
  ballStore.ensureMatch(DEMO_MATCH_ID);

  const wsHub = createWsHub({
    ballStore,
    isKnownMatch: (id) => id === DEMO_MATCH_ID || ballStore.hasMatch(id),
  });

  // Leader saves ball -> publishes on bus -> fill any seq gap from DB -> append & broadcast one at a time
  let ballQueue = Promise.resolve();
  await bus.subscribe(`match:${DEMO_MATCH_ID}:ball`, (ball) => {
    ballQueue = ballQueue.then(async () => {
      try {
        const lastSeq = ballStore.getLastSeq(DEMO_MATCH_ID);
        if (lastSeq > 0 && Number.isFinite(ball?.seq) && ball.seq > lastSeq + 1) {
          const missing = await Ball.find({
            matchId: DEMO_MATCH_ID,
            seq: { $gt: lastSeq, $lt: ball.seq },
          })
            .sort({ seq: 1 })
            .lean();
          for (const m of missing) {
            const missingMsg = ballStore.append(m);
            if (missingMsg) {
              wsHub.broadcastBall(missingMsg);
            }
          }
        }
        const ballMsg = ballStore.append(ball);
        if (ballMsg) {
          wsHub.broadcastBall(ballMsg);
        }
      } catch (err) {
        console.error('[bus] Ball subscriber error:', err?.message || err);
      }
    });
    return ballQueue;
  });

  // Non-ball broadcast messages (commentary, chat, leaderboard, summary)
  await bus.subscribe(`match:${DEMO_MATCH_ID}:event`, (msg) => {
    wsHub.broadcastMessage(DEMO_MATCH_ID, msg);
  });

  const llmClient = createLlmClient({
    groqApiKey: config.groqApiKey,
    groqModel: config.groqModel,
    geminiApiKey: config.geminiApiKey,
    geminiModel: config.geminiModel,
  });
  const commentaryService = createCommentaryService({
    llmClient,
    bus,
    ballStore,
    getClientCount: () => wsHub.getClientCount(DEMO_MATCH_ID),
  });
  await commentaryService.loadCache();
  commentaryService.startBackgroundFlush();

  const moderator = createModerator({ llmClient });
  const chatService = createChatService({ moderator, bus });
  const askService = createAskService({ llmClient });
  const summaryService = createSummaryService({ llmClient, bus });
  const pushService = createPushService({
    vapidPublicKey: config.vapidPublicKey,
    vapidPrivateKey: config.vapidPrivateKey,
    vapidSubject: config.vapidSubject,
  });

  const simulator = createSimulator({
    matchId: DEMO_MATCH_ID,
    intervalMs: config.ballIntervalMs,
    keepMatches: config.keepMatches,
    bus,
    attachCommentary: (ball) => commentaryService.attachCommentary(ball),
    onBall: async (ball) => {
      if (ball.wicket && simulator.isLeader()) {
        pushService.notifyWicket(ball).catch(() => {});
      }
    },
    onOverCompleted: async ({ matchId, cycle, innings, over }) => {
      await scoreOver({ matchId, cycle, innings, over, bus });
    },
    onInningsEnded: async ({ matchId, cycle, innings }) => {
      await voidUnplayedOvers({ matchId, cycle, innings });
      // Generate AI innings summary in the background (never blocks live feed)
      summaryService
        .generateForInnings({ matchId, cycle, innings })
        .catch((err) => console.error('[summary] Background error:', err?.message || err));
    },
  });
  await simulator.start();

  // Follower instances forward admin commands over the bus
  await bus.subscribe('sim:cmd', async ({ matchId, action }) => {
    if (matchId !== DEMO_MATCH_ID || !simulator.isLeader()) return;
    if (action === 'step') await simulator.step();
    else if (action === 'wicket') await simulator.forceWicket();
    else if (action === 'restart') await simulator.restart();
    else if (action === 'pause') simulator.pause();
  });

  const nextApp = next({ dev: config.isDev });
  const nextHandler = nextApp.getRequestHandler();
  await nextApp.prepare();
  const nextUpgradeHandler = nextApp.getUpgradeHandler();

  const apiApp = createApiApp({
    jwtSecret: config.jwtSecret,
    ballStore,
    simulator,
    bus,
    chatService,
    askService,
    summaryService,
    pushService,
  });

  const server = http.createServer((req, res) => {
    const url = req.url || '/';
    if (url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')) {
      return apiApp(req, res);
    }
    return nextHandler(req, res);
  });

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(
      req.url || '/',
      `http://${req.headers.host || 'localhost'}`
    ).pathname;
    if (pathname === '/ws') {
      wsHub.handleUpgrade(req, socket, head);
      return;
    }
    nextUpgradeHandler(req, socket, head);
  });

  server.listen(config.port, () => {
    console.log(
      `[server] Krikbuzz Live listening on http://localhost:${config.port} (${config.nodeEnv})`
    );
  });

  const shutdown = async (signal) => {
    console.log(`[server] Received ${signal}, shutting down...`);
    commentaryService.stop();
    await simulator.stop();
    await wsHub.close();
    await bus.close();
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[startup] Fatal error:', err.message);
  process.exit(1);
});
