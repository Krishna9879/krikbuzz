# Krikbuzz Live — Progress

**Deadline:** Sunday 27 Dec 2026, 11:59 PM IST (Target submit: 8:30 PM IST)
**GitHub:** `https://github.com/Krishna9879/krikbuzz.git`

## Done
- **Phase 0:** custom server, config validation, MongoDB helper, `/api/health`, tests
- **Phase 1:** 8 Mongoose models with unique/TTL indexes, pure cricket rules engine, state replay, in-memory bus, simulator, unit tests
- **Phase 2:** auth/roles (bcrypt cost 10, 7d JWT, forced `fan`), in-memory ball store, match & balls API, admin `simulate`, contract tests
- **Phase 3:** WebSocket hub (`/ws?matchId=demo&since=<seq>`, `4004`, sync replay-before-live, serialize once), client hook, basic live screen, 100-client load test script, contract tests
- **Phase 4:** predictions (`0-5`/`6-10`/`11+`, server-side lock with race re-check, 10/3/0 scoring, idempotent, void unplayed overs, leaderboard broadcast), contract & unit tests
- **Phase 5 (Fan Chat, Rate Limit & AI Moderation):**
  - `server/services/rateLimit.js` (sliding window)
  - `server/services/llm.js` (Groq primary, Gemini backup, timeout, 429 cooldown)
  - `server/services/moderation.js` (normalisation, English/Hindi/Hinglish word list with boundary checks, cached LLM moderation with fallback)
  - `server/services/chat.js` & `server/routes/chat.js` (`GET`/`POST /chat`, `429` on 6th in 10s, `422` on abuse, live broadcast)
  - Added `tests/unit/moderation.test.js` and `tests/contract/chat.test.js` (all **41/41** tests passing)

## Next
- **Phase 6:** AI commentary (cache + template + batched miss fill), `scripts/warm-commentary.js`, grounded "Ask the match" (`POST /ask` — rules + LLM intent only, code computes all numbers), tests, push

## Known problems / notes
- No secrets are committed; only `.env.example` is tracked.
