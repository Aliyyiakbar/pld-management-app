# Deployment Guide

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
