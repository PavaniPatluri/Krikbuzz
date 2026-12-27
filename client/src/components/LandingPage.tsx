import {
  Activity,
  ArrowRight,
  Bot,
  MessageSquare,
  Radio,
  ShieldCheck,
  Sparkles,
  Trophy,
  WifiOff,
  Zap,
} from 'lucide-react';
import type { MatchState } from '../types';

interface LandingPageProps {
  match: MatchState | null;
  onEnterMatch: () => void;
  onOpenAuth: () => void;
}

const FEATURES = [
  {
    icon: Zap,
    title: 'Sub-Second Live Feed',
    desc: 'WebSocket fan-out per delivery with automatic sequence catch-up (?since=seq) so reconnecting fans never miss a ball.',
    color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  },
  {
    icon: Trophy,
    title: 'Over Predictions & Leaderboard',
    desc: 'Predict 0-5, 6-10, or 11+ runs before each over starts. Earn 10 pts for exact calls and 3 pts for adjacent buckets.',
    color: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
  },
  {
    icon: Bot,
    title: 'Grounded AI Commentary & Q&A',
    desc: 'One-line non-blocking ball commentary plus "Ask the Match" (with voice) strictly backed by stored match records.',
    color: 'text-sky-400 bg-sky-500/10 border-sky-500/20',
  },
  {
    icon: MessageSquare,
    title: 'AI-Moderated Fan Chat',
    desc: 'Real-time match chat protected by a 5 msg / 10s rate limit and AI abuse moderation.',
    color: 'text-purple-400 bg-purple-500/10 border-purple-500/20',
  },
  {
    icon: WifiOff,
    title: 'Offline PWA Scorecard',
    desc: 'Service Worker caches the latest scorecard so you can check the match even when your network drops.',
    color: 'text-teal-400 bg-teal-500/10 border-teal-500/20',
  },
  {
    icon: ShieldCheck,
    title: 'Role-Based Simulator',
    desc: 'Always-live 2.5s demo match loop plus admin-only delivery controls for custom match scenarios.',
    color: 'text-rose-400 bg-rose-500/10 border-rose-500/20',
  },
];

export function LandingPage({ match, onEnterMatch, onOpenAuth }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-base font-black text-white shadow-lg shadow-emerald-600/20">
              K
            </span>
            <span className="text-base font-extrabold tracking-tight text-white">Krikbuzz Live</span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={onEnterMatch}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-500"
            >
              Watch Live
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
        {/* Hero */}
        <section className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              Always-Live T20 Match Centre · Real-Time WebSockets
            </div>

            <h1 className="mt-5 text-4xl font-black tracking-tight text-white sm:text-5xl leading-[1.1]">
              Every ball in under a second.{' '}
              <span className="bg-gradient-to-r from-emerald-400 to-sky-400 bg-clip-text text-transparent">
                Built for matchday.
              </span>
            </h1>

            <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
              Keep one screen open through every over: instant ball-by-ball updates with zero-gap
              reconnects, live over predictions, AI commentary, moderated fan chat, and grounded
              match Q&amp;A.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onEnterMatch}
                className="flex items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3.5 text-sm font-bold text-white shadow-xl shadow-emerald-600/25 transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                <Activity className="h-4 w-4" />
                Enter Live Match Centre
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={onOpenAuth}
                className="rounded-2xl border border-slate-700 bg-slate-900 px-5 py-3.5 text-sm font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
              >
                Try Demo Fan / Admin
              </button>
            </div>
          </div>

          {/* Live Match Preview Card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
                  <Radio className="h-3 w-3 animate-pulse" />
                  LIVE DEMO MATCH
                </span>
                <span className="text-xs text-slate-400">{match?.venue || 'Wankhede Stadium, Mumbai'}</span>
              </div>

              <div className="mt-5 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-blue-600/20 px-2 py-0.5 text-xs font-bold text-blue-300">
                      {match?.battingTeam || 'IND'}
                    </span>
                    <span className="text-xs text-slate-500">vs</span>
                    <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-xs font-bold text-amber-300">
                      {match?.bowlingTeam || 'AUS'}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2.5">
                    <span className="text-4xl font-black text-white">
                      {match ? `${match.runs}/${match.wickets}` : 'Live'}
                    </span>
                    {match && (
                      <span className="text-sm font-semibold text-emerald-400">
                        ({match.overs} ov)
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    {match
                      ? `Innings ${match.currentInnings} · CRR ${match.runRate.toFixed(2)}`
                      : 'Streaming live deliveries every 2.5 seconds'}
                  </p>
                </div>

                <Sparkles className="h-10 w-10 text-emerald-500/40" />
              </div>

              <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5 text-xs text-slate-300">
                <div className="font-semibold text-emerald-300">Instant Catch-Up &amp; AI Insights</div>
                <p className="mt-1 text-slate-400">
                  Lost signal on the metro? Reconnecting automatically replays every missed ball in
                  sequence before streaming live deliveries.
                </p>
              </div>

              <button
                type="button"
                onClick={onEnterMatch}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-white hover:bg-slate-700"
              >
                Open Scoreboard, Predictions &amp; Chat
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* Feature Grid */}
        <section className="mt-16" aria-label="Platform capabilities">
          <div className="mb-6">
            <h2 className="text-lg font-extrabold text-white sm:text-xl">
              Built for high-concurrency matchdays
            </h2>
            <p className="mt-1 text-xs text-slate-400 sm:text-sm">
              Every requirement engineered end-to-end with WebSockets, SQLite/Redis, and grounded AI.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, desc, color }) => (
              <div
                key={title}
                className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 transition hover:border-slate-700"
              >
                <div className={`inline-flex rounded-xl border p-2.5 ${color}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-3 text-sm font-bold text-white">{title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{desc}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
