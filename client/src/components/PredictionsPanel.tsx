import { useState } from 'react';
import { Trophy, Lock, CheckCircle2, Sparkles } from 'lucide-react';
import { api, ApiError } from '../api';
import type { LeaderboardEntry, MatchState, Prediction, PredictionBucket, User } from '../types';

interface PredictionsPanelProps {
  match: MatchState;
  user: User | null;
  token: string | null;
  myPredictions: Prediction[];
  leaderboard: LeaderboardEntry[];
  onPredictionCreated: (prediction: Prediction) => void;
  onRequireAuth: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; sub: string }> = [
  { value: '0-5', label: '0–5 runs', sub: 'Tight over' },
  { value: '6-10', label: '6–10 runs', sub: 'Balanced' },
  { value: '11+', label: '11+ runs', sub: 'Big over' },
];

export function PredictionsPanel({
  match,
  user,
  token,
  myPredictions,
  leaderboard,
  onPredictionCreated,
  onRequireAuth,
}: PredictionsPanelProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentOver = Math.floor(match.legalBalls / 6) + 1;
  // Next predictable over: if current over hasn't started (legalBalls === 0 for over 1), over 1; else currentOver + 1
  const targetOver =
    match.legalBalls === 0
      ? 1
      : currentOver < match.oversPerInnings
        ? currentOver + 1
        : null;

  const existingForTarget = targetOver
    ? myPredictions.find((p) => p.innings === match.currentInnings && p.over === targetOver)
    : undefined;

  async function handlePredict(bucket: PredictionBucket) {
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    if (!targetOver) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.submitPrediction(match.id, token, match.currentInnings, targetOver, bucket);
      onPredictionCreated(res.prediction);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to submit prediction');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4" aria-label="Over predictions">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-white">
              <Sparkles className="h-4 w-4 text-amber-400" />
              Predict Next Over Runs
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              10 pts exact bucket · 3 pts adjacent · Locked when over starts
            </p>
          </div>
          {targetOver && match.status === 'live' ? (
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
              Inn {match.currentInnings} · Over {targetOver} Open
            </span>
          ) : (
            <span className="flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-400">
              <Lock className="h-3 w-3" />
              Locked
            </span>
          )}
        </div>

        {targetOver && match.status === 'live' ? (
          existingForTarget ? (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
              <span className="flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                Locked in for Over {targetOver}: <strong>{existingForTarget.bucket} runs</strong>
              </span>
              <span className="text-emerald-400/80">Scoring after over</span>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {BUCKETS.map((b) => (
                <button
                  key={b.value}
                  type="button"
                  disabled={submitting}
                  onClick={() => handlePredict(b.value)}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-2.5 text-center transition hover:border-emerald-500 hover:bg-emerald-500/10 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50"
                >
                  <div className="text-sm font-bold text-white">{b.label}</div>
                  <div className="text-[11px] text-slate-400">{b.sub}</div>
                </button>
              ))}
            </div>
          )
        ) : (
          <p className="mt-3 rounded-xl bg-slate-950 px-3 py-2 text-xs text-slate-400">
            No upcoming overs available in this innings to predict.
          </p>
        )}

        {error && (
          <div role="alert" className="mt-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}

        {myPredictions.length > 0 && (
          <div className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Your Predictions</h3>
            <div className="mt-2 space-y-1.5">
              {myPredictions.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg bg-slate-950/70 px-3 py-1.5 text-xs"
                >
                  <span className="text-slate-300">
                    Inn {p.innings} · Over {p.over} · <strong className="text-white">{p.bucket}</strong>
                  </span>
                  {p.pointsAwarded === null ? (
                    <span className="text-slate-500">Pending</span>
                  ) : (
                    <span
                      className={`font-semibold ${
                        p.pointsAwarded === 10
                          ? 'text-emerald-400'
                          : p.pointsAwarded === 3
                            ? 'text-amber-400'
                            : 'text-slate-500'
                      }`}
                    >
                      +{p.pointsAwarded} pts ({p.actualRuns} runs)
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4" aria-label="Prediction leaderboard">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-white">
          <Trophy className="h-4 w-4 text-amber-400" />
          Live Leaderboard
        </h2>

        {leaderboard.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            No predictions scored yet. Predict an over to climb the board!
          </p>
        ) : (
          <div className="mt-3 divide-y divide-slate-800/80">
            {leaderboard.map((entry) => (
              <div key={entry.userId} className="flex items-center justify-between py-2 text-xs">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full font-bold ${
                      entry.rank === 1
                        ? 'bg-amber-500/20 text-amber-300'
                        : entry.rank === 2
                          ? 'bg-slate-300/20 text-slate-200'
                          : entry.rank === 3
                            ? 'bg-orange-500/20 text-orange-300'
                            : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div>
                    <div className="font-semibold text-white">{entry.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {entry.exactHits} exact · {entry.closeHits} close
                    </div>
                  </div>
                </div>
                <span className="font-bold text-emerald-400">{entry.points} pts</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
