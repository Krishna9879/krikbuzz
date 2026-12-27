# Krikbuzz Live — Code Walkthrough Guide (`EXPLAIN.md`)

Simple, plain-English explanations of every file we build and why it exists.

---

## Phase 0: Project Skeleton & Health Check

- **`package.json`**
  Defines project scripts (`dev`, `build`, `start`, `test`, `warm`, `loadtest`), sets `"type": "module"` so we can use modern `import`/`export` syntax in plain JavaScript, and lists all packages.

- **`server/config.js`**
  Reads environment variables from `.env` using `dotenv`. Checks that `MONGODB_URI` and `JWT_SECRET` are present — if either is missing, it stops the app immediately with a clear error message instead of failing weirdly later. Also caps `BALL_INTERVAL_MS` below 3000 ms so the demo match always meets the "at least one ball every 3 seconds" rule.

- **`server/db.js`**
  Contains `connectDb()` and `disconnectDb()` helpers for MongoDB using Mongoose. Keeping DB connection logic in one small file makes clean shutdown easy.

- **`server/app.js`**
  Creates the Express app for `/api/*` routes only. It:
  - limits JSON request bodies to `10kb` to protect against huge payloads
  - exposes `GET /api/health` returning `{ "status": "ok" }`
  - returns a JSON `404` for any unknown `/api/*` path
  - uses one central error handler so stack traces are never leaked to users
  Keeping `createApiApp()` separate from the main HTTP server lets our contract tests run super fast with Supertest without starting Next.js.

- **`server/index.js`**
  The single custom Node server that runs everything on one port and one URL:
  - `/api/*` requests go to Express (`server/app.js`)
  - WebSocket upgrade requests for `/ws` are intercepted here (placeholder `503` for now, wired up in Phase 3)
  - everything else (pages, CSS, JS, Next.js HMR upgrades) goes to Next.js
  It also listens for `SIGTERM` / `SIGINT` so MongoDB closes cleanly when Render restarts the container.

- **`app/layout.js` & `app/globals.css`**
  Next.js App Router root layout with page title, description, Open Graph tags, and our dark stadium color palette variables.

- **`app/page.js`**
  Minimal Phase 0 home screen with a link to `/api/health`.

- **`next.config.mjs` & `postcss.config.mjs`**
  Minimal configuration for Next.js and Tailwind CSS v4.

- **`vitest.config.js`**
  Configures Vitest to run unit and contract tests in Node.

- **`tests/unit/config.test.js`**
  Tests that `loadConfig()` fails loudly when required env vars are missing, applies defaults properly, and keeps `BALL_INTERVAL_MS` under 3000 ms.

- **`tests/contract/health.test.js`**
  Tests that `GET /api/health` returns `{ status: "ok" }`, unknown `/api/*` routes return JSON 404, and malformed JSON returns 400 without leaking a stack trace.

---

## Phase 1: Data Models, Cricket Engine & Simulator

- **`server/models/`** (MongoDB collections using Mongoose)
  - `user.js` — stores fan and admin accounts (email is unique and lowercase; `passwordHash` stores only the bcrypt hash, never the real password).
  - `match.js` — stores match state metadata (`matchId`, `cycle`, `lastSeq`, `startedOver`, and the latest `snapshot` for fast scoreboard reads).
  - `ball.js` — stores every single delivery with a unique `(matchId, seq)` index so duplicate balls are impossible.
  - `prediction.js` — stores each fan's over prediction with a unique `(matchId, cycle, innings, over, userId)` index so double-predicting is blocked by the database itself.
  - `chatMessage.js` — stores chat messages with a 7-day automatic expiry (MongoDB TTL index).
  - `commentaryCache.js` — caches AI commentary lines by outcome + batter + bowler so we stay under free AI limits.
  - `summary.js` — stores the 3-highlight AI summary at the end of each innings.
  - `pushSubscription.js` — stores browser push notification keys (bonus feature).
  - `index.js` — re-exports all models from one place.

- **`server/engine/teams.js`**
  Defines two fictional T20 squads (*Mumbai Mavericks* and *Bengaluru Blazers*), each with 11 players and 5 designated bowlers.

