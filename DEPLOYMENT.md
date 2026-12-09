# Deployment Guide

## Pre-flight: accounts you need first

### 1. Supabase (database — free tier is fine)
1. supabase.com → New project → save the database password
2. Project Settings → API → copy `Project URL` (= `SUPABASE_URL`) and `service_role` key (= `SUPABASE_KEY`)
   - use the **service_role** key, not anon — the server needs full table access
   - keep it server-side only; never put it in the client or VITE_* vars
3. SQL Editor → paste `server/supabase_schema.sql` → Run

### 2. Discord bot (DMs, verification codes, reminders)
1. discord.com/developers/applications → New Application → Bot → Reset Token → copy (= `DISCORD_TOKEN`)
2. Enable **Message Content Intent** and **Server Members Intent** under Bot → Privileged Gateway Intents
3. OAuth2 → URL Generator → scope `bot`, permissions: Send Messages, Read Messages, Manage Roles (for verification)
4. Invite it to your server with the generated URL
5. `DISCORD_GUILD_ID` = right-click your server → Copy Server ID (needs Discord developer mode on)
6. Role IDs likewise: right-click role in Server Settings → Roles

### 3. Discord OAuth (login with Discord)
Same application → OAuth2 → copy Client ID / Secret, add redirect
`https://<your-backend>/api/auth/discord/callback` (= `REDIRECT_URI`)

### 4. AI keys (at least one)
- OpenRouter: openrouter.ai/keys → `OPENROUTER_API_KEY` (free models work)
- Gemini: aistudio.google.com/apikey → `GEMINI_API_KEY` (needed for SmartMic transcription)

### Security notes
- `JWT_SECRET`: generate with `openssl rand -hex 32`
- `ADMIN_PASSWORD`: fresh, unique — the old VITE_-prefixed password shipped inside the
  public client bundle and must be considered compromised
- In Supabase you can enable RLS on all tables — the server-side service key bypasses it,
  and it blocks anon-key access entirely (recommended once everything works)

---

## Option A — single container (simplest)

The root `Dockerfile` builds the client and serves everything from one Node process —
one Render web service, no Vercel needed:

```bash
docker build -t pld .
docker run -p 5000:5000 \
  -e SUPABASE_URL=... -e SUPABASE_KEY=... \
  -e JWT_SECRET=... -e ADMIN_PASSWORD=... \
  -e DISCORD_TOKEN=... \
  pld
```

On Render: New Web Service → Docker → point at the repo root. Set the env vars in the
dashboard. The client is built inside the image and served at `/`.

Zero-config demo (in-memory data, no Supabase): `docker run -p 5000:5000 -e PLD_DEMO_MODE=1 pld`

## Option B — split deployment (Render API + Vercel client)

## Backend (Render)

1. Create a new **Web Service** on Render pointed at this repo.
2. Set the root directory to `server` and use the Docker environment — the
   included `server/Dockerfile` installs Python, GCC, JDK 17 and .NET 8 for the
   sandboxed code runner, and runs as a non-root user.
3. Environment variables (see `server/.env.example`):
   - `JWT_SECRET` — long random string, required or the server refuses to boot
   - `SUPABASE_URL`, `SUPABASE_KEY` — from your Supabase project settings
   - `DISCORD_TOKEN`, `DISCORD_GUILD_ID`, `DISCORD_STUDENT_ROLE_ID`, `DISCORD_MENTOR_ROLE_ID` — Discord bot + server config
   - `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `REDIRECT_URI` — Discord OAuth app
   - `ADMIN_PASSWORD` — server-only admin panel password (never reuse the old
     VITE_-prefixed one; treat it as compromised)
   - `OPENROUTER_API_KEY` (+ optional `OPENROUTER_MODEL`, `OPENROUTER_FALLBACK_MODELS`)
   - `GEMINI_API_KEY` (+ optional `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`)
   - `FRONTEND_URL` — your Vercel frontend URL (CORS allowlist)
   - `NODE_ENV=production`
4. Health check path: `/api/health`.

## Database (Supabase)

Run `server/supabase_schema.sql` in the Supabase SQL editor once.

## Frontend (Vercel)

1. Import the repo with root directory `client`.
2. Update `client/vercel.json`: point the `/api/*`, `/register` and `/verify`
   rewrites at your Render backend URL.
3. Build command `npm run build`, output `dist` (Vite defaults are detected).

## Post-deploy smoke test

- `curl https://<backend>/api/health` → ok
- Register a fresh account end-to-end (Discord DM code must arrive)
- Log into `/admin-login` with `ADMIN_PASSWORD`
