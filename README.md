# PLD Management App

Platform for running Peer Learning Days: mentors run live small-group sessions, grade students, generate AI feedback and host collaborative coding workshops; students practice with an AI tutor, climb the leaderboard and get Discord notifications.

## Quick Demo (zero setup)

Run the full app locally without Supabase or any credentials:

```bash
cd server
PLD_DEMO_MODE=1 npm start          # Linux/macOS
set PLD_DEMO_MODE=1 && npm start   # Windows cmd
```

Then point the client at it and log in with **`mentor` / `demo12345`** (or `student` / `demo12345`).
Demo mode uses an in-memory database seeded with a sample mentor, student,
question set and active session — everything resets on restart.

## Stack

- **Frontend** (`client/`) — React 19 + Vite + Tailwind, deployed on Vercel
- **Backend** (`server/`) — Node.js 20 + Express (CommonJS), Docker on Render
- **Database** — Supabase (PostgreSQL), schema in `server/supabase_schema.sql`
- **Auth** — JWT access/refresh tokens with rotation + reuse detection, Discord OAuth2
- **AI** — OpenRouter primary (`OPENROUTER_MODEL` + fallbacks) → Gemini fallback; never returns placeholder text
- **Execution** — sandboxed code runner (5s timeout) behind a static security scanner
- **Notifications** — discord.js bot: session reminders + report DMs with plain-text fallback

## Development

```bash
# backend
cd server
cp .env.example .env   # fill in Supabase, Discord, JWT_SECRET, AI keys
npm install
npm start

# frontend
cd client
npm install
npm run dev
```

## Verification

```bash
cd server && node --test tests/*.test.js   # 0 failures required
cd client && npm run build                 # 0 errors required
```

## Docs

- `SPEC.md` — architecture and feature specification
- `HANDOFF.md` — security/reliability fix log


## Deployment notes

- Set `ADMIN_PASSWORD` on the server for the admin panel (`/admin-login`). The
  password is verified server-side and never ships in the client bundle. Any
  password previously used with `VITE_ADMIN_PASSWORD` must be considered
  compromised (it was visible in the public JS bundle) and rotated.
- `client/vercel.json` rewrites `/api/*` to the upstream backend
  (`pld-backend-dfcx.onrender.com`). Update the destination to your own Render
  backend URL when deploying a fork.
- Server env vars: see `server/.env.example` (includes OpenRouter/Gemini AI
  fallback chain configuration).
