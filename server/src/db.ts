import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchState,
  Prediction,
  PredictionBucket,
  User,
  UserRole,
} from './types.js';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function formatOvers(legalBalls: number): string {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${overs}.${balls}`;
}

export function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls === 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export class KrikbuzzDB {
  public db: DatabaseSync;

  constructor(dbPath = process.env.DB_PATH || './data/krikbuzz.db') {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedDefaults();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        venue TEXT NOT NULL,
        format TEXT NOT NULL,
        overs_per_innings INTEGER NOT NULL DEFAULT 5,
        team_a_json TEXT NOT NULL,
        team_b_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'live',
        current_innings INTEGER NOT NULL DEFAULT 1,
        batting_team TEXT NOT NULL,
        bowling_team TEXT NOT NULL,
        runs INTEGER NOT NULL DEFAULT 0,
        wickets INTEGER NOT NULL DEFAULT 0,
        legal_balls INTEGER NOT NULL DEFAULT 0,
        overs TEXT NOT NULL DEFAULT '0.0',
        run_rate REAL NOT NULL DEFAULT 0,
        target INTEGER,
        innings1_summary_json TEXT,
        innings2_summary_json TEXT,
        last_seq INTEGER NOT NULL DEFAULT 0,
        result_text TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS balls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        ball_in_over INTEGER NOT NULL,
        batsman TEXT NOT NULL,
        non_striker TEXT NOT NULL,
        bowler TEXT NOT NULL,
        runs INTEGER NOT NULL,
        batsman_runs INTEGER NOT NULL,
        extras INTEGER NOT NULL,
        extra_type TEXT,
        is_legal INTEGER NOT NULL,
        is_wicket INTEGER NOT NULL,
        wicket_type TEXT,
        dismissed_player TEXT,
        score_runs INTEGER NOT NULL,
        score_wickets INTEGER NOT NULL,
        overs_display TEXT NOT NULL,
        run_rate REAL NOT NULL,
        commentary TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(match_id, seq)
      );

      CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
      CREATE INDEX IF NOT EXISTS idx_balls_match_innings_over ON balls(match_id, innings, over_num);

      CREATE TABLE IF NOT EXISTS predictions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
        points_awarded INTEGER,
        actual_runs INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(match_id, user_id, innings, over_num)
      );

      CREATE INDEX IF NOT EXISTS idx_predictions_match_user ON predictions(match_id, user_id);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_chat_match_id ON chat_messages(match_id, id);
    `);
  }

  private seedDefaults(): void {
    const admin = this.getUserByEmail('admin@krikbuzz.live');
    if (!admin) {
      this.createUser('admin@krikbuzz.live', 'admin123', 'Match Admin', 'admin');
    }
    const fan = this.getUserByEmail('fan@krikbuzz.live');
    if (!fan) {
      this.createUser('fan@krikbuzz.live', 'fan123', 'Virat Fan', 'fan');
    }

    const demo = this.getMatch('demo');
    if (!demo) {
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO matches (
            id, title, venue, format, overs_per_innings,
            team_a_json, team_b_json, status, current_innings,
            batting_team, bowling_team, runs, wickets, legal_balls,
            overs, run_rate, target, last_seq, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, '0.0', 0, NULL, 0, ?)`
        )
        .run(
          'demo',
          'IND vs AUS · Live T20 Shootout',
          'Wankhede Stadium, Mumbai',
          'T20',
          5,
          JSON.stringify({ name: 'India', short: 'IND', color: '#2563EB' }),
          JSON.stringify({ name: 'Australia', short: 'AUS', color: '#EAB308' }),
          'live',
          1,
          'IND',
          'AUS',
          now
        );
    }
  }

  // --- Users ---
  createUser(email: string, password: string, name: string, role: UserRole = 'fan'): User {
    const normalizedEmail = email.trim().toLowerCase();
    const passwordHash = hashPassword(password);
    const now = new Date().toISOString();
    const result = this.db
      .prepare('INSERT INTO users (email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(normalizedEmail, passwordHash, name.trim(), role, now);
    return {
      id: Number(result.lastInsertRowid),
      email: normalizedEmail,
      name: name.trim(),
      role,
      createdAt: now,
    };
  }

  getUserByEmail(email: string): (User & { passwordHash: string }) | null {
    const row = this.db
      .prepare('SELECT id, email, password_hash, name, role, created_at FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: Number(row.id),
      email: String(row.email),
      passwordHash: String(row.password_hash),
      name: String(row.name),
      role: row.role as UserRole,
      createdAt: String(row.created_at),
    };
  }

  getUserById(id: number): User | null {
    const row = this.db
      .prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: Number(row.id),
      email: String(row.email),
      name: String(row.name),
      role: row.role as UserRole,
      createdAt: String(row.created_at),
    };
  }

  // --- Matches ---
  private mapMatchRow(row: Record<string, unknown>): MatchState {
    return {
      id: String(row.id),
      title: String(row.title),
      venue: String(row.venue),
      format: String(row.format),
      oversPerInnings: Number(row.overs_per_innings),
      teamA: JSON.parse(String(row.team_a_json)),
      teamB: JSON.parse(String(row.team_b_json)),
      status: row.status as MatchState['status'],
      currentInnings: Number(row.current_innings),
      battingTeam: String(row.batting_team),
      bowlingTeam: String(row.bowling_team),
      runs: Number(row.runs),
      wickets: Number(row.wickets),
      legalBalls: Number(row.legal_balls),
      overs: String(row.overs),
      runRate: Number(row.run_rate),
      target: row.target === null || row.target === undefined ? null : Number(row.target),
      innings1Summary: row.innings1_summary_json ? JSON.parse(String(row.innings1_summary_json)) : null,
      innings2Summary: row.innings2_summary_json ? JSON.parse(String(row.innings2_summary_json)) : null,
      lastSeq: Number(row.last_seq),
      resultText: row.result_text ? String(row.result_text) : null,
      updatedAt: String(row.updated_at),
    };
  }

  getMatches(): MatchState[] {
    const rows = this.db.prepare('SELECT * FROM matches ORDER BY id ASC').all() as Record<string, unknown>[];
    return rows.map((r) => this.mapMatchRow(r));
  }

  getMatch(id: string): MatchState | null {
    const row = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return row ? this.mapMatchRow(row) : null;
  }

  updateMatchState(matchId: string, patch: Partial<{
    status: MatchState['status'];
    currentInnings: number;
    battingTeam: string;
    bowlingTeam: string;
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
    target: number | null;
    innings1Summary: InningsSummary | null;
    innings2Summary: InningsSummary | null;
    lastSeq: number;
    resultText: string | null;
  }>): MatchState | null {
    const current = this.getMatch(matchId);
    if (!current) return null;
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
    this.db
      .prepare(
        `UPDATE matches SET
          status = ?, current_innings = ?, batting_team = ?, bowling_team = ?,
          runs = ?, wickets = ?, legal_balls = ?, overs = ?, run_rate = ?,
          target = ?, innings1_summary_json = ?, innings2_summary_json = ?,
          last_seq = ?, result_text = ?, updated_at = ?
        WHERE id = ?`
      )
      .run(
        next.status,
        next.currentInnings,
        next.battingTeam,
        next.bowlingTeam,
        next.runs,
        next.wickets,
        next.legalBalls,
        next.overs,
        next.runRate,
        next.target,
        next.innings1Summary ? JSON.stringify(next.innings1Summary) : null,
        next.innings2Summary ? JSON.stringify(next.innings2Summary) : null,
        next.lastSeq,
        next.resultText,
        next.updatedAt,
        matchId
      );
    return next;
  }

  resetMatchForNewLoop(matchId: string): MatchState | null {
    const match = this.getMatch(matchId);
    if (!match) return null;
    // Clear balls and predictions for a fresh loop while keeping users & chat intact
    this.db.prepare('DELETE FROM balls WHERE match_id = ?').run(matchId);
    this.db.prepare('DELETE FROM predictions WHERE match_id = ?').run(matchId);
    return this.updateMatchState(matchId, {
      status: 'live',
      currentInnings: 1,
      battingTeam: match.teamA.short,
      bowlingTeam: match.teamB.short,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
      runRate: 0,
      target: null,
      innings1Summary: null,
      innings2Summary: null,
      lastSeq: 0,
      resultText: null,
    });
  }

  // --- Balls ---
  private mapBallRow(row: Record<string, unknown>): BallEvent {
    return {
      id: Number(row.id),
      matchId: String(row.match_id),
      seq: Number(row.seq),
      innings: Number(row.innings),
      over: Number(row.over_num),
      ballInOver: Number(row.ball_in_over),
      batsman: String(row.batsman),
      nonStriker: String(row.non_striker),
      bowler: String(row.bowler),
      runs: Number(row.runs),
      batsmanRuns: Number(row.batsman_runs),
      extras: Number(row.extras),
      extraType: (row.extra_type as BallEvent['extraType']) ?? null,
      isLegal: Boolean(row.is_legal),
      isWicket: Boolean(row.is_wicket),
      wicketType: row.wicket_type ? String(row.wicket_type) : null,
      dismissedPlayer: row.dismissed_player ? String(row.dismissed_player) : null,
      scoreRuns: Number(row.score_runs),
      scoreWickets: Number(row.score_wickets),
      oversDisplay: String(row.overs_display),
      runRate: Number(row.run_rate),
      commentary: row.commentary ? String(row.commentary) : null,
      createdAt: String(row.created_at),
    };
  }

  insertBall(ball: Omit<BallEvent, 'id' | 'createdAt'>): BallEvent {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO balls (
          match_id, seq, innings, over_num, ball_in_over,
          batsman, non_striker, bowler, runs, batsman_runs,
          extras, extra_type, is_legal, is_wicket, wicket_type,
          dismissed_player, score_runs, score_wickets, overs_display,
          run_rate, commentary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        ball.matchId,
        ball.seq,
        ball.innings,
        ball.over,
        ball.ballInOver,
        ball.batsman,
        ball.nonStriker,
        ball.bowler,
        ball.runs,
        ball.batsmanRuns,
        ball.extras,
        ball.extraType,
        ball.isLegal ? 1 : 0,
        ball.isWicket ? 1 : 0,
        ball.wicketType,
        ball.dismissedPlayer,
        ball.scoreRuns,
        ball.scoreWickets,
        ball.oversDisplay,
        ball.runRate,
        ball.commentary,
        now
      );

    return {
      ...ball,
      id: Number(res.lastInsertRowid),
      createdAt: now,
    };
  }

  updateBallCommentary(matchId: string, seq: number, commentary: string): void {
    this.db
      .prepare('UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?')
      .run(commentary, matchId, seq);
  }

  getBallsSince(matchId: string, sinceSeq = 0): BallEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
      .all(matchId, sinceSeq) as Record<string, unknown>[];
    return rows.map((r) => this.mapBallRow(r));
  }

  getBallsForInnings(matchId: string, innings: number): BallEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND innings = ? ORDER BY seq ASC')
      .all(matchId, innings) as Record<string, unknown>[];
    return rows.map((r) => this.mapBallRow(r));
  }

  getBallsForOver(matchId: string, innings: number, over: number): BallEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND innings = ? AND over_num = ? ORDER BY seq ASC')
      .all(matchId, innings, over) as Record<string, unknown>[];
    return rows.map((r) => this.mapBallRow(r));
  }

  // --- Predictions ---
  createPrediction(
    matchId: string,
    userId: number,
    innings: number,
    over: number,
    bucket: PredictionBucket
  ): Prediction {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO predictions (match_id, user_id, innings, over_num, bucket, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(matchId, userId, innings, over, bucket, now);

    return {
      id: Number(res.lastInsertRowid),
      matchId,
      userId,
      innings,
      over,
      bucket,
      pointsAwarded: null,
      actualRuns: null,
      createdAt: now,
    };
  }

  getUserPredictions(matchId: string, userId: number): Prediction[] {
    const rows = this.db
      .prepare(
        `SELECT p.*, u.name as user_name
         FROM predictions p
         JOIN users u ON u.id = p.user_id
         WHERE p.match_id = ? AND p.user_id = ?
         ORDER BY p.innings DESC, p.over_num DESC`
      )
      .all(matchId, userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id),
      matchId: String(r.match_id),
      userId: Number(r.user_id),
      userName: String(r.user_name),
      innings: Number(r.innings),
      over: Number(r.over_num),
      bucket: r.bucket as PredictionBucket,
      pointsAwarded: r.points_awarded === null ? null : Number(r.points_awarded),
      actualRuns: r.actual_runs === null ? null : Number(r.actual_runs),
      createdAt: String(r.created_at),
    }));
  }

  scorePredictionsForOver(matchId: string, innings: number, over: number, actualRuns: number): number {
    const actualBucket: PredictionBucket =
      actualRuns <= 5 ? '0-5' : actualRuns <= 10 ? '6-10' : '11+';

    const rows = this.db
      .prepare(
        'SELECT id, bucket FROM predictions WHERE match_id = ? AND innings = ? AND over_num = ? AND points_awarded IS NULL'
      )
      .all(matchId, innings, over) as Array<{ id: number; bucket: PredictionBucket }>;

    const order: PredictionBucket[] = ['0-5', '6-10', '11+'];
    const actualIdx = order.indexOf(actualBucket);

    const updateStmt = this.db.prepare(
      'UPDATE predictions SET points_awarded = ?, actual_runs = ? WHERE id = ?'
    );

    let scoredCount = 0;
    for (const row of rows) {
      const predIdx = order.indexOf(row.bucket);
      const diff = Math.abs(predIdx - actualIdx);
      const points = diff === 0 ? 10 : diff === 1 ? 3 : 0;
      updateStmt.run(points, actualRuns, row.id);
      scoredCount++;
    }
    return scoredCount;
  }

  getLeaderboard(matchId: string): LeaderboardEntry[] {
    const rows = this.db
      .prepare(
        `SELECT
          u.id as user_id,
          u.name as name,
          COALESCE(SUM(p.points_awarded), 0) as points,
          COALESCE(SUM(CASE WHEN p.points_awarded = 10 THEN 1 ELSE 0 END), 0) as exact_hits,
          COALESCE(SUM(CASE WHEN p.points_awarded = 3 THEN 1 ELSE 0 END), 0) as close_hits,
          COUNT(p.id) as total_predictions
        FROM predictions p
        JOIN users u ON u.id = p.user_id
        WHERE p.match_id = ?
        GROUP BY u.id, u.name
        ORDER BY points DESC, exact_hits DESC, total_predictions ASC, u.id ASC
        LIMIT 50`
      )
      .all(matchId) as Record<string, unknown>[];

    return rows.map((r, idx) => ({
      rank: idx + 1,
      userId: Number(r.user_id),
      name: String(r.name),
      points: Number(r.points),
      exactHits: Number(r.exact_hits),
      closeHits: Number(r.close_hits),
      totalPredictions: Number(r.total_predictions),
    }));
  }

  // --- Chat ---
  insertChatMessage(matchId: string, userId: number, userName: string, userRole: UserRole, text: string): ChatMessage {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO chat_messages (match_id, user_id, user_name, user_role, text, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(matchId, userId, userName, userRole, text, now);
    return {
      id: Number(res.lastInsertRowid),
      matchId,
      userId,
      userName,
      userRole,
      text,
      createdAt: now,
    };
  }

  getRecentChat(matchId: string, limit = 50): ChatMessage[] {
    const rows = this.db
      .prepare('SELECT * FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT ?')
      .all(matchId, limit) as Record<string, unknown>[];
    return rows
      .reverse()
      .map((r) => ({
        id: Number(r.id),
        matchId: String(r.match_id),
        userId: Number(r.user_id),
        userName: String(r.user_name),
        userRole: r.user_role as UserRole,
        text: String(r.text),
        createdAt: String(r.created_at),
      }));
  }

  // --- Analytics for Ask the Match (grounded in stored data only) ---
  getMatchStats(matchId: string) {
    const match = this.getMatch(matchId);
    if (!match) return null;

    const battingRows = this.db
      .prepare(
        `SELECT
          innings,
          batsman as player,
          SUM(batsman_runs) as runs,
          SUM(CASE WHEN extra_type != 'wide' OR extra_type IS NULL THEN 1 ELSE 0 END) as balls,
          SUM(CASE WHEN batsman_runs = 4 THEN 1 ELSE 0 END) as fours,
          SUM(CASE WHEN batsman_runs = 6 THEN 1 ELSE 0 END) as sixes
        FROM balls
        WHERE match_id = ?
        GROUP BY innings, batsman
        ORDER BY runs DESC, balls ASC`
      )
      .all(matchId) as Array<{
      innings: number;
      player: string;
      runs: number;
      balls: number;
      fours: number;
      sixes: number;
    }>;

    const bowlingRows = this.db
      .prepare(
        `SELECT
          innings,
          bowler as player,
          SUM(CASE WHEN is_legal = 1 THEN 1 ELSE 0 END) as legal_balls,
          SUM(CASE WHEN extra_type IN ('wide', 'noball') OR extra_type IS NULL THEN runs ELSE 0 END) as runs_conceded,
          SUM(CASE WHEN is_wicket = 1 AND wicket_type != 'run out' THEN 1 ELSE 0 END) as wickets
        FROM balls
        WHERE match_id = ?
        GROUP BY innings, bowler
        ORDER BY wickets DESC, runs_conceded ASC`
      )
      .all(matchId) as Array<{
      innings: number;
      player: string;
      legal_balls: number;
      runs_conceded: number;
      wickets: number;
    }>;

    const extrasRow = this.db
      .prepare(
        `SELECT
          COALESCE(SUM(extras), 0) as total_extras,
          COALESCE(SUM(CASE WHEN extra_type = 'wide' THEN extras ELSE 0 END), 0) as wides,
          COALESCE(SUM(CASE WHEN extra_type = 'noball' THEN extras ELSE 0 END), 0) as noballs,
          COALESCE(SUM(CASE WHEN batsman_runs = 4 THEN 1 ELSE 0 END), 0) as total_fours,
          COALESCE(SUM(CASE WHEN batsman_runs = 6 THEN 1 ELSE 0 END), 0) as total_sixes,
          COUNT(*) as total_deliveries
        FROM balls
        WHERE match_id = ?`
      )
      .get(matchId) as Record<string, number>;

    const lastBall = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT 1')
      .get(matchId) as Record<string, unknown> | undefined;

    return {
      match,
      batting: battingRows.map((b) => ({
        ...b,
        strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
      })),
      bowling: bowlingRows.map((bw) => ({
        ...bw,
        overs: formatOvers(bw.legal_balls),
        economy: bw.legal_balls > 0 ? Number(((bw.runs_conceded * 6) / bw.legal_balls).toFixed(2)) : 0,
      })),
      totals: extrasRow,
      lastBall: lastBall ? this.mapBallRow(lastBall) : null,
    };
  }
}
