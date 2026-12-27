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
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-10">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3.5 py-3 sm:px-4 sm:py-4">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-sm font-black text-white shadow-lg shadow-emerald-600/20 sm:h-9 sm:w-9 sm:text-base">
              K
            </span>
            <span className="truncate text-sm font-extrabold tracking-tight text-white sm:text-base">
              Krikbuzz Live
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[38px] rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 active:scale-[0.98]"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={onEnterMatch}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-500 active:scale-[0.98]"
            >
              Watch Live
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3.5 pt-6 sm:px-4 sm:pt-12 lg:pt-16">
        {/* Hero */}
        <section className="grid grid-cols-1 items-center gap-6 sm:gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 sm:text-xs">
              <Radio className="h-3 w-3 animate-pulse sm:h-3.5 sm:w-3.5" />
              Always-Live T20 Match Centre
            </div>

            <h1 className="mt-4 text-3xl font-black tracking-tight text-white sm:text-5xl leading-[1.12]">
              Every ball in under a second.{' '}
              <span className="bg-gradient-to-r from-emerald-400 to-sky-400 bg-clip-text text-transparent">
                Built for matchday.
              </span>
            </h1>

            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-400 sm:mt-4 sm:text-base">
              Keep one screen open through every over: instant ball-by-ball updates with zero-gap
              reconnects, live over predictions, AI commentary, moderated fan chat, and grounded
              match Q&amp;A.
            </p>

            <div className="mt-5 flex flex-col gap-2.5 sm:mt-7 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
              <button
                type="button"
                onClick={onEnterMatch}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white shadow-xl shadow-emerald-600/25 transition hover:bg-emerald-500 active:scale-[0.99] focus:outline-none focus:ring-2 focus:ring-emerald-400 sm:w-auto"
              >
                <Activity className="h-4 w-4" />
                Enter Live Match Centre
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[44px] w-full rounded-2xl border border-slate-700 bg-slate-900 px-5 py-3 text-sm font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 active:scale-[0.99] sm:w-auto"
              >
                Try Demo Fan / Admin
              </button>
            </div>
          </div>

          {/* Live Match Preview Card */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 p-4 shadow-2xl sm:rounded-3xl sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
                  <Radio className="h-3 w-3 animate-pulse" />
                  LIVE DEMO MATCH
                </span>
                <span className="truncate text-[11px] text-slate-400 sm:text-xs">
                  {match?.venue || 'Wankhede Stadium, Mumbai'}
                </span>
              </div>

              <div className="mt-4 flex items-center justify-between sm:mt-5">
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
                    <span className="text-3xl font-black text-white sm:text-4xl">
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

                <Sparkles className="h-8 w-8 text-emerald-500/40 sm:h-10 sm:w-10" />
              </div>

              <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs text-slate-300 sm:mt-5 sm:rounded-2xl sm:p-3.5">
                <div className="font-semibold text-emerald-300">Instant Catch-Up &amp; AI Insights</div>
                <p className="mt-1 text-slate-400 leading-relaxed">
                  Lost signal on the metro? Reconnecting automatically replays every missed ball in
                  sequence before streaming live deliveries.
                </p>
              </div>

              <button
                type="button"
                onClick={onEnterMatch}
                className="mt-3.5 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-white hover:bg-slate-700 active:scale-[0.99] sm:mt-4"
              >
                Open Scoreboard, Predictions &amp; Chat
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* Feature Grid */}
        <section className="mt-10 sm:mt-16" aria-label="Platform capabilities">
          <div className="mb-4 sm:mb-6">
            <h2 className="text-base font-extrabold text-white sm:text-xl">
              Built for high-concurrency matchdays
            </h2>
            <p className="mt-1 text-xs text-slate-400 sm:text-sm">
              Every requirement engineered end-to-end with WebSockets, SQLite/Redis, and grounded AI.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, desc, color }) => (
              <div
                key={title}
                className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 transition hover:border-slate-700 sm:p-5"
              >
                <div className="flex items-start gap-3 sm:block">
                  <div className={`inline-flex shrink-0 rounded-xl border p-2 ${color} sm:p-2.5`}>
                    <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white sm:mt-3">{title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400 sm:mt-1.5">{desc}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
