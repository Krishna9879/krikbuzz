# Krikbuzz Live — Progress

**Deadline:** Sunday 27 Dec 2026, 11:59 PM IST (Target submit: 8:30 PM IST)
**GitHub:** `https://github.com/Krishna9879/krikbuzz.git`

## Done
- **Phase 0:** custom server, config validation, MongoDB helper, `/api/health`, tests
- **Phase 1:** 8 Mongoose models with unique/TTL indexes, pure cricket rules engine, state replay, in-memory bus, simulator, unit tests
- **Phase 2:** auth/roles (bcrypt cost 10, 7d JWT, forced `fan`), in-memory ball store, match & balls API, admin `simulate`, contract tests
- **Phase 3:** WebSocket hub (`/ws?matchId=demo&since=<seq>`, `4004`, sync replay-before-live, serialize once), client hook, basic live screen, 100-client load test script, contract tests
- **Phase 4 (Predictions & Leaderboard):**
  - `server/services/predictions.js` (0-5 / 6-10 / 11+, server-side locking with post-insert race check, 10/3/0 scoring, idempotent, void unplayed overs, leaderboard broadcast)
  - `server/routes/predictions.js` (`POST /predictions`, `GET /predictions/mine`, `GET /leaderboard`)
  - Wired into `server/app.js` and `server/index.js` simulator hooks
  - Added `tests/unit/predictions.test.js` and `tests/contract/predictions.test.js` (all **33/33** tests passing)

## Next
- **Phase 5:** Fan chat (`GET`/`POST /chat`), sliding-window rate limit (5 msgs / 10s → `429`), normalisation + English/Hindi/Hinglish word list + LLM moderation (`422`), realtime chat broadcast, tests, push

## Known problems / notes
- No secrets are committed; only `.env.example` is tracked.