- **`server/engine/rules.js`**
  Pure cricket scoring engine (no database, no network, no timers).
  - `formatOvers(legalBalls)` turns `69` legal balls into `"11.3"`.
  - `calcRunRate(runs, legalBalls)` computes runs per over rounded to 2 decimals (`0` if no balls bowled).
  - `applyBall(state, delivery, seq)` returns a brand new state + ball record without mutating the old one. Handles wides, no-balls (with optional runs off the bat), byes, leg byes, odd-run strike swaps, end-of-over strike swaps, wickets (never on wides/no-balls, new batter takes dismissed end, run out not credited to bowler), 10 wickets / 120 balls / target chase endings.
  - `pickBowler()` ensures no bowler bowls two overs in a row and nobody exceeds 4 overs.
  - `pickDelivery()` generates realistic random balls (and supports `forceWicket` for admin tests).

- **`server/engine/state.js`**
  - `replayCycleBalls()` rebuilds the exact match state from saved balls of the current cycle (used on server restart so the match resumes cleanly).
  - `buildMatchSnapshot()` formats the current scoreboard, striker/non-striker, bowler, target, required run rate, and `thisOver` chips.

- **`server/bus.js`**
  A tiny event bus with `publish`, `subscribe`, and leader-lock methods (`acquireLock`, `renewLock`, `releaseLock`). Right now it uses Node's `EventEmitter` in memory; in Phase 8 we can plug in Redis with the exact same interface so multiple server instances share every ball.

- **`server/engine/simulator.js`**
  Runs the always-live demo match:
  - One delivery every `BALL_INTERVAL_MS` (default 2.5s, always under 3s).
  - `seq` increases **forever**. When a match ends, `cycle` increments and scores reset, never `seq`.
  - Saves `startedOver` to MongoDB **before** publishing the ball so Phase 4 prediction locking cannot be raced.
  - Keeps only the last `KEEP_MATCHES` cycles of balls (deletes older cycles on restart/new cycle), and **never** deletes predictions.
  - If a duplicate `seq` error (`11000`) ever happens, it reloads state instead of crashing.
  - Logs loop errors without stopping the loop.
  - Exposes `step()`, `forceWicket()`, `restart()`, and `pause()` (auto-resumes after 30s) for the admin endpoint.

- **`tests/unit/rules.test.js` & `tests/unit/simulator.test.js`**
  Unit tests covering every cricket rule edge case plus real MongoDB lifecycle tests (via `mongodb-memory-server`) for persistence, restart replay, cycle trimming, and `forceWicket`.

---

## Phase 2: Auth, Roles, Match & Balls API

