# Krikbuzz Live — Progress

**Deadline:** Sunday 27 Dec 2026, 11:59 PM IST (Target submit: 8:30 PM IST)

## Done
- **Phase 0 (Local skeleton):** custom server, config validation, MongoDB helper, `/api/health`, minimal landing page, tests
- **Phase 1 (Models, cricket engine, simulator):** 8 Mongoose models with unique/TTL indexes, pure cricket rules engine, state replay, in-memory bus, resilient simulator, unit tests
- **Phase 2 (Auth, roles, match & balls API):**
  - `server/services/auth.js` (bcrypt cost 10, 7d JWT, forced `fan` role on signup, admin seed)
  - `server/middleware/auth.js` (`requireAuth`, `requireAdmin`)
  - `server/engine/ballStore.js` (in-memory retained ball store with binary search replay)
  - `server/routes/auth.js` (`signup`, `login`) and `server/routes/matches.js` (`list`, `detail`, `balls?since=`, admin `simulate`)
  - Wired into `server/app.js` and `server/index.js` (simulator starts automatically on server boot)
  - Added `tests/contract/auth-matches.test.js` (all **21/21** tests passing)

## Pending from Phase 0 (needs human accounts)
- Create `.env` locally with `MONGODB_URI` and `JWT_SECRET`
- Push to GitHub repository
- Deploy to Render Free Web Service and verify live `/api/health` returns `{"status":"ok"}`

## Next
- **Phase 3:** WebSocket hub (`/ws?matchId=demo&since=<seq>`), replay-before-live guarantee, client hook, basic live screen, load test script (`npm run loadtest`), and live deploy

## Known problems / notes
- `server/index.js` returns `503` for `/ws` upgrade until Phase 3 attaches the WebSocket hub.
- No secrets are committed; only `.env.example` is tracked.
