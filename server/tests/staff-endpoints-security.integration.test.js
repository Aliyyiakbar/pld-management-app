// End-to-end role enforcement tests for /api/students, /api/questions,
// /api/announcements and /api/users admin endpoints — real middleware wiring,
// mocked models. These endpoints gained requireAnyRole/requireRole in the
// security rounds; these tests prove the wiring actually enforces them.
const assert = require('node:assert');
const express = require('express');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-test-secret';

function tokenFor(payload) {
    const jwt = require('jsonwebtoken');
    return jwt.sign(payload, process.env.JWT_SECRET);
}

const TOKENS = {
    mentor: tokenFor({ id: 'mentor-1', role: 'mentor', username: 'mentor' }),
    student: tokenFor({ id: 'user-1', role: 'student', username: 'student' }),
    admin: tokenFor({ id: 'admin-user', role: 'admin', username: 'admin' })
};

function mockModule(path, exports) {
    const resolved = require.resolve(path);
    require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
}

function buildApp() {
    mockModule('../models/db.js', { supabase: { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null, error: null }) }) }) }) } });
    mockModule('../models/studentModel.js', {
        getStudents: async () => [],
        addStudent: async () => ({ id: 's1' }),
        bulkAddStudents: async () => [],
        updateStudentOwned: async () => ({ id: 's1' }),
        deleteStudentOwned: async () => true,
        deleteAllStudents: async () => 0,
        updateStudent: async () => ({}),
        notifyGroups: async () => ({})
    });
    mockModule('../models/questionModel.js', {
        getQuestionSets: async () => [],
        addQuestionSet: async () => ({ id: 'q1' }),
        updateQuestionSet: async () => ({ id: 'q1' }),
        deleteQuestionSet: async () => true,
        getQuestionSetById: async () => null,
        deleteAllQuestionSets: async () => 0,
        shareQuestionSet: async () => ({})
    });
    mockModule('../models/announcementModel.js', {
        getAllAnnouncements: async () => [],
        getAnnouncementsForStudent: async () => [],
        createAnnouncement: async () => ({ id: 'a1' }),
        deleteAnnouncement: async () => true
    });
    mockModule('../models/userModel.js', {
        getAllUsers: async () => [{ id: 'u1', username: 'x', password: 'hash', role: 'student' }],
        getMentors: async () => [],
        deleteUser: async () => true,
        findUserById: async () => null,
        findUserByUsername: async () => null
    });

    for (const p of ['../routes/students.js', '../routes/questions.js', '../routes/announcements.js', '../routes/users.js']) {
        delete require.cache[require.resolve(p)];
    }

    const app = express();
    app.use(express.json());
    app.use((req, res, next) => { req.discordClient = null; next(); });
    app.use('/api/students', require('../routes/students.js'));
    app.use('/api/questions', require('../routes/questions.js'));
    app.use('/api/announcements', require('../routes/announcements.js'));
    app.use('/api/users', require('../routes/users.js'));
    return app;
}

let server, port;

async function request(method, path, token, body) {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined
    });
    let json = null;
    try { json = await res.json(); } catch { /* not json */ }
    return { status: res.status, json };
}

async function run() {
    const app = buildApp();
    server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    port = server.address().port;
    try {
        // students write endpoints: student blocked, mentor allowed
        assert.equal((await request('POST', '/api/students', TOKENS.student, { name: 'X' })).status, 403, 'student cannot add students');
        assert.equal((await request('POST', '/api/students', TOKENS.mentor, { name: 'X' })).status !== 403, true, 'mentor can add students');
        assert.equal((await request('DELETE', '/api/students/some-id', TOKENS.student)).status, 403, 'student cannot delete students');
        assert.equal((await request('GET', '/api/students', TOKENS.student)).status, 403, 'student cannot list roster');
        console.log('ok - students endpoints enforce mentor/admin roles');

        // questions write endpoints
        assert.equal((await request('POST', '/api/questions', TOKENS.student, { topic: 't', questions: [] })).status, 403, 'student cannot create question sets');
        assert.equal((await request('DELETE', '/api/questions/q1', TOKENS.student)).status, 403, 'student cannot delete question sets');
        console.log('ok - questions endpoints enforce mentor/admin roles');

        // announcements write endpoints
        assert.equal((await request('POST', '/api/announcements', TOKENS.student, { title: 't', message: 'm', target: 'all' })).status, 403, 'student cannot post announcements');
        console.log('ok - announcements endpoints enforce mentor/admin roles');

        // users admin endpoints: passwords stripped for admins, blocked for non-admins
        assert.equal((await request('GET', '/api/users/admin', TOKENS.student)).status, 403, 'student blocked from admin user list');
        assert.equal((await request('GET', '/api/users/admin', TOKENS.mentor)).status, 403, 'mentor blocked from admin user list');
        const adminRes = await request('GET', '/api/users/admin', TOKENS.admin);
        assert.equal(adminRes.status, 200, 'admin can list users');
        assert.equal(adminRes.json[0].password, undefined, 'password hash stripped even for admin');
        console.log('ok - admin endpoints enforce admin role and strip password hashes');

        // unauthenticated everywhere
        assert.equal((await request('GET', '/api/students', null)).status, 401, 'no token → 401 students');
        assert.equal((await request('GET', '/api/users/admin', null)).status, 401, 'no token → 401 users admin');
        console.log('ok - authentication required everywhere');
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
