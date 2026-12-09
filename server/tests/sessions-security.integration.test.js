// tests/sessions-security.integration.test.js
// End-to-end HTTP tests of /api/sessions with the REAL authMiddleware and
// REAL authzMiddleware — only the model layer is mocked. This proves the
// production wiring enforces roles and ownership, not just the mocks.
const assert = require('node:assert');
const express = require('express');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-test-secret';

const session = {
    id: 'session-1',
    mentorId: 'mentor-1',
    groupName: 'Graphs PLD',
    status: 'active',
    students: [
        { id: 'st-1', name: 'Aysel', discord: 'aysel', status: 'present', result: null, grade: null },
        { id: 'st-2', name: 'Tural', discord: 'tural', status: 'present', result: 'weak on graphs', grade: 2, notes: 'private mentor note', feedback: 'secret feedback', submissions: { 0: { code: 'x' } } }
    ]
};

function loadWiring() {
    const sessionsPath = require.resolve('../routes/sessions.js');
    const sessionModelPath = require.resolve('../models/sessionModel.js');
    const userModelPath = require.resolve('../models/userModel.js');
    const controllerPath = require.resolve('../controllers/sessionController.js');

    require.cache[sessionModelPath] = {
        id: sessionModelPath, filename: sessionModelPath, loaded: true,
        exports: {
            getSessionById: async (id) => (id === 'session-1' ? session : null),
            createSession: async () => ({ id: 'new-session' }),
            getMySessions: async () => [],
            getJoinableSessions: async () => [],
            joinSession: async () => session,
            deleteAllSessions: async () => {},
            updateStudentNote: async () => session.students[0],
            updateStudentGrade: async () => session.students[0],
            updateStudentQuestions: async () => session.students[0],
            updateStudentResult: async () => session.students[0],
            updateStudentStatus: async () => session.students[0],
            removeStudentFromSession: async () => session,
            deleteSession: async () => {},
            endSession: async () => session,
            updateSession: async () => session,
            addStudentToSession: async () => session,
            toggleStudentWorkshopPermission: async () => session.students[0],
            updateStudentSubmission: async () => session.students[0],
            updateWorkshopCode: async () => session,
            getLeaderboard: async () => []
        }
    };
    require.cache[userModelPath] = {
        id: userModelPath, filename: userModelPath, loaded: true,
        exports: {
            findUserById: async (id) => ({
                'user-aysel': { id: 'user-aysel', discordId: 'aysel', role: 'student' },
                'mentor-1': { id: 'mentor-1', discordId: 'mentor', role: 'mentor' },
                'mentor-2': { id: 'mentor-2', discordId: 'other', role: 'mentor' },
                'user-outsider': { id: 'user-outsider', discordId: 'outsider', role: 'student' }
            }[id] || null),
            findUserByUsername: async () => null
        }
    };
    delete require.cache[controllerPath];
    delete require.cache[sessionsPath];
    delete require.cache[require.resolve('../utils/authzMiddleware.js')];
    return require(sessionsPath);
}

function tokenFor(payload) {
    const jwt = require('jsonwebtoken');
    return jwt.sign(payload, process.env.JWT_SECRET);
}

const TOKENS = {
    owner: tokenFor({ id: 'mentor-1', role: 'mentor', username: 'owner' }),
    otherMentor: tokenFor({ id: 'mentor-2', role: 'mentor', username: 'other' }),
    member: tokenFor({ id: 'user-aysel', role: 'student', username: 'aysel' }),
    outsider: tokenFor({ id: 'user-outsider', role: 'student', username: 'outsider' })
};

let server;
let port;

async function request(method, path, token, body) {
    const res = await fetch(`http://127.0.0.1:${port}/api/sessions${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });
    if (request.returnBody) {
        return { status: res.status, body: await res.json().catch(() => null) };
    }
    return res.status;
}

async function setup() {
    const router = loadWiring();
    const app = express();
    app.use(express.json());
    app.use('/api/sessions', router);
    server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    port = server.address().port;
}

async function teardown() {
    await new Promise((resolve) => server.close(resolve));
}

async function run() {
    await setup();
    try {
        // unauthenticated
        assert.equal(await request('GET', '/session-1', null), 401, 'no token → 401');

        // role enforcement on creation
        assert.equal(await request('POST', '/', TOKENS.member, { groupName: 'x', topicIds: ['t'] }), 403, 'student cannot create session');
        assert.equal(await request('POST', '/', TOKENS.owner, { groupName: 'x', topicIds: ['t'] }), 200, 'mentor can create session');
        console.log('ok - role checks enforced end-to-end');

        // ownership on mutations
        assert.equal(await request('PUT', '/session-1/students/st-1/grade', TOKENS.otherMentor, { grade: 5 }), 403, 'other mentor cannot grade');
        assert.equal(await request('PUT', '/session-1/students/st-1/grade', TOKENS.member, { grade: 5 }), 403, 'student cannot grade');
        assert.equal(await request('PUT', '/session-1/students/st-1/grade', TOKENS.owner, { grade: 5 }), 200, 'owner can grade');
        console.log('ok - ownership boundaries enforced end-to-end');

        // membership on reads
        assert.equal(await request('GET', '/session-1', TOKENS.outsider), 403, 'outsider student cannot read session');
        assert.equal(await request('GET', '/session-1', TOKENS.member), 200, 'member student can read session');
        assert.equal(await request('GET', '/session-1', TOKENS.owner), 200, 'owner can read session');
        assert.equal(await request('GET', '/session-1', TOKENS.otherMentor), 200, 'mentors are staff — read access across sessions');
        console.log('ok - membership boundaries enforced end-to-end');

        // invalid grade rejected even for owner
        assert.equal(await request('PUT', '/session-1/students/st-1/grade', TOKENS.owner, { grade: 9 }), 400, 'grade 9 rejected');
        console.log('ok - input validation enforced end-to-end');

        // removeStudent ownership
        assert.equal(await request('DELETE', '/session-1/students/st-1', TOKENS.otherMentor), 403, 'other mentor cannot remove student');
        assert.equal(await request('DELETE', '/session-1/students/st-1', TOKENS.owner), 200, 'owner can remove student');
        console.log('ok - student removal ownership enforced end-to-end');

        // privacy: a student member must not see other students' performance data
        request.returnBody = true;
        const memberView = await request('GET', '/session-1', TOKENS.member);
        request.returnBody = false;
        assert.equal(memberView.status, 200);
        const other = memberView.body.students.find(s => s.discord === 'tural');
        const self = memberView.body.students.find(s => s.discord === 'aysel');
        assert.ok(other, 'teammate entry present');
        assert.equal(other.grade, undefined, 'teammate grade stripped');
        assert.equal(other.notes, undefined, 'teammate notes stripped');
        assert.equal(other.feedback, undefined, 'teammate feedback stripped');
        assert.equal(other.submissions, undefined, 'teammate submissions stripped');
        assert.equal(other.name, 'Tural', 'teammate name still visible');
        assert.ok(self, 'own entry present');
        console.log('ok - student privacy strip enforced end-to-end');

        // owner mentor still sees everything
        request.returnBody = true;
        const ownerView = await request('GET', '/session-1', TOKENS.owner);
        request.returnBody = false;
        const ownerOther = ownerView.body.students.find(s => s.discord === 'tural');
        assert.equal(ownerOther.grade, 2, 'mentor sees grades');
        assert.equal(ownerOther.notes, 'private mentor note', 'mentor sees notes');
        console.log('ok - mentor full visibility preserved end-to-end');
    } finally {
        await teardown();
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
