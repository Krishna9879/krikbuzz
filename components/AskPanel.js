'use client';

import { useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '../lib/auth';

const SUGGESTED = [
  'Who is the top scorer?',
  'What is the run rate?',
  'Who is the top wicket-taker?',
  'How many extras?',
  'Last wicket?',
  'Who will win the world cup?',
];

export default function AskPanel({ matchId = 'demo', user }) {
  const [question, setQuestion] = useState('');
  const [items, setItems] = useState([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');

  async function submitQuestion(qText) {
    const trimmed = qText.trim();
    if (!trimmed) return;
    setError('');
    setAsking(true);
    const { ok, data } = await apiFetch(`/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question: trimmed }),
    });
    if (ok) {
      setItems((prev) => [
        { id: Date.now(), question: trimmed, answer: data.answer, intent: data.intent },
        ...prev,
      ]);
      setQuestion('');
    } else {
      setError(data.error || 'Could not answer right now.');
    }
    setAsking(false);
  }

  return (
    <div className="space-y-3 rounded-2xl border border-[#1e2948] bg-[#0f172f] p-4">
      <div>
        <h2 className="text-sm font-bold text-white">Ask the Match</h2>
        <p className="text-[11px] text-slate-400">
          100% grounded in stored ball data — zero invented stats.
        </p>
      </div>

      {!user ? (
        <div className="rounded-xl bg-[#070d1f] p-5 text-center">
          <p className="text-xs text-slate-300">Log in to ask live stats questions.</p>
          <Link
            href="/login"
            className="mt-3 inline-block rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            Log in
          </Link>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED.map((s) => (
              <button
                key={s}
                type="button"
                disabled={asking}
                onClick={() => submitQuestion(s)}
                className="rounded-full border border-[#1e2948] bg-[#070d1f] px-2.5 py-1 text-[11px] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitQuestion(question);
            }}
            className="flex gap-2"
          >
            <label htmlFor="ask-input" className="sr-only">
              Ask a question about this match
            </label>
            <input
              id="ask-input"
              type="text"
              maxLength={200}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Who has the most wickets?"
              className="min-w-0 flex-1 rounded-xl border border-[#1e2948] bg-[#070d1f] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="shrink-0 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {asking ? '...' : 'Ask'}
            </button>
          </form>

          {error && (
            <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {error}
            </p>
          )}

          {items.length > 0 && (
            <ul className="slim-scroll max-h-64 space-y-2 overflow-y-auto pt-1">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="rounded-xl border border-[#1e2948] bg-[#070d1f] p-3 text-xs"
                >
                  <p className="font-semibold text-emerald-300">Q: {item.question}</p>
                  <p className="mt-1 leading-relaxed text-slate-200">{item.answer}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

