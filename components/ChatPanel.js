'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '../lib/auth';

export default function ChatPanel({ matchId = 'demo', user, liveMessages = [] }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);
  const stickBottomRef = useRef(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const { ok, data } = await apiFetch(`/api/matches/${matchId}/chat`);
      if (active && ok) {
        setMessages(data.messages || []);
      }
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [matchId]);

  // Append incoming WebSocket chat messages cleanly (deduped by id)
  useEffect(() => {
    if (!liveMessages || liveMessages.length === 0) return;
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const added = liveMessages.filter((m) => m && !seen.has(m.id));
      if (added.length === 0) return prev;
      return [...prev, ...added].slice(-80);
    });
  }, [liveMessages]);

  useEffect(() => {
    if (stickBottomRef.current && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  function handleScroll() {
    const el = listRef.current;
    if (!el) return;
    stickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  }

  async function handleSend(e) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    setError('');
    setSending(true);
    const { ok, status, data } = await apiFetch(`/api/matches/${matchId}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text: trimmed }),
    });
    if (ok) {
      setText('');
      stickBottomRef.current = true;
    } else if (status === 422) {
      setError(data.error || 'Message blocked by moderation. Please keep chat respectful.');
    } else if (status === 429) {
      setError(data.error || 'Slow down! Max 5 messages per 10 seconds.');
    } else {
      setError(data.error || 'Could not send message.');
    }
    setSending(false);
  }

  return (
    <div className="flex h-[460px] flex-col rounded-2xl border border-[#1e2948] bg-[#0f172f]">
      <div className="border-b border-[#1e2948] px-4 py-3">
        <h2 className="text-sm font-bold text-white">Live Fan Chat</h2>
        <p className="text-[11px] text-slate-400">Moderated in real time · max 5 msgs / 10s</p>
      </div>

      <div
        ref={listRef}
        onScroll={handleScroll}
        className="slim-scroll flex-1 space-y-2 overflow-y-auto px-3 py-3"
      >
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 w-3/4 animate-pulse rounded-xl bg-slate-800" />
            ))}
          </div>
        ) : messages.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-500">
            No messages yet. Say hello to fellow fans!
          </p>
        ) : (
          messages.map((m) => {
            const mine = user && m.userId === user.id;
            return (
              <div
                key={m.id}
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs ${
                  mine
                    ? 'ml-auto bg-emerald-500/20 text-emerald-50 border border-emerald-500/30'
                    : 'bg-[#070d1f] text-slate-200 border border-[#1e2948]'
                }`}
              >
                <p className="text-[10px] font-bold text-slate-400">{m.name}</p>
                <p className="mt-0.5 break-words">{m.text}</p>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-[#1e2948] p-3">
        {error && (
          <div
            role="alert"
            className="mb-2 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200"
          >
            {error}
          </div>
        )}

        {user ? (
          <form onSubmit={handleSend} className="flex gap-2">
            <label htmlFor="chat-input" className="sr-only">
              Chat message
            </label>
            <input
              id="chat-input"
              type="text"
              maxLength={200}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Cheer your team..."
              className="min-w-0 flex-1 rounded-xl border border-[#1e2948] bg-[#070d1f] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              className="shrink-0 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              Send
            </button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <span>Log in to join the conversation.</span>
            <Link
              href="/login"
              className="shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
            >
              Log in
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

