// tests/ai-evaluate.integration.test.js
// End-to-end HTTP test of /api/ai/evaluate: real sandbox execution through
// the route layer with a properly signed JWT.
const assert = require('node:assert');
const express = require('express');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-test-secret';

async function testEvaluateEndpoint() {
    const aiRouter = require('../routes/ai.js');
    const authMiddleware = require('../utils/authMiddleware');
    void authMiddleware;

    const app = express();
    app.use(express.json());
    app.use('/api/ai', aiRouter);

    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const { port } = server.address();

    try {
        const jwt = require('jsonwebtoken');
        const token = jwt.sign({ id: 'u1', role: 'student', username: 'tester' }, process.env.JWT_SECRET);

        // 1) safe python executes for real
        const res1 = await fetch(`http://127.0.0.1:${port}/api/ai/evaluate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ language: 'python', code: 'print(40 + 2)' })
        });
        const body1 = await res1.json();
        assert.equal(res1.status, 200);
        assert.equal(body1.executionMode, 'real');
        assert.ok(body1.output.trim().startsWith('42'), `expected 42, got ${body1.output}`);
        console.log('ok - evaluate endpoint executes safe python for real');

        // 2) no token → 401
        const res2 = await fetch(`http://127.0.0.1:${port}/api/ai/evaluate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ language: 'python', code: 'print(1)' })
        });
        assert.equal(res2.status, 401, 'unauthenticated requests must be rejected');
        console.log('ok - evaluate endpoint rejects unauthenticated requests');

        // 3) missing fields → 400
        const res3 = await fetch(`http://127.0.0.1:${port}/api/ai/evaluate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({})
        });
        assert.equal(res3.status, 400);
        console.log('ok - evaluate endpoint validates input');

        // 4) oversized code → 400
        const res4 = await fetch(`http://127.0.0.1:${port}/api/ai/evaluate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ language: 'python', code: 'x'.repeat(10001) })
        });
        assert.equal(res4.status, 400);
        console.log('ok - evaluate endpoint enforces code size limit');
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

testEvaluateEndpoint().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
