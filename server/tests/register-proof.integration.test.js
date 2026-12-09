// Regression test for the registration auth bypass: /api/auth/register must
// reject users who never completed Discord DM verification.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key-for-register';

function buildApp({ users = new Map(), verifications }) {
    // fresh module state per harness
    for (const p of ['../controllers/authController.js', '../models/userModel.js', '../models/db.js', '../utils/verificationStore.js']) {
        try { delete require.cache[require.resolve(p)]; } catch { /* not cached */ }
    }

    // in-memory verification store injected before controller loads
    const storePath = require.resolve('../utils/verificationStore.js');
    require.cache[storePath] = { id: storePath, filename: storePath, loaded: true, exports: verifications };

    // mock db (supabase) for user lookups done inside register
    const dbPath = require.resolve('../models/db.js');
    require.cache[dbPath] = {
        id: dbPath, filename: dbPath, loaded: true,
        exports: {
            supabase: {
                from: () => ({
                    select: () => ({ eq: () => ({ single: async () => ({ data: null, error: { message: 'nf' } }) }) }),
                    update: () => ({ eq: () => ({ then: async () => ({}) }) })
                })
            }
        }
    };

    // mock userModel: no existing users
    const umPath = require.resolve('../models/userModel.js');
    require.cache[umPath] = {
        id: umPath, filename: umPath, loaded: true,
        exports: {
            findUserByUsername: async (u) => users.get(u) || null,
            findUserByDiscordId: async () => null,
            findUserById: async () => null,
            createUser: async () => ({ id: 'new' }),
            updateUserProfile: async () => ({})
        }
    };

    const authController = require('../controllers/authController.js');
    const app = express();
    app.use(express.json());
    // simulate a ready discord client that finds the member
    app.use((req, res, next) => {
        req.discordClient = {
            isReady: () => true,
            guilds: {
                cache: {
                    get: () => ({
                        members: {
                            fetch: async () => {
                                const arr = [{ user: { username: 'targetuser' }, roles: { cache: new Map() } }];
                                arr.find = Array.prototype.find.bind(arr);
                                return arr;
                            }
                        }
                    })
                }
            }
        };
        next();
    });
    app.post('/api/auth/register', authController.register);
    return app;
}

async function call(app, body) {
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    try {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        return { status: res.status, json: await res.json().catch(() => null) };
    } finally {
        server.close();
    }
}

const validBody = { username: 'newuser', password: 'password123', discordId: 'targetuser', firstName: 'A', lastName: 'B' };

test('register without verification proof is rejected with 403', async () => {
    const app = buildApp({ verifications: {} });
    const res = await call(app, validBody);
    assert.equal(res.status, 403);
    assert.match(res.json.error, /not verified/i);
});

test('register with expired proof is rejected', async () => {
    const app = buildApp({
        verifications: { targetuser: { verified: true, expiresAt: Date.now() - 1000 } }
    });
    const res = await call(app, validBody);
    assert.equal(res.status, 403);
});

test('register with password-reset-type entry is rejected', async () => {
    const app = buildApp({
        verifications: { targetuser: { verified: true, type: 'password_reset', expiresAt: Date.now() + 60000 } }
    });
    const res = await call(app, validBody);
    assert.equal(res.status, 403);
});
