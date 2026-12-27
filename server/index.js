import http from 'node:http';
import next from 'next';
import { loadConfig } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { createApiApp } from './app.js';

async function main() {
  const config = loadConfig();

  await connectDb(config.mongodbUri);

  const nextApp = next({ dev: config.isDev });
  const nextHandler = nextApp.getRequestHandler();
  await nextApp.prepare();
  const nextUpgradeHandler = nextApp.getUpgradeHandler();

  const apiApp = createApiApp();
  const server = http.createServer((req, res) => {
    const url = req.url || '/';
    if (url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')) {
      return apiApp(req, res);
    }
    return nextHandler(req, res);
  });

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    if (pathname === '/ws') {
      // WebSocket hub will be attached in Phase 3
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }
    nextUpgradeHandler(req, socket, head);
  });

  server.listen(config.port, () => {
    console.log(`[server] Krikbuzz Live listening on http://localhost:${config.port} (${config.nodeEnv})`);
  });

  const shutdown = async (signal) => {
    console.log(`[server] Received ${signal}, shutting down...`);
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

