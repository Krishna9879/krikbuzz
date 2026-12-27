# Krikbuzz Live — Progress

**Deadline:** Sunday 27 Dec 2026, 11:59 PM IST (Target submit: 8:30 PM IST)
**GitHub:** `https://github.com/Krishna9879/krikbuzz.git`

## Done
- **Phase 0–7 (All Mandatory M1–M7):** complete, dark-stadium responsive UI, auth/roles, engine, simulator, WebSocket replay hub, predictions, leaderboard, chat moderation/rate limit, AI commentary & grounded Ask
- **Phase 8 (G1 & G2):** Redis pub/sub + atomic Lua leader lock (`server/bus.js`), grounded AI innings summary (`server/services/summary.js`) + `GET /api/matches/:id/summary`
- **Phase 9 (All 3 Bonus Features):**
  - Voice "Ask the match" (`en-IN`, optional spoken answer, graceful fallback)
  - PWA offline scorecard (`manifest.json`, real `192px` & `512px` PNG icons, `sw.js`, `"Offline, last updated HH:MM"`)
  - Wicket push notifications (`server/services/push.js`, `server/routes/push.js`, 60s throttle, `404/410` cleanup, click-to-subscribe UI with iPhone note)
  - **50/50** tests passing and production build succeeded

## Next (Final!)
- **Phase 10:** Comprehensive `README.md` (architecture diagram, setup, env table, demo logins, reconnect & AI grounding walkthrough answers, 100k fans bottleneck analysis) + final verification & push

## Known problems / notes
- No secrets are committed; only `.env.example` is tracked.
- To enable push notifications on Render, run `npx web-push generate-vapid-keys` locally and paste `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` into Render env vars.
