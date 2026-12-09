// tests/discord-report-plain-text.test.js
// Verifies report DMs carry non-empty plain-text content alongside embeds,
// including per-student results in send-all batches.
const assert = require('node:assert');

process.env.DISCORD_TOKEN = process.env.DISCORD_TOKEN || 'test-token';

function loadControllerWithMocks() {
    const controllerPath = require.resolve('../controllers/sessionController.js');
    const sessionModelPath = require.resolve('../models/sessionModel.js');
    const userModelPath = require.resolve('../models/userModel.js');

    const session = {
        id: 'session-1',
        groupName: 'Algorithms PLD',
        mentorId: 'mentor-1',
        students: [
            { id: 'student-1', name: 'Aysel', discord: 'aysel', status: 'present', result: 'Great work on graphs.', grade: '4' },
            { id: 'student-2', name: 'Tural', discord: 'tural', status: 'present', result: 'Needs practice with BFS.', grade: '2' },
            { id: 'student-3', name: 'Leyla', discord: 'leyla', status: 'absent', result: null, grade: null }
        ]
    };

    require.cache[sessionModelPath] = {
        id: sessionModelPath,
        filename: sessionModelPath,
        loaded: true,
        exports: {
            getSessionById: async () => session
        }
    };
    require.cache[userModelPath] = {
        id: userModelPath,
        filename: userModelPath,
        loaded: true,
        exports: {
            findUserById: async () => ({ username: 'mentor', avatar_url: null })
        }
    };

    delete require.cache[controllerPath];
    return require(controllerPath);
}

function makeDiscordClient(captured) {
    return {
        isReady: () => true,
        guilds: {
            cache: new Map([
                ['guild-1', {
                    name: 'test-guild',
                    members: {
                        fetch: async ({ query }) => {
                            const user = {
                                tag: query,
                                username: query,
                                send: async (payload) => {
                                    captured.push({ to: query, payload });
                                    return { id: 'dm-1' };
                                }
                            };
                            const members = [{ user }];
                            members.find = Array.prototype.find.bind(members);
                            return members;
                        }
                    }
                }]
            ])
        }
    };
}

function makeRes() {
    return {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(payload) { this.body = payload; return this; }
    };
}

async function testSendFeedbackIncludesPlainText() {
    const controller = loadControllerWithMocks();
    const captured = [];
    const req = {
        params: { sessionId: 'session-1', studentId: 'student-1' },
        user: { id: 'mentor-1', username: 'mentor' },
        discordClient: makeDiscordClient(captured)
    };
    const res = makeRes();
    await controller.sendFeedback(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(captured.length, 1, 'one DM should be sent');
    const payload = captured[0].payload;
    assert.ok(typeof payload.content === 'string' && payload.content.trim().length > 0, 'DM must include non-empty plain text');
    assert.ok(payload.content.includes('Great work on graphs.'), 'plain text must contain the feedback');
    assert.ok(payload.content.includes('4/5'), 'plain text must contain the grade');
    assert.ok(Array.isArray(payload.embeds) && payload.embeds.length === 1, 'embed must be preserved');
    console.log('ok - individual report DM includes plain text + embed');
}

async function testSendAllFeedbackPerStudentPlainText() {
    const controller = loadControllerWithMocks();
    const captured = [];
    const req = {
        params: { sessionId: 'session-1' },
        user: { id: 'mentor-1', username: 'mentor' },
        discordClient: makeDiscordClient(captured)
    };
    const res = makeRes();
    await controller.sendAllFeedback(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(captured.length, 3, 'every student should get a DM');

    const aysel = captured.find((entry) => entry.to === 'aysel');
    assert.ok(aysel.payload.content.includes('Great work on graphs.'), 'per-student feedback text preserved');

    const tural = captured.find((entry) => entry.to === 'tural');
    assert.ok(tural.payload.content.includes('Needs practice with BFS.'), 'per-student failure reporting preserved');
    assert.ok(tural.payload.content.includes('2/5'));

    const leyla = captured.find((entry) => entry.to === 'leyla');
    assert.ok(leyla.payload.content.includes('absent'), 'absence DM must include plain text');
    assert.ok(leyla.payload.content.includes('1 PTO'));

    for (const entry of captured) {
        assert.ok(entry.payload.content.trim().length > 0, `${entry.to} DM must have non-empty plain text`);
    }
    console.log('ok - batch report DMs include per-student plain text');
}

async function run() {
    await testSendFeedbackIncludesPlainText();
    await testSendAllFeedbackPerStudentPlainText();
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
