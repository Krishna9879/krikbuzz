# Krikbuzz Live — Architecture

A single Node.js 22 server runs **Express (`/api/*`)**, **native WebSockets (`/ws`)**, and **Next.js 16 App Router** on one port and one URL.

> **Deployment note:** The live site runs as **one server instance without Redis**, using the built-in in-memory event bus (`createInMemoryBus`). Multi-instance horizontal scaling with Redis pub/sub and an atomic Lua leader lock (`createRedisBus`) is already implemented in [`server/bus.js`](server/bus.js) and activates automatically if `REDIS_URL` is set.

---

## System Diagram

```mermaid
flowchart LR
  subgraph Client["Web Client (Next.js / React / Tailwind)"]
    UI["Mobile-First Match Centre\n(Scoreboard, Live, Predict, Chat, Ask, Leaders)"]
    WSClient["useMatchStream hook\n(lastSeq dedupe + reconnect replay)"]
    SW["Service Worker\n(offline scorecard + push handler)"]
  end

  subgraph Server["Single Node.js Server (No Redis on Live Site)"]
    API["Express API\n(/api/*, JSON 10kb limit)"]
    WSHub["ws Hub\n(/ws?matchId=demo&since=seq)"]
    Bus["In-Memory Event Bus\n(optional Redis drop-in)"]
    Sim["Ball Simulator (Leader)\n1 ball / 2.5s forever"]
    Mem["In-Memory BallStore\n(retained cycles, binary search)"]
  end

  subgraph External["Cloud Services"]
    Mongo[("MongoDB Atlas\n(persistent storage)")]
    LLM["Groq (primary) +\nGemini 3.5 Flash-Lite (backup)"]
    Push["Web Push (VAPID)"]
  end

  UI -->|REST + Bearer JWT| API
  WSClient <-->|WebSocket| WSHub
  UI -.-> SW
  Sim -->|write ball + startedOver| Mongo
  Sim -->|publish| Bus
  Bus -->|append & fan-out| Mem
  Mem -->|serialize once per ball| WSHub
  API --> Mongo
  API --> LLM
  Sim -.->|background commentary & summary| LLM
  Sim -.->|"wicket alert - 60s throttle"| Push
```

---

## Data Model (MongoDB / Mongoose)

All 8 collections live in `server/models/`:

| Collection | Key Fields | Indexes & Purpose |
|---|---|---|
| `users` | `name`, `email`, `passwordHash`, `role` (`fan\|admin`) | Unique lowercase `email`. Passwords hashed with `bcrypt` (cost 10). |
| `matches` | `matchId`, `cycle`, `lastSeq`, `startedOver`, `snapshot` | Unique `matchId`. Tracks the active cycle and `startedOver` for prediction locking. |
| `balls` | `matchId`, `seq`, `cycle`, `innings`, `over`, `ball`, `batter`, `nonStriker`, `bowler`, `runsOffBat`, `extraType`, `extraRuns`, `totalRuns`, `legal`, `wicket`, `scoreAfter`, `commentary` | Unique `(matchId, seq)` and `(matchId, cycle, seq)`. `seq` increases forever; old cycles are trimmed to `KEEP_MATCHES`. |
| `predictions` | `matchId`, `cycle`, `innings`, `over`, `userId`, `bucket`, `points`, `status` (`open\|scored\|void`) | Unique `(matchId, cycle, innings, over, userId)` prevents double predictions at the DB level. Never deleted when old ball cycles trim. |
| `chatMessages` | `matchId`, `userId`, `name`, `text`, `createdAt` | 7-day MongoDB TTL index automatically cleans up old messages. |
| `commentaryCache` | `key`, `text` | Unique `key` (`outcome\|batter\|bowler`, or `outcome\|bowler` for wides/no-balls). Pre-warmed with 500 validated lines. |
| `summaries` | `matchId`, `cycle`, `innings`, `highlights[3]` | Unique `(matchId, cycle, innings)`. Exactly 3 grounded innings highlights. |
| `pushSubscriptions` | `userId`, `endpoint`, `keys { p256dh, auth }` | Unique `endpoint`. Expired (`404`/`410`) subscriptions are deleted automatically. |

---

## Key Flows

### Guaranteed Reconnect Replay
1. Every retained delivery is stored in memory inside `ballStore` (`server/engine/ballStore.js`), sorted ascending by `seq`.
2. On `/ws?matchId=demo&since=<lastSeq>`, Node's single-threaded event loop **synchronously** adds the socket to the match room and immediately sends all balls with `seq > since` (binary search) before returning control to the event loop. No live ball can slip between replay and joining.
3. The server tracks `lastSentSeq` per socket, and the client hook (`lib/useMatchStream.js`) tracks `lastSeq`, ignoring `seq <= lastSeq` and triggering an immediate reconnect if a sequence gap is ever detected.

### Zero-Hallucination AI Design
- **Ask the match:** Keyword rules classify 18 intents first. Only when unclear does the LLM return JSON `{ intent, player, over }`, validated with `zod`. **All numbers are computed in pure JS from MongoDB `Ball` records.** Off-topic/prediction questions are politely refused.
- **Commentary & Summaries:** Post-generation validators reject any line containing unsupported numbers or other squad players' names and fall back to grounded templates.

### Prediction Locking
- `startedOver` is written to MongoDB **before** publishing the first delivery of an over.
- After inserting a fan's prediction, the server re-checks `startedOver` and deletes the prediction with HTTP `409` if the over started concurrently.

---

## Engineering Trade-Offs

| Decision | Benefit | Trade-off |
|---|---|---|
| **Single custom Node server (Express + `ws` + Next.js)** | One port, one free Render service, zero CORS complexity | Frontend and realtime gateway scale together unless split later |
| **In-memory event bus on the live site (no Redis)** | Zero extra infrastructure or cost; simple local & free-tier deploy | Only supports 1 instance until `REDIS_URL` is added (Redis code is already implemented) |
| **In-memory `ballStore` for replay** | Microsecond reconnect replay without hammering MongoDB | Holds only the last `KEEP_MATCHES` (default `20`) cycles in RAM |
| **Pre-warmed commentary cache + template fallback** | Zero latency added to the live ball loop; works even when LLMs fail or hit 429 limits | New uncached combinations show template text until the next 10s background batch |
| **In-memory sliding-window rate limiters** | Simple, fast, zero dependencies for single instance | Counters would diverge across 2+ instances; migrate to Redis for multi-node scale |
| **Plain `ws` instead of Socket.IO** | Lightweight, exact protocol match for grading tests, serialize-once broadcast | Hand-written reconnect backoff, jitter, and replay logic |

---

## What Breaks First at 100,000 Fans?
1. **Single-node WebSocket fan-out & memory/FD limits** — fixed by scaling stateless WS gateways behind a load balancer with Redis pub/sub (or Kafka/NATS) and edge proxies.
2. **In-process rate limits** — fixed by moving sliding-window counters to Redis.
3. **MongoDB aggregation hotspots** (leaderboard & Ask stats) — fixed with read replicas, materialized per-over leaderboard counters, and Redis/CDN caching of `/api/matches/demo`.
