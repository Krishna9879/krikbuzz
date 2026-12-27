# Krikbuzz Live

A real-time, mobile-first T20 cricket match centre with ball-by-ball WebSocket streaming, gap-free reconnect replay, over predictions with live leaderboard, moderated fan chat, non-blocking AI commentary, and grounded "Ask the match" Q&A.

- **Live URL:** `https://<your-render-url>.onrender.com` *(replace after deploying on Render)*
- **GitHub:** https://github.com/Krishna9879/krikbuzz
- **Architecture doc:** [`ARCHITECTURE.md`](ARCHITECTURE.md)
- **Code walkthrough guide:** [`docs/EXPLAIN.md`](docs/EXPLAIN.md)

---

## Test Logins

> Passwords are intentionally left blank here — fill them in privately when submitting (never commit real passwords to GitHub).

| Role | Email | Password |
|---|---|---|
| **Fan** | *(sign up at `/signup`, or enter your demo fan email)* | `____________________` |
| **Admin** | *(value of `ADMIN_EMAIL` in Render env)* | `____________________` |

---

## Honest Feature Status

| Requirement | Feature | Status |
|---|---|---|
| **Health** | `GET /api/health` → `{ "status": "ok" }` | Working locally (contract tested) |
| **M1** | Auth & roles (`signup`, `login`, Bearer JWT, server-enforced `fan`/`admin`) | Working locally (contract tested) |
| **M2** | Pure T20 engine, sequenced balls, always-live `demo` simulator (2.5s), admin `/simulate` | Working locally (unit & contract tested) |
| **M3** | WebSocket `/ws?matchId=demo&since=<seq>`, sync replay-before-live, serialize once | Working locally (contract tested; 100-client load test script ready for live URL) |
| **M4** | Predictions (`0-5`/`6-10`/`11+`), lock on over start, 10/3/0 scoring, voiding, live leaderboard | Working locally (unit & contract tested) |
| **M5** | Realtime fan chat, 5 msgs / 10s rate limit (`429`), word-list + LLM moderation (`422`) | Working locally (unit & contract tested) |
| **M6a** | Non-blocking AI commentary (500/500 lines pre-warmed in Atlas + template fallback + validator) | Working locally (unit tested & warmed) |
| **M6b** | Grounded "Ask the match" (18 intents, code-computed numbers, tie handling, refusals, 10/min) | Working locally (unit & contract tested) |
| **M7** | Dark-stadium responsive UI (360px safe, skeletons, empty/error states, `aria-live`, reduced motion) | Working locally (production build clean) |
| **G1** | Redis pub/sub & atomic Lua leader lock for 2+ instances | Implemented in `server/bus.js` (**live site runs on 1 server without Redis**) |
| **G2** | AI innings summary (3 highlights, number validator, template fallback) | Working locally (unit tested) |
| **Bonus** | Voice "Ask the match" (`en-IN`, optional spoken answer) | Implemented (needs live browser/phone check) |
| **Bonus** | PWA offline scorecard (`manifest.json`, icons, `sw.js`, offline banner) | Implemented (production SW, needs live phone check) |
| **Bonus** | Wicket push notifications (`web-push` VAPID, 60s throttle, `404`/`410` cleanup) | Working locally (VAPID enabled, needs live phone check) |

---

## Local Setup

```bash
git clone https://github.com/Krishna9879/krikbuzz.git
cd krikbuzz
npm ci --include=dev
```

Copy [`.env.example`](.env.example) to `.env` and fill in your values (never commit `.env`):

```bash
# Windows PowerShell
Copy-Item .env.example .env

# macOS / Linux
cp .env.example .env
```

Run tests, build, and start:

```bash
npm test                                        # 50 unit & contract tests
npm run build                                   # Next.js 16 production build
npm start                                       # Starts production server on PORT (default 3000)
```

Optional scripts:

```bash
npm run dev                                     # Dev server (Next.js dev + API + WS + simulator)
npm run warm                                    # Pre-generate AI commentary into MongoDB cache
npm run loadtest -- https://<live-url> 100      # 100-client WebSocket load & reconnect replay test
```

---

## Environment Variables (from `.env.example`)

| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | No | `3000` | Server port |
| `NODE_ENV` | No | `development` | Set to `production` by `npm start` |
| `MONGODB_URI` | **Yes** | — | MongoDB Atlas free cluster connection string |
| `JWT_SECRET` | **Yes** | — | Long random secret string for signing 7-day JWTs |
| `ADMIN_EMAIL` | No | — | Seeded admin account email |
| `ADMIN_PASSWORD` | No | — | Seeded admin account password |
| `REDIS_URL` | No | `""` | Leave empty for single-server in-memory bus |
| `GROQ_API_KEY` | No | `""` | Primary LLM key (Groq) |
| `GROQ_MODEL` | No | `openai/gpt-oss-20b` | Groq model ID |
| `GEMINI_API_KEY` | No | `""` | Backup LLM key (Google AI Studio) |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Gemini Flash-Lite model ID |
| `VAPID_PUBLIC_KEY` | No | `""` | Web Push public key (`npx web-push generate-vapid-keys`) |
| `VAPID_PRIVATE_KEY` | No | `""` | Web Push private key |
| `VAPID_SUBJECT` | No | `mailto:admin@krikbuzz.local` | Contact email (`mailto:` auto-prefixed if omitted) |
| `BALL_INTERVAL_MS` | No | `2500` | Simulator ball interval in ms (capped `< 3000`) |
| `KEEP_MATCHES` | No | `20` | Number of recent match cycles retained |

---

## Walkthrough Quick Answers

1. **How does a reconnecting fan get missed balls?**
   Retained balls live in memory in `ballStore` sorted by `seq`. On `/ws?matchId=demo&since=<lastSeq>`, Node synchronously joins the room and replays every ball with `seq > since` in one event-loop tick so no live ball can slip in between. Both server (`lastSentSeq`) and client (`lastSeq`) dedupe and trigger catch-up on any gap.
2. **How do you stop the AI from inventing stats?**
   In *Ask the match*, the LLM never outputs numbers or final answers — it only classifies intent (`zod`-validated), and pure JS computes every number from stored `Ball` records. Commentary and innings summaries validate every number and player name before accepting AI text, falling back to grounded templates.
3. **What breaks first at 100,000 fans?**
   Single-node WebSocket fan-out (CPU/RAM/FD limits), in-memory rate limiters, and MongoDB read/write contention on leaderboard/stats queries.

---

## AI Usage Log

- **Claude** — Architecture planning, build plan breakdown (`KRIKBUZZ_PLAN.md`), phase scoping, and review checklist.
- **Antigravity (Google DeepMind)** — Full-stack code implementation across Phases 0–10, unit and contract tests, Windows/ESM/DNS/hydration bug fixes, commentary warming, and documentation (`README.md`, `ARCHITECTURE.md`, `docs/EXPLAIN.md`).

---

## Assumptions & Known Limits
- **1-based overs:** Overs are numbered `1`–`20`; display format is `completed.balls` (e.g. `11.3`).
- **Prediction scoring:** Exact bucket = **10 pts**, neighbouring bucket = **3 pts**, opposite = **0 pts**.
- **Ball retention:** Old match cycles beyond `KEEP_MATCHES` (20) are trimmed; predictions are never deleted.
- **Single-server live deploy:** Runs without Redis (`in-memory` bus & rate limiters). Redis scaling is ready via `REDIS_URL`.
- **Render free tier:** Sleeps after 15 min idle — use UptimeRobot on `/api/health` every 5 minutes.
