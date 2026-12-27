import type { KrikbuzzDB } from './db.js';
import type { BallEvent, InningsSummary, MatchState } from './types.js';

async function callLLM(systemPrompt: string, userPrompt: string, timeoutMs = 3000): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (process.env.GEMINI_API_KEY) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0.3, maxOutputTokens: 160 },
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return text;
      }
    }

    if (process.env.GROQ_API_KEY) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: 'llama-3.1-8b-instant',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          max_tokens: 160,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = data.choices?.[0]?.message?.content?.trim();
        if (text) return text;
      }
    }

    if (process.env.OPENROUTER_API_KEY) {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: 'google/gemini-2.0-flash-001',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          max_tokens: 160,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = data.choices?.[0]?.message?.content?.trim();
        if (text) return text;
      }
    }
  } catch {
    // Timeout or network error: gracefully fall back to deterministic engine
  } finally {
    clearTimeout(timer);
  }
  return null;
}

/**
 * M6(a): One line of AI commentary for every ball, generated from ball data only.
 */
export async function generateBallCommentary(ball: BallEvent): Promise<string> {
  const ballDataOnly = {
    overs: ball.oversDisplay,
    batsman: ball.batsman,
    bowler: ball.bowler,
    runs: ball.runs,
    batsmanRuns: ball.batsmanRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedPlayer: ball.dismissedPlayer,
    score: `${ball.scoreRuns}/${ball.scoreWickets}`,
  };

  const llmText = await callLLM(
    'You are a live cricket commentator. Write exactly ONE short, energetic sentence of commentary using ONLY the provided JSON ball data. Do not invent any player stats, career numbers, or weather details.',
    JSON.stringify(ballDataOnly),
    2500
  );
  if (llmText) {
    return llmText.replace(/\s+/g, ' ').trim();
  }

  // Deterministic, ball-data-only fallback
  if (ball.isWicket) {
    return `WICKET! ${ball.bowler} strikes — ${ball.dismissedPlayer || ball.batsman} is out (${ball.wicketType || 'out'}) at ${ball.oversDisplay}, leaving the score at ${ball.scoreRuns}/${ball.scoreWickets}.`;
  }
  if (ball.extraType === 'wide') {
    return `Wide ball from ${ball.bowler}, ${ball.runs} extra${ball.runs > 1 ? 's' : ''} added to the total (${ball.scoreRuns}/${ball.scoreWickets}).`;
  }
  if (ball.extraType === 'noball') {
    return `No-ball by ${ball.bowler}! ${ball.batsman} takes ${ball.batsmanRuns} off it plus the extra — ${ball.scoreRuns}/${ball.scoreWickets}.`;
  }
  if (ball.batsmanRuns === 6) {
    return `SIX! ${ball.batsman} launches ${ball.bowler} over the ropes to move the score to ${ball.scoreRuns}/${ball.scoreWickets}!`;
  }
  if (ball.batsmanRuns === 4) {
    return `FOUR! ${ball.batsman} threads the gap off ${ball.bowler} — boundary takes it to ${ball.scoreRuns}/${ball.scoreWickets}.`;
  }
  if (ball.runs === 0) {
    return `Dot ball! ${ball.bowler} keeps ${ball.batsman} quiet at ${ball.oversDisplay} (${ball.scoreRuns}/${ball.scoreWickets}).`;
  }
  return `${ball.batsman} works ${ball.bowler} for ${ball.runs} run${ball.runs > 1 ? 's' : ''} at ${ball.oversDisplay} (${ball.scoreRuns}/${ball.scoreWickets}).`;
}

const ABUSIVE_PATTERNS = [
  /\b(fuck|shit|bitch|asshole|bastard|dick|cunt|slut|whore|moron|idiot|stupid\s+loser|kill\s+yourself|kys|die\s+bitch|racist|faggot|nigger|chutiya|madarchod|behenchod|bc|mc)\b/i,
  /(.)\1{9,}/, // extreme spam repetition
];

/**
 * M5: AI moderation that blocks abuse (returns allowed: false -> HTTP 422).
 */
