export type UserRole = 'fan' | 'admin';

export interface User {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface TeamInfo {
  name: string;
  short: string;
  color: string;
}

export interface MatchState {
  id: string;
  title: string;
  venue: string;
  format: string;
  oversPerInnings: number;
  teamA: TeamInfo;
  teamB: TeamInfo;
  status: 'live' | 'innings_break' | 'completed';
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
  updatedAt: string;
}

export interface InningsSummary {
  innings: number;
  battingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  highlights: string[];
  generatedAt: string;
}

export interface BallEvent {
  id: number;
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  batsman: string;
  nonStriker: string;
  bowler: string;
  runs: number;
  batsmanRuns: number;
  extras: number;
  extraType: 'wide' | 'noball' | 'bye' | 'legbye' | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  scoreRuns: number;
  scoreWickets: number;
  oversDisplay: string;
  runRate: number;
  commentary: string | null;
  createdAt: string;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface Prediction {
  id: number;
  matchId: string;
  userId: number;
  userName?: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  pointsAwarded: number | null;
  actualRuns: number | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: number;
  name: string;
  points: number;
  exactHits: number;
  closeHits: number;
  totalPredictions: number;
}

export interface ChatMessage {
  id: number;
  matchId: string;
  userId: number;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
}
