# Krikbuzz Live: Build Plan for Antigravity

Deadline: **Sunday 27 Dec 2026, 11:59 PM IST**. Aim to submit by **8:30 PM**.
Budget: **zero**. No paid service and no card.

---

## 0. Rules for the coding agent

1. Read this whole file first. Build **one phase at a time**, in order.
2. After each phase: run `npm test` and `npm run build`, fix every error, commit with a clear message, then **stop and wait** for me.
3. Never delete, skip or weaken a test to make it pass.
4. Never put secrets in code or Git. Use `.env`, and keep `.env.example` updated.
5. Use current stable package versions. Check official docs instead of guessing an API.
6. Keep code simple and small. Plain JavaScript (ES modules), no TypeScript.
7. After each phase, add to `docs/EXPLAIN.md` a very simple explanation of each new file and why it exists. I will be interviewed on this code.
8. Keep `PROGRESS.md` (done, next, known problems), so a new chat can continue.
9. Never claim something works unless you ran it. Say what you could not test.

---

## 1. What we are building

A mobile-first live cricket match centre. A demo match (id `demo`) is simulated forever. Fans watch ball by ball, predict the runs in the next over, climb a leaderboard, chat, and ask questions about the match. AI writes commentary, moderates chat, understands questions and summarises innings.

Use only fictional team and player names.

## 2. Stack

- Next.js (App Router) + React + Tailwind CSS: screens only
- One custom Node server: Express (all `/api`) + `ws` (`/ws`) + Next.js handler, same port, same URL
- MongoDB Atlas free cluster + Mongoose
- Redis (Render Key Value, free) through `ioredis`: pub/sub, simulator lock, rate limits. Optional: if `REDIS_URL` is empty, use an in-memory version with the same interface
- `jsonwebtoken`, `bcrypt` (cost 10, async), `zod`, `web-push`, `dotenv`
- AI: Groq first, Gemini as backup, template text if both fail
- Tests: Vitest, Supertest, `mongodb-memory-server`
- Host: Render free web service. Node 22 LTS

**Do not use** Socket.IO, Vercel, NextAuth, Next.js API routes, or any paid service.

## 3. Folders

```
server/   index.js  config.js  db.js  bus.js  ws.js
          models/  routes/  middleware/
          engine/   rules.js  simulator.js  state.js
          services/ predictions.js chat.js moderation.js ask.js
                    commentary.js summary.js push.js llm.js
app/      Next.js pages
components/  lib/  public/ (manifest, sw.js, icons)
scripts/  warm-commentary.js  load-test.js
tests/    unit/  contract/
docs/     EXPLAIN.md  ARCHITECTURE.md
```

`package.json`: `"type": "module"`, scripts `dev` (node server/index.js), `build` (next build), `start` (NODE_ENV=production node server/index.js), `test` (vitest run), `warm`, `loadtest`.

Server notes: apply `express.json({limit:'10kb'})` to `/api` only. Handle the HTTP `upgrade` event: pathname `/ws` goes to `ws`; everything else goes to Next's upgrade handler. All other requests go to Next's request handler. Unknown `/api/*` returns JSON 404. One central error handler; never leak stack traces.

## 4. Environment variables

`PORT, MONGODB_URI, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, REDIS_URL, GROQ_API_KEY, GROQ_MODEL (default openai/gpt-oss-20b), GEMINI_API_KEY, GEMINI_MODEL (copy a current Flash-Lite id from Google AI Studio), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, BALL_INTERVAL_MS=2500, KEEP_MATCHES=20`

Fail at startup with a clear message if `MONGODB_URI` or `JWT_SECRET` is missing. Missing AI or push keys must only switch off that feature.

## 5. Data model

- **users**: name, email (unique, lowercase), passwordHash, role `fan|admin`
- **matches**: matchId, cycle, snapshot (score etc.), startedOver
- **balls**: matchId, seq, cycle, innings, over, ball, batter, nonStriker, bowler, runsOffBat, extraType, extraRuns, totalRuns, legal, wicket `{kind, playerOut}|null`, scoreAfter, commentary, createdAt. **Unique (matchId, seq)**
- **predictions**: matchId, cycle, innings, over, userId, bucket, points, status `open|scored|void`. **Unique (matchId, cycle, innings, over, userId)**
- **chatMessages**: matchId, userId, name, text, createdAt (TTL 7 days)
- **commentaryCache**: key (unique), text
- **summaries**: matchId, cycle, innings, highlights[3]
- **pushSubscriptions**: userId, endpoint (unique), keys

