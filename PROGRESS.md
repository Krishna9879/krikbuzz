# Krikbuzz Live — Progress

**Deadline:** Sunday 27 Dec 2026, 11:59 PM IST (Target submit: 8:30 PM IST)

## Done
- **Phase 0 (Local skeleton):**
  - Initialized Git repository
  - Added `package.json`, `.gitignore`, `.env.example`, `next.config.mjs`, `postcss.config.mjs`, `vitest.config.js`
  - Built `server/config.js`, `server/db.js`, `server/app.js`, `server/index.js`
  - Built minimal dark-stadium Next.js landing page (`app/layout.js`, `app/globals.css`, `app/page.js`)
  - Added `tests/unit/config.test.js` and `tests/contract/health.test.js`
  - Created `docs/EXPLAIN.md` and `PROGRESS.md`

## Pending for Phase 0 (needs human accounts)
- Create `.env` locally with `MONGODB_URI` and `JWT_SECRET`
- Push to GitHub repository
- Deploy to Render Free Web Service and verify live `/api/health` returns `{"status":"ok"}`

## Next
- **Phase 1:** Cricket engine (`server/engine/rules.js`, `state.js`), Mongoose models, simulator (`server/engine/simulator.js`), unit tests

## Known problems / notes
- `server/index.js` returns `503` for `/ws` upgrade until Phase 3 attaches the WebSocket hub.
- No secrets are committed; only `.env.example` is tracked.

