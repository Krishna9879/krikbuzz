export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-4 py-12 text-center">
      <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold tracking-wide text-emerald-400">
        <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
        PHASE 0 READY
      </div>
      <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
        Krikbuzz Live
      </h1>
      <p className="mt-3 text-sm text-slate-300 sm:text-base">
        Real-time cricket match centre skeleton is up. The custom Node server serves
        Next.js pages, Express <code className="rounded bg-slate-800 px-1.5 py-0.5 text-emerald-300">/api</code> routes,
        and will attach WebSockets at <code className="rounded bg-slate-800 px-1.5 py-0.5 text-emerald-300">/ws</code> in Phase 3.
      </p>
      <a
        href="/api/health"
        className="mt-6 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
      >
        Check /api/health
      </a>
    </main>
  );
}