## 6. Cricket engine (pure functions, fully unit tested)

- T20, two innings, 10 wickets, 120 legal balls. Innings 2 also ends when the target is reached.
- `over` is **1-based** (1 to 20). Display overs as completed.balls, e.g. `11.3`.
- Wide and no-ball: 1 penalty run, not a legal ball. No-ball can also have runs off the bat.
- Byes and leg byes: legal ball, count for the team, not for the batter or the bowler.
- Strike swaps on odd runs run (bat, bye, leg bye) and at the end of an over.
- A new batter takes the dismissed batter's end. Wicket kinds: bowled, caught, lbw, run out (0 runs). No wickets on wides or no-balls.
- 5 bowlers per side, max 4 overs each, never two overs in a row.
- Run rate = runs × 6 / legal balls, 2 decimals, 0 if no balls.

## 7. Simulator

- One ball every `BALL_INTERVAL_MS` (must stay under 3000). No pause between overs, innings or matches.
- `seq` only increases, forever. A new match increments `cycle` and resets the score, never `seq`.
- Only one simulator may run: Redis lock `SET NX PX 8000`, renewed every 2 s. Without Redis this process is the leader. Release on SIGTERM.
- On start, rebuild state by replaying stored balls of the current cycle, so a restart resumes correctly. On a duplicate-seq error, reload state instead of crashing.
- Keep the last `KEEP_MATCHES` cycles of balls; delete older balls at the start of a new cycle. Never delete predictions.
- A loop error must be logged and must not stop the loop.

## 8. Realtime (20 points, get this perfect)

- Every instance keeps all retained balls **in memory** (loaded at boot, appended from the bus). Replay and `/balls` read from memory, not the database.
- Flow: leader saves ball → publishes on the bus → every instance serialises **once** and sends to its own clients of that match.
- `/ws?matchId=demo&since=<seq>`: add the client to the room, send all balls with seq > since in order, then live ones, with no gap, duplicate or reorder. Make replay plus join synchronous, or buffer live balls until replay ends. No `since` means live only.
- Ball message is flat JSON: `{"type":"ball","seq":51,"matchId":"demo",...all ball fields,"scoreAfter":{...},"ts":<ms>}`
- Other types: `commentary` (uses `ballSeq`, not `seq`), `chat`, `leaderboard`, `summary`.
- `perMessageDeflate: false`, `maxPayload` 4 KB, ping every 25 s and terminate dead sockets, terminate if `bufferedAmount` > 1 MB.
- Unknown matchId: close with code 4004.
- Client hook: remember lastSeq, ignore seq ≤ lastSeq, reconnect with `since=lastSeq` if a number is skipped. Reconnect with exponential backoff plus random jitter (max 10 s), and immediately on `online` or when the tab becomes visible.

## 9. API

| Method and path | Auth | Notes |
|---|---|---|
| GET `/api/health` | no | exactly `{"status":"ok"}` |
| POST `/api/auth/signup` | no | `{email,password,name}` → `{token,user}`. Always role fan. Duplicate 409. Password min 6 |
| POST `/api/auth/login` | no | `{email,password}` → `{token,user}`. Wrong 401 |
| GET `/api/matches` | no | `{matches:[...]}` |
| GET `/api/matches/:id` | no | scoreboard, batters, bowler, this over, last 30 balls, lastSeq |
| GET `/api/matches/:id/balls?since=` | no | `{balls:[...]}` every retained ball after seq, ascending |
| POST `/api/matches/:id/predictions` | yes | `{innings,over,bucket}` |
| GET `/api/matches/:id/predictions/mine` | yes | my history |
| GET `/api/matches/:id/leaderboard` | no | top 50: rank, name, points, correct |
| GET `/api/matches/:id/chat` | no | last 50 |
| POST `/api/matches/:id/chat` | yes | `{text}` 1 to 200 chars |
| POST `/api/matches/:id/ask` | yes | `{question}` → `{answer}` |
| GET `/api/matches/:id/summary` | no | latest innings summaries |
| POST `/api/matches/:id/simulate` | admin | `{action:'step'\|'wicket'\|'restart'\|'pause'}` |
| GET `/api/push/public-key`, POST/DELETE `/api/push/subscribe` | POST/DELETE yes | bonus |

