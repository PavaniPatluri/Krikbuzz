import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { KrikbuzzDB, verifyPassword } from './db.js';
import { requireAdmin, requireAuth, signToken, type AuthedRequest } from './auth.js';
import { MatchHub } from './pubsub.js';
import { BallSimulator, type CustomBallInput } from './simulator.js';
import { answerMatchQuestion, moderateChatMessage } from './ai.js';
import type { PredictionBucket } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface AppContext {
  app: express.Express;
  db: KrikbuzzDB;
  hub: MatchHub;
  simulator: BallSimulator;
}

export function createApp(options?: { dbPath?: string; startDemoSimulator?: boolean }): AppContext {
  const db = new KrikbuzzDB(options?.dbPath);
  const hub = new MatchHub(db);
  const simulator = new BallSimulator(db, hub);

  if (options?.startDemoSimulator !== false) {
    simulator.startDemoLoop(2500);
  }

  const app = express();
  app.use(cors());
  app.use(express.json());

  // Sliding window rate limiter for fan chat: 5 messages per 10 seconds per user
  const chatRateBuckets = new Map<number, number[]>();

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Auth: Signup
  app.post('/api/auth/signup', (req, res) => {
    const { email, password, name } = req.body ?? {};
    if (!email || !password || !name) {
      res.status(400).json({ error: 'email, password, and name are required' });
      return;
    }
    if (String(password).length < 4) {
      res.status(400).json({ error: 'password must be at least 4 characters' });
      return;
    }
    const existing = db.getUserByEmail(String(email));
    if (existing) {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }
    const user = db.createUser(String(email), String(password), String(name), 'fan');
    const token = signToken(user);
    res.status(201).json({ token, user });
  });

  // Auth: Login
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (!email || !password) {
      res.status(400).json({ error: 'email and password are required' });
      return;
    }
    const userWithHash = db.getUserByEmail(String(email));
    if (!userWithHash || !verifyPassword(String(password), userWithHash.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    const { passwordHash: _pw, ...user } = userWithHash;
    const token = signToken(user);
    res.json({ token, user });
  });

  // Auth: Current user
  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = db.getUserById(req.user!.userId);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user });
  });

  // Matches list
  app.get('/api/matches', (_req, res) => {
    const matches = db.getMatches();
    res.json({ matches });
  });

  // Match detail & stats
  app.get('/api/matches/:id', (req, res) => {
    const stats = db.getMatchStats(req.params.id);
    if (!stats) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    res.json(stats);
  });

  // Balls since seq
  app.get('/api/matches/:id/balls', (req, res) => {
    const match = db.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const sinceParam = req.query.since;
    const since = sinceParam ? Math.max(0, parseInt(String(sinceParam), 10) || 0) : 0;
    const balls = db.getBallsSince(match.id, since);
    res.json({ balls });
  });

  // Predictions: submit
  app.post('/api/matches/:id/predictions', requireAuth, (req: AuthedRequest, res) => {
    const match = db.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = req.body?.bucket as PredictionBucket;

    if (![1, 2].includes(innings) || !Number.isInteger(over) || over < 1 || over > match.oversPerInnings) {
      res.status(400).json({ error: `Invalid innings or over (1-${match.oversPerInnings})` });
      return;
    }
    if (!['0-5', '6-10', '11+'].includes(bucket)) {
      res.status(400).json({ error: "bucket must be '0-5', '6-10', or '11+'" });
      return;
    }

    // Lock when the over starts
    const overStartedBalls = db.getBallsForOver(match.id, innings, over).length;
    const currentOver = Math.floor(match.legalBalls / 6) + 1;
    const isLocked =
      match.status === 'completed' ||
      match.currentInnings > innings ||
      (match.currentInnings === innings && (overStartedBalls > 0 || currentOver > over));

    if (isLocked) {
      res.status(409).json({ error: `Over ${over} (Innings ${innings}) has already started; predictions are locked.` });
      return;
    }

    try {
      const prediction = db.createPrediction(match.id, req.user!.userId, innings, over, bucket);
      res.status(201).json({ prediction });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'You have already submitted a prediction for this over.' });
        return;
      }
      res.status(500).json({ error: 'Failed to save prediction' });
    }
  });

  // Predictions: my predictions
  app.get('/api/matches/:id/predictions/me', requireAuth, (req: AuthedRequest, res) => {
    const match = db.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const predictions = db.getUserPredictions(match.id, req.user!.userId);
    res.json({ predictions });
  });

  // Leaderboard
  app.get('/api/matches/:id/leaderboard', (req, res) => {
    const match = db.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const leaderboard = db.getLeaderboard(match.id);
    res.json({ leaderboard });
  });

  // Chat: history
  app.get('/api/matches/:id/chat', (req, res) => {
    const match = db.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const messages = db.getRecentChat(match.id, 60);
    res.json({ messages });
  });

  // Chat: post with rate limit (5 / 10s) + AI moderation (422 on abuse)
  app.post('/api/matches/:id/chat', requireAuth, async (req: AuthedRequest, res) => {
    const match = db.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const userId = req.user!.userId;
    const now = Date.now();
    const windowMs = 10_000;
    const recent = (chatRateBuckets.get(userId) ?? []).filter((ts) => now - ts < windowMs);
    if (recent.length >= 5) {
      chatRateBuckets.set(userId, recent);
      res.status(429).json({ error: 'Rate limit exceeded: max 5 messages per 10 seconds.' });
      return;
    }

    const text = String(req.body?.text ?? '').trim();
    const mod = await moderateChatMessage(text);
    if (!mod.allowed) {
      res.status(422).json({ error: mod.reason || 'Message blocked by moderation.' });
      return;
    }

    recent.push(now);
    chatRateBuckets.set(userId, recent);

    const message = db.insertChatMessage(match.id, userId, req.user!.name, req.user!.role, text);
    hub.publish(match.id, { type: 'chat', matchId: match.id, message });
    res.status(201).json({ message });
  });

  // Ask the match (M6b)
  app.post('/api/matches/:id/ask', async (req, res) => {
    const match = db.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const question = String(req.body?.question ?? '');
    const answer = await answerMatchQuestion(db, match.id, question);
    res.json({ answer });
  });

  // Admin-only simulate endpoint
  app.post('/api/matches/:id/simulate', requireAuth, requireAdmin, (req, res) => {
    const match = db.getMatch(String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    if (req.body?.action === 'reset') {
      const reset = db.resetMatchForNewLoop(match.id);
      hub.publish(match.id, { type: 'match_reset', matchId: match.id, match: reset });
      res.json({ match: reset });
      return;
    }

    const custom: CustomBallInput | undefined =
      req.body && (req.body.runs !== undefined || req.body.extraType !== undefined || req.body.isWicket !== undefined)
        ? {
            runs: req.body.runs !== undefined ? Number(req.body.runs) : undefined,
            extraType: req.body.extraType ?? null,
            isWicket: Boolean(req.body.isWicket),
            wicketType: req.body.wicketType ?? null,
          }
        : undefined;

    const result = simulator.stepMatch(match.id, custom);
    if (!result) {
      res.status(500).json({ error: 'Failed to simulate delivery' });
      return;
    }
    res.json(result);
  });

  // Serve built frontend in production
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(path.join(clientDist, 'index.html'))) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return { app, db, hub, simulator };
}
