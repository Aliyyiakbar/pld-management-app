const express = require('express');
const { swaggerUi, swaggerSpec } = require("./swagger");
const cors = require('cors');
const cookieParser = require('cookie-parser');
const dotenv = require('dotenv');
const { Client, GatewayIntentBits, Partials } = require('discord.js');
const dns = require('node:dns');
const { assertJwtSecretOrThrow } = require('./utils/envValidation');
const { startCronJob } = require('./cron');

// Fix for Node.js 17+ on Render silently hanging on Discord IPv6 WebSockets
dns.setDefaultResultOrder('ipv4first');

const path = require('path');
dotenv.config({ path: path.join(__dirname, '.env') });
console.log('--- Startup Info ---');
console.log('PORT:', process.env.PORT);
console.log('--------------------');
assertJwtSecretOrThrow();

const app = express();
// Trust exactly one proxy hop (the Render/Railway load balancer) — enough for
// secure cookies and real client IPs, but clients can't trivially spoof
// X-Forwarded-For to bypass IP-based rate limiting (unlike 'true').
app.set('trust proxy', 1);

// Process-level resilience: a single unhandled rejection or sync throw inside
// a library must never take the whole API down silently.
process.on('unhandledRejection', (reason) => {
    console.error('[FATAL-ISH] Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (err) => {
    console.error('[FATAL] Uncaught exception:', err);
    // Give the log a moment to flush, then exit — the platform restarts us.
    setTimeout(() => process.exit(1), 300);
});
const PORT = process.env.PORT || 5000;

// Baseline security headers on every response
app.use((req, res, next) => {
    res.header('X-Content-Type-Options', 'nosniff');
    res.header('X-Frame-Options', 'DENY');
    res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.header('X-XSS-Protection', '0');
    next();
});

// Middleware
app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigins = [
        'http://localhost:5173',
        'http://localhost:5174',
        'http://127.0.0.1:5173',
        'http://127.0.0.1:5174',
        process.env.VITE_FRONTEND_URL,
        process.env.FRONTEND_URL
    ].filter(Boolean);

    if (process.env.NODE_ENV === 'production' && origin) {
        console.log(`[CORS DEBUG] Incoming Origin: ${origin}`);
    }

    if (origin) {
        if (allowedOrigins.includes(origin) || allowedOrigins.includes('*') || process.env.NODE_ENV !== 'production') {
            res.header('Access-Control-Allow-Origin', origin);
            res.header('Access-Control-Allow-Credentials', 'true');
        }
    } else if (process.env.NODE_ENV !== 'production') {
        // For tools like Postman or direct browser access without origin
        res.header('Access-Control-Allow-Origin', '*');
    }

    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept, Origin, Cookie');
    res.header('Access-Control-Expose-Headers', 'set-cookie');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }
    next();
});

app.use(cookieParser());
app.use(express.json({ limit: '5mb' }));

