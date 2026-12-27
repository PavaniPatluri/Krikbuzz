import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';
import type { WebSocket, WebSocketServer } from 'ws';
import type { KrikbuzzDB } from './db.js';
import type { BallEvent } from './types.js';

export type WsOutboundMessage =
  | { type: 'ball'; seq: number; ball: BallEvent }
  | { type: 'commentary'; matchId: string; seq: number; commentary: string }
  | { type: 'scoreboard'; matchId: string; match: unknown }
  | { type: 'chat'; matchId: string; message: unknown }
  | { type: 'leaderboard'; matchId: string; leaderboard: unknown }
  | { type: 'innings_summary'; matchId: string; summary: unknown }
  | { type: 'match_reset'; matchId: string; match: unknown }
  | { type: 'sync_complete'; matchId: string; replayedCount: number; lastSeq: number };

interface ClientMeta {
  ws: WebSocket;
  matchId: string;
  isSyncing: boolean;
  liveBuffer: WsOutboundMessage[];
  lastDeliveredSeq: number;
}

/**
 * MatchHub manages WebSocket connections per match and supports horizontal scaling
 * across multiple server instances via Redis Pub/Sub (G1) with an in-memory fallback.
 */
export class MatchHub {
  private clientsByMatch = new Map<string, Set<ClientMeta>>();
  private localBus = new EventEmitter();
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;
  private redisEnabled = false;
  private db: KrikbuzzDB;

  constructor(db: KrikbuzzDB) {
    this.db = db;
    this.localBus.setMaxListeners(0);
    this.initRedisIfConfigured();
  }

  private initRedisIfConfigured(): void {
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) return;

    try {
      this.pubClient = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });
      this.subClient = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });

      this.subClient.on('message', (channel: string, raw: string) => {
        if (!channel.startsWith('match:')) return;
        const matchId = channel.slice('match:'.length);
        try {
          const payload = JSON.parse(raw) as WsOutboundMessage;
          this.dispatchToLocalClients(matchId, payload);
        } catch {
          // ignore malformed pub/sub message
        }
      });

      Promise.all([this.pubClient.connect(), this.subClient.connect()])
        .then(() => this.subClient?.psubscribe('match:*'))
        .then(() => {
          this.redisEnabled = true;
          console.log('[MatchHub] Redis pub/sub connected for multi-instance fan-out');
        })
        .catch((err: unknown) => {
          console.warn('[MatchHub] Redis unavailable, falling back to in-memory bus:', err);
          this.redisEnabled = false;
        });
    } catch (err) {
      console.warn('[MatchHub] Redis init failed, using in-memory bus:', err);
    }
  }

  attachWebSocketServer(wss: WebSocketServer): void {
    wss.on('connection', (ws, req) => {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const matchId = url.searchParams.get('matchId') || 'demo';
      const sinceParam = url.searchParams.get('since');
      const sinceSeq = sinceParam ? Math.max(0, parseInt(sinceParam, 10) || 0) : 0;

      const meta: ClientMeta = {
        ws,
        matchId,
        isSyncing: true,
        liveBuffer: [],
        lastDeliveredSeq: sinceSeq,
      };

      if (!this.clientsByMatch.has(matchId)) {
        this.clientsByMatch.set(matchId, new Set());
      }
      this.clientsByMatch.get(matchId)!.add(meta);

      // Replay missed balls in order BEFORE flushing any live balls (M3)
      this.replayAndFlush(meta, sinceSeq);

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { type?: string; since?: number };
          if (msg.type === 'sync' && typeof msg.since === 'number') {
            meta.isSyncing = true;
            this.replayAndFlush(meta, Math.max(0, msg.since));
          }
        } catch {
          // ignore non-JSON client pings
        }
      });

      ws.on('close', () => {
        this.clientsByMatch.get(matchId)?.delete(meta);
      });

      ws.on('error', () => {
        this.clientsByMatch.get(matchId)?.delete(meta);
      });
    });
  }

  private replayAndFlush(meta: ClientMeta, sinceSeq: number): void {
    try {
      const missed = this.db.getBallsSince(meta.matchId, sinceSeq);
      for (const ball of missed) {
        if (meta.ws.readyState !== 1) return;
        const msg: WsOutboundMessage = { type: 'ball', seq: ball.seq, ball };
        meta.ws.send(JSON.stringify(msg));
        meta.lastDeliveredSeq = Math.max(meta.lastDeliveredSeq, ball.seq);
      }

      // Flush any live messages that arrived during replay, deduplicating by seq
      meta.isSyncing = false;
      const buffered = meta.liveBuffer.splice(0, meta.liveBuffer.length);
      for (const msg of buffered) {
        if (meta.ws.readyState !== 1) return;
        if (msg.type === 'ball') {
          if (msg.seq <= meta.lastDeliveredSeq) continue;
          meta.lastDeliveredSeq = msg.seq;
        }
        meta.ws.send(JSON.stringify(msg));
      }

      if (meta.ws.readyState === 1) {
        meta.ws.send(
          JSON.stringify({
            type: 'sync_complete',
            matchId: meta.matchId,
            replayedCount: missed.length,
            lastSeq: meta.lastDeliveredSeq,
          } satisfies WsOutboundMessage)
        );
      }
    } catch (err) {
      meta.isSyncing = false;
      console.error('[MatchHub] Replay error:', err);
    }
  }

  publish(matchId: string, message: WsOutboundMessage): void {
    if (this.redisEnabled && this.pubClient) {
      this.pubClient.publish(`match:${matchId}`, JSON.stringify(message)).catch(() => {
        this.dispatchToLocalClients(matchId, message);
      });
    } else {
      this.dispatchToLocalClients(matchId, message);
    }
  }

  private dispatchToLocalClients(matchId: string, message: WsOutboundMessage): void {
    const clients = this.clientsByMatch.get(matchId);
    if (!clients || clients.size === 0) return;

    const serialized = JSON.stringify(message);
    for (const meta of clients) {
      if (meta.ws.readyState !== 1) continue;
      if (meta.isSyncing) {
        meta.liveBuffer.push(message);
        continue;
      }
      if (message.type === 'ball') {
        if (message.seq <= meta.lastDeliveredSeq) continue;
        meta.lastDeliveredSeq = message.seq;
      }
      meta.ws.send(serialized);
    }
  }

  getConnectedCount(matchId?: string): number {
    if (matchId) return this.clientsByMatch.get(matchId)?.size ?? 0;
    let total = 0;
    for (const set of this.clientsByMatch.values()) total += set.size;
    return total;
  }

  async close(): Promise<void> {
    await Promise.all([
      this.pubClient?.quit().catch(() => {}),
      this.subClient?.quit().catch(() => {}),
    ]);
  }
}
