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

## Follow-up hardening round (same sprint, continued)

### Critical production-boot crash fixed
- **Root cause**: `uuid@13` is ESM-only — `require('uuid')` throws
  `ERR_REQUIRE_ESM` in CommonJS, so the entire Express server crashed at
  boot in production. Unit tests never caught it because they mock the model
  layer.
- **Fix**: replaced with Node's native `crypto.randomUUID` across all models
  and `authController`; dropped the dependency. Added
  `tests/server-boot.smoke.test.js` — spawns the real entrypoint and asserts
  it reaches steady state.

### Authorization holes closed
- `GET/DELETE /api/users/admin*` were open to ANY authenticated token
  (comment in code even admitted it) — now `requireRole('admin')`.
- `DELETE /api/sessions/:sessionId/students/:studentId` (removeStudent) had
  NO ownership check — any user could remove students from any session.
- `POST .../submit-code` and `PUT /:id/workshop-code` had no membership
  check — now `requireSessionMemberOrMentor`.
- `GET /api/sessions/:id` was world-readable — now member-or-mentor only.
- Write endpoints on `/api/students`, `/api/questions`,
  `/api/announcements`, `/api/majors` now require mentor or admin role via
  new `requireAnyRole` helper.
- 4 AI endpoints (`/generate-practice`, `/evaluate-practice`,
  `/chat-tutor`, `/generate-feedback`) had NO auth middleware at all —
  unauthenticated AI cost abuse. Now protected.
- Added `tests/authz-middleware.test.js` exercising the REAL middleware
  logic: mentor ownership, student membership via case-insensitive discord
  matching, non-member 403s, 404 for missing sessions, self-only chat
  access for students.

### Rate limiting
- `express-rate-limit` on `/api/auth/login`, `/register` (30/15min) and
  password-reset endpoints (10/15min) — brute-force protection.

### Validation
- Registration now enforces password min length 8 and username 3-32 chars.

### Coverage
- `tests/code-execution.test.js` — scanner blocks dangerous imports,
  sandbox executes python+javascript, infinite loops killed by the 5s
  timeout, temp files cleaned up, errors captured.

Full suite: **13 test files, 0 failures** · client build green.

## Hardening rounds 3-5 (continued autonomous sprint)

### Round 3 — AI abuse controls & validation
- Per-user rate limiting on all 6 AI endpoints (120 req/15min, keyed by user id)
- Grade validation (integer 1-5), question counts non-negative, groupName bounded, students array type-checked
- Password change/reset now revoke ALL refresh tokens for the user (previously sessions survived password rotation)
- Avatar upload validated: data:image or http(s) only, ~2MB cap (was arbitrary 50MB base64 into the DB)

### Round 4 — Sandbox & container hardening
- Scanner now blocks dunder escape hatches (`__builtins__`, `__class__`, `__subclasses__`, `__globals__`, etc.) —
  `__builtins__["open"]("/etc/passwd")` previously bypassed every import rule
- Dockerfile runs the app as an unprivileged user (was root) — contains scanner-bypass blast radius
- Startup sweep of stale sandbox execution dirs (age-based, parallel-test safe)
- Known residual risk: regex-based scanning cannot be perfect sandboxing; the non-root container
  user + minimal process env + 5s timeout are the real containment layers. Documented, accepted.

### Round 5 — Cross-tenant ownership holes
- Question sets: update/delete filtered by mentorId (any mentor could edit/delete others' sets)
- Students roster: ownership-enforcing update/delete variants, bulk delete scoped, mass-assignment whitelist
- Self-only code submission: students can't write into another student's submission record
- Public DM-triggering endpoints (/register, /verify) rate-limited — they were a free Discord spam relay
- Verification codes: 5-attempt cap per code

## Round 6 — dependency audit, password-hash leak, circular require, auth tests

- `npm audit fix` on both packages: server 27 → 3 moderate vulns, client → 0.
- `/api/users/admin` no longer returns password hashes (stripped server-side even for admins).
- **Critical architecture fix**: `authController` circularly required `../index` for the
  verification-code map while `routes/register.js`/`routes/verify.js` used
  `utils/verificationStore` — two disjoint stores. Depending on module load order,
  Discord verification codes could land in a store the verify endpoint never reads.
  Unified on `utils/verificationStore`; `index.js` re-exports it for compat.
- Question set update/delete now return 404 (not 500/false success) when the set is
  missing or owned by another mentor.
- New `tests/auth-flow.integration.test.js` — 6 tests over the refresh-token lifecycle:
  rotation, reuse detection with family-wide revocation, expiry, orphan tokens.
- Added GitHub Actions CI: server test suite + client production build on every push/PR.

## Round 7 — admin auth redesign, join enforcement, discordId lock

- **Critical**: admin password was a `VITE_` env var compiled into the public client
  bundle — full admin access was extractable by anyone. Replaced with server-verified
  `POST /api/auth/admin-login` (timing-safe, server-only `ADMIN_PASSWORD`) issuing an
  8h admin JWT; the `x-admin-password` bypass header is removed entirely.
  **Deployment note**: set `ADMIN_PASSWORD` on the server; the old shared password
  must be considered compromised and rotated.
- **Critical**: `/api/auth/register` required no proof of Discord ownership — anyone
  could register as any guild member (incl. mentors) and inherit their role. Verify
  flow now leaves a 15-minute proof entry consumed by registration.
- Students can no longer edit their `discordId` in profile settings (identity anchor).
- Session join enforces listing rules server-side: no completed sessions, major must match.
- Workshop permission discord matching is case-insensitive (was case-sensitive).
- Student roster list endpoint restricted to mentor/admin.
- Admins can no longer delete their own account.
- Regression tests added for the registration proof requirement (3 cases).
- Landing page: how-it-works section, entrance animations. Workshop polling pauses
  in background tabs.

## Round 8 — privacy, CI live, schema completion, resilience

- **Privacy**: student-facing session payloads no longer expose other students'
  grades, notes, feedback or submissions (both `/api/sessions` list and
  `/api/sessions/:id`). Teammate names/discords remain for collaboration.
  `/api/sessions/joinable` now returns metadata only — no rosters at all.
  Regression tests assert both the strip and the mentor's full visibility.
- **CI is live and green** on the fork: runs on every branch push. Fixed
  `npm install` producing a broken module tree in CI by switching to `npm ci`.
- Schema completed: all columns the code uses (users/students/questions/sessions),
  workshop_data jsonb, scheduled_date, announcements + recipients, majors,
  hot-path indexes.
- Server: process-level crash handlers; Docker uses `npm ci --omit=dev`.
- 52 internal-error leaks (`err.message` in 500 responses) replaced with generic
  messages; 47 silent catch blocks now log server-side.
- DEPLOYMENT.md: full Render+Vercel+Supabase guide for a fresh instance.

