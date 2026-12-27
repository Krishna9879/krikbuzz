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