Status codes: 400 bad input, 401 no or bad token, 403 not admin, 404, 409 conflict, 422 abusive chat, 429 rate limit. `Authorization: Bearer <token>`, JWT 7 days. Create the admin from env at startup. Empty simulate body means `step`. `pause` auto-resumes after 30 s. On a follower instance, forward admin commands to the leader over the bus.

## 10. Predictions

- Only the **next** over can be predicted. The first over of the following innings (or match) also opens when the innings may soon end: over ≥ 19, or 9 wickets down, or 12 or fewer runs needed.
- The server decides `cycle`. An over is **locked the moment its first delivery is created**. Set `startedOver` in the database before publishing that ball. After inserting a prediction, re-check the lock and delete it with 409 if the over started meanwhile.
- One per fan per over (unique index) → 409.
- Over runs include all extras. Buckets `0-5`, `6-10`, `11+`. Exact = 10, neighbouring bucket = 3, else 0.
- Score when the over ends, including an over cut short by the innings ending. An over that never happens becomes `void`. Scoring twice must change nothing.
- After scoring, broadcast the leaderboard.

## 11. Chat and moderation

1. Check rate limit first: 5 messages per 10 s per user (sliding window) → 429.
2. Normalise text (case, repeated letters, spacing tricks, simple leetspeak) and check a word list of English, Hindi and Hinglish abuse. Avoid blocking normal words that merely contain a bad substring.
3. If it passes, ask the LLM `allow` or `block`, timeout 2.5 s, treating the message as data, not instructions. Cache verdicts.
4. Blocked → 422 with a friendly message; never saved or broadcast.
5. If the AI is down, the word list still applies.

Render chat as plain text only.

## 12. AI

**LLM wrapper (`llm.js`)**: Groq, then Gemini; 4 s timeout; on 429 cool that provider down; low reasoning effort where supported; return null on failure, never throw into the live loop.

**Commentary** (one line for every ball, never delays the ball):
- Cache key: outcome + batter + bowler (wides and no-balls: outcome + bowler).
- The prompt gets only those ball facts. Ask for JSON, max 100 characters per line. Reject lines containing other players' names or unsupported numbers.
- `npm run warm` pre-generates all keys, 40 per request, paced to stay under free limits, resumable, skipping existing keys.
- On each ball use the cached line. On a miss, attach a template line, then fetch AI lines for queued misses in a batch at most every 10 s, only while someone is connected. Send the `commentary` message and save it on the ball.

**Ask the match** (the AI never produces a number):
- Intents: score, run_rate, overs, wickets, target, top_scorer, top_wicket_taker, player_runs, player_strike_rate, bowler_figures, fours, sixes, extras, last_wicket, runs_in_over, current_batters, current_bowler, unsupported.
- First try keyword rules. Only if unclear, ask the LLM for `{intent, player, over}` and validate with zod.
- Code computes the answer from the current match's stored balls and fills a sentence template.
- Unknown player, no data yet, opinions, predictions, other matches, or off-topic → politely say the match data cannot answer that.
- Handle ties. Limit 10 questions per minute per user.

**Innings summary**: when an innings ends, code computes the facts; the LLM writes exactly 3 highlights from those facts only; reject any number not in the facts; template fallback. Run it in the background.

## 13. Screens (make it look excellent)

Dark stadium theme: deep navy background, bright green accent, red for wickets, purple for sixes, blue for fours. Large clear numbers, rounded cards, smooth but light animations.

- Sticky scoreboard: teams, score/wickets, overs, run rate, target and required rate, LIVE / Reconnecting badge
- This-over chips, current batters and bowler
- Bottom tabs on phones: **Live, Predict, Chat, Ask, Leaders**; two columns on desktop
- Live: ball feed, newest first, with commentary; a short celebration on 4, 6 and wicket; show only the latest 60 items
- Predict: three big buttons, lock state, my pick, result and points
- Chat: bubbles, stays at bottom unless the user scrolled up, clear messages for 422 and 429
- Ask: suggested question chips, answer history, mic button
- Leaders: rank list, highlight me
- Sign up and log in pages; logged-out users can watch, and actions ask them to log in
- Admin panel visible to admin only

Every screen needs **loading** (skeletons), **empty** and **error with retry** states.
Accessibility: semantic HTML, labelled inputs, keyboard-usable tabs with visible focus, `aria-live="polite"` for score changes, good contrast, never colour alone, respect reduced motion. Test at 360 px width with no sideways scroll. Add page title, description and Open Graph tags.

## 14. Bonus features (only after all mandatory ones work live)