// Debug logging
app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url} Origin: ${req.headers.origin}`);
    next();
});

// Normalize double slashes in URL
app.use((req, res, next) => {
    const oldUrl = req.url;
    req.url = req.url.replace(/\/{2,}/g, '/');
    if (oldUrl !== req.url) {
        console.log(`[URL FIX] ${oldUrl} -> ${req.url}`);
    }
    next();
});

// Health Check
app.get('/api/health', (req, res) => {
    res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Public client config — no secrets, just feature flags the UI needs
// before login (e.g. demo-mode credential hint on the login page).
app.get('/api/config', (req, res) => {
    res.json({
        demoMode: process.env.PLD_DEMO_MODE === '1',
        demoCredentials: process.env.PLD_DEMO_MODE === '1'
            ? [
                { role: 'mentor', username: 'mentor', password: 'demo12345' },
                { role: 'student', username: 'student', password: 'demo12345' },
                { role: 'admin', username: 'admin', password: 'admin12345', note: 'at /admin-login' },
            ]
            : undefined,
    });
});

app.get('/ping', (req, res) => {
    res.send('I am awake!');
});

// Discord Bot Setup
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.GuildMembers
    ],
    partials: [Partials.Channel] // Required to receive DMs
});

client.on('debug', console.log);
client.on('error', console.error);
client.on('warn', console.warn);
client.on('clientReady', () => console.log('Client has emitted the ready event!'));

if (process.env.DISCORD_TOKEN) {
    const t = process.env.DISCORD_TOKEN;
    console.log(`[DISCORD] Connecting with token starting with ${t.substring(0, 5)}... length: ${t.length}`);

    console.log('[DIAGNOSTICS] Pinging Discord API natively to check for Render IP blocks...');
    fetch('https://discord.com/api/v10/gateway/bot', {
        headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` },
        signal: AbortSignal.timeout(10000)
    }).then(async res => {
        console.log(`[DIAGNOSTICS] SUCCESS! Status: ${res.status} ${res.statusText}`);
        const body = await res.text();
        console.log(`[DIAGNOSTICS] Body: ${body.substring(0, 150)}`);
    }).catch(err => {
        console.error('[DIAGNOSTICS] FAILED TO PING DISCORD:', err.message);
    });

    client.login(process.env.DISCORD_TOKEN).then(() => {
        console.log(`Logged in as ${client.user.tag}!`);
    }).catch(err => {
        console.error('Discord login failed:', err);
    });
} else {
    console.log('No DISCORD_TOKEN found in .env, skipping Discord login.');
}

// Make discord client available in routes
app.use((req, res, next) => {
    req.discordClient = client;
    next();
});

// Discord Verification Routes
app.use('/register', require('./routes/register'));
app.use('/verify', require('./routes/verify'));

// Routes
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/sessions', require('./routes/sessions'));
app.use('/api/students', require('./routes/students'));
app.use('/api/questions', require('./routes/questions'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/profile', require('./routes/profile'));
app.use('/api/users', require('./routes/users'));
app.use('/api/announcements', require('./routes/announcements'));
app.use('/api/majors', require('./routes/majors'));
app.use('/api/ai', require('./routes/ai'));


app.get('/', (req, res, next) => {
    // When a client build is present the SPA owns '/'; the JSON banner is API-only mode.
    const path = require('path');
    const fs = require('fs');
    const clientDist = process.env.PLD_CLIENT_DIST
        ? path.resolve(process.env.PLD_CLIENT_DIST)
        : path.join(__dirname, '..', 'client', 'dist');
    if (fs.existsSync(path.join(clientDist, 'index.html'))) return next();
    res.send('PLD Management API is running');
});

// Serve the built client from the same origin whenever the build exists —
// single-process deployments (one Docker container, one Render service) need
// no separate static host. The client calls relative /api paths.
// Must register before the API 404 catch-all.
{
    const path = require('path');
    const clientDist = process.env.PLD_CLIENT_DIST
        ? path.resolve(process.env.PLD_CLIENT_DIST)
        : path.join(__dirname, '..', 'client', 'dist');
    const fs = require('fs');
    if (fs.existsSync(path.join(clientDist, 'index.html'))) {
        app.use(express.static(clientDist));
        app.get('*', (req, res, next) => {
            if (req.path.startsWith('/api/')) return next();
            res.sendFile(path.join(clientDist, 'index.html'));
        });
        console.log('[STATIC] Serving client build from', clientDist);
    }
}

// JSON error responses for malformed request bodies and unhandled errors —
// without this express falls back to HTML error pages, inconsistent for an API.
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
        return res.status(400).json({ error: 'Malformed JSON in request body' });
    }
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ error: 'Request body too large' });
    }
    console.error('[ERROR] Unhandled:', err);
    res.status(err.status || 500).json({ error: 'Internal server error' });
});

// Catch-all 404 for debugging
app.use((req, res) => {
    console.warn(`[404] No route found for: ${req.method} ${req.originalUrl}`);
    res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
});



// Export the app so tests can boot the real server in-process;
// only listen when run directly (node index.js).
if (require.main === module) {
    // Background notification processor only runs in the real server process,
    // not when the app is imported in-process (tests).
    startCronJob(client);
    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
}

module.exports = app;