- **`server/services/auth.js`**
  Handles signing up, logging in, issuing/verifying 7-day JWTs, and seeding the admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD` at startup.
  - Passwords are hashed with `bcrypt` (cost 10, async so the event loop never blocks).
  - `signupUser()` **always** sets `role: 'fan'`, ignoring any `role` field a caller tries to sneak in.

- **`server/middleware/auth.js`**
  Two Express middleware functions:
  - `requireAuth` checks `Authorization: Bearer <token>`, verifies the JWT, and puts `{ id, email, name, role }` on `req.user` (returns `401` if missing or invalid).
  - `requireAdmin` checks `req.user.role === 'admin'` on the server (returns `403` for normal fans).

- **`server/engine/ballStore.js`**
  Holds all retained balls for each match **in memory**, sorted by `seq`. Both `/api/matches/:id/balls?since=` and WebSocket reconnect replay (Phase 3) read from here instead of hammering MongoDB. Uses binary search (`getSince`) so replay is fast even with thousands of balls.

- **`server/routes/auth.js`**
  - `POST /api/auth/signup` — validates input with `zod` (password min 6), creates a fan, returns `{ token, user }` (`409` on duplicate email).
  - `POST /api/auth/login` — verifies email + password, returns `{ token, user }` (`401` on wrong credentials).

- **`server/routes/matches.js`**
  - `GET /api/matches` — returns `{ matches: [...] }`.
  - `GET /api/matches/:id` — returns the scoreboard snapshot, `lastSeq`, and latest 30 balls.
  - `GET /api/matches/:id/balls?since=<seq>` — returns `{ balls: [...] }` strictly after `since` in ascending order.
  - `POST /api/matches/:id/simulate` — protected by `requireAuth` + `requireAdmin`. Empty body defaults to `step`. Supports `step`, `wicket`, `restart`, `pause`. If running on a follower instance, forwards the command over the bus (`sim:cmd`).

- **`tests/contract/auth-matches.test.js`**
  Contract tests verifying signup role hardening, duplicate emails (`409`), bad login (`401`), ball replay ordering, and server-side RBAC on `/simulate` (`401`/`403`/`200`).

---

## Phase 3: Realtime WebSocket Hub & Reconnect Replay

- **`server/ws.js`**
  The WebSocket hub attached to the same HTTP server on `/ws`.
  - Uses `perMessageDeflate: false`, `maxPayload: 4096` (4 KB), pings every 25 s to drop dead sockets, and terminates any slow client whose `bufferedAmount > 1 MB`.
  - Unknown `matchId` is closed with code `4004`.
  - **How reconnect works with zero missed balls:** Because Node runs JavaScript on one thread, adding the socket to the match room and sending all retained balls with `seq > since` from `ballStore` (in memory) happen synchronously in the same tick. No live ball can slip in between replay and joining! Every socket also stores `lastSentSeq` to prevent duplicates.
  - Serializes each live ball JSON **once** and sends that same string to all clients in the room.
  - Supports non-ball broadcast messages (`commentary`, `chat`, `leaderboard`, `summary`).

- **`lib/useMatchStream.js`**
  React hook for live updates in the browser:
  - Remembers `lastSeq` in a ref and ignores any ball with `seq <= lastSeq`.
  - If a ball arrives out of order (`seq > lastSeq + 1`), it immediately reconnects with `since=lastSeq` to replay the missing balls.
  - Reconnects with exponential backoff + random jitter (max 10 s), and immediately on `online` or when the tab becomes visible.
  - Keeps only the latest 60 balls in React state so the browser stays fast.

- **`app/page.js`**
  Live scoreboard and ball-by-ball feed screen wired to `useMatchStream('demo')`, with `LIVE / RECONNECTING / OFFLINE` badge, `aria-live="polite"` score updates, and loading/empty/error states.

- **`scripts/load-test.js`**
  `npm run loadtest -- <url> 100` opens 100 WebSocket clients, drops 20 mid-run and reconnects them with `since=<lastSeq>`, then checks missed balls, duplicates, out-of-order balls, and max delay spread between first and last client per ball (pass = `0` missed, `0` duplicates, `< 1000 ms` spread).

- **`tests/contract/ws.test.js`**
  Verifies `4004` on unknown matchId, replay-before-live order with zero gaps/duplicates, live-only without `since`, and non-ball broadcasts.

---

## Phase 4: Predictions & Leaderboard

- **`server/services/predictions.js`**
  - `bucketForRuns(runs)` maps over runs (including extras) to `'0-5'`, `'6-10'`, or `'11+'`.
  - `scorePrediction(bucket, runs)` awards **10** points for exact match, **3** for neighbouring bucket, **0** otherwise.
  - `getPredictableOvers(matchDoc)` opens only the next over, and also opens the first over of the next innings/match when the current innings may soon end (`over >= 19`, `wickets >= 9`, or `remainingRuns <= 12`).
  - `placePrediction()` lets the **server** pick `cycle`, relies on the unique DB index to stop double predictions (`409`), and **re-checks `startedOver` right after insert** so a race condition cannot sneak in after the first ball starts (deletes and returns `409`).
  - `scoreOver()` scores completed/cut-short overs idempotently (`status: 'open'` guard so re-scoring changes nothing) and broadcasts the updated leaderboard on the bus.
  - `voidUnplayedOvers()` marks open predictions `void` (0 points) for overs that never started.

- **`server/routes/predictions.js`**
  - `POST /api/matches/:id/predictions` (auth required)
  - `GET /api/matches/:id/predictions/mine` (auth required — history + currently open overs)
  - `GET /api/matches/:id/leaderboard` (public — top 50 sorted by points, then exact hits)

- **`tests/unit/predictions.test.js` & `tests/contract/predictions.test.js`**
  Verifies bucket mapping, 10/3/0 scoring, locking rules, race-free `409` responses, duplicate `409`, idempotent re-scoring, voiding, and leaderboard broadcast.

---

## Phase 5: Fan Chat, Rate Limit & AI Moderation

- **`server/services/rateLimit.js`**
  A reusable sliding-window rate limiter. Used here for chat (`5` messages per `10s`) and reused in Phase 6 for Ask (`10` questions per minute).

- **`server/services/llm.js`**
  Single wrapper for Groq (primary) and Gemini (backup). Never throws into the live loop, enforces per-call timeouts, sets low reasoning effort where supported, and cools down a provider for 30 s if it returns HTTP `429`.

- **`server/services/moderation.js`**
  Multi-step safety pipeline:
  1. `normalizeText()` lowers case, decodes simple leetspeak (`1→i`, `0→o`, `@→a`, `$→s`), collapses repeated letters (`idiiiioooot → idiot`), and joins spaced-out letters (`i d i o t → idiot`).
  2. `checkWordList()` checks English, Hindi, and Hinglish abuse using **whole words** so innocent words like `classic` or `pass` are never falsely blocked.
  3. If the word list passes, asks the LLM `allow` or `block` (2.5 s timeout), treating the message strictly as data (anti-prompt-injection), and caches verdicts. If AI is down, the word list result stands.

- **`server/services/chat.js` & `server/routes/chat.js`**
  - `GET /api/matches/:id/chat` — returns the last 50 messages (ascending).
  - `POST /api/matches/:id/chat` (auth required) — checks rate limit first (`429`), then moderation (`422`, never saved or broadcast), then saves plain text (7-day TTL) and broadcasts live on the bus.

- **`tests/unit/moderation.test.js` & `tests/contract/chat.test.js`**
  Tests sliding window, leetspeak/spaced/Hinglish detection, false-positive safety (`classic`, `pass`), mocked LLM caching & fallback, `422` blocking, and `429` on the 6th message.

---

## Phase 6: AI Commentary & Grounded "Ask the Match"

- **`server/services/commentary.js`**
  - Generates one line of commentary for every ball **without ever slowing down the live feed**.
  - Cache key is `outcome|batter|bowler` (or `outcome|bowler` for wides and no-balls).
  - On a cache miss, it immediately attaches a crisp template line and queues the miss for a background batch flush (every 10 s, only while WebSocket clients are connected).
  - `validateCommentaryLine()` rejects any AI line over 100 chars, mentioning another player's name, or containing any number not supported by that ball's facts.
  - Validated lines are saved to `CommentaryCache` + `Ball`, updated in `ballStore`, and broadcast as `{ type: "commentary", ballSeq, text }`.

- **`scripts/warm-commentary.js`**
  `npm run warm` pre-generates commentary lines in batches of 40 per LLM request, validates every line, skips keys already in MongoDB (resumable), and paces requests to stay under free tier limits.

- **`server/services/ask.js` & `server/routes/ask.js`**
  **How we stop the AI from inventing stats:** the AI *never* generates a number or final answer.
  1. First, fast keyword rules (`classifyByRules`) detect one of 18 intents (or immediately refuse predictions/opinions/other matches).
  2. Only if rules are unclear, the LLM classifies the question into strict JSON `{ intent, player, over }`, validated with `zod`.
  3. Our code computes EVERY number directly from the current cycle's stored `Ball` records (including explicit **tie** handling).
  4. Polite refusal if unsupported, unknown player, or off-topic.
  - Rate limited to `10` questions per minute per user (`429`).

- **`tests/unit/ai.test.js` & `tests/contract/ask.test.js`**
  Tests cache keys, commentary hallucination rejection, tied top scorers, exact stats, polite refusals (`"who will win the world cup?"`), and `429` rate limit.

---

## Phase 7: Full Dark-Stadium Match Centre UI

- **`app/globals.css`**
  Dark stadium theme variables (`#070d1f` navy background, `#0f172f` cards, emerald live accent, blue 4s, purple 6s, red wickets), subtle ambient glow, `animate-celebrate` pop animation, and `prefers-reduced-motion` support.

