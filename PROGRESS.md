# Krikbuzz Live — Progress

**Deadline:** Sunday 27 Dec 2026, 11:59 PM IST (Target submit: 8:30 PM IST)

## Done
- **Phase 0 (Local skeleton):**
  - Initialized Git repository
  - Added `package.json`, `.gitignore`, `.env.example`, `next.config.mjs`, `postcss.config.mjs`, `vitest.config.js`
  - Built `server/config.js`, `server/db.js`, `server/app.js`, `server/index.js`
  - Built minimal dark-stadium Next.js landing page (`app/layout.js`, `app/globals.css`, `app/page.js`)
  - Added `tests/unit/config.test.js` and `tests/contract/health.test.js`
- **Phase 1 (Models, cricket engine, simulator):**
  - Created all 8 Mongoose models in `server/models/` with required unique & TTL indexes
  - Built fictional teams (`server/engine/teams.js`) and pure cricket rules engine (`server/engine/rules.js`)
  - Built state replay and snapshot builder (`server/engine/state.js`)
  - Built in-memory event bus (`server/bus.js`) ready for Redis drop-in in Phase 8
  - Built resilient ball simulator (`server/engine/simulator.js`) with leader lock, restart replay, cycle trimming, and admin controls
  - Added `tests/unit/rules.test.js` and `tests/unit/simulator.test.js` (all **18/18** tests passing)

## Pending from Phase 0 (needs human accounts)
- Create `.env` locally with `MONGODB_URI` and `JWT_SECRET`
- Push to GitHub repository
- Deploy to Render Free Web Service and verify live `/api/health` returns `{"status":"ok"}`

## Next
- **Phase 2:** Auth & roles (`signup`, `login`, Bearer JWT middleware, admin seed), match & balls API, admin `simulate` endpoint, contract tests

## Known problems / notes
- `server/index.js` will start the simulator automatically once Phase 2/3 wires it into startup.
- `server/index.js` returns `503` for `/ws` upgrade until Phase 3 attaches the WebSocket hub.
- No secrets are committed; only `.env.example` is tracked.