export async function moderateChatMessage(text: string): Promise<{ allowed: boolean; reason?: string }> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }
  if (trimmed.length > 300) {
    return { allowed: false, reason: 'Message exceeds 300 character limit.' };
  }

  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { allowed: false, reason: 'Message blocked by moderation: abusive or spam content detected.' };
    }
  }

  if (process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY) {
    const verdict = await callLLM(
      'You are a strict chat moderator for a family-friendly live cricket match chat. Reply ONLY with "ALLOW" or "BLOCK: <short reason>". Block profanity, slurs, harassment, threats, or hate speech. Allow normal cricket banter and cheering.',
      trimmed,
      2000
    );
    if (verdict && verdict.toUpperCase().startsWith('BLOCK')) {
      return {
        allowed: false,
        reason: verdict.replace(/^BLOCK:?\s*/i, '') || 'Message blocked by AI moderation.',
      };
    }
  }

  return { allowed: true };
}

/**
 * M6(b): "Ask the match" answers from stored DB data only, never inventing a number,
 * and refusing what the data cannot answer.
 */
export async function answerMatchQuestion(
  db: KrikbuzzDB,
  matchId: string,
  question: string
): Promise<string> {
  const stats = db.getMatchStats(matchId);
  if (!stats) {
    return 'Match not found in the database.';
  }

  const q = question.trim().toLowerCase();
  if (!q) {
    return 'Please ask a question about the current match.';
  }

  // Explicitly refuse questions outside match data (career stats, weather, future predictions, unrelated trivia)
  const outOfScopePatterns = [
    /career|odi|test\s+match|world\s+cup|ipl\s+history|net\s+worth|age|wife|birthday|born/,
    /weather|rain|pitch\s+report|umpire|crowd\s+size|attendance|ticket/,
    /who\s+will\s+win|predict|next\s+ball|next\s+over|going\s+to\s+win/,
    /prime\s+minister|president|capital\s+of|stock\s+price/,
  ];
  if (outOfScopePatterns.some((re) => re.test(q))) {
    return "I can only answer questions using the live match data stored for this game. I don't have career records, weather/pitch details, or future predictions.";
  }

  const { match, batting, bowling, totals, lastBall } = stats;

  // Deterministic grounded answers for core cricket queries
  if (q.includes('score') && !q.includes('top') && !q.includes('highest') && !q.includes('most')) {
    const targetPart = match.target ? ` (Target: ${match.target})` : '';
    return `${match.battingTeam} is currently ${match.runs}/${match.wickets} in ${match.overs} overs (Innings ${match.currentInnings}) at a run rate of ${match.runRate}${targetPart}.`;
  }

  if (q.includes('top scorer') || q.includes('highest scorer') || q.includes('most runs') || q.includes('leading run')) {
    if (batting.length === 0) {
      return 'No deliveries have been bowled yet in this match, so there is no top scorer yet.';
    }
    const top = batting[0];
    return `The top scorer in this match is ${top.player} (Innings ${top.innings}) with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`;
  }

  if (q.includes('best bowler') || q.includes('most wickets') || q.includes('top bowler') || q.includes('leading wicket')) {
    if (bowling.length === 0) {
      return 'No deliveries have been bowled yet, so there are no bowling figures yet.';
    }
    const top = bowling[0];
    return `The leading bowler so far is ${top.player} (Innings ${top.innings}) with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runs_conceded} runs in ${top.overs} overs (Econ ${top.economy}).`;
  }

  if (q.includes('run rate') || q.includes('crr') || q.includes('rrr')) {
    let ans = `Current run rate for ${match.battingTeam} is ${match.runRate} (${match.runs}/${match.wickets} in ${match.overs} overs).`;
    if (match.target !== null && match.currentInnings === 2) {
      const remainingRuns = Math.max(0, match.target - match.runs);
      const remainingBalls = Math.max(0, match.oversPerInnings * 6 - match.legalBalls);
      const rrr = remainingBalls > 0 ? Number(((remainingRuns * 6) / remainingBalls).toFixed(2)) : 0;
      ans += ` Required run rate is ${rrr} (${remainingRuns} needed from ${remainingBalls} balls).`;
    }
    return ans;
  }

  if (q.includes('six') || q.includes('four') || q.includes('boundar')) {
    return `So far in this match there have been ${totals.total_sixes} sixes and ${totals.total_fours} fours across ${totals.total_deliveries} deliveries.`;
  }

  if (q.includes('extra') || q.includes('wide') || q.includes('no ball') || q.includes('noball')) {
    return `Total extras conceded in this match: ${totals.total_extras} (${totals.wides} wides, ${totals.noballs} no-balls).`;
  }

  if (q.includes('last ball') || q.includes('recent') || q.includes('latest')) {
    if (!lastBall) return 'No balls have been bowled yet.';
    return `Last ball (${lastBall.oversDisplay}): ${lastBall.bowler} to ${lastBall.batsman}, ${lastBall.runs} run(s)${lastBall.isWicket ? ` + WICKET (${lastBall.wicketType})` : ''}. Score: ${lastBall.scoreRuns}/${lastBall.scoreWickets}.`;
  }

  // If an LLM key is configured, let it answer strictly from the JSON stats
  if (process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY) {
    const llmAns = await callLLM(
      'You are a factual cricket match assistant. Answer ONLY using the provided JSON match data. NEVER invent, estimate, or extrapolate any number or fact not present in the JSON. If the JSON does not contain enough information to answer, reply: "I cannot answer that from the current match data."',
      JSON.stringify({ question, data: stats }),
      3000
    );
    if (llmAns) return llmAns;
  }

  // Safe grounded refusal if question doesn't match known stored metrics
  return "I cannot answer that from the current match data. Try asking about the live score, top scorer, best bowler, run rate, boundaries, extras, or last ball.";
}