- **`lib/auth.js`**
  Stores JWT token & user in `localStorage` safely and wraps `fetch()` with `Authorization: Bearer <token>` in `apiFetch()`.

- **`app/login/page.js` & `app/signup/page.js`**
  Clean, accessible login and signup screens with labelled inputs, inline error alerts, and redirects back to the live match.

- **`components/Scoreboard.js`**
  Sticky scoreboard with `LIVE / RECONNECTING / OFFLINE` badge, `aria-live="polite"` score updates, target & RRR, striker/non-striker & bowler, `thisOver` chips, and brief celebration pills on `4`, `6`, and `W`.

- **`components/PredictPanel.js`**
  Three big bucket buttons (`0–5`, `6–10`, `11+`), early-opening over switcher, lock/picked states, and personal history with points.

- **`components/ChatPanel.js`**
  Plain-text chat bubbles, smart auto-scroll (stops scrolling if you scroll up), and clear inline messages for `422` (moderated) and `429` (rate limit).

- **`components/AskPanel.js`**
  Suggested question chips, grounded answer history, and accessible input.

- **`components/LeadersPanel.js`**
  Live ranked leaderboard updated over WebSockets, highlighting your own row with a `YOU` badge.

- **`components/AdminPanel.js`**
  Only rendered when `user.role === "admin"`, giving one-click `Next Ball`, `Force Wicket`, `Pause 30s`, and `Restart Match` buttons (enforced server-side as well).

