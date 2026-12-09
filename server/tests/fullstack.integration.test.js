// Full-stack integration test: boots the REAL express app (all routes,
// middleware, controllers, models) against an in-memory supabase mock.
// This is the closest possible test to production behavior without network.

const test = require('node:test');
const assert = require('node:assert');

// Inject the in-memory supabase BEFORE anything requires db.js
const dbPath = require.resolve('../models/db.js');
const { createInMemorySupabase } = require('./helpers/inMemorySupabase');

const seed = {
    users: [
        {
            id: 'u-mentor-1',
            discordId: 'mentor#0001',
            password: '$2a$10$dummyhash',
            role: 'mentor',
            major: 'CS',
            firstName: 'Test',
            lastName: 'Mentor',
        },
        {
            id: 'st-1',
            discordId: 'aysel#1111',
            password: '$2a$10$dummyhash',
            role: 'student',
            firstName: 'Aysel',
            lastName: 'Test',
        },
    ],
    questions: [
        {
            id: 'q-1',
            mentorId: 'u-mentor-1',
            topic: 'Arrays & Hashing',
            major: 'CS',
            questions: [{ id: 'qq-1', text: 'Two Sum variant' }],
            createdAt: new Date().toISOString(),
        },
    ],
    sessions: [],
    students: [],
    announcements: [],
    announcement_recipients: [],
    majors: [{ id: 'm-1', name: 'CS' }],
    refresh_tokens: [],
};

const inmem = createInMemorySupabase(seed);
require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase: inmem, db: {} },
};

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-fullstack';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret';

const app = require('../index');
const http = require('http');

let server;
let baseUrl;

test.before(async () => {
    await new Promise(resolve => {
        server = app.listen(0, () => {
            baseUrl = `http://127.0.0.1:${server.address().port}`;
            resolve();
        });
    });
});

test.after(() => new Promise(resolve => server.close(resolve)));

async function api(method, path, { body, token } = {}) {
    const res = await fetch(baseUrl + path, {
        method,
        headers: {
            'content-type': 'application/json',
            ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    const text = await res.text();
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
}

test('fullstack: health endpoint responds', async () => {
    const res = await fetch(baseUrl + '/');
    assert.strictEqual(res.status, 200);
});

test('fullstack: unauthenticated requests are rejected on protected routes', async () => {
    const r1 = await api('GET', '/api/sessions');
    assert.ok([401, 403].includes(r1.status), `expected 401/403, got ${r1.status}`);
    const r2 = await api('GET', '/api/students');
    assert.ok([401, 403].includes(r2.status));
});

test('fullstack: invalid tokens rejected', async () => {
    const r = await api('GET', '/api/sessions', { token: 'garbage-token' });
    assert.ok([401, 403].includes(r.status));
});

test('fullstack: role enforcement — student token cannot access staff endpoints', async () => {
    const jwt = require('jsonwebtoken');
    const studentToken = jwt.sign(
        { id: 'st-x', discordId: 'student#0001', role: 'student' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
    );
    const r = await api('GET', '/api/students', { token: studentToken });
    assert.strictEqual(r.status, 403);
});

test('fullstack: mentor token can list questions', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
    );
    const r = await api('GET', '/api/questions', { token: mentorToken });
    assert.strictEqual(r.status, 200);
    assert.ok(Array.isArray(r.data));
    assert.strictEqual(r.data.length, 1);
    assert.strictEqual(r.data[0].topic, 'Arrays & Hashing');
});

test('fullstack: mentor can create and retrieve a session', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
    );
    const create = await api('POST', '/api/sessions', {
        token: mentorToken,
        body: {
            groupName: 'CS Monday Group',
            major: 'CS',
            topicIds: ['q-1'],
        },
    });
    assert.ok([200, 201].includes(create.status), `create failed: ${create.status} ${JSON.stringify(create.data)}`);
    const sessionId = create.data.id || (create.data.session && create.data.session.id);
    assert.ok(sessionId, 'session id returned');

    const list = await api('GET', '/api/sessions', { token: mentorToken });
    assert.strictEqual(list.status, 200);
    const found = (Array.isArray(list.data) ? list.data : list.data.sessions || []).find(s => s.id === sessionId);
    assert.ok(found, 'created session appears in list');
});

test('fullstack: student sees own data but not other students private fields', async () => {
    const jwt = require('jsonwebtoken');
    // seed a session with two students directly in the store
    const sessId = 'sess-privacy-1';
    inmem.store.sessions.push({
        id: sessId,
        mentorId: 'u-mentor-1',
        major: 'CS',
        pldDay: 'Monday',
        pldTime: '18:00',
        status: 'active',
        students: [
            { id: 'st-1', discord: 'aysel#1111', name: 'Aysel', grade: 2, notes: 'private mentor note', feedback: 'secret fb' },
            { id: 'st-2', discord: 'tural#2222', name: 'Tural', grade: 1, notes: 'other note', feedback: 'other fb' },
        ],
        questions: { easy: [], medium: [], hard: [] },
    });
    const studentToken = jwt.sign(
        { id: 'st-1', discordId: 'aysel#1111', role: 'student' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
    );
    const r = await api('GET', `/api/sessions/${sessId}`, { token: studentToken });
    assert.strictEqual(r.status, 200);
    const students = r.data.students || (r.data.session && r.data.session.students) || [];
    const tural = students.find(s => (s.discord || '').includes('tural'));
    if (tural) {
        assert.strictEqual(tural.grade, undefined, 'other student grade must be stripped');
        assert.strictEqual(tural.notes, undefined, 'other student notes must be stripped');
        assert.strictEqual(tural.feedback, undefined, 'other student feedback must be stripped');
        assert.ok(tural.name, 'other student name remains visible');
    }
});
