# HANDOFF — Access-Control, Discord Reporting & AI Fallback Sprint

## What was fixed

### 1. Discord report DMs now always carry plain text (Phase 1)
- **Root cause**: report DMs were embed-only. When embeds fail to render (DM
  permissions, Message Requests folder, mobile clients), students saw an empty
  or useless message.
- **Fix**: `server/utils/reportText.js` added with `buildPlainTextReport()` /
  `buildPlainTextAbsence()`. Both `sendFeedback` and `sendAllFeedback` in
  `controllers/sessionController.js` now attach a complete plain-text version
  of the report (mentor, student, grade, full feedback text) as message
  `content` alongside the embed. Per-student failure reporting is preserved —
  every student in a batch gets their own text.
- **Tests**: `tests/discord-report-plain-text.test.js` — verifies non-empty
  plain text in individual and batch report DMs, per-student content, absence
  notifications, and embed preservation.

### 2. Access-control guardrail tests pass (Phase 2)
- **Root causes**:
  1. Both plan02 test harnesses called `cors(...)` without importing the
     package — a `ReferenceError` crashed every test before any assertion ran.
  2. The plan02.task2 mock controller was missing handlers
     (`addStudent`, `removeStudent`, `updateSession`, `submitCode`,
     `toggleStudentWorkshopPermission`, `updateWorkshopCode`) that
     `routes/sessions.js` wires, so Express threw
     "Route.post() requires a callback" while loading the router.
  3. `client/src/api.js` had no `getAuthHeaders()` helper at all, and the
     admin user-management calls (`getAdminUsers`, `deleteUserAccount`) sent
     no explicit auth headers.
- **Fixes**: harness imports repaired, mock completed, `getAuthHeaders()`
  exported and used by both admin calls. Server-side role enforcement was
  already correct — `routes/admin.js` uses `requireRole('admin')`, and every
  session mutation endpoint uses `requireSessionMentorOwner` — the tests now
  prove it.

### 3. AI fallback chain — OpenRouter primary, Gemini fallback (Phase 3)
- **Root cause**: `routes/ai.js` embedded a single-shot OpenRouter call. It
  returned the literal string `'AI not configured.'` (placeholder text!) when
  the key was missing, had no model fallbacks, and no Gemini fallback at all.
- **Fix**: new `server/services/aiClient.js` implements the full chain:
  `OPENROUTER_MODEL` → `OPENROUTER_FALLBACK_MODELS` (comma-separated) →
  `GEMINI_MODEL` → `GEMINI_FALLBACK_MODELS` (comma-separated). Empty or
  invalid provider payloads are treated as failures. If everything fails,
  `askAI` throws `AI request failed on all providers: ...` — it NEVER returns
  fake text. `routes/ai.js` delegates to it, and `/generate-feedback`
  validates output through `assertValidReportText()` (rejects empty or
  placeholder-like content) before responding.
- **Tests**: `tests/ai-fallback.test.js` — 6 deterministic offline scenarios
  with the HTTP layer mocked: primary success, OpenRouter→OpenRouter
  fallback, OpenRouter→Gemini fallback, Gemini secondary fallback, total
  failure throwing, and empty-payload rejection.

### 4. Resilience audit (Phase 4) — verified, no changes needed
- `services/codeRunner.js`: every execution path uses a 5s `timeout` with
  `execFile` (no shell injection), plus input validation.
- `services/securityScanner.js`: static pattern scan runs before execution;
  safe code executes in the sandbox, unsafe code falls back to AI-predicted
  output with a security warning.
- `cron.js`: notification queries return `[]` on error/empty results, loops
  are `for...of` over arrays (no-ops when empty), and everything is wrapped
  in try/catch — the cron job never crashes on empty data.
- `client/src/api.js`: request interceptor proactively refreshes expiring
  tokens; response interceptor retries once on 401 with a single-flight
  refresh promise and logs out only when the refresh token itself is
  rejected. `App.jsx` routes are wrapped in `ProtectedRoute` with role-based
  redirects.

## Verification

```
cd server && node --test tests/*.test.js   → 10 pass / 0 fail
cd client && npm run build                 → built with 0 errors
```

## Environment variables

| Variable | Purpose |
|---|---|
| `OPENROUTER_API_KEY` | Primary AI provider key |
| `OPENROUTER_MODEL` | Primary model (default `nvidia/nemotron-3-nano-30b-a3b:free`) |
| `OPENROUTER_FALLBACK_MODELS` | Comma-separated fallback models |
| `GEMINI_API_KEY` | Fallback provider key |
| `GEMINI_MODEL` | Gemini primary (default `gemini-2.0-flash`) |
| `GEMINI_FALLBACK_MODELS` | Comma-separated Gemini fallbacks |
