import 'dotenv/config';
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 3001);

const { app, hub, simulator } = createApp();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
hub.attachWebSocketServer(wss);

server.listen(PORT, () => {
  console.log(`[Krikbuzz Live] Server listening on http://localhost:${PORT}`);
  console.log(`[Krikbuzz Live] WebSocket hub ready at ws://localhost:${PORT}/ws`);
});

async function shutdown() {
  simulator.stopAll();
  await hub.close();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
