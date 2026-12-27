# Krikbuzz Live — Progress

**Deadline:** Sunday 27 Dec 2026, 11:59 PM IST (Target submit: 8:30 PM IST)
**GitHub:** `https://github.com/Krishna9879/krikbuzz.git`

## Done
- **Phase 0:** custom server, config validation, MongoDB helper, `/api/health`, tests
- **Phase 1:** 8 Mongoose models, pure cricket engine, state replay, in-memory bus, simulator, unit tests
- **Phase 2:** auth/roles (bcrypt cost 10, 7d JWT, forced `fan`), in-memory ball store, match & balls API, admin `simulate`, contract tests
- **Phase 3:** WebSocket hub (`/ws?matchId=demo&since=<seq>`, `4004`, sync replay-before-live, serialize once), client hook, basic live screen, 100-client load test script, contract tests
- **Phase 4:** predictions (`0-5`/`6-10`/`11+`, server-side lock with race check, 10/3/0 scoring, idempotent, voiding, leaderboard broadcast), tests
- **Phase 5:** fan chat, sliding-window rate limit (`429`), English/Hindi/Hinglish moderation + LLM check (`422`), live broadcast, tests
- **Phase 6 (AI Commentary & Grounded Ask):**
  - `server/services/commentary.js` (non-blocking cache + template fallback + background batched LLM fill + strict name/number/length validator)
  - `scripts/warm-commentary.js` (`npm run warm`, resumable, batches of 40)
  - `server/services/ask.js` & `server/routes/ask.js` (18 intents, rules-first + zod-validated LLM classifier, code computes all numbers, tie handling, off-topic refusal, `10/min` rate limit)
  - Added `attachCommentary` hook to `simulator.js` so every ball ships with commentary immediately
  - Added `tests/unit/ai.test.js` and `tests/contract/ask.test.js` (all **48/48** tests passing)

## Next
- **Phase 7:** Full UI polish — dark stadium match centre with bottom tabs on mobile (`Live`, `Predict`, `Chat`, `Ask`, `Leaders`), two-column desktop layout, auth pages (`/login`, `/signup`), admin control panel, celebrations on 4/6/W, skeletons/empty/error states, accessibility, 360px responsive polish

## Known problems / notes
- No secrets are committed; only `.env.example` is tracked.
