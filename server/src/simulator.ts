import { computeRunRate, formatOvers, type KrikbuzzDB } from './db.js';
import { generateBallCommentary, generateInningsSummary } from './ai.js';
import type { MatchHub } from './pubsub.js';
import type { BallEvent, MatchState } from './types.js';

const LINEUPS: Record<string, { batters: string[]; bowlers: string[] }> = {
  IND: {
    batters: [
      'R. Sharma',
      'Y. Jaiswal',
      'V. Kohli',
      'S. Yadav',
      'R. Pant',
      'H. Pandya',
      'R. Jadeja',
      'A. Patel',
      'K. Yadav',
      'J. Bumrah',
      'A. Singh',
    ],
    bowlers: ['J. Bumrah', 'A. Singh', 'H. Pandya', 'K. Yadav', 'A. Patel'],
  },
  AUS: {
    batters: [
      'T. Head',
      'M. Marsh',
      'S. Smith',
      'G. Maxwell',
      'M. Stoinis',
      'T. David',
      'J. Inglis',
      'P. Cummins',
      'M. Starc',
      'A. Zampa',
      'J. Hazlewood',
    ],
    bowlers: ['M. Starc', 'P. Cummins', 'J. Hazlewood', 'A. Zampa', 'G. Maxwell'],
  },
};

interface InningsRosterState {
  strikerIdx: number;
  nonStrikerIdx: number;
  nextBatterIdx: number;
}

export interface CustomBallInput {
  runs?: number;
  extraType?: 'wide' | 'noball' | 'bye' | 'legbye' | null;
  isWicket?: boolean;
  wicketType?: string | null;
}

export class BallSimulator {
  private db: KrikbuzzDB;
  private hub: MatchHub;
  private rosterByMatch = new Map<string, InningsRosterState>();
  private timers = new Map<string, NodeJS.Timeout>();
  private resetPending = new Set<string>();

  constructor(db: KrikbuzzDB, hub: MatchHub) {
    this.db = db;
    this.hub = hub;
  }

  startDemoLoop(intervalMs = 2500): void {
    if (this.timers.has('demo')) return;
    const timer = setInterval(() => {
      try {
        const match = this.db.getMatch('demo');
        if (!match) return;
        if (match.status === 'completed') {
          if (!this.resetPending.has('demo')) {
            this.resetPending.add('demo');
            setTimeout(() => {
              const reset = this.db.resetMatchForNewLoop('demo');
              this.rosterByMatch.delete('demo');
              this.resetPending.delete('demo');
              if (reset) {
                this.hub.publish('demo', { type: 'match_reset', matchId: 'demo', match: reset });
              }
            }, 6000);
          }
          return;
        }
        this.stepMatch('demo');
      } catch (err) {
        console.error('[Simulator] Error in demo loop:', err);
      }
    }, intervalMs);
    this.timers.set('demo', timer);
  }

  stopAll(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
  }

  private getRoster(matchId: string, match: MatchState): InningsRosterState {
    let state = this.rosterByMatch.get(matchId);
    if (!state) {
      // Reconstruct approx batter indices from current wickets
      const w = match.wickets;
      state = {
        strikerIdx: Math.min(w, 9),
        nonStrikerIdx: Math.min(w + 1, 10),
        nextBatterIdx: Math.min(w + 2, 11),
      };
      this.rosterByMatch.set(matchId, state);
    }
    return state;
  }

