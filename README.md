# Krikbuzz Live

A real-time, mobile-first T20 cricket match centre with ball-by-ball WebSocket streaming, gap-free reconnect replay, over predictions with live leaderboard, moderated fan chat, non-blocking AI commentary, and grounded "Ask the match" Q&A.

- **Live URL:** `https://<your-render-url>.onrender.com` *(replace after deploying on Render)*
- **GitHub:** https://github.com/Krishna9879/krikbuzz
- **Demo Fan Account:** Sign up on `/signup` (always creates `role: "fan"`)
- **Demo Admin Account:** Configured via `ADMIN_EMAIL` and `ADMIN_PASSWORD` in environment variables (never hardcoded in source)

---

## Architecture

One custom Node.js 22 server runs **Express (`/api/*`)**, **native WebSockets (`/ws`)**, and **Next.js 16 App Router** on a single port and URL.

```mermaid
flowchart LR
  subgraph Client["Web Client (Next.js / React / Tailwind)"]
    UI["Mobile-First Match Centre\n(Scoreboard, Live, Predict, Chat, Ask, Leaders)"]
    WSClient["useMatchStream hook\n(lastSeq dedupe + replay)"]
  end

  subgraph Server["Node.js Custom Server (1 or 2+ Instances)"]
    API["Express API\n(/api/*)"]
    WSHub["ws Hub\n(/ws?matchId=demo&since=seq)"]
    Sim["Simulator (Leader Only)\n1 ball / 2.5s forever"]
    Mem["In-Memory BallStore\n(retained cycles)"]
  end

  subgraph Infra["Free Infrastructure"]
    Mongo[("MongoDB Atlas\n(users, balls, predictions,\nchat, cache, summaries)")]
    Redis[("Redis Pub/Sub & Lock\n(optional, Render Key Value)")]
    LLM["Groq / Gemini LLM\n(template & rule fallback)"]
  end

  UI -->|REST + Bearer JWT| API
  WSClient <-->|WebSocket| WSHub
  Sim -->|save ball| Mongo
  Sim -->|publish| Redis
  Redis -->|fan-out| Mem
  Mem -->|serialize once| WSHub
  API --> Mongo
  API --> LLM
  Sim -.->|background commentary & summary| LLM
```

---

## Features Implemented