/**
 * G2: AI innings summary with 3 highlights when an innings ends.
 */
export async function generateInningsSummary(
  db: KrikbuzzDB,
  match: MatchState,
  innings: number
): Promise<InningsSummary> {
  const balls = db.getBallsForInnings(match.id, innings);
  const battingTeam = innings === 1 ? match.teamA.short : match.teamB.short;
  const last = balls[balls.length - 1];
  const runs = last ? last.scoreRuns : 0;
  const wickets = last ? last.scoreWickets : 0;
  const overs = last ? last.oversDisplay : '0.0';

  const stats = db.getMatchStats(match.id);
  const innBat = stats?.batting.filter((b) => b.innings === innings) ?? [];
  const innBowl = stats?.bowling.filter((b) => b.innings === innings) ?? [];
  const sixes = balls.filter((b) => b.batsmanRuns === 6).length;
  const fours = balls.filter((b) => b.batsmanRuns === 4).length;

  const fallbackHighlights = [
    `${battingTeam} finished Innings ${innings} on ${runs}/${wickets} in ${overs} overs.`,
    innBat[0]
      ? `Top batter: ${innBat[0].player} scored ${innBat[0].runs} off ${innBat[0].balls} balls.`
      : `Solid batting effort across the innings.`,
    innBowl[0]
      ? `Standout bowler: ${innBowl[0].player} took ${innBowl[0].wickets} wicket(s) for ${innBowl[0].runs_conceded} runs (${fours} fours, ${sixes} sixes in the innings).`
      : `Innings featured ${fours} fours and ${sixes} sixes.`,
  ];

  if (process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY) {
    const llmText = await callLLM(
      'Summarize this cricket innings into exactly 3 short bullet highlights using ONLY the provided JSON stats. Return 3 lines separated by newlines, no markdown bullets.',
      JSON.stringify({ innings, battingTeam, runs, wickets, overs, topBatters: innBat.slice(0, 3), topBowlers: innBowl.slice(0, 3), fours, sixes }),
      3000
    );
    if (llmText) {
      const lines = llmText
        .split('\n')
        .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, 3);
      if (lines.length === 3) {
        return {
          innings,
          battingTeam,
          runs,
          wickets,
          overs,
          highlights: lines,
          generatedAt: new Date().toISOString(),
        };
      }
    }
  }

  return {
    innings,
    battingTeam,
    runs,
    wickets,
    overs,
    highlights: fallbackHighlights,
    generatedAt: new Date().toISOString(),
  };
}
