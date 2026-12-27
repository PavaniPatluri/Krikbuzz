import { useState, type FormEvent } from 'react';
import { Bot, Mic, MicOff, Send } from 'lucide-react';
import { api, ApiError } from '../api';

interface AskMatchPanelProps {
  matchId: string;
}

interface QAItem {
  id: number;
  question: string;
  answer: string;
}

const QUICK_QUESTIONS = [
  'Who is the top scorer?',
  'Who is the best bowler?',
  'What is the run rate?',
  'How many sixes so far?',
  'What happened on the last ball?',
];

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<QAItem[]>([]);

  async function ask(qText: string) {
    const trimmed = qText.trim();
    if (!trimmed) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [{ id: Date.now(), question: trimmed, answer: res.answer }, ...prev]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to ask the match');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    ask(question);
  }

  function handleVoice() {
    interface SimpleSpeechEvent {
      results: ArrayLike<ArrayLike<{ transcript: string }>>;
    }
    interface SimpleSpeechRecognition {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((event: SimpleSpeechEvent) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start(): void;
    }
    type SpeechCtor = new () => SimpleSpeechRecognition;

    const win = window as unknown as {
      SpeechRecognition?: SpeechCtor;
      webkitSpeechRecognition?: SpeechCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Voice input is not supported in this browser.');
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    setError(null);

    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || '';
      setQuestion(transcript);
      setListening(false);
      if (transcript) ask(transcript);
    };
    rec.onerror = () => {
      setListening(false);
      setError('Could not capture voice. Please type your question.');
    };
    rec.onend = () => setListening(false);
    rec.start();
  }

  return (
    <section
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4"
      aria-label="Ask the match AI"
    >
      <div className="flex items-center justify-between">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-white">
            <Bot className="h-4 w-4 text-sky-400" />
            Ask the Match
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Strictly grounded in live match data · Never invents stats
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => ask(q)}
            className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-sky-500 hover:text-sky-300 disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about score, top scorer, run rate..."
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={handleVoice}
          aria-label={listening ? 'Listening for voice question' : 'Ask by voice'}
          title="Voice Ask the Match"
          className={`rounded-xl border p-2.5 transition ${
            listening
              ? 'border-rose-500 bg-rose-500/20 text-rose-300 animate-pulse'
              : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-sky-500 hover:text-sky-300'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Ask question"
          className="rounded-xl bg-sky-600 p-2.5 text-white hover:bg-sky-500 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>

      {error && (
        <div role="alert" className="mt-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading && (
        <p className="mt-3 text-xs text-sky-300">Checking live match records...</p>
      )}

      <div className="mt-3 space-y-2.5 max-h-72 overflow-y-auto">
        {history.map((item) => (
          <div key={item.id} className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs">
            <div className="font-semibold text-sky-300">Q: {item.question}</div>
            <div className="mt-1 text-slate-200 leading-relaxed">{item.answer}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
