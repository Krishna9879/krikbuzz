# Krikbuzz Live — Progress

**Deadline:** Sunday 27 Dec 2026, 11:59 PM IST (Target submit: 8:30 PM IST)
**GitHub:** `https://github.com/Krishna9879/krikbuzz.git`

## Done
- **Phase 0 (Local skeleton):** custom server, config validation, MongoDB helper, `/api/health`, tests
- **Phase 1 (Models, cricket engine, simulator):** 8 Mongoose models with unique/TTL indexes, pure cricket rules engine, state replay, in-memory bus, resilient simulator, unit tests
- **Phase 2 (Auth, roles, match & balls API):** signup/login (bcrypt cost 10, 7d JWT, forced `fan` role), auth middleware, in-memory ball store, match & balls API, admin `simulate` endpoint, contract tests
- **Phase 3 (WebSocket hub, replay, basic live screen, load test):**
  - `server/ws.js` (`/ws?matchId=demo&since=<seq>`, code `4004` unknown match, synchronous replay-before-live, serialize once per ball, 25s ping, 1 MB backpressure drop)
  - Wired into `server/index.js`
  - `lib/useMatchStream.js` (lastSeq dedupe, gap-triggered reconnect, backoff + jitter, `online` & visibility reconnect)
  - `app/page.js` (live scoreboard + ball-by-ball feed + loading/empty/error states)
  - `scripts/load-test.js` (`npm run loadtest -- <url> 100`)
  - `tests/contract/ws.test.js` (all **25/25** tests passing)

## Next
- **Phase 4:** Predictions (`0-5`, `6-10`, `11+`, server-side lock, scoring 10/3/0, voiding, leaderboard, broadcast) + tests + push

## Known problems / notes
- No secrets are committed; only `.env.example` is tracked.
- Live Render deploy and `loadtest` against the live link still need `.env` + Render service configured by the user.
