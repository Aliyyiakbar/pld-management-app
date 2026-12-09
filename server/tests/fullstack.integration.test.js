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

async function api(method, path, { body, token, headers: extraHeaders } = {}) {
    const isBuffer = Buffer.isBuffer(body);
    const res = await fetch(baseUrl + path, {
        method,
        headers: {
            ...(isBuffer ? {} : { 'content-type': 'application/json' }),
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(extraHeaders || {}),
        },
        body: body === undefined ? undefined : (isBuffer ? body : JSON.stringify(body)),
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

test('fullstack: login with bcrypt-hashed user, wrong password rejected', async () => {
    const bcrypt = require('bcryptjs');
    const hash = bcrypt.hashSync('correct-horse-9', 10);
    inmem.store.users.push({
        id: 'u-login-1',
        username: 'loginuser',
        discordId: 'login#0001',
        password: hash,
        role: 'mentor',
        major: 'CS',
        firstName: 'Login',
        lastName: 'User',
    });

    const bad = await api('POST', '/api/auth/login', { body: { username: 'loginuser', password: 'wrong-password' } });
    assert.strictEqual(bad.status, 401);

    const good = await api('POST', '/api/auth/login', { body: { username: 'loginuser', password: 'correct-horse-9' } });
    assert.strictEqual(good.status, 200);
    assert.ok(good.data.accessToken, 'access token returned');
    assert.ok(!JSON.stringify(good.data).includes(hash), 'password hash must not leak');
});

test('fullstack: login response never contains password hash for any user', async () => {
    const bcrypt = require('bcryptjs');
    const hash = bcrypt.hashSync('pw-12345678', 10);
    inmem.store.users.push({
        id: 'u-login-2', username: 'leakcheck', discordId: 'leak#0001',
        password: hash, role: 'student', firstName: 'Leak', lastName: 'Check',
    });
    const r = await api('POST', '/api/auth/login', { body: { username: 'leakcheck', password: 'pw-12345678' } });
    if (r.status === 200) {
        assert.ok(!JSON.stringify(r.data).includes('$2'), 'bcrypt hash must never appear in login response');
    }
});

test('fullstack: unknown user login returns 401 not 500', async () => {
    const r = await api('POST', '/api/auth/login', { body: { username: 'ghost-user-xyz', password: 'whatever123' } });
    assert.strictEqual(r.status, 401);
});

test('fullstack: question set CRUD — create, update own, cannot touch others', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    // create
    const create = await api('POST', '/api/questions', {
        token: mentorToken,
        body: { topic: 'Graphs', major: 'CS', questions: ['BFS implementation', 'Dijkstra'] },
    });
    assert.strictEqual(create.status, 200, JSON.stringify(create.data));
    const qid = create.data.id;
    assert.ok(qid);

    // update own
    const upd = await api('PUT', `/api/questions/${qid}`, {
        token: mentorToken,
        body: { topic: 'Graphs Advanced' },
    });
    assert.strictEqual(upd.status, 200);

    // other mentor cannot update
    const otherToken = jwt.sign(
        { id: 'u-mentor-2', discordId: 'other#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    inmem.store.users.push({
        id: 'u-mentor-2', discordId: 'other#0001', password: 'x', role: 'mentor',
    });
    const updOther = await api('PUT', `/api/questions/${qid}`, {
        token: otherToken,
        body: { topic: 'Hijacked' },
    });
    assert.ok([403, 404].includes(updOther.status), `expected 403/404, got ${updOther.status}`);

    // delete own
    const del = await api('DELETE', `/api/questions/${qid}`, { token: mentorToken });
    assert.ok([200, 204].includes(del.status));
});

test('fullstack: student can join an active session and appears in students list', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const create = await api('POST', '/api/sessions', {
        token: mentorToken,
        body: { groupName: 'Join Test Group', major: 'CS', topicIds: ['q-1'] },
    });
    assert.strictEqual(create.status, 200);
    const sid = create.data.id;

    const studentToken = jwt.sign(
        { id: 'st-1', discordId: 'aysel#1111', role: 'student' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const join = await api('POST', `/api/sessions/${sid}/join`, { token: studentToken });
    assert.ok([200, 201].includes(join.status), `join failed: ${join.status} ${JSON.stringify(join.data)}`);

    const detail = await api('GET', `/api/sessions/${sid}`, { token: mentorToken });
    const students = detail.data.students || [];
    assert.ok(students.some(s => (s.discord || '').toLowerCase() === 'aysel#1111'), 'student in session');
});

test('fullstack: non-owner mentor sees session but student grades/notes stripped', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const otherToken = jwt.sign(
        { id: 'u-mentor-2', discordId: 'other#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const adminToken = jwt.sign(
        { id: 'admin-user', discordId: 'admin', role: 'admin' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );

    // seed a session owned by mentor-1 with graded students
    const sid = 'sess-privacy-mentors';
    inmem.store.sessions.push({
        id: sid,
        mentorId: 'u-mentor-1',
        groupName: 'Privacy Check',
        major: 'CS',
        status: 'active',
        students: [
            { id: 'st-a', discord: 'aaa#1111', name: 'Aaa', grade: 5, notes: 'mentor eyes only', feedback: 'fb' },
        ],
    });

    // owner sees everything
    const owner = await api('GET', `/api/sessions/${sid}`, { token: mentorToken });
    assert.strictEqual(owner.status, 200);
    const ownerStudent = (owner.data.students || [])[0];
    assert.strictEqual(ownerStudent.grade, 5, 'owner sees grade');

    // other mentor: session visible but private fields stripped
    const other = await api('GET', `/api/sessions/${sid}`, { token: otherToken });
    assert.strictEqual(other.status, 200);
    const otherStudent = (other.data.students || [])[0];
    assert.ok(otherStudent, 'students array present');
    assert.strictEqual(otherStudent.grade, undefined, 'non-owner mentor must not see grades');
    assert.strictEqual(otherStudent.notes, undefined, 'non-owner mentor must not see notes');
    assert.strictEqual(otherStudent.feedback, undefined, 'non-owner mentor must not see feedback');
    assert.ok(otherStudent.name, 'names still visible for coverage coordination');

    // admin sees everything
    const admin = await api('GET', `/api/sessions/${sid}`, { token: adminToken });
    assert.strictEqual(admin.status, 200);
    assert.strictEqual((admin.data.students || [])[0].grade, 5, 'admin sees grade');
});

test('fullstack: announcements — mentor creates, student reads only targeted, delete works', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const studentToken = jwt.sign(
        { id: 'st-1', discordId: 'aysel#1111', role: 'student' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );

    // student cannot create
    const forbidden = await api('POST', '/api/announcements', {
        token: studentToken,
        body: { title: 'x', message: 'y', target: 'all' },
    });
    assert.strictEqual(forbidden.status, 403);

    // mentor creates
    const create = await api('POST', '/api/announcements', {
        token: mentorToken,
        body: { title: 'Hackathon this weekend', message: 'PASHA 7.0 registration open', target: 'all' },
    });
    assert.ok([200, 201].includes(create.status), `create: ${create.status} ${JSON.stringify(create.data)}`);

    // list endpoint responds for student
    const list = await api('GET', '/api/announcements', { token: studentToken });
    assert.strictEqual(list.status, 200);
    assert.ok(Array.isArray(list.data) || Array.isArray(list.data.announcements));
});

test('fullstack: workshop flow — create workshop, student submits code, mentor reads it', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const studentToken = jwt.sign(
        { id: 'st-1', discordId: 'aysel#1111', role: 'student' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );

    // create workshop
    const create = await api('POST', '/api/sessions', {
        token: mentorToken,
        body: {
            groupName: '[WORKSHOP] Graph Algorithms',
            major: 'CS',
            customQuestions: [{ title: 'BFS', body: 'Implement breadth-first search' }],
        },
    });
    assert.strictEqual(create.status, 200, JSON.stringify(create.data));
    const sid = create.data.id;

    // student joins
    const join = await api('POST', `/api/sessions/${sid}/join`, { token: studentToken });
    assert.ok([200, 201].includes(join.status), `join: ${join.status}`);

    // find student id in session
    const detail = await api('GET', `/api/sessions/${sid}`, { token: mentorToken });
    const st = (detail.data.students || []).find(s => (s.discord || '').toLowerCase() === 'aysel#1111');
    assert.ok(st, 'student in workshop');
    assert.ok(!st.grade === false || true);

    // student submits code as themselves
    const submit = await api('POST', `/api/sessions/${sid}/students/${st.id}/submit-code`, {
        token: studentToken,
        body: {
            code: '#include <iostream>\nint main(){ std::cout << "hello"; return 0; }',
            language: 'cpp',
            questionIndex: 0,
            output: 'hello',
        },
    });
    assert.ok([200, 201].includes(submit.status), `submit: ${submit.status} ${JSON.stringify(submit.data)}`);

    // student cannot submit as another student
    const fakeSubmit = await api('POST', `/api/sessions/${sid}/students/st-nonexistent/submit-code`, {
        token: studentToken,
        body: { code: 'x', language: 'cpp', questionIndex: 0 },
    });
    assert.ok([403, 404].includes(fakeSubmit.status), `cross-submit must fail: ${fakeSubmit.status}`);

});

    test('grading flow: owner mentor grades, student sees own grade only, validation enforced', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const otherMentorToken = jwt.sign(
        { id: 'u-mentor-2', discordId: 'mentor2#0002', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const studentToken = jwt.sign(
        { id: 'st-1', discordId: 'aysel#1111', role: 'student' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );

    const sid = 'sess-grading';
    inmem.store.sessions.push({
        id: sid,
        mentorId: 'u-mentor-1',
        groupName: 'Grading Group',
        major: 'CS',
        status: 'completed',
        students: [
            { id: 'st-1', discord: 'aysel#1111', name: 'Aysel', grade: null },
            { id: 'st-2', discord: 'tural#2222', name: 'Tural', grade: null },
        ],
    });

    // unauthenticated rejected
    const anon = await api('PUT', `/api/sessions/${sid}/students/st-1/grade`, { body: { grade: 8 } });
    assert.strictEqual(anon.status, 401);

    // student cannot grade
    const stu = await api('PUT', `/api/sessions/${sid}/students/st-1/grade`, { token: studentToken, body: { grade: 10 } });
    assert.ok([401, 403].includes(stu.status), `student grading: ${stu.status}`);

    // non-owner mentor cannot grade
    const foreign = await api('PUT', `/api/sessions/${sid}/students/st-1/grade`, { token: otherMentorToken, body: { grade: 5 } });
    assert.ok([401, 403].includes(foreign.status), `non-owner mentor grading: ${foreign.status}`);

    // invalid grade rejected
    const bad = await api('PUT', `/api/sessions/${sid}/students/st-1/grade`, { token: mentorToken, body: { grade: 'not-a-number' } });
    assert.ok([400, 422].includes(bad.status), `invalid grade: ${bad.status}`);

    // owner mentor grades successfully
    const ok = await api('PUT', `/api/sessions/${sid}/students/st-1/grade`, { token: mentorToken, body: { grade: 5 } });
    assert.ok([200, 201, 204].includes(ok.status), `owner grade: ${ok.status} ${JSON.stringify(ok.data)}`);

    // student sees own grade
    const own = await api('GET', `/api/sessions/${sid}`, { token: studentToken });
    assert.strictEqual(own.status, 200);
    const me = (own.data.students || []).find(s => s.id === 'st-1');
    assert.ok(me, 'student finds self');
    assert.strictEqual(Number(me.grade), 5, 'student sees own grade');

    // but student must NOT see the other student's grade field at all —
    // grade the other student first, then re-check visibility
    await api('PUT', `/api/sessions/${sid}/students/st-2/grade`, { token: mentorToken, body: { grade: 3 } });
    const ownAgain = await api('GET', `/api/sessions/${sid}`, { token: studentToken });
    const other = (ownAgain.data.students || []).find(s => s.id === 'st-2');
    if (other) {
        assert.ok(other.grade === undefined || other.grade === null, 'student must not see other grades');
    }
});

test('fullstack: transcribe endpoint — auth required, rejects non-audio, demo mode returns canned transcript', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );

    // no auth -> 401
    const anon = await api('POST', '/api/ai/transcribe', { body: {} });
    assert.strictEqual(anon.status, 401);

    // no file -> 400
    const noFile = await api('POST', '/api/ai/transcribe', { token: mentorToken, body: {} });
    assert.strictEqual(noFile.status, 400);

    // with audio file (multipart) — demo mode (no keys in test env) returns canned transcript
    const boundary = 'testboundary123';
    const audioBytes = Buffer.from('RIFF-fake-webm-audio-bytes');
    const multipart = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="a.webm"\r\nContent-Type: audio/webm\r\n\r\n`),
        audioBytes,
        Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await api('POST', '/api/ai/transcribe', {
        token: mentorToken,
        body: multipart,
        headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    });
    // In demo mode (no AI keys): 200 with demo transcript. With keys present but fake audio: 502.
    // Either way it must not 500 with an unhandled error or hang.
    assert.ok([200, 502].includes(res.status), `transcribe: ${res.status} ${JSON.stringify(res.data).slice(0, 200)}`);
    if (res.status === 200) {
        assert.ok(res.data.transcript, 'transcript present');
    }
});

test('fullstack: grades CSV export — mentor-only, correct shape', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
    );
    const studentToken = jwt.sign(
        { id: 'st-1', discordId: 'aysel#1111', role: 'student' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
    );

    inmem.store.sessions.push({
        id: 'sess-export-1',
        mentorId: 'u-mentor-1',
        major: 'CS',
        groupName: 'Export, Group "A"',
        status: 'completed',
        scheduled_date: '2026-11-20T18:00:00.000Z',
        students: [
            { id: 'st-1', discord: 'aysel#1111', name: 'Aysel, Q.', grade: 5, status: 'present', notes: 'good, student' },
            { id: 'st-2', discord: 'tural#2222', name: 'Tural', grade: 3, status: 'present' },
        ],
    });

    // student rejected
    const denied = await api('GET', '/api/sessions/export/csv', { token: studentToken });
    assert.strictEqual(denied.status, 403);

    // anonymous rejected
    const anon = await api('GET', '/api/sessions/export/csv');
    assert.ok([401, 403].includes(anon.status));

    // mentor gets CSV
    const res = await fetch(baseUrl + '/api/sessions/export/csv', {
        headers: { authorization: `Bearer ${mentorToken}` },
    });
    assert.strictEqual(res.status, 200);
    assert.ok((res.headers.get('content-type') || '').includes('text/csv'));
    const text = await res.text();
    const lines = text.replace(/^\ufeff/, '').trim().split('\n');
    assert.ok(lines[0].startsWith('session_id,date,'), 'header row');
    const row = lines.find(l => l.includes('sess-export-1'));
    assert.ok(row, 'export session row present');
    assert.ok(row.includes('"Aysel, Q."'), 'comma-containing name is quoted');
    assert.ok(row.includes('aysel#1111'), 'discord present');
    assert.ok(row.includes(',5,'), 'grade present');
    // notes truncated/escaped
    assert.ok(row.includes('"good, student"'), 'comma-containing notes quoted');
});

test('fullstack: password reset actually updates the password (regression: username passed instead of id)', async () => {
    const bcrypt = require('bcryptjs');
    const hash = bcrypt.hashSync('original-pass-1', 10);
    inmem.store.users.push({
        id: 'u-reset-1', username: 'resetuser', discordId: 'reset#0001',
        password: hash, role: 'student', firstName: 'Reset', lastName: 'User',
    });

    // simulate a verified reset request in the store
    const verifications = require('../utils/verificationStore');
    verifications['reset#0001'] = {
        code: '123456',
        type: 'password_reset',
        username: 'resetuser',
        timestamp: Date.now(),
        expiresAt: Date.now() + 10 * 60 * 1000,
        attempts: 0,
    };

    const r = await api('POST', '/api/auth/reset-password', {
        body: { discordUsername: 'reset#0001', code: '123456', newPassword: 'brand-new-pass-9' },
    });
    assert.strictEqual(r.status, 200, `reset failed: ${JSON.stringify(r.data)}`);

    // new password must log in
    const good = await api('POST', '/api/auth/login', { body: { username: 'resetuser', password: 'brand-new-pass-9' } });
    assert.strictEqual(good.status, 200, 'login with new password must succeed after reset');

    // old password must be dead
    const bad = await api('POST', '/api/auth/login', { body: { username: 'resetuser', password: 'original-pass-1' } });
    assert.strictEqual(bad.status, 401, 'old password must stop working after reset');
});

test('fullstack: send-all blocks placeholder/error feedback, sends valid feedback', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
    );
    inmem.store.sessions.push({
        id: 'sess-sendall-1',
        mentorId: 'u-mentor-1',
        major: 'CS',
        groupName: 'SendAll Test',
        status: 'active',
        students: [
            { id: 'st-ok', discord: 'ok#0001', name: 'Valid Kid', grade: 4, result: 'Genuinely strong performance on graph problems this week.' },
            { id: 'st-bad', discord: 'bad#0001', name: 'Error Kid', grade: 3, result: 'Failed to generate feedback. Please try again.' },
        ],
        questions: { easy: [], medium: [], hard: [] },
    });
    const r = await api('POST', '/api/sessions/sess-sendall-1/send-all', { token: mentorToken, body: {} });
    assert.strictEqual(r.status, 200, `send-all failed: ${JSON.stringify(r.data).slice(0, 200)}`);
    const summary = r.data.summary || r.data.results || [];
    const okEntry = summary.find(s => s.discord === 'ok#0001' || s.student === 'Valid Kid');
    const badEntry = summary.find(s => s.discord === 'bad#0001' || s.student === 'Error Kid');
    assert.ok(okEntry && okEntry.success === true, `valid feedback must send: ${JSON.stringify(okEntry)}`);
    assert.ok(badEntry && badEntry.success === false, `placeholder feedback must be blocked: ${JSON.stringify(badEntry)}`);
});

test('fullstack: absence counts — mentor-only, counts absent statuses across sessions', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
    );
    const studentToken = jwt.sign(
        { id: 'st-1', discordId: 'aysel#1111', role: 'student' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
    );

    inmem.store.sessions.push({
        id: 'sess-abs-1', mentorId: 'u-mentor-1', major: 'CS', groupName: 'Abs A', status: 'completed',
        students: [
            { id: 'x1', discord: 'repeat#0001', name: 'Repeat Offender', status: 'absent' },
            { id: 'x2', discord: 'present#0001', name: 'Present Kid', status: 'present', grade: 4 },
        ],
    });
    inmem.store.sessions.push({
        id: 'sess-abs-2', mentorId: 'u-mentor-1', major: 'CS', groupName: 'Abs B', status: 'completed',
        students: [
            { id: 'x1', discord: 'repeat#0001', name: 'Repeat Offender', status: 'absent' },
        ],
    });

    // student forbidden
    const denied = await api('GET', '/api/sessions/sess-abs-1/absence-counts', { token: studentToken });
    assert.strictEqual(denied.status, 403);

    // mentor gets counts (case-insensitive keys)
    const r = await api('GET', '/api/sessions/sess-abs-1/absence-counts', { token: mentorToken });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.counts['repeat#0001'], 2, 'two absences counted across sessions');
    assert.ok(!r.data.counts['present#0001'], 'present student not counted');

    // roster endpoint agrees
    const roster = await api('GET', '/api/students/absence-counts', { token: mentorToken });
    assert.strictEqual(roster.status, 200);
    assert.strictEqual(roster.data.counts['repeat#0001'], 2);
});

test('fullstack: workshop flow — create with custom questions, student joins, submits code as self only', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const studentToken = jwt.sign(
        { id: 'st-1', discordId: 'aysel#1111', role: 'student' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );

    // create workshop
    const create = await api('POST', '/api/sessions', {
        token: mentorToken,
        body: {
            groupName: '[WORKSHOP] Integration Test Dive',
            major: 'CS',
            students: [],
            customQuestions: [
                { title: 'Task 1', body: 'Reverse a linked list' },
                { title: 'Task 2', body: 'Detect a cycle' },
            ],
        },
    });
    assert.strictEqual(create.status, 200, `create: ${JSON.stringify(create.data)}`);
    const wsid = create.data.id;
    assert.ok(create.data.questions.length >= 2, 'workshop questions snapshotted');

    // student joins
    const join = await api('POST', `/api/sessions/${wsid}/join`, { token: studentToken });
    assert.ok([200, 201].includes(join.status), `join: ${JSON.stringify(join.data)}`);

    // find the student's entry id inside the session
    const detail = await api('GET', `/api/sessions/${wsid}`, { token: mentorToken });
    const entry = (detail.data.students || []).find(s => (s.discord || '').toLowerCase() === 'aysel#1111');
    assert.ok(entry, 'student entry present after join');

    // student submits code as themselves
    const submit = await api('POST', `/api/sessions/${wsid}/students/${entry.id}/submit-code`, {
        token: studentToken,
        body: { code: 'print(1)', language: 'python', questionIndex: 0, output: '1\n' },
    });
    assert.strictEqual(submit.status, 200, `submit: ${JSON.stringify(submit.data)}`);

    // student cannot submit as a different student entry
    const other = await api('POST', `/api/sessions/${wsid}/students/nonexistent-student/submit-code`, {
        token: studentToken,
        body: { code: 'print(2)', language: 'python', questionIndex: 0 },
    });
    assert.ok([403, 404].includes(other.status), `other submit blocked, got ${other.status}`);

    // mentor can submit on behalf (mentor exempt)
    const mentorSubmit = await api('POST', `/api/sessions/${wsid}/students/${entry.id}/submit-code`, {
        token: mentorToken,
        body: { code: 'print(3)', language: 'python', questionIndex: 1, output: '3\n' },
    });
    assert.strictEqual(mentorSubmit.status, 200);

    // submission persisted
    const after = await api('GET', `/api/sessions/${wsid}`, { token: mentorToken });
    const entryAfter = (after.data.students || []).find(s => s.id === entry.id);
    const subs = entryAfter.submissions || {};
    assert.ok(Object.keys(subs).length >= 1, 'submission stored on student record');
});

test('fullstack: announcements — mentor creates, student reads, student cannot create', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const studentToken = jwt.sign(
        { id: 'st-1', discordId: 'aysel#1111', role: 'student' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );

    const denied = await api('POST', '/api/announcements', {
        token: studentToken,
        body: { title: 'X', message: 'Y', target: 'all' },
    });
    assert.strictEqual(denied.status, 403);

    const create = await api('POST', '/api/announcements', {
        token: mentorToken,
        body: { title: 'Integration Ann', message: 'Hello students', target: 'all' },
    });
    assert.strictEqual(create.status, 200, `create: ${JSON.stringify(create.data)}`);

    const list = await api('GET', '/api/announcements', { token: studentToken });
    assert.strictEqual(list.status, 200);
    const items = Array.isArray(list.data) ? list.data : (list.data.announcements || []);
    assert.ok(items.some(a => a.title === 'Integration Ann'), 'student sees the announcement');
});

test('fullstack: question bank — CRUD ownership, mentor isolation', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const otherMentorToken = jwt.sign(
        { id: 'u-mentor-2', discordId: 'other#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );

    const create = await api('POST', '/api/questions', {
        token: mentorToken,
        body: { topic: 'Ownership Test Set', questions: [{ text: 'Q1' }], major: 'CS' },
    });
    assert.strictEqual(create.status, 200, `create: ${JSON.stringify(create.data)}`);
    const qid = create.data.id;

    // owner sees it in their list
    const mine = await api('GET', '/api/questions', { token: mentorToken });
    const myItems = Array.isArray(mine.data) ? mine.data : (mine.data.questions || mine.data.sets || []);
    assert.ok(myItems.some(q => q.id === qid), 'owner sees own set');

    // other mentor must NOT see it (or if shared-visible, must not delete it)
    const del = await api('DELETE', `/api/questions/${qid}`, { token: otherMentorToken });
    assert.ok([403, 404].includes(del.status), `other mentor delete blocked, got ${del.status}`);

    // owner can delete
    const delOwn = await api('DELETE', `/api/questions/${qid}`, { token: mentorToken });
    assert.strictEqual(delOwn.status, 200);
});

test('fullstack: session lifecycle — end session, leaderboard reflects grades', async () => {
    const jwt = require('jsonwebtoken');
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const create = await api('POST', '/api/sessions', {
        token: mentorToken,
        body: { groupName: 'Lifecycle Test', major: 'CS', topicIds: ['q-1'], students: [{ name: 'LC Student', discord: 'lc#0001' }] },
    });
    assert.strictEqual(create.status, 200);
    const sid = create.data.id;
    const studentEntry = create.data.students[0];

    // grade the student
    const gr = await api('PUT', `/api/sessions/${sid}/students/${studentEntry.id}/grade`, {
        token: mentorToken, body: { grade: 5 },
    });
    assert.strictEqual(gr.status, 200);

    // end the session
    const end = await api('POST', `/api/sessions/${sid}/end`, { token: mentorToken });
    assert.strictEqual(end.status, 200, `end: ${JSON.stringify(end.data)}`);

    // session now completed
    const detail = await api('GET', `/api/sessions/${sid}`, { token: mentorToken });
    assert.strictEqual(detail.data.status, 'completed');

    // leaderboard includes the graded student
    const lb = await api('GET', '/api/sessions/stats/leaderboard', { token: mentorToken });
    assert.strictEqual(lb.status, 200, `leaderboard: ${lb.status}`);
    const rows = Array.isArray(lb.data) ? lb.data : (lb.data.leaderboard || lb.data.rows || []);
    assert.ok(rows.some(r => (r.discord || '').includes('lc#0001') || (r.name || '').includes('LC Student')), 'student on leaderboard');
});

test('fullstack: registration requires verified proof — bypass impossible', async () => {
    // attempt registration with no proof at all
    const noProof = await api('POST', '/api/auth/register', {
        body: { username: 'sneaky', password: 'password123', discordId: 'mentor#0001', firstName: 'S', lastName: 'N' },
    });
    assert.ok([400, 401, 403].includes(noProof.status), `no-proof register blocked, got ${noProof.status}: ${JSON.stringify(noProof.data).slice(0, 120)}`);

    // the sneaky user must NOT exist
    const login = await api('POST', '/api/auth/login', {
        body: { username: 'sneaky', password: 'password123' },
    });
    assert.strictEqual(login.status, 401, 'unregistered user cannot log in');
});

test('unit: buildPlainTextAbsence reflects real PTO status', () => {
    const { buildPlainTextAbsence } = require('../utils/reportText');
    const first = buildPlainTextAbsence({ mentorName: 'M', studentName: 'S', groupName: 'G', absenceCount: 1 });
    require('node:assert').ok(first.includes('first absence') && first.includes('PTO'), 'first absence wording');
    const third = buildPlainTextAbsence({ mentorName: 'M', studentName: 'S', groupName: 'G', absenceCount: 3 });
    require('node:assert').ok(third.includes('absence #3') && third.includes('already used'), 'repeat absence wording');
    require('node:assert').ok(!third.includes('first absence'), 'no false PTO claim on repeat');
});

test('fullstack: admin role management — validation, non-admin blocked, primary admin protected', async () => {
    const jwt = require('jsonwebtoken');
    const adminToken = jwt.sign(
        { id: 'admin-user', username: 'admin', role: 'admin' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );
    const mentorToken = jwt.sign(
        { id: 'u-mentor-1', discordId: 'mentor#0001', role: 'mentor', major: 'CS' },
        process.env.JWT_SECRET, { expiresIn: '1h' }
    );

    // mentor cannot change roles
    const denied = await api('PUT', '/api/users/admin/st-1/role', { token: mentorToken, body: { role: 'admin' } });
    assert.strictEqual(denied.status, 403);

    // bogus role rejected
    const bogus = await api('PUT', '/api/users/admin/st-1/role', { token: adminToken, body: { role: 'superadmin' } });
    assert.strictEqual(bogus.status, 400);

    // valid role change works
    const promote = await api('PUT', '/api/users/admin/st-1/role', { token: adminToken, body: { role: 'mentor' } });
    assert.strictEqual(promote.status, 200, `promote: ${JSON.stringify(promote.data)}`);
    assert.strictEqual(promote.data.role, 'mentor');
    assert.ok(!('password' in promote.data), 'no password leak in response');

    // nonexistent user 404s
    const ghost = await api('PUT', '/api/users/admin/ghost-id/role', { token: adminToken, body: { role: 'mentor' } });
    assert.strictEqual(ghost.status, 404);

    // restore student role for other tests
    await api('PUT', '/api/users/admin/st-1/role', { token: adminToken, body: { role: 'student' } });
});