### Mandatory (M1–M7)
- **M1 Auth & Roles:** `POST /api/auth/signup` and `POST /api/auth/login` with `bcrypt` (cost 10) and 7-day Bearer JWTs. Signup always enforces `role: "fan"`. Admin routes (`POST /api/matches/:id/simulate`) strictly enforce `role: "admin"` on the server (`401`/`403`).
- **M2 Live Feed & Data Model:** Pure T20 cricket rules engine (`server/engine/rules.js`) handling legal balls only for overs, run rate, strike rotation, wides, no-balls (with optional bat runs), byes/legbyes, wickets (never on wides/no-balls; run out doesn't credit bowler), 5-bowler 4-over caps, and no consecutive overs. Fictional teams (*Mumbai Mavericks* vs *Bengaluru Blazers*). Always-live `demo` match looping forever (`cycle` increments, `seq` never resets).
- **M3 Realtime & Replay:** Native `ws` hub at `/ws?matchId=demo&since=<seq>` with `perMessageDeflate: false`, 4 KB `maxPayload`, 25s ping heartbeat, 1 MB backpressure termination, and `4004` close code for unknown matches. Broadcasts are serialized **once per ball**.
- **M4 Predictions & Leaderboard:** Predict `0-5`, `6-10`, or `11+` runs for the next over (next innings/match opens early when `over >= 19`, `wickets >= 9`, or `remainingRuns <= 12`). Over locks when its first delivery starts (`startedOver` written before publish + post-insert race check). Unique DB index blocks double predictions (`409`). Scoring: **10** exact, **3** neighbouring bucket, **0** otherwise. Idempotent scoring + voiding unplayed overs + live leaderboard broadcast.
- **M5 Fan Chat:** Realtime match chat with sliding-window rate limit (**5 messages / 10s → HTTP 429**), text normalisation (case, leetspeak, repeated/spaced letters), whole-word English/Hindi/Hinglish filter (avoids false positives like `classic` or `pass`), and cached LLM moderation (**HTTP 422**).
- **M6 AI Features:**
  - *Ball commentary:* Cached by `outcome|batter|bowler` (or `outcome|bowler` for wides/no-balls). Instant template fallback on miss; background batch flush every 10s only while fans are connected. Validated for length (≤100 chars), player names, and numbers.
  - *Ask the match:* 18 intents. Keyword rules first; LLM only classifies `{ intent, player, over }` (validated with `zod`). Code computes every number directly from stored balls (including ties). Refuses opinions, predictions, and off-topic questions. Rate limit: 10/min.
- **M7 Product Quality:** Dark-stadium mobile-first UI (360px safe, bottom tabs on mobile, two-column desktop), `4`/`6`/`W` celebrations, loading skeletons, empty states, retryable error banners, `aria-live="polite"` scoreboard, keyboard-usable tabs, and `prefers-reduced-motion`.

### Good to Have (G1–G2)
- **G1 Redis Scaling:** `server/bus.js` switches automatically from in-memory to Redis (`ioredis`) when `REDIS_URL` is set, using `pub`/`sub` and an atomic `SET NX PX` + Lua leader lock so 2+ instances share every ball while only one runs the simulator.
- **G2 AI Innings Summary:** Generated in the background when an innings ends with exactly 3 highlights validated strictly against computed facts (`GET /api/matches/:id/summary`).

### Bonus
- **Voice "Ask the match":** `SpeechRecognition` (`en-IN`) + optional spoken answer via `speechSynthesis` with graceful fallback.
- **PWA Offline Scorecard:** `manifest.json`, `192×192` and `512×512` PNG icons, `sw.js` (network-first for pages & `/api/matches/demo`, cache-first for static assets, never caches `POST`s or private data), `"Offline, last updated HH:MM"` banner.
- **Wicket Push Notifications:** `web-push` with VAPID keys, leader-only background send, 60s throttle, automatic cleanup of `404`/`410` subscriptions, click-to-subscribe UI with iPhone Add-to-Home-Screen note.

---

## Walkthrough Answers

### 1. How does a reconnecting fan get missed balls without gaps or duplicates?
1. All retained balls live **in memory** inside `ballStore` (`server/engine/ballStore.js`), sorted by increasing `seq`.
2. When a fan reconnects to `/ws?matchId=demo&since=<lastSeq>`, Node's single-threaded event loop **synchronously** adds the socket to the match room and immediately sends every ball with `seq > since` (binary search). No live ball can slip between replay and joining.
3. Each server socket tracks `lastSentSeq` and each client (`lib/useMatchStream.js`) tracks `lastSeq` in a ref, ignoring any `seq <= lastSeq`. If a client ever observes `seq > lastSeq + 1`, it immediately reconnects with `since=lastSeq`.

### 2. How do you stop the AI from inventing stats?
- **Ask the match:** The LLM *never* generates a number or final answer. It only classifies unclear questions into a strict `zod`-validated schema `{ intent, player, over }`. All numbers (runs, wickets, strike rate, ties, extras, overs) are computed in pure JavaScript directly from MongoDB `Ball` documents.
- **Commentary & Innings Summaries:** Strict post-generation validators reject any line with unsupported numbers or other players' names and immediately fall back to grounded template text.

### 3. What breaks first at 100,000 concurrent fans?
1. **Single-node WebSocket fan-out & memory/FD limits:** 100k TLS WebSocket connections exceed a single Node process's CPU/RAM and OS file descriptor defaults. *Fix:* Horizontal scaling of stateless WS gateway nodes behind a load balancer using Redis pub/sub (or sharded Kafka/NATS channels) with sticky-free reconnect replay.
2. **In-process state for rate limiting & chat:** In-memory sliding-window rate limiters diverge across multiple instances. *Fix:* Move rate-limit counters to Redis (`INCR`/`EXPIRE` or Lua sliding window).
3. **MongoDB write/read hotspots:** Frequent writes and aggregation queries (leaderboard, Ask stats) contend under load. *Fix:* Read replicas, materialized leaderboard counters updated incrementally per over, and caching `/api/matches/demo` snapshot in Redis/CDN.
4. **Slow clients causing event-loop stalls:** We already terminate sockets with `bufferedAmount > 1 MB` and serialize each ball once, which helps, but at 100k scale dedicated edge gateways (Cloudflare/uWebSockets/Go) or SSE via CDN become essential.

---

## Local Setup

```bash
git clone https://github.com/Krishna9879/krikbuzz.git
cd krikbuzz
npm install
cp .env.example .env   # fill in MONGODB_URI and JWT_SECRET
npm run dev
```

Run tests and production build:
```bash
npm test
npm run build
npm start
```

Optional scripts:
```bash
npm run warm                                    # Pre-generate AI commentary cache
npm run loadtest -- http://localhost:3000 100   # 100-client WS load & reconnect test
```

---

## Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | No | `3000` | Server port |
| `MONGODB_URI` | **Yes** | — | MongoDB Atlas connection string |
| `JWT_SECRET` | **Yes** | — | Long random string for signing JWTs |
| `ADMIN_EMAIL` | No | — | Seeded admin login email |
| `ADMIN_PASSWORD` | No | — | Seeded admin password |
| `REDIS_URL` | No | `""` | Render Key Value URL for 2+ instances (empty = in-memory) |
| `GROQ_API_KEY` | No | `""` | Primary LLM key (Groq) |
| `GROQ_MODEL` | No | `openai/gpt-oss-20b` | Groq model ID |
| `GEMINI_API_KEY` | No | `""` | Backup LLM key (Google AI Studio) |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Gemini Flash-Lite model ID |
| `VAPID_PUBLIC_KEY` | No | `""` | Web Push public key (`npx web-push generate-vapid-keys`) |
| `VAPID_PRIVATE_KEY` | No | `""` | Web Push private key |
| `VAPID_SUBJECT` | No | `mailto:admin@krikbuzz.local` | VAPID contact subject |
| `BALL_INTERVAL_MS` | No | `2500` | Ball interval in ms (capped `< 3000`) |
| `KEEP_MATCHES` | No | `20` | Number of recent match cycles retained in DB/memory |

---

## Assumptions & Known Limits
- **1-based overs:** Over numbers run `1`–`20`; displayed overs use `completed.balls` (e.g. `11.3`).
- **Neighbouring prediction bucket:** Scores **3 points** (exact = **10**, opposite = **0**).
- **Retention trimming:** Only the latest `KEEP_MATCHES` cycles of balls are kept (predictions are never deleted). A client reconnecting with a `seq` older than the retention window will receive only currently retained balls.
- **In-memory rate limiting:** Works accurately on a single instance; for multi-instance production deployments, migrate rate-limit counters to Redis.
- **Free tier cold starts:** Render Free Web Service sleeps after 15 minutes of inactivity; use UptimeRobot pinging `/api/health` every 5 minutes.

