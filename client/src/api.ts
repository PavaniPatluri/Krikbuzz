import type {
  BallEvent,
  ChatMessage,
  LeaderboardEntry,
  MatchState,
  Prediction,
  PredictionBucket,
  User,
} from './types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function getApiBase(): string {
  const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL?.replace(/\/$/, '');
  if (envUrl) return envUrl;
  if (typeof window !== 'undefined') {
    const isNative =
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'file:' ||
      Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
    if (isNative) return 'https://krikbuzz-jv85.onrender.com';
  }
  return '';
}

const API_BASE = getApiBase();

async function request<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiError(
      res.status || 503,
      'Backend API is not connected. Deploy the Docker/Node backend (e.g. Render or Railway) and configure API rewrites in vercel.json or VITE_API_URL.'
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  signup(email: string, password: string, name: string) {
    return request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    });
  },
  login(email: string, password: string) {
    return request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  getMatch(matchId: string) {
    return request<{ match: MatchState }>(`/api/matches/${matchId}`);
  },
  getBalls(matchId: string, since = 0) {
    return request<{ balls: BallEvent[] }>(`/api/matches/${matchId}/balls?since=${since}`);
  },
  getLeaderboard(matchId: string) {
    return request<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${matchId}/leaderboard`);
  },
  getMyPredictions(matchId: string, token: string) {
    return request<{ predictions: Prediction[] }>(`/api/matches/${matchId}/predictions/me`, {}, token);
  },
  submitPrediction(matchId: string, token: string, innings: number, over: number, bucket: PredictionBucket) {
    return request<{ prediction: Prediction }>(
      `/api/matches/${matchId}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify({ innings, over, bucket }),
      },
      token
    );
  },
  getChat(matchId: string) {
    return request<{ messages: ChatMessage[] }>(`/api/matches/${matchId}/chat`);
  },
  sendChat(matchId: string, token: string, text: string) {
    return request<{ message: ChatMessage }>(
      `/api/matches/${matchId}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      },
      token
    );
  },
  askMatch(matchId: string, question: string) {
    return request<{ answer: string }>(`/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
  },
  simulate(
    matchId: string,
    token: string,
    body: { action?: 'step' | 'reset'; runs?: number; extraType?: string | null; isWicket?: boolean }
  ) {
    return request<{ ball?: BallEvent; match: MatchState }>(
      `/api/matches/${matchId}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      token
    );
  },
};
