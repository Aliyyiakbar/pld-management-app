// tests/ai-fallback.test.js
// Covers the provider fallback chain in services/aiClient.js with the
// external HTTP layer fully mocked (deterministic, offline).
const assert = require('node:assert');

function freshClient() {
    const path = require.resolve('../services/aiClient.js');
    delete require.cache[path];
    return require(path);
}

function okOpenRouterResponse(text) {
    return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: text } }] }),
        text: async () => ''
    };
}

function okGeminiResponse(text) {
    return {
        ok: true,
        status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
        text: async () => ''
    };
}

function errorResponse(status) {
    return {
        ok: false,
        status,
        json: async () => ({}),
        text: async () => `error-${status}`
    };
}

async function testPrimaryOpenRouterSuccess() {
    const { askAI } = freshClient();
    process.env.OPENROUTER_API_KEY = 'test-key';
    process.env.OPENROUTER_MODEL = 'primary/model';
    process.env.OPENROUTER_FALLBACK_MODELS = 'backup/model';
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_MODEL = 'gemini-primary';
    process.env.GEMINI_FALLBACK_MODELS = 'gemini-backup';

    const urls = [];
    const result = await askAI('hi', 'sys', {
        fetchImpl: async (url) => {
            urls.push(url);
            return okOpenRouterResponse('primary-answer');
        }
    });
    assert.equal(result, 'primary-answer');
    assert.equal(urls.length, 1, 'should only call the primary model');
    assert.ok(urls[0].includes('openrouter.ai'));
    console.log('ok - primary OpenRouter success');
}

async function testOpenRouterToOpenRouterFallback() {
    const { askAI } = freshClient();
    let calls = 0;
    const result = await askAI('hi', '', {
        fetchImpl: async (url, init) => {
            calls += 1;
            const body = JSON.parse(init.body);
            if (body.model === 'primary/model') return errorResponse(429);
            return okOpenRouterResponse('fallback-answer');
        }
    });
    assert.equal(result, 'fallback-answer');
    assert.equal(calls, 2, 'primary failed, fallback should be tried');
    console.log('ok - OpenRouter primary failure falls back to secondary OpenRouter model');
}

async function testOpenRouterToGeminiFallback() {
    const { askAI } = freshClient();
    const urls = [];
    const result = await askAI('hi', '', {
        fetchImpl: async (url) => {
            urls.push(url);
            if (url.includes('openrouter.ai')) return errorResponse(500);
            return okGeminiResponse('gemini-answer');
        }
    });
    assert.equal(result, 'gemini-answer');
    assert.equal(urls.length, 3, 'both OpenRouter models fail, then first Gemini model');
    assert.ok(urls[2].includes('generativelanguage.googleapis.com'));
    console.log('ok - total OpenRouter failure falls back to Gemini');
}

async function testGeminiSecondaryFallback() {
    const { askAI } = freshClient();
    const urls = [];
    const result = await askAI('hi', '', {
        fetchImpl: async (url) => {
            urls.push(url);
            if (url.includes('openrouter.ai')) return errorResponse(500);
            if (url.includes('gemini-primary')) return errorResponse(404);
            return okGeminiResponse('gemini-backup-answer');
        }
    });
    assert.equal(result, 'gemini-backup-answer');
    assert.equal(urls.length, 4);
    console.log('ok - Gemini primary failure falls back to Gemini fallback model');
}

async function testTotalFailureThrows() {
    const { askAI } = freshClient();
    let threw = false;
    try {
        await askAI('hi', '', {
            fetchImpl: async () => errorResponse(500)
        });
    } catch (err) {
        threw = true;
        assert.match(err.message, /failed on all providers/i);
    }
    assert.ok(threw, 'askAI must throw when every provider fails');
    console.log('ok - total failure throws a clear error');
}

async function testNeverReturnsEmptyText() {
    const { askAI } = freshClient();
    let threw = false;
    try {
        await askAI('hi', '', {
            fetchImpl: async () => okOpenRouterResponse('') // empty content everywhere
        });
    } catch (err) {
        threw = true;
    }
    assert.ok(threw, 'askAI must not resolve with empty/dummy content');
    console.log('ok - empty provider responses are treated as failures');
}

async function run() {
    await testPrimaryOpenRouterSuccess();
    await testOpenRouterToOpenRouterFallback();
    await testOpenRouterToGeminiFallback();
    await testGeminiSecondaryFallback();
    await testTotalFailureThrows();
    await testNeverReturnsEmptyText();
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