  private pickOutcome(custom?: CustomBallInput): {
    batsmanRuns: number;
    extras: number;
    extraType: BallEvent['extraType'];
    isLegal: boolean;
    isWicket: boolean;
    wicketType: string | null;
  } {
    if (custom) {
      const extraType = custom.extraType ?? null;
      const isLegal = extraType !== 'wide' && extraType !== 'noball';
      const extras = extraType === 'wide' || extraType === 'noball' ? 1 : 0;
      const batsmanRuns = Math.max(0, Math.min(6, custom.runs ?? 0));
      const isWicket = Boolean(custom.isWicket);
      return {
        batsmanRuns: isWicket ? 0 : batsmanRuns,
        extras,
        extraType,
        isLegal,
        isWicket,
        wicketType: isWicket ? custom.wicketType || 'caught' : null,
      };
    }

    const r = Math.random();
    if (r < 0.28) return { batsmanRuns: 0, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
    if (r < 0.56) return { batsmanRuns: 1, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
    if (r < 0.70) return { batsmanRuns: 2, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
    if (r < 0.83) return { batsmanRuns: 4, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
    if (r < 0.90) return { batsmanRuns: 6, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
    if (r < 0.94) return { batsmanRuns: 0, extras: 1, extraType: 'wide', isLegal: false, isWicket: false, wicketType: null };
    if (r < 0.96) return { batsmanRuns: 1, extras: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null };

    const wicketTypes = ['caught', 'bowled', 'lbw', 'run out', 'stumped'];
    const wicketType = wicketTypes[Math.floor(Math.random() * wicketTypes.length)];
    return { batsmanRuns: 0, extras: 0, extraType: null, isLegal: true, isWicket: true, wicketType };
  }

  stepMatch(matchId: string, custom?: CustomBallInput): { ball: BallEvent; match: MatchState } | null {
    const match = this.db.getMatch(matchId);
    if (!match) return null;
    if (match.status === 'completed') {
      const reset = this.db.resetMatchForNewLoop(matchId);
      this.rosterByMatch.delete(matchId);
      if (!reset) return null;
      return this.stepMatch(matchId, custom);
    }

    const roster = this.getRoster(matchId, match);
    const batLineup = LINEUPS[match.battingTeam]?.batters ?? LINEUPS.IND.batters;
    const bowlLineup = LINEUPS[match.bowlingTeam]?.bowlers ?? LINEUPS.AUS.bowlers;

    const striker = batLineup[roster.strikerIdx % batLineup.length];
    const nonStriker = batLineup[roster.nonStrikerIdx % batLineup.length];
    const currentOverNum = Math.floor(match.legalBalls / 6) + 1;
    const bowler = bowlLineup[(currentOverNum - 1) % bowlLineup.length];

    const outcome = this.pickOutcome(custom);
    const totalBallRuns = outcome.batsmanRuns + outcome.extras;
    const nextLegalBalls = match.legalBalls + (outcome.isLegal ? 1 : 0);
    const nextRuns = match.runs + totalBallRuns;
    const nextWickets = match.wickets + (outcome.isWicket ? 1 : 0);
    const oversDisplay = formatOvers(nextLegalBalls);
    const runRate = computeRunRate(nextRuns, nextLegalBalls);
    const nextSeq = match.lastSeq + 1;

    const ballInOver = outcome.isLegal
      ? ((match.legalBalls % 6) + 1)
      : ((match.legalBalls % 6) + 1);

    const insertedBall = this.db.insertBall({
      matchId,
      seq: nextSeq,
      innings: match.currentInnings,
      over: currentOverNum,
      ballInOver,
      batsman: striker,
      nonStriker,
      bowler,
      runs: totalBallRuns,
      batsmanRuns: outcome.batsmanRuns,
      extras: outcome.extras,
      extraType: outcome.extraType,
      isLegal: outcome.isLegal,
      isWicket: outcome.isWicket,
      wicketType: outcome.wicketType,
      dismissedPlayer: outcome.isWicket ? striker : null,
      scoreRuns: nextRuns,
      scoreWickets: nextWickets,
      oversDisplay,
      runRate,
      commentary: null,
    });

    // Update strike rotation
    if (outcome.isWicket) {
      if (roster.nextBatterIdx < batLineup.length) {
        roster.strikerIdx = roster.nextBatterIdx;
        roster.nextBatterIdx++;
      }
    } else if (outcome.batsmanRuns % 2 === 1) {
      const tmp = roster.strikerIdx;
      roster.strikerIdx = roster.nonStrikerIdx;
      roster.nonStrikerIdx = tmp;
    }

    const overCompleted = outcome.isLegal && nextLegalBalls % 6 === 0;
    if (overCompleted) {
      const tmp = roster.strikerIdx;
      roster.strikerIdx = roster.nonStrikerIdx;
      roster.nonStrikerIdx = tmp;
    }

    // Check innings end
    const maxBalls = match.oversPerInnings * 6;
    const targetChased = match.currentInnings === 2 && match.target !== null && nextRuns >= match.target;
    const inningsEnded = nextLegalBalls >= maxBalls || nextWickets >= 10 || targetChased;

    // Persist updated match state
    let updatedMatch = this.db.updateMatchState(matchId, {
      runs: nextRuns,
      wickets: nextWickets,
      legalBalls: nextLegalBalls,
      overs: oversDisplay,
      runRate,
      lastSeq: nextSeq,
    })!;

    // M3: Immediate WS fan-out of ball (<1s) before any AI call
    this.hub.publish(matchId, { type: 'ball', seq: insertedBall.seq, ball: insertedBall });
    this.hub.publish(matchId, { type: 'scoreboard', matchId, match: updatedMatch });

    // M6(a): Non-blocking async AI commentary
    generateBallCommentary(insertedBall)
      .then((commentary) => {
        this.db.updateBallCommentary(matchId, insertedBall.seq, commentary);
        this.hub.publish(matchId, {
          type: 'commentary',
          matchId,
          seq: insertedBall.seq,
          commentary,
        });
      })
      .catch(() => {});

    // M4: Score predictions when an over completes (or innings ends mid-over)
    if (overCompleted || inningsEnded) {
      const overBalls = this.db.getBallsForOver(matchId, match.currentInnings, currentOverNum);
      const overRuns = overBalls.reduce((sum, b) => sum + b.runs, 0);
      const scored = this.db.scorePredictionsForOver(matchId, match.currentInnings, currentOverNum, overRuns);
      if (scored > 0) {
        const leaderboard = this.db.getLeaderboard(matchId);
        this.hub.publish(matchId, { type: 'leaderboard', matchId, leaderboard });
      }
    }

    // G2: Innings transition & AI summary with 3 highlights
    if (inningsEnded) {
      const finishedInnings = match.currentInnings;
      const snapshotMatch = { ...updatedMatch };

      generateInningsSummary(this.db, snapshotMatch, finishedInnings)
        .then((summary) => {
          const patch =
            finishedInnings === 1
              ? { innings1Summary: summary }
              : { innings2Summary: summary };
          this.db.updateMatchState(matchId, patch);
          this.hub.publish(matchId, { type: 'innings_summary', matchId, summary });
        })
        .catch(() => {});

      if (finishedInnings === 1) {
        updatedMatch = this.db.updateMatchState(matchId, {
          currentInnings: 2,
          battingTeam: match.teamB.short,
          bowlingTeam: match.teamA.short,
          target: nextRuns + 1,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          overs: '0.0',
          runRate: 0,
        })!;
        this.rosterByMatch.delete(matchId);
        this.hub.publish(matchId, { type: 'scoreboard', matchId, match: updatedMatch });
      } else {
        const target = match.target ?? 0;
        let resultText = 'Match Tied!';
        if (nextRuns >= target) {
          resultText = `${match.teamB.short} won by ${10 - nextWickets} wicket${10 - nextWickets === 1 ? '' : 's'}!`;
        } else if (nextRuns < target - 1) {
          const margin = target - 1 - nextRuns;
          resultText = `${match.teamA.short} won by ${margin} run${margin === 1 ? '' : 's'}!`;
        }
        updatedMatch = this.db.updateMatchState(matchId, {
          status: 'completed',
          resultText,
        })!;
        this.hub.publish(matchId, { type: 'scoreboard', matchId, match: updatedMatch });
      }
    }

    return { ball: insertedBall, match: updatedMatch };
  }
}
