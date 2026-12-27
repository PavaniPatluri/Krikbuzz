import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  Bot,
  Download,
  LogIn,
  LogOut,
  MessageSquare,
  Play,
  Radio,
  RotateCcw,
  Sparkles,
  Trophy,
  WifiOff,
} from 'lucide-react';
import { api } from './api';
import { AuthModal } from './components/AuthModal';
import { PredictionsPanel } from './components/PredictionsPanel';
import { ChatPanel } from './components/ChatPanel';
import { AskMatchPanel } from './components/AskMatchPanel';
import { LandingPage } from './components/LandingPage';
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchState,
  Prediction,
  User,
} from './types';

type Tab = 'feed' | 'predict' | 'chat' | 'ask';

const MATCH_ID = 'demo';

function BallBadge({ ball }: { ball: BallEvent }) {
  if (ball.isWicket) {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-600 text-xs font-extrabold text-white shadow">
        W
      </span>
    );
  }
  if (ball.extraType === 'wide') {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-[11px] font-bold text-amber-300 border border-amber-500/40">
        WD
      </span>
    );
  }
  if (ball.extraType === 'noball') {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-[11px] font-bold text-amber-300 border border-amber-500/40">
        NB
      </span>
    );
  }
  if (ball.batsmanRuns === 6) {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-purple-600 text-xs font-extrabold text-white shadow">
        6
      </span>
    );
  }
  if (ball.batsmanRuns === 4) {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-extrabold text-white shadow">
        4
      </span>
    );
  }
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-slate-200">
      {ball.runs}
    </span>
  );
}

