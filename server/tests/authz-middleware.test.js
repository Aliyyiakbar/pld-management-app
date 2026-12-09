// tests/authz-middleware.test.js
// Tests the REAL authorization middleware logic (not mocks): mentor
// ownership, student membership via discord matching, non-member rejection.
const assert = require('node:assert');

function loadMiddleware(session, userLookup) {
    const mwPath = require.resolve('../utils/authzMiddleware.js');
    const sessionModelPath = require.resolve('../models/sessionModel.js');
    const userModelPath = require.resolve('../models/userModel.js');

    require.cache[sessionModelPath] = {
        id: sessionModelPath, filename: sessionModelPath, loaded: true,
        exports: { getSessionById: async () => session }
    };
    require.cache[userModelPath] = {
        id: userModelPath, filename: userModelPath, loaded: true,
        exports: { findUserById: async (id) => userLookup[id] || null }
    };
    delete require.cache[mwPath];
    return require(mwPath);
}

const session = {
    id: 'session-1',
    mentorId: 'mentor-1',
    students: [
        { id: 'st-1', name: 'Aysel', discord: 'Aysel#1234' },
        { id: 'st-2', name: 'Tural', discord: 'tural' }
    ]
};
const users = {
    'mentor-1': { id: 'mentor-1', discordId: 'mentor discord' },
    'user-aysel': { id: 'user-aysel', discordId: 'aysel#1234' },
    'user-random': { id: 'user-random', discordId: 'randomuser' }
};

function makeRes() {
    return {
        statusCode: null,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(payload) { this.body = payload; return this; }
    };
}

function invoke(mw, req) {
    return new Promise((resolve) => {
        const res = makeRes();
        mw(req, res, () => resolve({ passed: true, res }));
        // if next() not called, resolve after tick with whatever res captured
        setImmediate(() => resolve({ passed: false, res }));
    });
}

async function testMentorOwnerPasses() {
    const { requireSessionMentorOwner } = loadMiddleware(session, users);
    const { passed, res } = await invoke(requireSessionMentorOwner, {
        params: { sessionId: 'session-1' }, user: { id: 'mentor-1' }
    });
    assert.ok(passed, 'mentor owner must pass');
    console.log('ok - mentor owner passes ownership check');
}

async function testNonOwnerMentorRejected() {
    const { requireSessionMentorOwner } = loadMiddleware(session, users);
    const { passed, res } = await invoke(requireSessionMentorOwner, {
        params: { sessionId: 'session-1' }, user: { id: 'user-random' }
    });
    assert.equal(passed, false);
    assert.equal(res.statusCode, 403);
    console.log('ok - non-owner rejected with 403');
}

async function testStudentMemberPassesMembership() {
    const { requireSessionMemberOrMentor } = loadMiddleware(session, users);
    const { passed } = await invoke(requireSessionMemberOrMentor, {
        params: { sessionId: 'session-1' }, user: { id: 'user-aysel' }
    });
    assert.ok(passed, 'student member must pass membership check (discord match, case-insensitive)');
    console.log('ok - student member passes via discord matching');
}

async function testNonMemberStudentRejected() {
    const { requireSessionMemberOrMentor } = loadMiddleware(session, users);
    const { passed, res } = await invoke(requireSessionMemberOrMentor, {
        params: { sessionId: 'session-1' }, user: { id: 'user-random' }
    });
    assert.equal(passed, false);
    assert.equal(res.statusCode, 403);
    console.log('ok - non-member student rejected');
}

async function testMissingSession404() {
    const { requireSessionMentorOwner } = loadMiddleware(null, users);
    const { passed, res } = await invoke(requireSessionMentorOwner, {
        params: { sessionId: 'nope' }, user: { id: 'mentor-1' }
    });
    assert.equal(passed, false);
    assert.equal(res.statusCode, 404);
    console.log('ok - missing session returns 404');
}

async function testChatAccessSelfOnly() {
    const { requireChatAccess } = loadMiddleware(session, users);
    // aysel can access her own chat
    const own = await invoke(requireChatAccess, {
        params: { sessionId: 'session-1', studentId: 'st-1' }, user: { id: 'user-aysel' }
    });
    assert.ok(own.passed, 'student can access own chat');
    // aysel CANNOT access tural's chat
    const other = await invoke(requireChatAccess, {
        params: { sessionId: 'session-1', studentId: 'st-2' }, user: { id: 'user-aysel' }
    });
    assert.equal(other.passed, false);
    assert.equal(other.res.statusCode, 403, 'student must not read another student chat');
    // mentor can access any
    const mentor = await invoke(requireChatAccess, {
        params: { sessionId: 'session-1', studentId: 'st-2' }, user: { id: 'mentor-1' }
    });
    assert.ok(mentor.passed, 'mentor owner can access any student chat');
    console.log('ok - chat access is self-only for students, open for mentor');
}

async function run() {
    await testMentorOwnerPasses();
    await testNonOwnerMentorRejected();
    await testStudentMemberPassesMembership();
    await testNonMemberStudentRejected();
    await testMissingSession404();
    await testChatAccessSelfOnly();
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
