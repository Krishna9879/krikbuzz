# Krikbuzz Live — Progress

**Deadline:** Sunday 27 Dec 2026, 11:59 PM IST (Target submit: 8:30 PM IST)
**GitHub:** `https://github.com/Krishna9879/krikbuzz.git`

## Done
- **Phase 0–7 (All Mandatory M1–M7):** complete, dark-stadium responsive UI, auth/roles, engine, simulator, WebSocket replay hub, predictions, leaderboard, chat moderation/rate limit, AI commentary & grounded Ask, 48 tests passing
- **Phase 8 (G1 Redis Scaling & G2 AI Innings Summary):**
  - `server/bus.js` upgraded with `createRedisBus` (`ioredis`, `pub`/`sub`, `SET NX PX`, atomic Lua renew/release scripts) + automatic `createBus(redisUrl)` switch
  - `server/services/summary.js` (grounded facts, 3-highlight AI summary, strict number validator, template fallback, background generation on innings end)
  - `GET /api/matches/:id/summary` route added
  - Added `tests/unit/summary.test.js` (**50/50** tests passing)

## Next (Bonus)
- **Phase 9:** Voice Ask (`SpeechRecognition`, `en-IN`), PWA offline scorecard (`manifest.json`, PNG icons, `sw.js`), Wicket push notifications (`web-push` VAPID)
- **Phase 10:** Final comprehensive `README.md` with architecture diagram, walkthrough prep, full verification

## Known problems / notes
- No secrets are committed; only `.env.example` is tracked.
- For 2-instance scaling on Render: spin up a free Render Key Value instance (Singapore) and put its internal URL in `REDIS_URL` on both web services.