- **`app/page.js`**
  Assembles the entire experience: **bottom tab bar on phones** (`Live`, `Predict`, `Chat`, `Ask`, `Leaders`) and **two-column layout on desktop** (ball feed left, tabbed panel right), with skeletons, empty states, and retryable error banners.

---

## Phase 8: Redis Pub/Sub Scaling & AI Innings Summary

- **`server/bus.js`**
  Now supports **both** modes with the exact same interface:
  - `REDIS_URL` empty → `createInMemoryBus()` (zero config, single instance).
  - `REDIS_URL` set → `createRedisBus(redisUrl)` using `ioredis` with separate `pub` and `sub` connections.
  - Leader lock uses Redis `SET key owner PX 8000 NX`, renewed and released via **atomic Lua scripts** so a follower can never accidentally delete the leader's lock.
  - This lets 2+ Render web services share every single ball, commentary, chat, leaderboard, and summary event in real time while only **one** instance runs the simulator!

- **`server/services/summary.js`**
  When an innings ends, our code computes exact innings facts (`runs`, `wickets`, `overs`, `fours`, `sixes`, `extras`, top batter, top bowler). The LLM writes exactly 3 highlights from those facts only. `validateSummaryHighlights()` rejects any invented number or wrong count and falls back to grounded template highlights. Saved to MongoDB (`Summary`) and exposed at `GET /api/matches/:id/summary`.

- **`tests/unit/summary.test.js`**
  Tests fact computation, template fallback, and hallucinated number rejection.

---

## Phase 9: Bonus Features (Voice, PWA Offline & Wicket Push)

- **Voice "Ask the match" (`components/AskPanel.js`)**
  Uses browser `SpeechRecognition` / `webkitSpeechRecognition` (`lang="en-IN"`) to fill and submit questions by voice, plus an optional **"Speak answer"** toggle using `speechSynthesis`. Gracefully falls back with a helpful note if unsupported or mic permission is denied.

- **PWA Offline Scorecard (`public/manifest.json`, `public/icon-192.png`, `public/icon-512.png`, `public/sw.js`)**
  - Service worker uses **network-first with cache fallback** for navigation pages and `GET /api/matches/demo`.
  - Caches static assets (`/_next/static/`, icons, manifest).
  - **Never** caches `POST` requests or private/auth endpoints (`/api/auth`, `/predictions`, `/chat`, `/ask`, `/push`).
  - Registered only in production via `components/PwaManager.js`, which also displays `"Offline, last updated HH:MM"` when offline.

- **Wicket Push Notifications (`server/services/push.js`, `server/routes/push.js`, `components/PwaManager.js`)**
  - Uses `web-push` with VAPID keys from `.env` (cleanly disabled if keys aren't set).
  - Leader sends wicket alerts in the background, throttled to **at most once every 60 seconds**.
  - Automatically deletes dead subscriptions returning HTTP `404` or `410`.
  - UI only requests notification permission on explicit button click (**"Alert me on wickets"**) and notes that iPhone requires **Add to Home Screen**.

