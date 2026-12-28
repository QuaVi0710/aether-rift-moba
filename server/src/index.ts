import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { GAME_CONSTANTS } from '@moba/shared';
import { gameConfigService } from './config/gameConfig.ts';
import { MatchRoom } from './rooms/MatchRoom.ts';
import { SocialRoom } from './rooms/SocialRoom.ts';
import { LobbyRoom } from './rooms/LobbyRoom.ts';
import { apiRouter } from './routes/api.ts';

const port = Number(process.env.PORT ?? 2567);
const corsOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim())
  : true;

const app = express();
app.use(cors({ origin: corsOrigins, credentials: true }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  const snap = gameConfigService.getSnapshot();
  res.json({
    ok: true,
    service: 'aether-rift-server',
    tickRate: GAME_CONSTANTS.SERVER_TICK_RATE,
    mapSize: GAME_CONSTANTS.MAP_SIZE,
    configVersion: snap.version,
    champions: snap.champions.length,
    items: snap.items.length,
  });
});

app.use('/api', apiRouter);

// Serve built Admin CMS (/admin) and 3D Web Client (/) on the same origin in production
const serverDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(serverDir, '../..');
const adminDist = path.join(repoRoot, 'admin', 'dist');
const clientDist = path.join(repoRoot, 'client', 'dist');

if (fs.existsSync(adminDist)) {
  app.use('/admin', express.static(adminDist, { maxAge: '1h' }));
  app.get('/admin/*', (_req, res) => res.sendFile(path.join(adminDist, 'index.html')));
}
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const httpServer = http.createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer }),
});

gameServer.define('social', SocialRoom);
gameServer.define('lobby', LobbyRoom);
gameServer.define('match', MatchRoom);

async function bootstrap() {
  await gameConfigService.reload();
  await gameServer.listen(port, '0.0.0.0');
  console.log(
    `[server] listening on http://0.0.0.0:${port} (${GAME_CONSTANTS.SERVER_TICK_RATE}Hz authoritative MatchRoom ready)`,
  );
}

bootstrap().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