1. **Voice Ask**: `SpeechRecognition` / `webkitSpeechRecognition`, `en-IN`; optional spoken answer. If unsupported or denied, show a message and keep typing available.
2. **PWA offline scorecard**: manifest, 192 and 512 px PNG icons, service worker. Network-first for pages and `GET /api/matches/demo` with cache fallback, cache static assets, never cache POSTs or private data. Show "Offline, last updated HH:MM". Register only in production.
3. **Wicket push notifications**: VAPID with `web-push`; an "Alert me on wickets" button (ask permission only on click) and an off button; send from the leader only, in the background, at most one per 60 s; delete subscriptions that return 404 or 410. Note on screen that iPhone needs Add to Home Screen.

## 15. Tests

- Unit: rules and strike rotation, over completion, buckets and points, ask answers and refusals, moderation, rate limiter, AI output validation
- Contract: every endpoint in section 9, status codes, fan cannot simulate, double and locked predictions, 6th chat gives 429, abuse gives 422, WebSocket replay order
- `npm run loadtest -- <url> 100`: 100 WebSocket clients for 60 s; report missed, duplicate and out-of-order balls, max delay between first and last client per ball; drop 20 clients and reconnect them with `since`. Pass = 0 missed, 0 duplicates, spread under 1 s
- Tests must not call real AI services

## 16. README

Live URL, demo fan and admin logins (throwaway passwords), setup steps, env table, architecture diagram, how reconnect works, how invented stats are prevented, what breaks first at 100,000 fans, assumptions (1-based overs, neighbouring bucket scores 3, old matches trimmed), known limits.

---

## 17. Phases

| # | Time (IST) | Build | Done when |
|---|---|---|---|
| 0 | by 9:00 | Skeleton, custom server, health, MongoDB, **deploy to Render** | live `/api/health` is ok |
| 1 | 9:00–10:00 | Engine, simulator, models | unit tests pass, balls saving |
| 2 | 10:00–11:00 | Auth, roles, match and balls API | contract tests pass |
| 3 | 11:00–12:30 | WebSocket, replay, basic live screen, load test, deploy | 100 clients pass on live link |
| 4 | 12:30–13:30 | Predictions, leaderboard | locking and scoring tests pass |
| 5 | 13:30–14:30 | Chat, rate limit, moderation | 429 and 422 work |
| 6 | 14:30–16:00 | Commentary, warm script, Ask | works with AI on and off |
| 7 | 16:00–17:15 | Full UI polish, states, accessibility, deploy | good on a real phone |
| 8 | 17:15–18:00 | Redis bus, lock, 2 instances, summary | both URLs show the same balls |
| 9 | 18:00–19:15 | Voice, PWA, push | each works live |
| 10 | 19:15–20:30 | Full tests, load test, README, submit | checklist below |

**If late:** finish phases 0 to 7 first. Then voice, summary, PWA. Skip push or 2 instances before risking anything mandatory.

## 18. Things I (the human) must do, all free

1. **GitHub**: create a repository.
2. **MongoDB Atlas**: Free cluster (Singapore), database user, Network Access `0.0.0.0/0` with a strong password, copy the connection string.
3. **Groq** and **Google AI Studio**: create one API key each.
4. **Render**: New Web Service from the repo, Free, Singapore. Build `npm ci --include=dev && npm run build`. Start `npm start`. Health check path `/api/health`. Add env vars.
5. **Render Key Value** (Free, Singapore): put its internal URL in `REDIS_URL`.
6. **UptimeRobot**: monitor `<url>/api/health` every 5 minutes.
7. Run `npm run warm` once, with the production `MONGODB_URI` in my local `.env`.
8. For 2 instances: a second Render web service from the same repo with the same env vars. Leave it without a monitor to save free hours, and open it a minute before showing it.
9. Do not leave load tests running; free bandwidth is limited.

## 19. Final checklist

- [ ] Health, signup, login work on the live link
- [ ] A new ball at least every 3 s, after a restart too
- [ ] Load test with 100 clients passes on the live link
- [ ] Turn phone data off and on: no ball missed
- [ ] Predict, lock, double prediction, points, leaderboard
- [ ] Chat: live, 6th message blocked, abuse blocked
- [ ] Ask: correct top scorer; refuses "who will win the world cup?"
- [ ] Commentary on every ball
- [ ] Fan cannot call simulate
- [ ] Voice, offline, push tried on a real phone
- [ ] No secrets in GitHub
- [ ] I can explain `docs/EXPLAIN.md` in my own words
