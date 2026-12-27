import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import { getDb } from './db/database.js';
import { seedDatabase } from './db/seed.js';
import { createMcpExpressHandler } from './mcp/server.js';
import {
  createRateLimiter,
  requestIdAndLogger,
  securityHeaders,
} from './middleware/production.js';
import { createApiRouter } from './routes/api.js';
import { startOrderSimulator } from './services/simulator.js';

export function createApp(options: { dbPath?: string; startSimulator?: boolean; publicPort?: number } = {}) {
  const db = getDb(options.dbPath);
  const seedInfo = seedDatabase(db, config.datasetDir);
  if (seedInfo.seeded) {
    console.log(
      `[db] Seeded ${seedInfo.restaurants} restaurants, ${seedInfo.dishes} dishes, sanitized ${seedInfo.injectionsFlagged} prompt injections.`
    );
  } else {
    console.log(
      `[db] Loaded existing database (${seedInfo.restaurants} restaurants, ${seedInfo.dishes} dishes, ${seedInfo.injectionsFlagged} flagged injections).`
    );
  }

  const app = express();
  app.disable('x-powered-by');
  // Trust Render / reverse-proxy headers so rate limiting & req.ip isolate clients properly
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(requestIdAndLogger);
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Gentle rate limits protect Gemini quota on public deploys without hindering graders
  app.use('/api/chat', createRateLimiter({ windowMs: 60_000, maxRequests: 30, keyPrefix: 'chat' }));
  app.use('/api/security/redteam', createRateLimiter({ windowMs: 60_000, maxRequests: 10, keyPrefix: 'redteam' }));
  app.use('/api/eval/token', createRateLimiter({ windowMs: 60_000, maxRequests: 120, keyPrefix: 'evaltok' }));

  let boundPort = options.publicPort ?? config.port;
  const getMcpUrl = () => `http://127.0.0.1:${boundPort}/mcp`;

  // REST API
  app.use('/api', createApiRouter(db, getMcpUrl));

  // Remote MCP Endpoint (Streamable HTTP, per-user Bearer token)
  app.all('/mcp', createMcpExpressHandler(db));

  // Serve built Vite client in production
  const clientDist = path.resolve(process.cwd(), 'dist/client');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api\/|\/mcp).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  const simulator = options.startSimulator !== false ? startOrderSimulator(db) : null;

  return {
    app,
    db,
    setBoundPort(port: number) {
      boundPort = port;
    },
    stop() {
      if (simulator) clearInterval(simulator);
    },
  };
}

// Start server when invoked directly
const isMain =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  (path.resolve(process.argv[1]).endsWith(path.join('server', 'index.ts')) ||
    path.resolve(process.argv[1]).endsWith(path.join('server', 'index.js')));

if (isMain) {
  const { app, db, setBoundPort, stop } = createApp();
  app.locals.db = db;
  const server = http.createServer(app);
  server.listen(config.port, () => {
    const addr = server.address();
    if (addr && typeof addr === 'object') {
      setBoundPort(addr.port);
    }
    console.log(`\n🚀 Twiggy & Genie server running at http://localhost:${config.port}`);
    console.log(`   • REST API : http://localhost:${config.port}/api/health`);
    console.log(`   • Eval Hook: POST http://localhost:${config.port}/api/eval/token`);
    console.log(`   • MCP HTTP : http://localhost:${config.port}/mcp (Bearer auth)`);
    console.log(`   • Genie LLM: ${config.geminiApiKey ? `Gemini (${config.geminiModel})` : 'NOT SET — add GEMINI_API_KEY in .env'}\n`);
  });

  const shutdown = () => {
    stop();
    server.close(() => {
      try {
        // Gracefully flush SQLite WAL before container exit
        app.locals?.db?.close?.();
      } catch {
        // ignore close error
      }
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
