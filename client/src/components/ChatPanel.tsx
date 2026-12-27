import { useState, useRef, useEffect, type FormEvent } from 'react';
import { Send, MessageSquare, ShieldAlert } from 'lucide-react';
import { api, ApiError } from '../api';
import type { ChatMessage, User } from '../types';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
  token: string | null;
  onRequireAuth: () => void;
}

export function ChatPanel({ matchId, messages, user, token, onRequireAuth }: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    setError(null);
    setSending(true);
    try {
      await api.sendChat(matchId, token, trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Failed to send message');
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      className="flex h-[480px] flex-col rounded-2xl border border-slate-800 bg-slate-900/80"
      aria-label="Live fan chat"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <h2 className="flex items-center gap-1.5 text-sm font-bold text-white">
          <MessageSquare className="h-4 w-4 text-emerald-400" />
          Fan Chat
        </h2>
        <span className="text-[11px] text-slate-400">AI moderated · 5 msgs / 10s</span>
      </div>

      <div
        ref={listRef}
        className="flex-1 space-y-2.5 overflow-y-auto p-4"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <p className="text-center text-xs text-slate-500 py-8">
            No messages yet. Start cheering for your team!
          </p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="rounded-xl bg-slate-950/70 px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-emerald-300">{m.userName}</span>
                {m.userRole === 'admin' && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                    ADMIN
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-slate-200 break-words">{m.text}</p>
            </div>
          ))
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mb-2 flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-slate-800 p-3">
        <label htmlFor="chat-input" className="sr-only">
          Send a chat message
        </label>
        <input
          id="chat-input"
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Say something nice...' : 'Sign in to chat...'}
          maxLength={300}
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          aria-label="Send message"
          className="flex items-center justify-center rounded-xl bg-emerald-600 p-2.5 text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}