export default function App() {
  const [showLanding, setShowLanding] = useState<boolean>(() => window.location.hash === '#about');
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void> } | null>(null);
  const [tab, setTab] = useState<Tab>('feed');
  const [user, setUser] = useState<User | null>(() => {
    const raw = localStorage.getItem('kb_user');
    return raw ? (JSON.parse(raw) as User) : null;
  });
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('kb_token'));
  const [authOpen, setAuthOpen] = useState(false);

  const [match, setMatch] = useState<MatchState | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [myPredictions, setMyPredictions] = useState<Prediction[]>([]);
  const [inningsSummaries, setInningsSummaries] = useState<InningsSummary[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [notifyWickets, setNotifyWickets] = useState(false);

  const lastSeqRef = useRef<number>(0);
  const notifyRef = useRef<boolean>(false);
  notifyRef.current = notifyWickets;

  // Online / Offline listeners + PWA install prompt
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as unknown as { prompt: () => Promise<void> });
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [mRes, bRes, lRes, cRes] = await Promise.all([
        api.getMatch(MATCH_ID),
        api.getBalls(MATCH_ID, 0),
        api.getLeaderboard(MATCH_ID),
        api.getChat(MATCH_ID),
      ]);
      setMatch(mRes.match);
      const sorted = [...bRes.balls].sort((a, b) => a.seq - b.seq);
      setBalls(sorted);
      lastSeqRef.current = sorted.length > 0 ? sorted[sorted.length - 1].seq : mRes.match.lastSeq;
      setLeaderboard(lRes.leaderboard);
      setChat(cRes.messages);

      const summaries: InningsSummary[] = [];
      if (mRes.match.innings1Summary) summaries.push(mRes.match.innings1Summary);
      if (mRes.match.innings2Summary) summaries.push(mRes.match.innings2Summary);
      setInningsSummaries(summaries);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load match');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  useEffect(() => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    api
      .getMyPredictions(MATCH_ID, token)
      .then((res) => setMyPredictions(res.predictions))
      .catch(() => {});
  }, [token]);

  // WebSocket with automatic reconnect + since=<seq> catch-up
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let cancelled = false;
    let attempt = 0;

    function connect() {
      if (cancelled) return;
      setWsStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const envWs = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_WS_URL?.replace(/\/$/, '');
      const isNative =
        window.location.protocol === 'capacitor:' ||
        window.location.protocol === 'file:' ||
        Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
      const wsBase =
        envWs ||
        (window.location.hostname.endsWith('vercel.app') || isNative
          ? 'wss://krikbuzz-jv85.onrender.com'
          : `${proto}//${window.location.host}`);
      const wsUrl = `${wsBase}/ws?matchId=${MATCH_ID}&since=${lastSeqRef.current}`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        attempt = 0;
        setWsStatus('connected');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            seq?: number;
            ball?: BallEvent;
            commentary?: string;
            match?: MatchState;
            message?: ChatMessage;
            leaderboard?: LeaderboardEntry[];
            summary?: InningsSummary;
          };

          if (msg.type === 'ball' && msg.ball) {
            const incoming = msg.ball;
            if (incoming.seq > lastSeqRef.current) {
              lastSeqRef.current = incoming.seq;
            }
            setBalls((prev) => {
              if (prev.some((b) => b.seq === incoming.seq)) return prev;
              const next = [...prev, incoming].sort((a, b) => a.seq - b.seq);
              return next;
            });
            if (
              incoming.isWicket &&
              notifyRef.current &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              new Notification('WICKET! · Krikbuzz Live', {
                body: `${incoming.dismissedPlayer || incoming.batsman} (${incoming.wicketType || 'out'}) — ${incoming.scoreRuns}/${incoming.scoreWickets} (${incoming.oversDisplay})`,
              });
            }
          } else if (msg.type === 'commentary' && typeof msg.seq === 'number' && msg.commentary) {
            setBalls((prev) =>
              prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.commentary! } : b))
            );
          } else if (msg.type === 'scoreboard' && msg.match) {
            setMatch(msg.match);
          } else if (msg.type === 'chat' && msg.message) {
            const chatMsg = msg.message;
            setChat((prev) => (prev.some((c) => c.id === chatMsg.id) ? prev : [...prev, chatMsg]));
          } else if (msg.type === 'leaderboard' && msg.leaderboard) {
            setLeaderboard(msg.leaderboard);
            if (token) {
              api
                .getMyPredictions(MATCH_ID, token)
                .then((res) => setMyPredictions(res.predictions))
                .catch(() => {});
            }
          } else if (msg.type === 'innings_summary' && msg.summary) {
            const sum = msg.summary;
            setInningsSummaries((prev) => {
              const filtered = prev.filter((s) => s.innings !== sum.innings);
              return [...filtered, sum];
            });
          } else if (msg.type === 'match_reset' && msg.match) {
            setMatch(msg.match);
            setBalls([]);
            setMyPredictions([]);
            setInningsSummaries([]);
            lastSeqRef.current = 0;
          }
        } catch {
          // ignore malformed WS frames
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setWsStatus('reconnecting');
        attempt++;
        const delay = Math.min(5000, 600 * Math.pow(1.5, attempt));
        reconnectTimer = window.setTimeout(connect, delay);
      };
    }

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [token]);

  async function toggleWicketNotifications() {
    if (!('Notification' in window)) return;
    if (notifyWickets) {
      setNotifyWickets(false);
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setNotifyWickets(true);
    }
  }

  function handleAuthSuccess(newToken: string, newUser: User) {
    localStorage.setItem('kb_token', newToken);
    localStorage.setItem('kb_user', JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
  }

  function handleLogout() {
    localStorage.removeItem('kb_token');
    localStorage.removeItem('kb_user');
    setToken(null);
    setUser(null);
  }

  async function handleAdminSim(payload: {
    action?: 'step' | 'reset';
    runs?: number;
    extraType?: string | null;
    isWicket?: boolean;
  }) {
    if (!token) return;
    try {
      await api.simulate(MATCH_ID, token, payload);
    } catch {
      // handled via WS or error
    }
  }

  const orderedBallsDesc = [...balls].reverse();
  const recentBalls = balls.slice(-8);

  function enterLiveCentre() {
    window.location.hash = 'live';
    setShowLanding(false);
  }

  function backToLanding() {
    window.location.hash = '';
    setShowLanding(true);
  }

  if (showLanding) {
    return (
      <>
        <LandingPage
          match={match}
          onEnterMatch={enterLiveCentre}
          onOpenAuth={() => setAuthOpen(true)}
        />
        <AuthModal
          isOpen={authOpen}
          onClose={() => setAuthOpen(false)}
          onSuccess={(newToken, newUser) => {
            handleAuthSuccess(newToken, newUser);
            enterLiveCentre();
          }}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 pb-20 md:pb-8">
      {/* Top Navbar & Scoreboard */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={backToLanding}
              className="flex items-center gap-2 text-left hover:opacity-90 focus:outline-none"
              title="Back to Overview"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-sm font-black text-white">
                K
              </span>
              <div>
                <h1 className="text-sm font-extrabold tracking-tight text-white sm:text-base">
                  Krikbuzz Live
                </h1>
                <p className="text-[11px] text-slate-400">{match?.venue || 'Loading venue...'}</p>
              </div>
            </button>

            <div className="flex items-center gap-2">
              {isOffline && (
                <span className="flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
                  <WifiOff className="h-3 w-3" />
                  Offline Scorecard
                </span>
              )}

              <span
                className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  wsStatus === 'connected'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-amber-500/15 text-amber-300'
                }`}
                aria-live="polite"
              >
                <Radio className={`h-3 w-3 ${wsStatus === 'connected' ? 'animate-pulse' : ''}`} />
                {wsStatus === 'connected' ? `LIVE #${lastSeqRef.current}` : 'Syncing...'}
              </span>

              {installPrompt && (
                <button
                  type="button"
                  onClick={() => {
                    installPrompt.prompt().catch(() => {});
                    setInstallPrompt(null);
                  }}
                  aria-label="Install Krikbuzz Live App"
                  className="flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Install</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleWicketNotifications}
                aria-label={notifyWickets ? 'Disable wicket notifications' : 'Enable wicket notifications'}
                title="Wicket Alerts"
                className={`rounded-xl border p-2 transition ${
                  notifyWickets
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-white'
                }`}
              >
                {notifyWickets ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
              </button>

              {user ? (
                <div className="flex items-center gap-2">
                  <span className="hidden text-xs font-medium text-slate-300 sm:inline">
                    {user.name}
                    {user.role === 'admin' && (
                      <span className="ml-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        ADMIN
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={handleLogout}
                    aria-label="Log out"
                    className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Logout</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthOpen(true)}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </button>
              )}
            </div>
          </div>

          {/* Live Scoreboard Card */}
          {match && (
            <div
              className="mt-3 rounded-2xl border border-slate-800 bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-950/30 p-3.5 sm:p-4"
              aria-live="polite"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-blue-600/20 px-2 py-0.5 text-xs font-bold text-blue-300">
                      {match.battingTeam}
                    </span>
                    <span className="text-xs text-slate-500">vs</span>
                    <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-xs font-bold text-amber-300">
                      {match.bowlingTeam}
                    </span>
                    <span className="text-[11px] font-medium text-slate-400">
                      · Inn {match.currentInnings}/{2} ({match.oversPerInnings} ov)
                    </span>
                  </div>

                  <div className="mt-1.5 flex items-baseline gap-3">
                    <span className="text-3xl font-black tracking-tight text-white">
                      {match.runs}/{match.wickets}
                    </span>
                    <span className="text-sm font-semibold text-emerald-400">
                      ({match.overs} ov)
                    </span>
                    <span className="text-xs font-medium text-slate-400">
                      CRR: <strong className="text-slate-200">{match.runRate.toFixed(2)}</strong>
                    </span>
                  </div>

                  {match.target !== null && match.currentInnings === 2 && match.status === 'live' && (
                    <p className="mt-1 text-xs font-medium text-amber-300">
                      Target {match.target} · Need {Math.max(0, match.target - match.runs)} runs from{' '}
                      {Math.max(0, match.oversPerInnings * 6 - match.legalBalls)} balls
                    </p>
                  )}

                  {match.resultText && (
                    <p className="mt-1 text-xs font-bold text-emerald-300">
                      {match.resultText} (Next demo loop starting shortly...)
                    </p>
                  )}
                </div>

                {/* Recent Balls Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto py-1" aria-label="Recent deliveries">
                  {recentBalls.map((b) => (
                    <BallBadge key={b.seq} ball={b} />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 pt-4">
        {loading && !match ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-sm text-slate-400">
            Loading live match centre...
          </div>
        ) : loadError && !match ? (
          <div role="alert" className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 text-center">
            <p className="text-sm font-semibold text-rose-300">{loadError}</p>
            <button
              type="button"
              onClick={loadInitialData}
              className="mt-3 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
            >
              Retry
            </button>
          </div>
        ) : (
          match && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              {/* Left / Primary Column: Live Feed & Admin Controls */}
              <div className={`space-y-4 md:col-span-7 ${tab === 'feed' ? 'block' : 'hidden md:block'}`}>
                {user?.role === 'admin' && (
                  <section
                    className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3"
                    aria-label="Admin simulator controls"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-300">Admin Simulator</span>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleAdminSim({ runs: 1 })}
                          className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700"
                        >
                          +1
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdminSim({ runs: 4 })}
                          className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-600"
                        >
                          4
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdminSim({ runs: 6 })}
                          className="rounded-lg bg-purple-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-purple-600"
                        >
                          6
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdminSim({ isWicket: true })}
                          className="rounded-lg bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-600"
                        >
                          Wicket
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdminSim({ extraType: 'wide' })}
                          className="rounded-lg bg-amber-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-600"
                        >
                          Wide
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdminSim({ action: 'step' })}
                          className="flex items-center gap-1 rounded-lg bg-sky-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-600"
                        >
                          <Play className="h-3 w-3" /> Next
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdminSim({ action: 'reset' })}
                          className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                        >
                          <RotateCcw className="h-3 w-3" /> Reset
                        </button>
                      </div>
                    </div>
                  </section>
                )}

                {/* G2: AI Innings Summary Highlights */}
                {inningsSummaries.map((sum) => (
                  <section
                    key={sum.innings}
                    className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-4"
                    aria-label={`Innings ${sum.innings} AI Summary`}
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="flex items-center gap-1.5 text-sm font-bold text-emerald-300">
                        <Sparkles className="h-4 w-4" />
                        Innings {sum.innings} AI Summary · {sum.battingTeam} {sum.runs}/{sum.wickets} ({sum.overs})
                      </h2>
                    </div>
                    <ul className="mt-2 space-y-1 text-xs text-slate-200 list-disc pl-4">
                      {sum.highlights.map((h, i) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  </section>
                ))}

                {/* Ball-by-Ball Commentary Feed */}
                <section
                  className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4"
                  aria-label="Ball-by-ball commentary"
                >
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="flex items-center gap-1.5 text-sm font-bold text-white">
                      <Activity className="h-4 w-4 text-emerald-400" />
                      Ball-by-Ball Live Feed
                    </h2>
                    <span className="text-[11px] text-slate-400">{balls.length} deliveries</span>
                  </div>

                  {orderedBallsDesc.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">
                      Waiting for the first delivery...
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {orderedBallsDesc.slice(0, 40).map((ball) => (
                        <article
                          key={ball.seq}
                          className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-950/70 p-3 transition hover:border-slate-700"
                        >
                          <div className="flex flex-col items-center gap-1">
                            <BallBadge ball={ball} />
                            <span className="text-[10px] font-mono text-slate-500">
                              {ball.oversDisplay}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                              <span className="font-semibold text-white">
                                {ball.bowler} to {ball.batsman}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                Inn {ball.innings} · {ball.scoreRuns}/{ball.scoreWickets} · #{ball.seq}
                              </span>
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-slate-300">
                              {ball.commentary ?? (
                                <span className="italic text-slate-500">
                                  Generating live AI commentary...
                                </span>
                              )}
                            </p>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Right / Secondary Column: Predictions, Ask AI, Chat */}
              <div className="space-y-4 md:col-span-5">
                <div className={tab === 'predict' ? 'block' : 'hidden md:block'}>
                  <PredictionsPanel
                    match={match}
                    user={user}
                    token={token}
                    myPredictions={myPredictions}
                    leaderboard={leaderboard}
                    onPredictionCreated={(pred) => setMyPredictions((prev) => [pred, ...prev])}
                    onRequireAuth={() => setAuthOpen(true)}
                  />
                </div>

                <div className={tab === 'ask' ? 'block' : 'hidden md:block'}>
                  <AskMatchPanel matchId={MATCH_ID} />
                </div>

                <div className={tab === 'chat' ? 'block' : 'hidden md:block'}>
                  <ChatPanel
                    matchId={MATCH_ID}
                    messages={chat}
                    user={user}
                    token={token}
                    onRequireAuth={() => setAuthOpen(true)}
                  />
                </div>
              </div>
            </div>
          )
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile sections"
        className="fixed bottom-0 inset-x-0 z-30 grid grid-cols-4 border-t border-slate-800 bg-slate-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        {(
          [
            { id: 'feed', label: 'Feed', Icon: Activity },
            { id: 'predict', label: 'Predict', Icon: Trophy },
            { id: 'chat', label: 'Chat', Icon: MessageSquare },
            { id: 'ask', label: 'Ask AI', Icon: Bot },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium focus:outline-none ${
                active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
