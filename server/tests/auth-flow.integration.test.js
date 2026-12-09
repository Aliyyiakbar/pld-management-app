// Integration tests for the auth refresh-token lifecycle: rotation, expiry,
// reuse detection and family revocation — with the DB layer mocked in-memory.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key-for-auth-flow';

function buildHarness(db) {
    // db: { tokens: Map(token -> row), users: Map(id -> user) }
    const modelPath = require.resolve('../models/refreshTokenModel');
    // Replace the model module in require.cache BEFORE the controller loads it:
    // the controller destructures functions at import time, so post-hoc
    // monkey-patching would not be visible to it.
    require.cache[modelPath] = {
        id: modelPath, filename: modelPath, loaded: true,
        exports: {
            findRefreshToken: async (token) => db.tokens.get(token) || null,
            revokeRefreshToken: async (id) => {
                for (const row of db.tokens.values()) if (row.id === id) row.is_revoked = true;
            },
            revokeFamily: async (familyId) => {
                for (const row of db.tokens.values()) if (row.family_id === familyId) row.is_revoked = true;
            },
            createRefreshToken: async ({ userId, token, expiresAt, familyId }) => {
                const row = { id: 'id-' + token.slice(0, 6), user_id: userId, token, expires_at: expiresAt, family_id: familyId, is_revoked: false };
                db.tokens.set(token, row);
                return row;
            },
            revokeAllUserTokens: async (userId) => {
                for (const row of db.tokens.values()) if (row.user_id === userId) row.is_revoked = true;
            },
            sweepExpiredRefreshTokens: async () => 0
        }
    };
    delete require.cache[require.resolve('../controllers/authController.js')];
    delete require.cache[require.resolve('../routes/auth.js')];
    delete require.cache[require.resolve('../models/userModel.js')];

    // user lookup used inside refresh handler: mock db supabase
    const dbPath = require.resolve('../models/db');
    delete require.cache[dbPath];
    require.cache[dbPath] = {
        id: dbPath, filename: dbPath, loaded: true,
        exports: {
            supabase: {
                from: () => ({
                    select: () => ({
                        eq: (col, val) => ({
                            single: async () => ({ data: db.users.get(val) || null, error: db.users.get(val) ? null : { message: 'not found' } })
                        })
                    })
                })
            }
        }
    };

    const authController = require('../controllers/authController.js');
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.post('/api/auth/refresh', authController.refreshToken);
    return app;
}

async function call(app, method, path, { cookies = {}, body } = {}) {
    const server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    try {
        const cookieHeader = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
        const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
            method,
            headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
            body: body ? JSON.stringify(body) : undefined
        });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* not json */ }
        return { status: res.status, json, headers: res.headers };
    } finally {
        server.close();
    }
}

function futureIso(days = 7) {
    return new Date(Date.now() + days * 86400000).toISOString();
}

test('refresh without cookie returns 401', async () => {
    const db = { tokens: new Map(), users: new Map() };
    const app = buildHarness(db);
    const res = await call(app, 'POST', '/api/auth/refresh');
    assert.equal(res.status, 401);
});

test('refresh with unknown token returns 401', async () => {
    const db = { tokens: new Map(), users: new Map() };
    const app = buildHarness(db);
    const res = await call(app, 'POST', '/api/auth/refresh', { cookies: { refreshToken: 'nonexistent' } });
    assert.equal(res.status, 401);
});

test('valid refresh token rotates and returns new access token', async () => {
    const db = { tokens: new Map(), users: new Map() };
    db.users.set('u1', { id: 'u1', username: 'testuser', role: 'mentor', discordId: 'd1' });
    db.tokens.set('tok-valid', {
        id: 'row1', user_id: 'u1', token: 'tok-valid',
        expires_at: futureIso(), family_id: 'fam1', is_revoked: false
    });
    const app = buildHarness(db);
    const res = await call(app, 'POST', '/api/auth/refresh', { cookies: { refreshToken: 'tok-valid' } });
    assert.equal(res.status, 200);
    assert.ok(res.json && res.json.accessToken, 'should return access token');
    // original token must now be revoked (rotation)
    assert.equal(db.tokens.get('tok-valid').is_revoked, true);
});

test('revoked token reuse returns 403 and revokes entire family', async () => {
    const db = { tokens: new Map(), users: new Map() };
    db.users.set('u1', { id: 'u1', username: 'testuser', role: 'mentor' });
    db.tokens.set('tok-stolen', {
        id: 'row1', user_id: 'u1', token: 'tok-stolen',
        expires_at: futureIso(), family_id: 'fam1', is_revoked: true
    });
    db.tokens.set('tok-sibling', {
        id: 'row2', user_id: 'u1', token: 'tok-sibling',
        expires_at: futureIso(), family_id: 'fam1', is_revoked: false
    });
    const app = buildHarness(db);
    const res = await call(app, 'POST', '/api/auth/refresh', { cookies: { refreshToken: 'tok-stolen' } });
    assert.equal(res.status, 403);
    assert.match(res.json.error, /reuse/i);
    // family-wide revocation: sibling must be revoked too
    assert.equal(db.tokens.get('tok-sibling').is_revoked, true);
});

test('expired refresh token returns 401', async () => {
    const db = { tokens: new Map(), users: new Map() };
    db.users.set('u1', { id: 'u1', username: 'testuser', role: 'mentor' });
    db.tokens.set('tok-expired', {
        id: 'row1', user_id: 'u1', token: 'tok-expired',
        expires_at: new Date(Date.now() - 86400000).toISOString(), family_id: 'fam1', is_revoked: false
    });
    const app = buildHarness(db);
    const res = await call(app, 'POST', '/api/auth/refresh', { cookies: { refreshToken: 'tok-expired' } });
    assert.equal(res.status, 401);
});

test('refresh for deleted user returns 401', async () => {
    const db = { tokens: new Map(), users: new Map() }; // user missing
    db.tokens.set('tok-orphan', {
        id: 'row1', user_id: 'ghost', token: 'tok-orphan',
        expires_at: futureIso(), family_id: 'fam1', is_revoked: false
    });
    const app = buildHarness(db);
    const res = await call(app, 'POST', '/api/auth/refresh', { cookies: { refreshToken: 'tok-orphan' } });
    assert.equal(res.status, 401);
});
